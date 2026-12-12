# TillMatch

[![Verify](https://github.com/AshabaJasper/tillmatch/actions/workflows/check.yml/badge.svg)](https://github.com/AshabaJasper/tillmatch/actions/workflows/check.yml) &nbsp; **[Open live demo](https://ashabajasper.github.io/AshabaJasper/tillmatch/)** · [Vercel](https://tillmatch-ashaba.vercel.app) · [Design notes](docs/design.md) · [MIT license](LICENSE) · [Ashaba Joshua Jasper](https://ashabajasper.dev)

**A shop records UGX 50,000. The provider pays UGX 48,500. Where did the other 1,500 go?**

TillMatch lines up sales with mobile money statements. It keeps recorded fees separate from unexplained differences, flags reused references and preserves both sides of a discrepancy. A browser review desk and a SQLite importer share the same matching logic.

**Try it** &nbsp; Open **Exceptions**, inspect TX-882343 and expand its source rows. Flag it for verification and export the JSON. Switch to **Fees** and compare TX-882342, where a recorded fee fully explains the difference.

[![Settlement table with the selected UGX 1,500 variance and source record inspector](docs/demo.png)](https://ashabajasper.github.io/AshabaJasper/tillmatch/)

## What the sample contains

| Classification | References | Interpretation |
| --- | ---: | --- |
| Matched | 47 | One sale and one receipt with equal values |
| Fee | 11 | The recorded fee explains the entire gap |
| Variance | 2 | The residual differs from zero |
| Missing | 2 | Sale without a payout |
| Orphan | 1 | Payout without a sale |
| Collision | 1 | At least one side has duplicate references |

The 64 groups produce six exceptions. A repeated reference stays in review even when the totals balance. Every input row belongs to exactly one group.

### Why report two totals?

In the sample, UGX 1,994,500 in payouts plus UGX 5,500 in fees falls UGX 32,500 short of UGX 2,032,500 in sales. Open **Batch totals** to see why that number alone is incomplete. Adding the magnitude of each discrepancy gives UGX 107,500. Overpayments and underpayments partially cancel in the signed total. A duplicated receipt can inflate both measures, so review the underlying rows before drawing conclusions.

## Keep an audit trail

After installing dependencies, run the command twice. The second import returns `inserted: false`. Reordering a batch also leaves its digest unchanged.

```sh
node --experimental-strip-types cli/import.ts example.json audit.sqlite
```

Inspect the local database with a SQLite client.

```sql
SELECT status, count(*) AS groups, sum(delta) AS net_difference
FROM exceptions
WHERE digest = (SELECT digest FROM batches ORDER BY rowid DESC LIMIT 1)
GROUP BY status;
```

The [matcher](src/match.ts) uses integer shillings. The [archive](cli/archive.ts) writes a validated batch and its results in one transaction. A [failure-injection test](tests/match.test.ts) interrupts an insert and checks both tables for partial writes.

Browser imports are processed in memory. Export flags before closing or resetting the page. The CLI database stores the selected input fields on disk. Keep it private. The tool never moves money or edits a ledger.

## Run locally

Use Node.js 24 and npm. The demo runs in the browser without an API key.

```sh
git clone https://github.com/AshabaJasper/tillmatch.git
cd tillmatch
npm ci
npm test
npm run build
npm run dev
```

Open the local URL printed by Vite. For changes, include a small regression test and run the checks above. [Design notes](docs/design.md) explain the data contract and tradeoffs.

## Data and license

The bundled [example batch](example.json) is fictional. Amounts and identifiers come from the [sample generator](src/example.ts). No provider affiliation or production transaction data is implied.

Code is available under the [MIT license](LICENSE).
