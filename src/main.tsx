import { useState, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { Check, Download, Upload, Combine } from "lucide-react";
import { Frame, fmt, pct } from "./ui";
import {
  auditTotals,
  parseBatch,
  reconcile,
  explanations,
  isException,
  type Result,
  type Batch,
} from "./match";
import { sample } from "./example";
import "./desk.css";

const fixture = sample();
const categories = ["Matched", "Exceptions", "Fees"];
function category(r: Result) {
  return isException(r) ? 1 : r.status === "Fee" ? 2 : 0;
}
const reasons = [
  "Request provider check",
  "Check shop ledger",
  "Investigate duplicate",
  "Verify amount",
  "Confirm fee",
];
function App() {
  const [batch, set] = useState<Batch>(fixture);
  const rows = useMemo(() => reconcile(batch), [batch]);
  const [selected, select] = useState(2),
    [filter, choose] = useState(-1),
    [error, fail] = useState("");
  const [revision, bumpRevision] = useState(0);
  const totals = useMemo(() => auditTotals(rows), [rows]);
  const [flags, mark] = useState<Map<string, string>>(new Map());
  const file = useRef<HTMLInputElement>(null),
    aside = useRef<HTMLElement>(null);
  const counts = categories.map(
    (_, i) => rows.filter((r) => category(r) === i).length,
  );
  const current = rows[selected];
  function reset(b: Batch) {
    set(b);
    bumpRevision((v) => v + 1);
    select(0);
    choose(-1);
    mark(new Map());
    fail("");
  }
  async function load(f: File) {
    try {
      if (f.size > 5000000) throw Error("Use a file smaller than 5 MB.");
      reset(parseBatch(await f.text()));
    } catch (e) {
      fail(e instanceof Error ? e.message : "Unreadable batch.");
    }
  }
  function toggle(i: number) {
    const next = i === filter ? -1 : i;
    choose(next);
    select(next < 0 ? 0 : rows.findIndex((r) => category(r) === next));
  }
  function inspect(i: number) {
    select(i);
    if (window.innerWidth <= 850)
      aside.current?.scrollIntoView({ block: "start" });
  }
  function download() {
    const blob = new Blob(
      [
        JSON.stringify(
          rows.map((r) => ({ ...r, followUp: flags.get(r.key) ?? null })),
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "settlements.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <Frame
      icon={<Combine size={26} strokeWidth={3} />}
      source={
        batch === fixture
          ? "Simulated mobile money batch · UGX"
          : "Local batch · UGX"
      }
    >
      <div className="title">
        <h1>Settlement review</h1>
        <div className="row wrap">
          {batch !== fixture && (
            <button onClick={() => reset(fixture)}>Reset</button>
          )}
          <input
            ref={file}
            hidden
            type="file"
            accept=".json"
            onChange={(e) => {
              if (e.target.files?.[0]) void load(e.target.files[0]);
              e.target.value = "";
            }}
          />
          <button onClick={() => file.current?.click()}>
            <Upload size={17} />
            Import
          </button>
          <button className="primary" onClick={download}>
            <Download size={17} />
            Export JSON
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <section className="summary">
        <div className="row between wrap">
          <h2>Reconciliation summary</h2>
          <span className="note">
            {batch === fixture ? "Sample" : "Imported"} · {rows.length}{" "}
            references · UGX
          </span>
        </div>
        <div className="bar">
          {counts.map((n, i) => (
            <i key={i} className={"c" + i} style={{ flex: n }} />
          ))}
        </div>
        <div className="row between wrap">
          {categories.map((c, i) => (
            <button
              key={i}
              aria-pressed={filter === i}
              disabled={!counts[i]}
              onClick={() => toggle(i)}
            >
              <i className={"c" + i} />
              {c} {pct(counts[i] / rows.length)} ({counts[i]})
            </button>
          ))}
        </div>
      </section>
      <details className="balance">
        <summary>Batch totals · UGX {fmt(totals.delta)} net difference</summary>
        <div className="row wrap between">
          <span>
            Sales <b>{fmt(totals.gross)}</b>
          </span>
          <span>
            Payouts <b>{fmt(totals.net)}</b>
          </span>
          <span>
            Fees <b>{fmt(totals.fee)}</b>
          </span>
          <span>
            Absolute differences <b>{fmt(totals.absolute)}</b>
          </span>
        </div>
        <p className="note">
          Net difference adds fees to payouts and subtracts sales. Absolute
          differences count each gap separately. Both include unmatched and
          duplicate rows and can’t establish a loss.
        </p>
      </details>
      <div className="desk" key={revision}>
        <div className="scroll" key={filter}>
          <table>
            <thead>
              <tr>
                {["Reference", "Sale", "Payout", "Delta", "Status"].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) =>
                filter === -1 || category(r) === filter ? (
                  <tr
                    key={r.key}
                    data-active={i === selected}
                    onClick={() => inspect(i)}
                  >
                    <td>
                      <button aria-pressed={i === selected}>
                        <i className={"c" + category(r)} />
                        {r.sales[0]?.ref ?? r.receipts[0].ref}
                        {flags.has(r.key) && <Check size={14} />}
                      </button>
                    </td>
                    <td>{r.sales.length ? fmt(r.gross) : "—"}</td>
                    <td>{r.receipts.length ? fmt(r.net) : "—"}</td>
                    <td>{fmt(r.delta)}</td>
                    <td>{r.status}</td>
                  </tr>
                ) : null,
              )}
            </tbody>
          </table>
        </div>
        <aside ref={aside}>
          <h2>Transaction audit</h2>
          <h3>{current.key}</h3>
          <div className="amounts">
            {[
              ["Sale", current.gross],
              ["Net payout", current.net],
              ["Provider fee", current.fee],
              ["Residual", current.delta],
            ].map(([k, v]) => (
              <div key={k}>
                {k}
                <b>{fmt(+v)}</b>
              </div>
            ))}
          </div>
          <p>
            <strong>{current.status}</strong> · {explanations[current.status]}
          </p>
          <details key={current.key}>
            <summary>
              Source rows ({current.sales.length + current.receipts.length})
            </summary>
            {[...current.sales, ...current.receipts].map((e, i) => (
              <p key={i}>
                {"fee" in e ? "Provider" : "Ledger"} · {e.id} · {e.ref} ·{" "}
                {fmt(e.amount)}{" "}
                {"fee" in e ? " + " + fmt(Number(e.fee)) + " fee" : ""}
              </p>
            ))}
          </details>
          <form
            key={"flag" + current.key}
            onSubmit={(e) => {
              e.preventDefault();
              const next = new Map(flags);
              if (next.has(current.key)) next.delete(current.key);
              else
                next.set(
                  current.key,
                  String(new FormData(e.currentTarget).get("reason")),
                );
              mark(next);
            }}
          >
            <label>
              Follow-up
              <select
                disabled={flags.has(current.key)}
                name="reason"
                defaultValue={
                  flags.get(current.key) ??
                  reasons[
                    current.status === "Collision"
                      ? 2
                      : current.status === "Variance"
                        ? 3
                        : 0
                  ]
                }
              >
                {reasons.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <button className="primary">
              <Check size={17} />
              {flags.has(current.key) ? "Remove flag" : "Flag for follow-up"}
            </button>
          </form>
          <small>
            {flags.size} flagged · Export before reloading or importing.
          </small>
        </aside>
      </div>
    </Frame>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
