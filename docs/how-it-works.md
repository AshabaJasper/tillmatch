# How TillMatch works

A walkthrough for someone new to the code. Read it with the files open. It takes one sale from two files to one sentence of explanation.

## 1. The problem

A shop keeps two records of the same money:

- **Till receipts**: what each customer paid.
- **The payout statement**: what the mobile money provider sent to the shop, and the fee it took.

If all is well, `payout + fee = sale` for every sale. *Reconciliation* means checking that, line by line, and explaining each line where it is not true.

| Step | Sale TX-882343 |
| --- | ---: |
| The till recorded | 50,000 |
| Fee taken | -500 |
| Should arrive | 49,500 |
| Did arrive | 48,000 |
| **Missing** | **1,500** |

## 2. The data

[`src/match.ts` lines 2-10](../src/match.ts#L2-L10) define the two kinds of row. A `Sale` has an id, a date, a reference and an amount. A `Payout` is the same plus a fee.

The sample comes from [`src/example.ts` line 10](../src/example.ts#L10). It makes 63 sales with a formula, then derives payouts and plants six problems. It uses no random numbers, so it is identical every time.

**Why whole numbers?** Computers store most decimals approximately. In JavaScript, `0.1 + 0.2 === 0.3` is false. Whole numbers up to about 9 quadrillion are exact. The limits of 10,000 rows and UGX 10 billion a row keep every sum far below that.

## 3. Read and check the files

[`splitCsv`](../src/csv.ts#L27) turns text into cells. A comma inside quotation marks is part of the cell, so `"45,000"` is one amount. It remembers the line number of each row for error messages.

[`findProblems`](../src/match.ts#L78) then checks every row and returns every problem, not only the first. [`isRealDate`](../src/match.ts#L60) shows one useful trick: it converts the date and back, and compares. 30 February does not survive that round trip.

[`readCsvFiles`](../src/csv.ts#L143) accepts both files or neither. **Question for a class:** what would happen if we skipped only the bad rows? (A skipped sale leaves its payout alone, and the tool would report a problem that does not exist.)

## 4. Group by reference

[`normalise`](../src/match.ts#L56) removes spaces and hyphens and uses capital letters, so `TX-12` and `tx 12` become the same key. The original spelling is kept for display.

[`reconcile`](../src/match.ts#L210) puts the sales in one map and the payouts in another, then visits **every key from either map**. In database terms this is a *full outer join*. An inner join would keep only references found in both files, and would silently lose the unpaid sales we are looking for.

## 5. Check the dates

Still in `reconcile`, at [line 220](../src/match.ts#L217-L222): when there is one sale and one payout, the payout must be dated from 0 to N days after the sale. If it is not, the two rows are treated as unrelated. The one group becomes two results, a sale not paid and a payout with no sale.

N is the *day limit*. The sample files contain a payout that is 5 days late. At a limit of 3 it makes two problems. At 5 it makes one settled sale.

## 6. Ask the questions in order

[Lines 187-194](../src/match.ts#L187-L194) are the heart of the project:

| Order | Question | Result if yes |
| ---: | --- | --- |
| 1 | More than one sale or payout? | Duplicate reference |
| 2 | No sale? | Payout with no sale |
| 3 | No payout? | Sale not paid |
| 4 | Difference not zero? | Wrong amount |
| 5 | A fee? | Fee only |
| - | None of these | Matched |

An `if ... else if ... else` chain always takes exactly one branch. That is why each group has one result and none is left out.

**Why are duplicates first?** Imagine two sales of 500 and one payout of 1,000 with the same reference. The totals agree. That may be right, or a payout may be missing its reference. The tool cannot know, so it asks a person.

## 7. Explain and add up

[`explain`](../src/match.ts#L238) builds each sentence from the row's own numbers. [`addUp`](../src/match.ts#L272) makes the totals. It keeps `short` and `over` apart, because one sale 500 short and another 500 over add up to a difference of zero while two sales are wrong.

## 8. Draw the money trail

[`moneyTrail`](../src/trail.ts#L15) works out the numbers and [`MoneyTrail`](../src/ui.tsx#L51) draws them. A gap of 1,500 on a sale of 50,000 is only 3% of a bar. When the gap is small, the bars are cut to start above zero. A cut bar exaggerates differences, so the picture marks the cut and says where it starts.

## 9. Import once, or twice, with the same outcome

[`archive`](../cli/archive.ts#L11) stores a batch in SQLite from the command line. The browser has no database.

1. Write the cleaned rows and the day limit as text, and take a SHA-256 digest of it. The same content always gives the same digest. The rows are sorted by id first, so their order in the file does not matter.
2. Start a *transaction* with `BEGIN IMMEDIATE`. Everything until `COMMIT` happens completely or not at all.
3. Insert the batch with `ON CONFLICT DO NOTHING`. The digest is the primary key, so a second import adds no row.
4. Only if the batch is new, insert its results.
5. If anything fails, `ROLLBACK` removes the partial work.

An operation that can be repeated without a further effect is *idempotent*. This is an import archive, not an audit trail. It does not record who reviewed a problem or what they decided.

## 10. How we know it works

[`tests/match.test.ts`](../tests/match.test.ts) and [`tests/csv.test.ts`](../tests/csv.test.ts) check chosen examples. [`tests/properties.test.ts`](../tests/properties.test.ts) checks rules that must hold for **any** input. It makes 500 random batches and tests, among others, that:

- every input row appears in exactly one result
- exactly one class fits each result, using [rules written separately](../tests/properties.test.ts#L64) from the real code
- the totals equal the sum of the differences
- a longer day limit never creates more problems
- a second import, with the rows shuffled, changes nothing

The random numbers start from a known *seed*. If seed 217 fails, it fails the same way tomorrow, so the bug can be found.

## Exercises

1. Change the day limit to 0 in the demo. Why do so many sales become problems?
2. Swap questions 1 and 4 in `classify`. Which tests fail, and why?
3. Design a rule for one payout that covers three sales. What new information would the files need?
