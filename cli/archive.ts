import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { parseBatch, reconcile } from "../src/match.ts";

export function archive(db: DatabaseSync, raw: string) {
  const batch = parseBatch(raw);
  const payload = JSON.stringify(batch);
  const digest = createHash("sha256").update(payload).digest("hex");
  const rows = reconcile(batch);
  db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS batches(
 digest TEXT PRIMARY KEY, received TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS matches(
 digest TEXT REFERENCES batches(digest), ref TEXT, gross INTEGER, net INTEGER, fee INTEGER,
 delta INTEGER CHECK(delta=net+fee-gross), status TEXT NOT NULL,
 PRIMARY KEY(digest,ref)) STRICT;
 CREATE VIEW IF NOT EXISTS exceptions AS SELECT * FROM matches WHERE status NOT IN ('Matched','Fee');
 BEGIN IMMEDIATE;`);
  try {
    const created = db
      .prepare(
        "INSERT INTO batches(digest,payload) VALUES (?,?) ON CONFLICT(digest) DO NOTHING",
      )
      .run(digest, payload).changes;
    if (created) {
      const insert = db.prepare("INSERT INTO matches VALUES (?,?,?,?,?,?,?)");
      for (const r of rows)
        insert.run(digest, r.key, r.gross, r.net, r.fee, r.delta, r.status);
    }
    db.exec("COMMIT");
    return { digest, inserted: Boolean(created), references: rows.length };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
