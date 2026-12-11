import type { Batch } from "./match";
export function sample(): Batch {
  const ledger = Array.from({ length: 63 }, (_, i) => ({
    id: "S-" + (1001 + i),
    ref: "TX-" + (882341 + i),
    amount: (((i * 37 + 17) % 113) + 9) * 500,
  }));
  const provider = ledger.flatMap(({ ref, amount }, i) => {
    if ([6, 36].includes(i)) return [];
    const fee = i % 6 === 1 ? 500 : 0;
    const receipt = {
      id: "P-" + (2001 + i),
      ref: ref.toLowerCase().replace("-", " "),
      amount: amount - fee - (i === 2 ? 1500 : i === 28 ? -500 : 0),
      fee,
    };
    return i === 10 ? [receipt, { ...receipt, id: "P-9099" }] : [receipt];
  });
  provider.push({ id: "P-9999", ref: "TX-882404", amount: 8500, fee: 0 });
  return { ledger, provider };
}
