export type Entry = { id: string; ref: string; amount: number };
export type Payment = Entry & { fee: number };
export type Batch = { ledger: Entry[]; provider: Payment[] };
export type Status =
  "Matched" | "Fee" | "Variance" | "Missing" | "Orphan" | "Collision";
export type Result = {
  key: string;
  sales: Entry[];
  receipts: Payment[];
  gross: number;
  net: number;
  fee: number;
  delta: number;
  status: Status;
};

export function normalize(reference: string) {
  return reference.toUpperCase().replace(/[ -]/g, "");
}
function validate(entries: unknown, fees: boolean) {
  if (!Array.isArray(entries) || entries.length > 10000)
    throw Error("Each input must be an array of at most 10,000 records.");
  const seen = new Set();
  const valid = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 1e10;
  for (const [i, row] of entries.entries()) {
    if (
      !row ||
      typeof row.id !== "string" ||
      !/^[A-Za-z0-9_-]{1,40}$/.test(row.id) ||
      seen.has(row.id) ||
      typeof row.ref !== "string" ||
      !/^[A-Za-z0-9 -]{1,48}$/.test(row.ref) ||
      !normalize(row.ref) ||
      !valid(row.amount) ||
      (fees && !valid(row.fee)) ||
      (!fees && "fee" in row)
    )
      throw Error(
        "Check " +
          (fees ? "provider" : "ledger") +
          " row " +
          (i + 1) +
          " for invalid identifiers, duplicate IDs or non-integer amounts.",
      );
    seen.add(row.id);
  }
}
export function parseBatch(json: string): Batch {
  const raw = JSON.parse(json);
  validate(raw?.ledger, false);
  validate(raw.provider, true);
  if (!raw.ledger.length && !raw.provider.length)
    throw Error("Both inputs are empty.");
  // Project onto the declared fields. Additional source columns never enter the audit export.
  const ledger = raw.ledger.map(({ id, ref, amount }: Entry) => ({
    id,
    ref,
    amount,
  }));
  const provider = raw.provider.map(({ id, ref, amount, fee }: Payment) => ({
    id,
    ref,
    amount,
    fee,
  }));
  const byId = (a: Entry, b: Entry) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return { ledger: ledger.sort(byId), provider: provider.sort(byId) };
}
function index<T extends Entry>(rows: T[]) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = normalize(row.ref);
    const bucket = groups.get(key) ?? [];
    bucket.push(row);
    groups.set(key, bucket);
  }
  return groups;
}
export function reconcile({ ledger, provider }: Batch): Result[] {
  const left = index(ledger),
    right = index(provider);
  const keys = new Set([...left.keys(), ...right.keys()]);
  return Array.from(keys)
    .sort()
    .map((key) => {
      const sales = left.get(key) ?? [],
        receipts = right.get(key) ?? [];
      const gross = sales.reduce((s, v) => s + v.amount, 0),
        net = receipts.reduce((s, v) => s + v.amount, 0),
        fee = receipts.reduce((s, v) => s + v.fee, 0);
      const delta = net + fee - gross;
      // Ambiguous references must stay unresolved even if their totals cancel out.
      const status: Status =
        sales.length > 1 || receipts.length > 1
          ? "Collision"
          : !sales.length
            ? "Orphan"
            : !receipts.length
              ? "Missing"
              : delta
                ? "Variance"
                : fee
                  ? "Fee"
                  : "Matched";
      return { key, sales, receipts, gross, net, fee, delta, status };
    });
}
export const isException = (r: Result) =>
  r.status !== "Matched" && r.status !== "Fee";
export const explanations: Record<Status, string> = {
  Matched: "One sale and one receipt agree exactly.",
  Fee: "The provider’s explicit fee explains the difference.",
  Variance:
    "The payout plus fee differs from the recorded sale. Verify the source amounts.",
  Missing:
    "No provider receipt shares this reference. Check the next payout file.",
  Orphan: "No ledger entry shares this reference. Check for an unposted sale.",
  Collision:
    "Several rows share a reference. Review each source ID before assigning a receipt.",
};

/** Keep the signed imbalance separate from the total magnitude of discrepancies. */
export function auditTotals(rows: Result[]) {
  const totals = { gross: 0, net: 0, fee: 0, delta: 0, absolute: 0 };
  for (const r of rows) {
    totals.gross += r.gross;
    totals.net += r.net;
    totals.fee += r.fee;
    totals.delta += r.delta;
    totals.absolute += Math.abs(r.delta);
  }
  return totals;
}
