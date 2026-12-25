import { writeFileSync } from "node:fs";
import { addUp, formatNumber, needsReview, reconcile, STATUSES } from "../src/match.ts";
import { sample } from "../src/example.ts";

/** The results table printed in the README. A test checks that the two agree. */
export function report() {
  const rows = reconcile(sample());
  const totals = addUp(rows);
  const difference = (n: number) => (n > 0 ? "+" : "") + formatNumber(n);
  return [
    "| Result | References | Difference (UGX) |",
    "| --- | ---: | ---: |",
    ...STATUSES.map((status) => {
      const group = rows.filter((r) => r.status === status);
      return `| ${status} | ${group.length} | ${difference(addUp(group).difference)} |`;
    }),
    `| **All** | **${rows.length}** | **${difference(totals.difference)}** |`,
    "",
    `${rows.filter(needsReview).length} of ${rows.length} references need a person to look. ` +
      `Sales are UGX ${formatNumber(totals.sales)}, payouts UGX ${formatNumber(totals.payouts)} and fees UGX ${formatNumber(totals.fees)}. ` +
      `UGX ${formatNumber(totals.short)} is short and UGX ${formatNumber(totals.over)} is over.`,
  ].join("\n");
}

if (import.meta.main) {
  if (process.argv.includes("--write-example"))
    writeFileSync("example.json", JSON.stringify(sample(), null, 2) + "\n");
  console.log(report());
}
