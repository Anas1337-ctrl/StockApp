# Inventory service layer (FIFO + virtual grouping)

Business logic for stock that used to live inline in the screens.

| File | Depends on | Purpose |
| --- | --- | --- |
| `inventoryAllocation.js` | nothing | Pure FIFO algorithm: `compareFifo`, `sortFifo`, `allocateFifo`. |
| `inventoryStock.js` | allocation | Allocation-aware stock arithmetic (legacy + FIFO usage). |
| `inventoryGrouping.js` | allocation, stock | Virtual parents (oil + supplier), FIFO-ordered children, totals. |
| `inventoryService.js` | Firebase | `runTransaction` operations: `recordFifoUsage`, `updateFifoUsage`, `deleteFifoUsage`. |

Run the tests with `npm test` (Node's built-in runner, no extra dependencies).

## Data model (all additive — nothing existing is renamed or migrated)

`purchases/{id}` (one document per physical batch, unchanged fields):
`date`, `batchNumber`, `oilName`, `supplier`, `fragranceCode`, `quantityPurchased` (kg), …

* **New, optional:** `quantityAllocated` (kg) — total consumed through FIFO usage.
  Written only by the transactions in `inventoryService.js`. Absent on historical
  purchases, which therefore read as `0`.
* **New, optional:** `allocationUpdatedAt`.

`usage/{id}` (unchanged fields): `date`, `batchNumber`, `oilName`, `supplier`, `totalOilUsed` (kg), …

* **New on FIFO records only:**
  * `allocations: [{ purchaseId, batchNumber, purchaseDate, quantity }]` — the audit trail.
  * `allocatedBatchNumbers: string[]`
  * `allocationMethod: "fifo"`
  * `batchNumber` is set to the **oldest real batch consumed** (never an invented value).

Historical usage records have no `allocations` and are still attributed by `batchNumber`.

## Remaining stock

```
remaining(purchase) = quantityPurchased
                    − Σ totalOilUsed of usage docs WITHOUT allocations whose batchNumber matches   (legacy)
                    − purchase.quantityAllocated                                                    (FIFO)
```

Use `getPurchaseStock()` / `buildInventoryGroups()`; never sum `totalOilUsed` by
`batchNumber` on your own or FIFO records would be double counted.

## Virtual parent

Key = `getGroupKey(purchase)` = normalised `oilName` + normalised `supplier`
(`oilId` / `supplierId` take precedence if a record ever has them). Batch number
is never part of the key. Parents are computed in memory and never stored.

## FIFO order

`date` ascending → `createdAt` ascending → document id ascending.

## Atomicity / concurrency

Every write goes through `runTransaction`: candidate purchases are read by
reference, fresh `remaining` is computed, FIFO is applied, counters and the
usage document are written in the same commit. Insufficient stock throws
`InsufficientStockError` and nothing is written. Two users consuming the same
batch conflict on the purchase document; Firestore retries the loser against
the fresh counter.
