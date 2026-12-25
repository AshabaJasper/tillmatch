import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { archive } from "./archive.ts";
import { readCsvFiles } from "../src/csv.ts";
import { DEFAULT_DAYS, MAX_DAYS, parseBatch } from "../src/match.ts";

// One .json file, or two .csv files: till receipts first, payout statement second.
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    archive: { type: "string", default: "archive.sqlite" },
    days: { type: "string", default: String(DEFAULT_DAYS) },
  },
});
const days = Number(values.days);
if (!/^\d+$/.test(values.days) || days > MAX_DAYS)
  throw Error(`--days must be a whole number from 0 to ${MAX_DAYS}.`);
const [first = "example.json", second] = positionals;
const batch = second
  ? readCsvFiles(readFileSync(first, "utf8"), readFileSync(second, "utf8"))
  : parseBatch(readFileSync(first, "utf8"));

const db = new DatabaseSync(values.archive);
try {
  const report = archive(db, batch, days);
  console.log(report);
  console.table(
    db
      .prepare(
        "SELECT reference,status,difference FROM exceptions WHERE digest=? ORDER BY reference,status",
      )
      .all(report.digest),
  );
} finally {
  db.close();
}
