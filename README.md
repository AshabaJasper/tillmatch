# TillMatch

**Compares a shop's till receipts with its mobile money payouts and explains every difference.**

[![Verify](https://github.com/AshabaJasper/tillmatch/actions/workflows/check.yml/badge.svg)](https://github.com/AshabaJasper/tillmatch/actions/workflows/check.yml) &nbsp; **[Open the live demo](https://ashabajasper.github.io/AshabaJasper/tillmatch/)** · [Second copy on Vercel](https://tillmatch-ashaba.vercel.app) · [Walkthrough](docs/how-it-works.md) · [Design notes](docs/design.md)

[![The money trail of one generated sale: UGX 50,000 recorded, a 500 fee, 49,500 should arrive, 48,000 did arrive, 1,500 missing](docs/demo.png)](https://ashabajasper.github.io/AshabaJasper/tillmatch/)

## The question

A shop records a sale of UGX 50,000. The customer pays by mobile money, and the provider takes a UGX 500 fee. UGX 49,500 should arrive. Only UGX 48,000 does. **Why is the payout UGX 1,500 short, and which other sales have a problem?**

Comparing two records of the same money, line by line, is called *reconciliation*.

## The answer

For the generated sample week, `npm run report` prints this. A test fails if the README and the code disagree.

| Result | References | Difference (UGX) |
| --- | ---: | ---: |
| Wrong amount | 2 | -1,000 |
| Sale not paid | 2 | -68,500 |
| Payout with no sale | 1 | +8,500 |
| Duplicate reference | 1 | +28,500 |
| Fee only | 11 | 0 |
| Matched | 47 | 0 |
| **All** | **64** | **-32,500** |

6 of 64 references need a person to look. Sales are UGX 2,032,500, payouts UGX 1,994,000 and fees UGX 6,000. UGX 70,000 is short and UGX 37,500 is over.

*Difference* is payout plus fee, minus the sale. A minus sign means money is missing. The short and over figures are kept apart because they partly cancel: the total of -32,500 alone would hide how much is wrong. The two "Wrong amount" rows are an example, -1,500 and +500.

## How it works

```mermaid
flowchart TD
  A[Till receipts CSV] --> C{Is every row valid?}
  B[Payout statement CSV] --> C
  C -- no --> X[Refuse both files and list every bad row]
  C -- yes --> D[Group rows by reference]
  D --> Q1{More than one sale or payout?}
  Q1 -- yes --> R1[Duplicate reference]
  Q1 -- no --> W[Outside the day limit? Treat the sale and payout as unrelated]
  W --> Q2{No sale?}
  Q2 -- yes --> R2[Payout with no sale]
  Q2 -- no --> Q3{No payout?}
  Q3 -- yes --> R3[Sale not paid]
  Q3 -- no --> Q4{Payout + fee differs from sale?}
  Q4 -- yes --> R4[Wrong amount]
  Q4 -- no --> Q5{Fee taken?}
  Q5 -- yes --> R5[Fee only]
  Q5 -- no --> R6[Matched]
```

The first "yes" decides, so every group gets exactly one result. There is no machine learning here. It is a fixed set of rules with tests. The [walkthrough](docs/how-it-works.md) explains each step with links to the code.

## Run it yourself

You need Node.js 24.2 or newer.

```sh
git clone https://github.com/AshabaJasper/tillmatch.git
cd tillmatch
npm ci
npm test
npm run dev
```

### Your own files

Save two CSV files with the column names on the first line. Column order does not matter and extra columns are ignored.

| File | Columns |
| --- | --- |
| Till receipts | `id`, `date`, `reference`, `amount` |
| Payout statement | `id`, `date`, `reference`, `amount` (after the fee), `fee` |

Dates are `YYYY-MM-DD`. Amounts are whole shillings, such as `45000` or `"45,000"`. Each file can be up to 5 MB and 10,000 rows. The browser reads the files on your own computer and uploads nothing. Try the [sample receipts](src/samples/till-receipts.csv) and [sample statement](src/samples/payout-statement.csv), which contain every kind of result.

### The import archive

The command line can also store results in SQLite, a database kept in one file. Run this twice:

```sh
node --experimental-strip-types cli/import.ts src/samples/till-receipts.csv src/samples/payout-statement.csv --days 3 --archive archive.sqlite
```

The first run prints `inserted: true`. The second prints `inserted: false` and changes nothing. The archive records what was imported and what the rules found. It does not record who reviewed it, so it is not an audit trail. It holds the imported rows, so keep the file private.

## What is real and what is simulated

| Part | Status |
| --- | --- |
| Shop, sales, payouts and fees | Simulated by the formula in [src/example.ts](src/example.ts). The problems are planted. |
| Sample CSV files | Written by hand for the demo |
| Matching, checks, archive and tests | Real code that runs on any file with the columns above |
| Results on real shop data | None. It has not been tried on a real statement. |

## Design decisions

- **Money is whole shillings.** Prices here have no cents, and computers store most decimals only approximately (`0.1 + 0.2` is not exactly `0.3`). Whole numbers make "is the difference zero?" an exact question. A file with decimals is refused, not rounded.
- **Importing twice changes nothing.** This is called *idempotent*. People do run the same import twice, and counting a sale twice would create false problems. The archive names each import by a SHA-256 digest, a fingerprint of its rows and day limit. If the fingerprint is already there, nothing is written.
- **All or nothing.** One bad row refuses both files. If only that row were skipped, its payout would look like a payout with no sale.
- **Duplicates are never matched automatically.** Two rows with one reference can add up correctly by chance.
- **The day limit is a setting.** A payout may arrive up to 3 days after the sale by default. Outside that, both rows are reported.
- **Rules are tested on random data.** 500 seeded random batches check that every row lands in one result, the totals add up and a second import changes nothing.

## Limits

- One sale must have one payout. Split payments, refunds and lump-sum payouts are reported as problems, not solved.
- A mistyped reference is not repaired. It appears as a sale not paid and a payout with no sale.
- Dates have no time of day. A payout dated before its sale is never paired with it.
- A difference is a question for a person. It does not prove loss or fraud.
- The tool never moves money or edits a till record.

## Licence

Code is under the [MIT licence](LICENSE). Built by [Ashaba Joshua Jasper](https://ashabajasper.github.io/AshabaJasper/).
