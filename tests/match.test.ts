import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { archive } from "../cli/archive.ts";
import { report } from "../cli/report.ts";
import {
  addUp,
  explain,
  needsReview,
  parseBatch,
  reconcile,
  type Result,
} from "../src/match.ts";
import { along, moneyTrail } from "../src/trail.ts";
import { HEADLINE, sample } from "../src/example.ts";

const batch = parseBatch(JSON.stringify(sample()));
const rows = reconcile(batch);
const find = (key: string, from = rows) =>
  from.find((r) => r.key === key) as Result;

test("every source row is accounted for exactly once", () => {
  assert.equal(rows.flatMap((r) => r.sales).length, batch.sales.length);
  assert.equal(rows.flatMap((r) => r.payouts).length, batch.payouts.length);
  assert.equal(rows.filter(needsReview).length, 6);
});
test("fees are separate from the difference", () => {
  assert.equal(rows[1].status, "Fee only");
  assert.equal(rows[1].difference, 0);
  assert.equal(rows[2].difference, -1500);
});
test("balanced duplicates never match on their own", () => {
  const b = sample();
  b.sales.push({ ...b.sales[10], id: "extra" });
  const r = reconcile(b)[10];
  assert.equal(r.status, "Duplicate reference");
  assert.equal(r.difference, 0);
});
test("rows with no partner survive", () =>
  assert.deepEqual(
    [rows[6].status, rows.at(-1)?.status],
    ["Sale not paid", "Payout with no sale"],
  ));
test("duplicate ids, bad references, dates and unsafe amounts fail", () => {
  for (const change of [
    { id: batch.sales[1].id },
    { amount: 0.1 },
    { amount: 1e15 },
    { amount: -1 },
    { reference: "---" },
    { date: "2026-02-30" },
    { date: "02/11/2026" },
  ]) {
    const b = sample();
    Object.assign(b.sales[0], change);
    assert.throws(() => parseBatch(JSON.stringify(b)), /Till receipts, row/);
  }
});
test("gaps that cancel out stay visible even when the difference is zero", () => {
  const a = sample();
  const b = { sales: a.sales.slice(0, 2), payouts: a.payouts.slice(0, 2) };
  b.payouts[0].amount += 500;
  b.payouts[1].amount -= 500;
  const totals = addUp(reconcile(b));
  assert.equal(totals.difference, 0);
  assert.equal(totals.short, 500);
  assert.equal(totals.over, 500);
});
test("batch totals tie out to the original files", () => {
  assert.deepEqual(addUp(rows), {
    sales: 2032500,
    payouts: 1994000,
    fees: 6000,
    difference: -32500,
    short: 70000,
    over: 37500,
  });
});

test("the day limit includes its last day and refuses early payouts", () => {
  const pair = (payoutDate: string, days: number) =>
    reconcile(
      {
        sales: [{ id: "S", date: "2026-02-27", reference: "A1", amount: 900 }],
        payouts: [
          { id: "P", date: payoutDate, reference: "a-1", amount: 900, fee: 0 },
        ],
      },
      days,
    ).map((r) => r.status);
  assert.deepEqual(pair("2026-03-02", 3), ["Matched"]); // 3 days, across a month end
  assert.deepEqual(pair("2026-03-02", 2), [
    "Sale not paid",
    "Payout with no sale",
  ]);
  assert.deepEqual(pair("2026-02-26", 14), [
    "Sale not paid",
    "Payout with no sale",
  ]);
});

test("explanations use the row's own numbers", () => {
  assert.equal(
    explain(find(HEADLINE)),
    "The sale was UGX 50,000 but the payout plus fee comes to UGX 48,500, so UGX 1,500 is missing.",
  );
  assert.match(explain(find("TX882369")), /so UGX 500 too much was paid/);
  assert.match(explain(find("TX882347")), /the full UGX 11,000 is missing/);
  assert.match(explain(find("TX882404")), /payout of UGX 8,500 arrived/);
  assert.match(
    explain(find("TX882351")),
    /1 sale and 2 payouts share this reference/,
  );
  const [late] = reconcile(sample(), 0).filter((r) => r.daysApart === 1);
  assert.match(explain(late), /dated 1 day after the sale/);
});

test("the money trail matches the row and stays inside the picture", () => {
  const t = moneyTrail(find(HEADLINE));
  assert.deepEqual(
    [t.sale, t.fee, t.expected, t.actual, t.difference],
    [50000, 500, 49500, 48000, -1500],
  );
  for (const r of rows) {
    const trail = moneyTrail(r);
    assert.equal(trail.actual - trail.expected, r.difference);
    assert.ok(trail.end > trail.start);
    for (const n of [trail.sale, trail.expected, trail.actual])
      assert.ok(along(trail, n) >= 0 && along(trail, n) <= 100);
  }
});

test("importing the same data twice changes nothing, in any row order", () => {
  const db = new DatabaseSync(":memory:");
  const first = archive(db, batch);
  const b = sample();
  b.payouts.reverse();
  assert.deepEqual(archive(db, parseBatch(JSON.stringify(b))), {
    ...first,
    inserted: false,
  });
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM results").get()?.n,
    rows.length,
  );
  // A different day limit is a different question, so it is stored separately.
  assert.equal(archive(db, batch, 0).inserted, true);
  db.close();
});
test("a write failure rolls back the entire batch", () => {
  const db = new DatabaseSync(":memory:");
  archive(db, batch);
  db.exec(
    "CREATE TRIGGER reject BEFORE INSERT ON results WHEN NEW.reference='TX882345' BEGIN SELECT RAISE(ABORT,'fixture failure'); END",
  );
  const b = sample();
  b.sales[1].amount = 100;
  assert.throws(() => archive(db, b), /fixture failure/);
  assert.equal(db.prepare("SELECT count(*) AS n FROM batches").get()?.n, 1);
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM results").get()?.n,
    rows.length,
  );
  db.close();
});
test("an archive from another version is refused, not altered", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE batches(digest TEXT PRIMARY KEY)");
  assert.throws(() => archive(db, batch), /Choose a new file name/);
  db.close();
});

test("a file with only a leftover view is refused and left unchanged", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE VIEW exceptions AS SELECT 'old' AS reference");
  const stored = () =>
    JSON.stringify([
      db.prepare("SELECT * FROM sqlite_master").all(),
      db.prepare("PRAGMA user_version").get(),
    ]);
  const before = stored();
  assert.throws(() => archive(db, batch), /Choose a new file name/);
  assert.equal(stored(), before);
  db.close();
});

test("the README table and example.json match the code", () => {
  const read = (name: string) =>
    readFileSync(new URL("../" + name, import.meta.url), "utf8").replaceAll(
      "\r\n",
      "\n",
    );
  assert.ok(read("README.md").includes(report()), "run npm run report");
  assert.deepEqual(JSON.parse(read("example.json")), sample());
});
