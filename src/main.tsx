import { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { ArrowUp, Download, Flag } from "lucide-react";
import {
  addUp,
  DEFAULT_DAYS,
  explain,
  formatNumber,
  MAX_DAYS,
  needsReview,
  reconcile,
  resultId,
  STATUSES,
  ugx,
  type Batch,
  type Result,
  type Status,
} from "./match.ts";
import { writeResults } from "./csv.ts";
import { HEADLINE, sample } from "./example.ts";
import { ImportFiles, sampleFiles, save } from "./import.tsx";
import { Masthead, MoneyTrail, Out, REPO, signed, Tag } from "./ui.tsx";

const generated = sample();
const generatedRows = reconcile(generated);
const headline = generatedRows.find((r) => r.key === HEADLINE)!;
const reviewCount = generatedRows.filter(needsReview).length;
const PAGE = 100;

type Filter = "review" | "all" | Status;
const passes = (filter: Filter) => (r: Result) =>
  filter === "all" ||
  (filter === "review" ? needsReview(r) : r.status === filter);

const nextStep: Record<Status, string> = {
  "Wrong amount":
    "Compare both amounts with the original receipt and statement.",
  "Sale not paid":
    "Look in the next statement, then ask the payment provider about this reference.",
  "Payout with no sale":
    "Look for a sale that was never entered in the till, or a mistyped reference.",
  "Duplicate reference":
    "Open the rows below and decide which payout belongs to which sale.",
  "Fee only": "Nothing to do. The fee explains the whole gap.",
  Matched: "Nothing to do.",
};

const questions: [string, Status][] = [
  ["Do two sales or two payouts share this reference?", "Duplicate reference"],
  ["Is there a payout but no sale within the day limit?", "Payout with no sale"],
  ["Is there a sale but no payout within the day limit?", "Sale not paid"],
  ["Is payout plus fee different from the sale?", "Wrong amount"],
  ["Was a fee taken?", "Fee only"],
];

const terms: [string, string][] = [
  [
    "Reconciliation",
    "Comparing two records of the same money, line by line, to find where they disagree.",
  ],
  [
    "Reference",
    "The code printed on the receipt and repeated on the statement. Capital letters, spaces and hyphens are ignored, so TX-12 and tx 12 are the same.",
  ],
  ["Payout", "The money that reached the shop's mobile money account."],
  ["Fee", "What was taken off before the payout. It is written on the statement."],
  [
    "Difference",
    "Payout plus fee, minus the sale. A minus sign means money is missing. A plus sign means too much arrived.",
  ],
  [
    "Day limit",
    "How many days after the sale a payout may arrive and still count as paying for it.",
  ],
];

function goTo(id: string) {
  // Wait for React to draw the new state before moving to it.
  requestAnimationFrame(() => {
    const target = document.getElementById(id);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start" });
  });
}
const oneColumn = () => window.matchMedia("(max-width: 999px)").matches;

function App() {
  const [source, setSource] = useState({
    batch: generated,
    name: "Generated sample data",
  });
  const [days, setDays] = useState(DEFAULT_DAYS);
  const [filter, setFilter] = useState<Filter>("review");
  const [selected, setSelected] = useState(resultId(headline));
  const [followUp, setFollowUp] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);

  const rows = useMemo(
    () => reconcile(source.batch, days),
    [source.batch, days],
  );
  const totals = useMemo(() => addUp(rows), [rows]);
  const visible = rows.filter(passes(filter));
  const count = (f: Filter) => rows.filter(passes(f)).length;
  // Moving the day limit can join two results into one. Follow the reference when it does.
  const current =
    rows.find((r) => resultId(r) === selected) ??
    rows.find((r) => r.key === selected.split("/")[0]) ??
    rows[0];
  const currentId = resultId(current);

  function show(next: Filter, from = rows) {
    setFilter(next);
    setLimit(PAGE);
    const first = from.find(passes(next));
    if (first) setSelected(resultId(first));
  }
  function load(batch: Batch, name: string) {
    setSource({ batch, name });
    setDays(DEFAULT_DAYS);
    setFollowUp(new Set());
    show("review", reconcile(batch, DEFAULT_DAYS));
  }
  function openExample(pick: (r: Result) => boolean) {
    load(generated, "Generated sample data");
    setSelected(resultId(generatedRows.find(pick)!));
    goTo(oneColumn() ? "detail" : "tool");
  }
  function openSampleFiles() {
    const batch = sampleFiles();
    load(batch, "Sample files (made up)");
    setSelected(
      resultId(reconcile(batch).find((r) => r.daysApart !== undefined)!),
    );
    goTo("tool");
  }
  function toggleFollowUp() {
    const next = new Set(followUp);
    if (!next.delete(currentId)) next.add(currentId);
    setFollowUp(next);
  }

  const filters: [Filter, string][] = [
    ["review", "Needs a look"],
    ["all", "All"],
    ...STATUSES.map((s): [Filter, string] => [s, s]),
  ];

  return (
    <>
      <Masthead />
      <main className="wrap" id="top">
        <section className="hero">
          <div>
            <h1>Why is the payout {ugx(headline.difference)} short?</h1>
            <p className="lead">
              The till recorded {ugx(headline.sale)} for sale{" "}
              {headline.reference}. After the {ugx(headline.fee)} fee,{" "}
              {ugx(headline.sale - headline.fee)} should have arrived. Only{" "}
              {ugx(headline.payout)} did, and nothing on the statement explains
              the last {formatNumber(-headline.difference)}.
            </p>
            <p>
              TillMatch makes this check for every sale. In this sample week it
              clears {generatedRows.length - reviewCount} of{" "}
              {generatedRows.length} references and leaves {reviewCount} for a
              person to look at. The sample data is generated by code. It is not
              from a real shop.
            </p>
          </div>
          <figure>
            <figcaption>The money trail of sale {headline.reference}</figcaption>
            <MoneyTrail row={headline} large />
          </figure>
        </section>

        <section aria-labelledby="facts">
          <h2 id="facts">What you are looking at</h2>
          <div className="facts">
            <div>
              <h3>The data is made up</h3>
              <p>
                {generated.sales.length} till receipts and{" "}
                {generated.payouts.length} mobile money payouts, produced by a
                formula with {reviewCount} problems planted in them. You can also load
                your own files.
              </p>
            </div>
            <div>
              <h3>The logic is fixed rules</h3>
              <p>
                It pairs each sale with its payout by reference and date, then
                asks five questions in a set order. There is no machine learning
                and no guessing.
              </p>
            </div>
            <div>
              <h3>The measure is the difference</h3>
              <p>
                Payout plus fee, minus the sale, in whole shillings. Zero means
                the sale is settled. Anything else is shown with its reason.
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="try">
          <h2 id="try">Try it</h2>
          <ol className="tries">
            <li>
              <button onClick={() => openExample((r) => r.key === HEADLINE)}>
                Open the sale that is {ugx(headline.difference)} short
              </button>
              <p>
                Notice that the fee explains only {formatNumber(headline.fee)} of
                the gap. The rest is missing.
              </p>
            </li>
            <li>
              <button
                onClick={() =>
                  openExample((r) => r.status === "Payout with no sale")
                }
              >
                Show a payout with no sale behind it
              </button>
              <p>
                Notice that money can also be wrong in the other direction. The
                shop was paid and the till does not know why.
              </p>
            </li>
            <li>
              <button onClick={openSampleFiles}>
                Load the sample files and change the day limit
              </button>
              <p>
                Notice one late payout. Drag the day limit from {DEFAULT_DAYS} to
                5 and two problems become one settled sale.
              </p>
            </li>
          </ol>
        </section>

        <section id="tool" tabIndex={-1} aria-labelledby="tool-title">
          <h2 id="tool-title">Check the sales against the payouts</h2>
          <div className="controls">
            <div>
              <h3>{source.name}</h3>
              <p aria-live="polite">
                {count("review")} of {rows.length} results need a look.{" "}
                {ugx(totals.short)} is short and {ugx(totals.over)} is over.
              </p>
            </div>
            <label className="days">
              <span>
                Day limit: a payout may arrive up to{" "}
                <output>
                  {days} {days === 1 ? "day" : "days"}
                </output>{" "}
                after the sale
              </span>
              <input
                type="range"
                min={0}
                max={MAX_DAYS}
                value={days}
                aria-valuetext={`${days} days`}
                onChange={(e) => setDays(Number(e.target.value))}
              />
            </label>
            <div className="actions">
              {source.batch !== generated && (
                <button
                  onClick={() => load(generated, "Generated sample data")}
                >
                  Back to generated data
                </button>
              )}
              <button
                onClick={() =>
                  save("tillmatch-results.csv", writeResults(rows, followUp))
                }
              >
                <Download size={18} aria-hidden />
                Download results
              </button>
            </div>
          </div>

          <div className="filters" role="group" aria-label="Show">
            {filters.map(([f, label]) => (
              <button
                key={f}
                aria-pressed={filter === f}
                onClick={() => show(f)}
              >
                {label} <span>{count(f)}</span>
              </button>
            ))}
          </div>

          <div className="desk">
            <div id="list" tabIndex={-1}>
              {visible.length === 0 ? (
                <div className="empty">
                  <h3>
                    {filter === "review"
                      ? "Nothing needs a look"
                      : `No results are "${filter}"`}
                  </h3>
                  <p>
                    {filter === "review"
                      ? "Every sale has a payout that agrees with it, within the day limit."
                      : "This data has none of these at the current day limit."}
                  </p>
                  <button onClick={() => show("all")}>
                    Show all results ({rows.length})
                  </button>
                </div>
              ) : (
                <table role="table">
                  <caption>
                    Amounts in UGX. Choose a row to see its money trail.
                  </caption>
                  <thead role="rowgroup">
                    <tr role="row">
                      {[
                        "Reference",
                        "Sale",
                        "Fee",
                        "Payout",
                        "Difference",
                        "Result",
                      ].map((h) => (
                        <th key={h} role="columnheader" scope="col">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {visible.slice(0, limit).map((r) => {
                      const id = resultId(r);
                      return (
                        <tr
                          key={id}
                          role="row"
                          data-active={id === currentId}
                          onClick={() => {
                            setSelected(id);
                            if (oneColumn()) goTo("detail");
                          }}
                        >
                          <td role="cell" className="ref">
                            <button aria-pressed={id === currentId}>
                              {r.reference}
                              {followUp.has(id) && (
                                <Flag size={14} aria-label="marked" />
                              )}
                            </button>
                          </td>
                          <td role="cell" data-label="Sale">
                            {r.sales.length ? formatNumber(r.sale) : "none"}
                          </td>
                          <td role="cell" data-label="Fee">
                            {r.payouts.length ? formatNumber(r.fee) : "none"}
                          </td>
                          <td role="cell" data-label="Payout">
                            {r.payouts.length ? formatNumber(r.payout) : "none"}
                          </td>
                          <td role="cell" data-label="Difference">
                            <strong>{signed(r.difference)}</strong>
                          </td>
                          <td role="cell" className="result">
                            <Tag status={r.status} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              {visible.length > limit && (
                <button className="more" onClick={() => setLimit(limit + PAGE)}>
                  Show {Math.min(PAGE, visible.length - limit)} more of{" "}
                  {visible.length}
                </button>
              )}
            </div>

            <aside id="detail" tabIndex={-1} aria-labelledby="detail-title">
              <div className="detail-head">
                <h3 id="detail-title">{current.reference}</h3>
                <Tag status={current.status} />
              </div>
              <p>{explain(current)}</p>
              <MoneyTrail row={current} />
              <p>
                <strong>Next step.</strong> {nextStep[current.status]}
              </p>
              <details key={currentId}>
                <summary>
                  Rows from the files (
                  {current.sales.length + current.payouts.length})
                </summary>
                <ul>
                  {current.sales.map((s) => (
                    <li key={s.id}>
                      Sale {s.id}, {s.date}, written as {s.reference}:{" "}
                      {ugx(s.amount)}
                    </li>
                  ))}
                  {current.payouts.map((p) => (
                    <li key={p.id}>
                      Payout {p.id}, {p.date}, written as {p.reference}:{" "}
                      {ugx(p.amount)}, fee {ugx(p.fee)}
                    </li>
                  ))}
                </ul>
              </details>
              <div className="actions">
                <button
                  aria-pressed={followUp.has(currentId)}
                  onClick={toggleFollowUp}
                >
                  <Flag size={18} aria-hidden />
                  {followUp.has(currentId)
                    ? "Marked for follow-up"
                    : "Mark for follow-up"}
                </button>
                <button className="back" onClick={() => goTo("list")}>
                  <ArrowUp size={18} aria-hidden />
                  Back to the list
                </button>
              </div>
              <p className="note">
                Marks are kept only while this page is open. They are included
                when you download the results.
              </p>
            </aside>
          </div>

          <details className="terms">
            <summary>Terms used here</summary>
            <dl>
              {terms.map(([term, meaning]) => (
                <div key={term}>
                  <dt>{term}</dt>
                  <dd>{meaning}</dd>
                </div>
              ))}
            </dl>
          </details>

          <ImportFiles
            onLoad={(batch) => {
              load(batch, "Your files");
              goTo("tool");
            }}
            onSample={openSampleFiles}
          />
        </section>

        <section className="how" aria-labelledby="how">
          <div>
            <h2 id="how">How it works</h2>
            <p>
              First, every row in both files is checked. Then the rows are
              grouped by reference, keeping references that appear in only one
              file. That is why a missing payout is found and not silently
              dropped.
            </p>
            <p>
              Each group then meets the questions shown here, from the top. The
              first "yes" decides the result, so every group gets exactly one.
              Duplicates come first because two rows with one reference can add
              up correctly by chance.
            </p>
            <p>
              Money is counted in whole shillings, never in decimals, so no
              rounding can create or hide a difference.
            </p>
            <Out href={REPO + "/blob/main/docs/how-it-works.md"}>
              Read the full walkthrough
            </Out>
          </div>
          <ol className="ladder">
            {questions.map(([question, status]) => (
              <li key={status}>
                <span>{question}</span>
                <span className="yes">Yes</span>
                <Tag status={status} />
              </li>
            ))}
            <li>
              <span>None of these</span>
              <span className="yes" />
              <Tag status="Matched" />
            </li>
          </ol>
        </section>

        <section aria-labelledby="limits">
          <h2 id="limits">Limits</h2>
          <ul className="limits">
            <li>
              It has only been run on generated data. No real shop or provider
              file has been tested.
            </li>
            <li>
              One sale must have one payout. Split payments, refunds and several
              sales paid in one lump sum are reported as problems, not solved.
            </li>
            <li>
              A mistyped reference is not repaired. It shows as a sale not paid
              and a payout with no sale.
            </li>
            <li>
              A difference is a question, not proof of loss or fraud. A person
              has to check it.
            </li>
            <li>
              It never moves money, and marks for follow-up are not a record of
              who reviewed what.
            </li>
          </ul>
        </section>
      </main>
      <footer>
        <div className="wrap">
          <p>
            Code under the MIT licence. All sample data is generated and belongs
            to no real shop, customer or provider.
          </p>
          <Out href={REPO}>Code on GitHub</Out>
        </div>
      </footer>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
