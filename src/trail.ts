import type { Result } from "./match.ts";

export type Trail = {
  sale: number;
  fee: number;
  expected: number;
  actual: number;
  difference: number;
  /** The amount at the left edge of every bar. Above 0 means the bars are cut. */
  start: number;
  end: number;
};

/** The numbers behind the money trail: sale, minus fee, is expected; compare with actual. */
export function moneyTrail(r: Result): Trail {
  const expected = r.sale - r.fee;
  const end = Math.max(r.sale, r.payout + r.fee, 1);
  const lowest = Math.max(0, Math.min(expected, r.payout));
  // A small gap on a large sale would be invisible, so cut the bars. The page says when it does.
  const cut = end - (end - lowest) * 5;
  const start = end > lowest && cut > 0 ? Math.floor(cut / 1000) * 1000 : 0;
  return {
    sale: r.sale,
    fee: r.fee,
    expected,
    actual: r.payout,
    difference: r.difference,
    start,
    end,
  };
}

/** Position of an amount along the bar, from 0 to 100. */
export const along = (t: Trail, amount: number) =>
  Math.min(100, Math.max(0, ((amount - t.start) / (t.end - t.start)) * 100));
