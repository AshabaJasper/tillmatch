import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { archive } from "../cli/archive.ts";
import { readCsvFiles } from "../src/csv.ts";
import {
  addUp,
  daysBetween,
  needsReview,
  reconcile,
  resultId,
  type Batch,
  type Result,
  type Status,
} from "../src/match.ts";

// Property tests: make many random inputs and check rules that must hold for all of them.
// The generator is seeded, so a failure names a seed and can be repeated exactly.
const RUNS = 500;

/** mulberry32, a small seeded random number generator. */
function randomFrom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomCase(seed: number) {
  const random = randomFrom(seed);
  const upTo = (n: number) => Math.floor(random() * (n + 1));
  const pick = <T>(list: T[]) => list[upTo(list.length - 1)];
  // Few references and few amounts, so that clashes, matches and near misses are common.
  const references = 1 + upTo(15);
  const row = (id: string) => ({
    id,
    date: `2026-11-${String(1 + upTo(8)).padStart(2, "0")}`,
    reference: pick(["TX-", "tx ", "Tx"]) + upTo(references),
    amount: upTo(4) * 500,
  });
  const batch: Batch = {
    sales: Array.from({ length: 1 + upTo(12) }, (_, i) => row(`S${100 + i}`)),
    payouts: Array.from({ length: upTo(12) }, (_, i) => ({
      ...row(`P${100 + i}`),
      fee: pick([0, 0, 500]),
    })),
  };
  return { batch, days: upTo(8), random };
}

function forAll(check: (c: ReturnType<typeof randomCase>) => void) {
  for (let seed = 1; seed <= RUNS; seed++)
    try {
      check(randomCase(seed));
    } catch (error) {
      throw new Error(`seed ${seed}`, { cause: error });
    }
}

/** Each class written as its own full rule, separate from the if-else chain in match.ts. */
const isPair = (r: Result) => r.sales.length === 1 && r.payouts.length === 1;
const rules: Record<Status, (r: Result) => boolean> = {
  "Duplicate reference": (r) => r.sales.length > 1 || r.payouts.length > 1,
  "Sale not paid": (r) => r.sales.length === 1 && r.payouts.length === 0,
  "Payout with no sale": (r) => r.sales.length === 0 && r.payouts.length === 1,
  "Wrong amount": (r) => isPair(r) && r.payout + r.fee !== r.sale,
  "Fee only": (r) => isPair(r) && r.payout + r.fee === r.sale && r.fee > 0,
  Matched: (r) => isPair(r) && r.payout === r.sale && r.fee === 0,
};

test("every row lands in exactly one result, and every result in exactly one class", () => {
  const met = new Set<Status>();
  forAll(({ batch, days }) => {
    const rows = reconcile(batch, days);
    const ids = rows
      .flatMap((r) => [...r.sales, ...r.payouts])
      .map((x) => x.id);
    const all = [...batch.sales, ...batch.payouts].map((x) => x.id);
    assert.deepEqual(ids.sort(), all.sort());
    assert.equal(new Set(rows.map(resultId)).size, rows.length);
    for (const r of rows) {
      const holds = Object.entries(rules).filter(([, rule]) => rule(r));
      assert.deepEqual(
        holds.map(([status]) => status),
        [r.status],
      );
      met.add(r.status);
    }
  });
  assert.equal(met.size, 6, "the generator must reach every class");
});

test("a pair is always inside the day limit", () =>
  forAll(({ batch, days }) => {
    for (const r of reconcile(batch, days).filter(isPair)) {
      const gap = daysBetween(r.sales[0].date, r.payouts[0].date);
      assert.ok(gap >= 0 && gap <= days);
    }
  }));

test("totals equal the sum of the differences and the input files", () =>
  forAll(({ batch, days }) => {
    const rows = reconcile(batch, days);
    const totals = addUp(rows);
    const add = (list: number[]) => list.reduce((a, b) => a + b, 0);
    assert.equal(totals.sales, add(batch.sales.map((s) => s.amount)));
    assert.equal(totals.payouts, add(batch.payouts.map((p) => p.amount)));
    assert.equal(totals.fees, add(batch.payouts.map((p) => p.fee)));
    assert.equal(totals.difference, add(rows.map((r) => r.difference)));
    assert.equal(
      totals.difference,
      totals.payouts + totals.fees - totals.sales,
    );
    assert.equal(totals.difference, totals.over - totals.short);
  }));

test("a longer day limit never adds work", () =>
  forAll(({ batch, days }) => {
    const review = (limit: number) =>
      reconcile(batch, limit).filter(needsReview).length;
    assert.ok(review(days + 1) <= review(days));
  }));

test("importing the same files twice changes nothing, even with the rows shuffled", () =>
  forAll(({ batch, days, random }) => {
    const csv = (rows: object[], columns: string) =>
      [
        columns,
        ...rows.map((r) =>
          columns
            .split(",")
            .map((c) => (r as Record<string, unknown>)[c])
            .join(","),
        ),
      ].join("\n");
    const files = (b: Batch) =>
      [
        csv(b.sales, "id,date,reference,amount"),
        csv(b.payouts, "id,date,reference,amount,fee"),
      ] as const;
    const shuffle = <T>(list: T[]) =>
      list
        .map((value) => ({ value, order: random() }))
        .sort((a, b) => a.order - b.order)
        .map(({ value }) => value);
    const db = new DatabaseSync(":memory:");
    const stored = () =>
      JSON.stringify([
        db.prepare("SELECT * FROM batches").all(),
        db.prepare("SELECT * FROM results").all(),
      ]);
    assert.equal(
      archive(db, readCsvFiles(...files(batch)), days).inserted,
      true,
    );
    const before = stored();
    const again = {
      sales: shuffle(batch.sales),
      payouts: shuffle(batch.payouts),
    };
    assert.equal(
      archive(db, readCsvFiles(...files(again)), days).inserted,
      false,
    );
    assert.equal(stored(), before);
    db.close();
  }));
