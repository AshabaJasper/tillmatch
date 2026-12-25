import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { DEFAULT_DAYS, reconcile, type Batch } from "../src/match.ts";

const SCHEMA_VERSION = 2;

/**
 * Store one batch and its results. Running it again with the same data and the same
 * day limit changes nothing. `batch` must come from parseBatch or readCsvFiles.
 */
export function archive(db: DatabaseSync, batch: Batch, days = DEFAULT_DAYS) {
  const payload = JSON.stringify({ days, ...batch });
  const digest = createHash("sha256").update(payload).digest("hex");
  const rows = reconcile(batch, days);
  const version = db.prepare("PRAGMA user_version").get()?.user_version;
  // Count views and other objects too: a leftover view would survive CREATE ... IF NOT EXISTS.
  const objects = db
    .prepare("SELECT count(*) AS n FROM sqlite_master")
    .get()?.n;
  if (objects && version !== SCHEMA_VERSION)
    throw Error(
      "This database was not made by this version of TillMatch. Choose a new file name.",
    );
  db.exec(`PRAGMA foreign_keys=ON;
 BEGIN IMMEDIATE;`);
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS batches(
 digest TEXT PRIMARY KEY, received TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 days INTEGER NOT NULL, payload TEXT NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS results(
 digest TEXT NOT NULL REFERENCES batches(digest), reference TEXT NOT NULL, status TEXT NOT NULL,
 sale INTEGER NOT NULL, payout INTEGER NOT NULL, fee INTEGER NOT NULL,
 difference INTEGER NOT NULL CHECK(difference=payout+fee-sale),
 PRIMARY KEY(digest,reference,status)) STRICT;
 CREATE VIEW IF NOT EXISTS exceptions AS
 SELECT * FROM results WHERE status NOT IN ('Matched','Fee only');
 PRAGMA user_version=${SCHEMA_VERSION};`);
    const created = db
      .prepare(
        "INSERT INTO batches(digest,days,payload) VALUES (?,?,?) ON CONFLICT(digest) DO NOTHING",
      )
      .run(digest, days, payload).changes;
    if (created) {
      const insert = db.prepare("INSERT INTO results VALUES (?,?,?,?,?,?,?)");
      for (const r of rows)
        insert.run(
          digest,
          r.key,
          r.status,
          r.sale,
          r.payout,
          r.fee,
          r.difference,
        );
    }
    db.exec("COMMIT");
    return { digest, inserted: Boolean(created), results: rows.length };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
