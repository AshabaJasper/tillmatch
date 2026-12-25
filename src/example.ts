import type { Batch, Payout } from "./match.ts";

/** The sale that the top of the page tells the story of. */
export const HEADLINE = "TX882343";

const day = (n: number) =>
  new Date(Date.UTC(2026, 10, 2 + n)).toISOString().slice(0, 10);

/** One made-up week in a shop. No real customer, shop or provider is behind any row. */
export function sample(): Batch {
  const sales = Array.from({ length: 63 }, (_, i) => ({
    id: "S-" + (1001 + i),
    date: day(Math.floor(i / 9)),
    reference: "TX-" + (882341 + i),
    amount: (((i * 37 + 17) % 113) + 9) * 500,
  }));
  const payouts: Payout[] = sales.flatMap(({ reference, amount }, i) => {
    if (i === 6 || i === 36) return []; // two sales that were never paid
    const fee = i % 6 === 1 || i === 2 ? 500 : 0;
    const mistake = i === 2 ? -1500 : i === 28 ? 500 : 0;
    const payout = {
      id: "P-" + (2001 + i),
      date: day(Math.floor(i / 9) + (i % 3)),
      reference: reference.toLowerCase().replace("-", " "),
      amount: amount - fee + mistake,
      fee,
    };
    // One payout is listed twice under two ids.
    return i === 10 ? [payout, { ...payout, id: "P-9099" }] : [payout];
  });
  // One payout has no sale behind it.
  payouts.push({
    id: "P-9999",
    date: day(7),
    reference: "TX-882404",
    amount: 8500,
    fee: 0,
  });
  return { sales, payouts };
}
