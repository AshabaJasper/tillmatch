import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { archive } from "./archive.ts";
const [file = "example.json", path = "audit.sqlite"] = process.argv.slice(2);
const db = new DatabaseSync(path);
try {
  const report = archive(db, readFileSync(file, "utf8"));
  console.log(report);
  console.table(
    db
      .prepare(
        "SELECT ref,status,delta FROM exceptions WHERE digest=? ORDER BY ref",
      )
      .all(report.digest),
  );
} finally {
  db.close();
}
