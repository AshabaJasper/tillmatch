import { useState } from "react";
import { Download, FileCheck, Upload } from "lucide-react";
import { checkFile, readCsvFiles } from "./csv.ts";
import { ImportError, type Batch } from "./match.ts";
import receipts from "./samples/till-receipts.csv?raw";
import statement from "./samples/payout-statement.csv?raw";

/** The two sample files, read by the same code as a visitor's own files. */
export const sampleFiles = () => readCsvFiles(receipts, statement);

export function save(name: string, text: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

type Kind = "sales" | "payouts";
const slots: { kind: Kind; title: string; columns: [string, string][] }[] = [
  {
    kind: "sales",
    title: "Till receipts",
    columns: [
      ["id", "a different code for every row"],
      ["date", "day of the sale, as YYYY-MM-DD"],
      ["reference", "the code shared with the payout"],
      ["amount", "what the customer paid"],
    ],
  },
  {
    kind: "payouts",
    title: "Payout statement",
    columns: [
      ["id", "a different code for every row"],
      ["date", "day the money arrived, as YYYY-MM-DD"],
      ["reference", "the code shared with the sale"],
      ["amount", "what arrived, after the fee"],
      ["fee", "what was taken off, or 0"],
    ],
  },
];
const SHOWN = 8;

function Problems({ id, list }: { id: string; list: string[] }) {
  return (
    <div id={id} role="alert">
      {list.length > 0 && (
        <ul className="problems">
          {list.slice(0, SHOWN).map((p, i) => (
            <li key={i}>{p}</li>
          ))}
          {list.length > SHOWN && (
            <li>And {list.length - SHOWN} more problems like these.</li>
          )}
        </ul>
      )}
    </div>
  );
}

export function ImportFiles({
  onLoad,
  onSample,
}: {
  onLoad: (batch: Batch) => void;
  onSample: () => void;
}) {
  const [files, setFiles] = useState<Record<Kind, File | null>>({
    sales: null,
    payouts: null,
  });
  const none = { sales: [], payouts: [], both: [] };
  const [problems, setProblems] =
    useState<Record<Kind | "both", string[]>>(none);

  function choose(kind: Kind, file: File) {
    const problem = checkFile(file);
    setFiles({ ...files, [kind]: problem ? null : file });
    setProblems({ ...problems, both: [], [kind]: problem ? [problem] : [] });
  }

  async function compare() {
    if (!files.sales || !files.payouts) {
      const ask = (kind: Kind) =>
        files[kind] ? [] : problems[kind].length ? problems[kind] : ["Choose this file first."];
      setProblems({ sales: ask("sales"), payouts: ask("payouts"), both: [] });
      return;
    }
    try {
      const batch = readCsvFiles(
        await files.sales.text(),
        await files.payouts.text(),
      );
      setProblems(none);
      onLoad(batch);
    } catch (error) {
      // Nothing was loaded, so the results already on the page are still there.
      const list =
        error instanceof ImportError
          ? error.problems
          : ["A file could not be read. Choose both files again."];
      const from = (title: string) => list.filter((p) => p.startsWith(title));
      setProblems({
        sales: from("Till receipts"),
        payouts: from("Payout statement"),
        both: list.filter((p) => !/^(Till receipts|Payout statement)/.test(p)),
      });
    }
  }

  return (
    <section className="import" id="import" aria-labelledby="import-title">
      <h3 id="import-title">Use your own files</h3>
      <p>
        Both files are read inside this browser tab. Nothing is uploaded or
        stored. Each file is a CSV, a plain table that any spreadsheet can save,
        with the column names on its first line. Amounts are whole shillings. If
        any row is wrong, both files are refused and every bad row is listed, so
        a skipped row can never look like missing money.
      </p>
      <div className="slots">
        {slots.map(({ kind, title, columns }) => (
          <div key={kind} className="slot">
            <h4>{title}</h4>
            <dl>
              {columns.map(([name, meaning]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{meaning}</dd>
                </div>
              ))}
            </dl>
            <label className="button">
              {files[kind] ? (
                <FileCheck size={18} aria-hidden />
              ) : (
                <Upload size={18} aria-hidden />
              )}
              <span>{files[kind]?.name ?? `Choose ${title.toLowerCase()}`}</span>
              <input
                type="file"
                accept=".csv,text/csv"
                aria-label={`${title}, CSV file${files[kind] ? `, ${files[kind].name} chosen` : ""}`}
                aria-invalid={problems[kind].length > 0}
                aria-describedby={`problems-${kind}`}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) choose(kind, file);
                  // Lets the same file be chosen again after it is corrected.
                  e.target.value = "";
                }}
              />
            </label>
            <Problems id={`problems-${kind}`} list={problems[kind]} />
          </div>
        ))}
      </div>
      <Problems id="problems-both" list={problems.both} />
      <div className="actions">
        <button className="primary" onClick={() => void compare()}>
          Compare these files
        </button>
        <button onClick={onSample}>Load the sample files</button>
        <button onClick={() => save("till-receipts.csv", receipts)}>
          <Download size={18} aria-hidden />
          Download sample receipts
        </button>
        <button onClick={() => save("payout-statement.csv", statement)}>
          <Download size={18} aria-hidden />
          Download sample statement
        </button>
      </div>
    </section>
  );
}
