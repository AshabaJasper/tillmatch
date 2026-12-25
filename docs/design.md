# Design notes

For a step-by-step explanation, read [how-it-works.md](how-it-works.md). This page records the data contract and the trade-offs.

## Input contract

| Field | Rule |
| --- | --- |
| `id` | 1 to 40 letters, digits, hyphens or underscores. Used once per file. |
| `date` | A real day, `YYYY-MM-DD`. Other formats are refused because 03/04 is ambiguous. |
| `reference` | 1 to 48 letters, digits, spaces or hyphens |
| `amount` | Whole shillings from 0 to 10,000,000,000. After the fee on the payout statement. |
| `fee` | Payout statement only. Same rule as the amount. Write 0 when there is none. |

A file can have 10,000 rows. The browser also limits each file to 5 MB and accepts only `.csv`. The command line accepts two CSV files, or one JSON file shaped like [example.json](../example.json). Extra columns are dropped and never stored. One bad row refuses the whole import.

## Trade-offs

- **Splitting a late pair into two results.** The other choice was a seventh class, "Paid late". Two results keep the meaning simple: at this limit, the sale is not paid and the payout is not explained. Each explanation names the number of days.
- **Duplicates ignore dates.** If a till reuses references, two sales months apart still count as duplicates. This is noisy but never hides a problem.
- **The day limit is part of the digest.** The same files with a different limit give different results, so they are stored as a separate batch.
- **The digest is not proof of origin.** It finds repeated imports. Anyone who can edit the database can replace it.
- **Cost.** Grouping takes time in proportion to the number of rows. Sorting for stable output takes O(n log n).

## Archive

`batches` holds one row per import. `results` holds one row per result and has a database rule that `difference = payout + fee - sale`. The `exceptions` view leaves out Matched and Fee only.

```sql
SELECT status, count(*) AS results, sum(difference) AS difference
FROM exceptions
WHERE digest = (SELECT digest FROM batches ORDER BY rowid DESC LIMIT 1)
GROUP BY status;
```

Archives made by version 1 used other column names. They are refused with a message and left unchanged.

## Interface

- Dark surface, one accent (cyan) for actions and money that arrived. Every status has a word and an icon as well as a colour.
- The money trail reads downwards as a sum. Cut bars are marked and labelled.
- Results that need a look are shown first. The Fee column explains why a payout can be lower than its sale and still be right.
- On a phone each row becomes a card with every amount. On a wide, tall screen the shorter column stays in view while the longer one scrolls.
- Marks for follow-up live in the open page only. They leave it through the downloaded results.
