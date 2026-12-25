import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  checkFile,
  MAX_BYTES,
  readCsvFiles,
  splitCsv,
  writeResults,
} from "../src/csv.ts";
import {
  ImportError,
  needsReview,
  reconcile,
  resultId,
  STATUSES,
} from "../src/match.ts";

const file = (name: string) =>
  readFileSync(new URL("../src/samples/" + name, import.meta.url), "utf8");
const receipts = file("till-receipts.csv");
const statement = file("payout-statement.csv");
const problems = (a: string, b: string) => {
  try {
    readCsvFiles(a, b);
  } catch (error) {
    assert.ok(error instanceof ImportError);
    return error.problems;
  }
  return [];
};

test("file type and size are checked before reading", () => {
  assert.equal(checkFile({ name: "till.CSV", size: 10 }), "");
  assert.match(checkFile({ name: "till.xlsx", size: 10 }), /not a \.csv file/);
  assert.match(checkFile({ name: "a.csv", size: 0 }), /is empty/);
  assert.match(checkFile({ name: "a.csv", size: MAX_BYTES + 1 }), /5 MB/);
});
test("the sample files hold every class", () => {
  const rows = reconcile(readCsvFiles(receipts, statement));
  for (const status of STATUSES)
    assert.ok(
      rows.some((r) => r.status === status),
      status,
    );
});
test("a longer day limit joins the late payout to its sale", () => {
  const batch = readCsvFiles(receipts, statement);
  const at = (days: number) => reconcile(batch, days);
  assert.equal(at(3).filter(needsReview).length, 7);
  assert.equal(at(4).filter(needsReview).length, 7);
  assert.equal(at(5).filter(needsReview).length, 5);
  assert.equal(at(5).find((r) => r.key === "SALE1005")?.status, "Fee only");
});
test("quoted cells, thousands commas, extra columns and Windows files are read", () => {
  const { sales } = readCsvFiles(
    '\uFEFFReference,Amount,Note,ID,Date\r\nA-1,"45,000","said ""ok"", left",R1,2026-11-02\r\n\r\n',
    "id,date,reference,amount,fee\r\n",
  );
  assert.deepEqual(sales, [
    { id: "R1", date: "2026-11-02", reference: "A-1", amount: 45000 },
  ]);
});
test("every bad row is reported with its line number and nothing is imported", () => {
  const bad = problems(
    "id,date,reference,amount\nR1,2026-11-02,A1,100.50\nR1,2026-11-31,A2,200\n",
    "id,date,reference,amount,fee\nP1,2026-11-02,A1,100,\n",
  );
  assert.equal(bad.length, 4);
  assert.match(bad[0], /^Till receipts, line 2: the amount/);
  assert.match(bad[1], /^Till receipts, line 3: the id R1 is used twice/);
  assert.match(bad[2], /^Till receipts, line 3: the date/);
  assert.match(bad[3], /^Payout statement, line 2: the fee/);
});
test("wrong files get a useful message", () => {
  assert.match(problems(statement, receipts)[0], /swapped/);
  assert.match(problems("", statement)[0], /the file is empty/);
  assert.match(problems("id;date\n", statement)[0], /no column called/);
  assert.match(problems(receipts + "R-99,2026\n", statement)[0], /2 cells/);
  assert.match(
    problems(receipts + 'R-99,"open\n', statement)[0],
    /never closed/,
  );
  assert.match(
    problems("id,date,reference,amount\n", "id,date,reference,amount,fee\n")[0],
    /no rows/,
  );
});
test("a long cell full of quotation marks does not stall the reader", () => {
  const started = performance.now();
  const lines = splitCsv("x" + '"'.repeat(300_000));
  assert.deepEqual(
    lines.map((l) => l.cells.length),
    [1],
  );
  assert.ok(performance.now() - started < 2000);
});
test("text that looks like a formula is escaped, but negative numbers are not", () => {
  const rows = reconcile({
    sales: [{ id: "R1", date: "2026-11-02", reference: "-2-3", amount: 500 }],
    payouts: [],
  });
  const [, row] = splitCsv(writeResults(rows, new Set()));
  assert.equal(row.cells[0], "'-2-3");
  assert.equal(row.cells[5], "-500");
});
test("the results file has one line per result", () => {
  const rows = reconcile(readCsvFiles(receipts, statement));
  const lines = splitCsv(writeResults(rows, new Set([resultId(rows[0])])));
  assert.equal(lines.length, rows.length + 1);
  assert.ok(lines.every((l) => l.cells.length === 8));
  assert.equal(lines[1].cells[6], "yes");
  assert.equal(lines[2].cells[6], "no");
});
