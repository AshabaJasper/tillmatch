import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { archive } from "../cli/archive.ts";
import {
  auditTotals,
  parseBatch,
  reconcile,
  isException,
} from "../src/match.ts";
import { sample } from "../src/example.ts";
const raw = JSON.stringify(sample());
const batch = parseBatch(raw);
const rows = reconcile(batch);
test("every source row is accounted for exactly once", () => {
  assert.equal(rows.flatMap((r) => r.sales).length, batch.ledger.length);
  assert.equal(rows.flatMap((r) => r.receipts).length, batch.provider.length);
  assert.equal(rows.filter(isException).length, 6);
});
test("fees are separate from residual variance", () => {
  assert.equal(rows[1].status, "Fee");
  assert.equal(rows[1].delta, 0);
  assert.equal(rows[2].delta, -1500);
});
test("balanced duplicates never auto-match", () => {
  const b = sample();
  b.ledger.push({ ...b.ledger[10], id: "extra" });
  const r = reconcile(b)[10];
  assert.equal(r.status, "Collision");
  assert.equal(r.delta, 0);
});
test("orphan and missing legs survive", () =>
  assert.deepEqual(
    [rows[6].status, rows.at(-1)?.status],
    ["Missing", "Orphan"],
  ));
test("duplicate IDs, invalid refs, unsafe amounts fail", () => {
  for (const change of [
    { id: batch.ledger[1].id },
    { amount: 0.1 },
    { ref: "---" },
    { amount: 1e15 },
  ]) {
    const b = sample();
    Object.assign(b.ledger[0], change);
    assert.throws(() => parseBatch(JSON.stringify(b)));
  }
});
test("reordered imports are idempotent", () => {
  const db = new DatabaseSync(":memory:");
  const first = archive(db, raw);
  const b = sample();
  b.provider.reverse();
  assert.deepEqual(archive(db, JSON.stringify(b)), {
    ...first,
    inserted: false,
  });
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM matches").get()?.n,
    rows.length,
  );
  db.close();
});
test("a write failure rolls back the entire batch", () => {
  const db = new DatabaseSync(":memory:");
  archive(db, raw);
  db.exec(
    "CREATE TRIGGER reject BEFORE INSERT ON matches WHEN NEW.ref='TX882345' BEGIN SELECT RAISE(ABORT,'fixture failure'); END",
  );
  const b = sample();
  b.ledger[1].amount = 100;
  assert.throws(() => archive(db, JSON.stringify(b)), /fixture failure/);
  assert.equal(db.prepare("SELECT count(*) AS n FROM batches").get()?.n, 1);
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM matches").get()?.n,
    rows.length,
  );
  db.close();
});

test("offsetting variances are visible even when net is zero", () => {
  const a = sample();
  const b = { ledger: a.ledger.slice(0, 2), provider: a.provider.slice(0, 2) };
  b.provider[0].amount += 500;
  b.provider[1].amount -= 500;
  const result = auditTotals(reconcile(b));
  assert.equal(result.delta, 0);
  assert.equal(result.absolute, 1000);
});
test("batch totals tie out to the original statements", () => {
  const totals = auditTotals(rows);
  assert.equal(totals.net + totals.fee - totals.gross, totals.delta);
  assert.deepEqual(totals, {
    gross: 2032500,
    net: 1994500,
    fee: 5500,
    delta: -32500,
    absolute: 107500,
  });
});
