# Matching and audit design

```mermaid
flowchart LR
 A[Shop ledger] --> C[Validate and normalize]
 B[Provider statement] --> C
 C --> D[Group by reference]
 D --> E[Outer join]
 E --> F[Exception desk]
 E --> G[SQLite transaction]
 F --> H[JSON with review flags]
```

## Input

Use one currency and one settlement period per batch. The browser accepts a JSON file up to 5 MB. Both arrays are required, with at most 10,000 entries each. IDs must be unique within a source.

```json
{
  "ledger": [{"id":"S1","ref":"TX-12","amount":50000}],
  "provider": [{"id":"P1","ref":"tx 12","amount":48500,"fee":500}]
}
```

The shop records gross sales. The provider records net proceeds and an explicit fee, including zero. Each value must be an integer in UGX from zero through 10 billion. The parser limits amounts and row counts to keep group sums within JavaScript's safe integer range.

## Decision order

1. Uppercase references and remove spaces and hyphens. Preserve all source rows.
2. Build separate indexes and take the union of keys. Multiple rows on either side create a collision before any value comparison.
3. Classify one-sided groups as missing or orphaned.
4. Compute `net + fee − gross`. The example has a residual of −1,000 UGX. Any nonzero residual is a variance.
5. Split balanced pairs into exact matches and fee-adjusted pairs.

Group building takes linear time. Sorting IDs and keys for stable output takes O(n log n) time. A net sum near zero can hide offsetting variances, so investigate individual groups.

## Storage and recovery

A SHA-256 digest covers the selected source fields in stable ID order before reference normalization. Unknown fields are dropped. A changed amount or spelling creates a distinct batch. The digest is a deduplication key and provides no proof of origin.

SQLite serializes writers with `BEGIN IMMEDIATE`. The batch payload and all groups commit together. A unique batch digest prevents duplicate imports. A constraint checks the residual formula. Browser follow-up flags appear only in the exported report.

This reference matcher does not handle refunds, partial captures or payout windows crossing days. Split payments need an explicit allocation policy. Feeding them to the one-to-one matcher deliberately produces exceptions.
