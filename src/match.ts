/** One row from either file. Money is always a whole number of Uganda shillings. */
export type Sale = {
  id: string;
  date: string;
  reference: string;
  amount: number;
};
/** `amount` is what reached the shop. `fee` is what was taken off before it did. */
export type Payout = Sale & { fee: number };
export type Batch = { sales: Sale[]; payouts: Payout[] };

export const STATUSES = [
  "Wrong amount",
  "Sale not paid",
  "Payout with no sale",
  "Duplicate reference",
  "Fee only",
  "Matched",
] as const;
export type Status = (typeof STATUSES)[number];

export type Result = {
  /** The cleaned reference, so "TX-12" and "tx 12" share one key. */
  key: string;
  /** The reference as it was written in the file. This is what people see. */
  reference: string;
  sales: Sale[];
  payouts: Payout[];
  sale: number;
  payout: number;
  fee: number;
  /** payout + fee - sale. Negative means money is missing. */
  difference: number;
  status: Status;
  /** Set when a sale and a payout share a reference but the dates are too far apart. */
  daysApart?: number;
};

/** A payout may arrive on the day of the sale or up to this many days later. */
export const DEFAULT_DAYS = 3;
export const MAX_DAYS = 14;

const MAX_ROWS = 10_000;
const MAX_AMOUNT = 10_000_000_000;

/** Raised when a file is refused. Holds every problem found, not only the first. */
export class ImportError extends Error {
  problems: string[];
  constructor(problems: string[]) {
    super(problems.join("\n"));
    this.name = "ImportError";
    this.problems = problems;
  }
}

export function normalise(reference: string) {
  return reference.toUpperCase().replace(/[ -]/g, "");
}

export function isRealDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const time = Date.parse(value);
  // The round trip rejects dates such as 2026-02-30.
  return (
    !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
  );
}

/** Whole days from one date to another. Date-only strings are read as UTC, so there are no clock changes. */
export const daysBetween = (from: string, to: string) =>
  (Date.parse(to) - Date.parse(from)) / 86_400_000;

const isMoney = (n: unknown) =>
  Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) <= MAX_AMOUNT;

/** Return every problem in a list of rows. An empty list means the rows are safe to use. */
export function findProblems(
  rows: unknown,
  kind: "sales" | "payouts",
  place: (index: number) => string,
): string[] {
  const file = kind === "sales" ? "Till receipts" : "Payout statement";
  if (!Array.isArray(rows)) return [`${file}: expected a list of rows.`];
  if (rows.length > MAX_ROWS)
    return [
      `${file}: ${rows.length.toLocaleString("en-US")} rows is over the limit of 10,000.`,
    ];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const [i, row] of rows.entries()) {
    const report = (message: string) =>
      problems.push(`${file}, ${place(i)}: ${message}`);
    if (!row || typeof row !== "object") {
      report("this is not a row.");
      continue;
    }
    if (typeof row.id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(row.id))
      report(
        "the id must be 1 to 40 letters, digits, hyphens or underscores.",
      );
    else if (seen.has(row.id)) report(`the id ${row.id} is used twice.`);
    else seen.add(row.id);
    if (!isRealDate(row.date))
      report("the date must be a real day written as YYYY-MM-DD.");
    if (
      typeof row.reference !== "string" ||
      !/^[A-Za-z0-9 -]{1,48}$/.test(row.reference) ||
      !normalise(row.reference)
    )
      report(
        "the reference must be 1 to 48 letters, digits, spaces or hyphens.",
      );
    if (!isMoney(row.amount))
      report(
        "the amount must be whole shillings from 0 to 10,000,000,000, with no decimals.",
      );
    if (kind === "payouts" && !isMoney(row.fee))
      report("the fee must be whole shillings. Write 0 when there is no fee.");
    if (kind === "sales" && "fee" in row)
      report("a till receipt has no fee. Are the two files swapped?");
  }
  return problems;
}

/** Keep only the declared fields, in id order, so the same data always looks the same. */
export function cleanBatch(raw: Batch): Batch {
  const byId = (a: Sale, b: Sale) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return {
    sales: raw.sales
      .map(({ id, date, reference, amount }) => ({
        id,
        date,
        reference,
        amount,
      }))
      .sort(byId),
    payouts: raw.payouts
      .map(({ id, date, reference, amount, fee }) => ({
        id,
        date,
        reference,
        amount,
        fee,
      }))
      .sort(byId),
  };
}

/** Read a batch from JSON. The command line uses this; the browser reads CSV (see csv.ts). */
export function parseBatch(json: string): Batch {
  const raw = JSON.parse(json);
  const place = (i: number) => `row ${i + 1}`;
  const problems = [
    ...findProblems(raw?.sales, "sales", place),
    ...findProblems(raw?.payouts, "payouts", place),
  ];
  if (problems.length) throw new ImportError(problems);
  if (!raw.sales.length && !raw.payouts.length)
    throw new ImportError(["Both files are empty."]);
  return cleanBatch(raw);
}

function groupByReference<T extends Sale>(rows: T[]) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = normalise(row.reference);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

/** Work out the totals and the one class for a group. The order of the questions matters. */
function classify(
  key: string,
  sales: Sale[],
  payouts: Payout[],
  daysApart?: number,
): Result {
  const add = (values: number[]) => values.reduce((sum, v) => sum + v, 0);
  const sale = add(sales.map((s) => s.amount));
  const payout = add(payouts.map((p) => p.amount));
  const fee = add(payouts.map((p) => p.fee));
  const difference = payout + fee - sale;
  let status: Status;
  // Two rows with one reference stay unresolved even when the totals happen to balance.
  if (sales.length > 1 || payouts.length > 1) status = "Duplicate reference";
  else if (!sales.length) status = "Payout with no sale";
  else if (!payouts.length) status = "Sale not paid";
  else if (difference !== 0) status = "Wrong amount";
  else if (fee > 0) status = "Fee only";
  else status = "Matched";
  return {
    key,
    reference: (sales[0] ?? payouts[0]).reference,
    sales,
    payouts,
    sale,
    payout,
    fee,
    difference,
    status,
    ...(daysApart === undefined ? {} : { daysApart }),
  };
}

/** Pair sales with payouts by reference. A pair must also fall inside the day limit. */
export function reconcile(batch: Batch, days = DEFAULT_DAYS): Result[] {
  const sales = groupByReference(batch.sales);
  const payouts = groupByReference(batch.payouts);
  const keys = [...new Set([...sales.keys(), ...payouts.keys()])].sort();
  return keys.flatMap((key) => {
    const left = sales.get(key) ?? [];
    const right = payouts.get(key) ?? [];
    if (left.length === 1 && right.length === 1) {
      const gap = daysBetween(left[0].date, right[0].date);
      // Too early or too late: treat the two rows as unrelated and report both.
      if (gap < 0 || gap > days)
        return [classify(key, left, [], gap), classify(key, [], right, gap)];
    }
    return [classify(key, left, right)];
  });
}

/** One reference can give two results (see reconcile), so the class is part of the identity. */
export const resultId = (r: Result) => `${r.key}/${r.status}`;

export const needsReview = (r: Result) =>
  r.status !== "Matched" && r.status !== "Fee only";

export const formatNumber = (n: number) => n.toLocaleString("en-US");
export const ugx = (n: number) => "UGX " + formatNumber(Math.abs(n));
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** One plain sentence or two, built from the row's own numbers. */
export function explain(r: Result): string {
  const apart = r.daysApart ?? 0;
  const timing = `dated ${count(Math.abs(apart), "day")} ${apart < 0 ? "before" : "after"} the sale, outside the day limit`;
  switch (r.status) {
    case "Matched":
      return `The sale was ${ugx(r.sale)} and the payout is ${ugx(r.payout)}, so nothing is missing.`;
    case "Fee only":
      return `The sale was ${ugx(r.sale)}. The payout of ${ugx(r.payout)} plus the ${ugx(r.fee)} fee adds up to exactly that, so nothing is missing.`;
    case "Wrong amount":
      return (
        `The sale was ${ugx(r.sale)} but the payout plus fee comes to ${ugx(r.payout + r.fee)}, ` +
        (r.difference < 0
          ? `so ${ugx(r.difference)} is missing.`
          : `so ${ugx(r.difference)} too much was paid.`)
      );
    case "Sale not paid":
      return r.daysApart === undefined
        ? `The sale was ${ugx(r.sale)} but no payout carries this reference, so the full ${ugx(r.sale)} is missing.`
        : `The sale was ${ugx(r.sale)}. A payout with this reference exists, but it is ${timing}, so the sale counts as not paid.`;
    case "Payout with no sale":
      return r.daysApart === undefined
        ? `A payout of ${ugx(r.payout)} arrived but no sale carries this reference, so the till cannot explain it.`
        : `A payout of ${ugx(r.payout)} arrived, but it is ${timing}, so it is not paired with that sale.`;
    case "Duplicate reference":
      return (
        `${count(r.sales.length, "sale")} and ${count(r.payouts.length, "payout")} share this reference, so a person must decide which belong together. ` +
        (r.difference === 0
          ? "The totals balance, but that could be chance."
          : `Payouts plus fees come to ${ugx(r.payout + r.fee)} against sales of ${ugx(r.sale)}, which is ${ugx(r.difference)} too ${r.difference < 0 ? "little" : "much"}.`)
      );
  }
}

/** `difference` lets gaps cancel out. `short` and `over` keep the two directions apart. */
export function addUp(rows: Result[]) {
  const totals = {
    sales: 0,
    payouts: 0,
    fees: 0,
    difference: 0,
    short: 0,
    over: 0,
  };
  for (const r of rows) {
    totals.sales += r.sale;
    totals.payouts += r.payout;
    totals.fees += r.fee;
    totals.difference += r.difference;
    if (r.difference < 0) totals.short -= r.difference;
    else totals.over += r.difference;
  }
  return totals;
}
