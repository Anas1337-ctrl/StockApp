import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  buildInventoryGroups,
  eligibleBatchesForDate,
  getGroupKey,
  groupStockItems,
  normalizeKeyPart,
} from "../inventoryGrouping.js";

const purchase = (id, oilName, supplier, batchNumber, date, quantityPurchased, extra = {}) => ({
  id,
  oilName,
  supplier,
  batchNumber,
  date,
  quantityPurchased,
  fragranceCode: "",
  ...extra,
});

describe("group key", () => {
  test("batch number is NOT part of the key", () => {
    const a = purchase("1", "Oud Isfahan", "Supplier A", "321", "2026-01-10", 5);
    const b = purchase("2", "Oud Isfahan", "Supplier A", "551", "2026-08-10", 7);
    assert.equal(getGroupKey(a), getGroupKey(b));
    assert.ok(!getGroupKey(a).includes("321"));
  });

  test("key is case/whitespace insensitive on names (matches existing sibling-batch rule)", () => {
    const a = purchase("1", "Oud Isfahan", "Supplier A", "1", "2026-01-01", 1);
    const b = purchase("2", "  oud   ISFAHAN ", "supplier a", "2", "2026-01-01", 1);
    assert.equal(getGroupKey(a), getGroupKey(b));
    assert.equal(normalizeKeyPart("  Oud   Isfahan "), "oud isfahan");
  });

  test("9. duplicate oil names but different stable ids are NOT merged", () => {
    const a = purchase("1", "Oud Isfahan", "Supplier A", "1", "2026-01-01", 1, { oilId: "oil_001" });
    const b = purchase("2", "Oud Isfahan", "Supplier A", "2", "2026-01-01", 1, { oilId: "oil_002" });
    assert.notEqual(getGroupKey(a), getGroupKey(b));
    const groups = groupStockItems([
      { ...a, remaining: 1, totalUsed: 0 },
      { ...b, remaining: 1, totalUsed: 0 },
    ]);
    assert.equal(groups.length, 2);
  });
});

describe("groupStockItems", () => {
  const items = [
    { ...purchase("p2", "Oud Isfahan", "Supplier A", "551", "2026-08-10", 10), totalUsed: 3, remaining: 7 },
    { ...purchase("p3", "Oud Isfahan", "Supplier A", "782", "2026-09-10", 20), totalUsed: 0, remaining: 20 },
    { ...purchase("p1", "Oud Isfahan", "Supplier A", "321", "2026-01-10", 8), totalUsed: 3, remaining: 5 },
    { ...purchase("p4", "Oud Isfahan", "Supplier B", "900", "2026-02-01", 4), totalUsed: 0, remaining: 4 },
    { ...purchase("p5", "Oud Rose", "Supplier A", "901", "2026-02-01", 6), totalUsed: 1, remaining: 5 },
  ];

  test("8. multiple virtual parents stay separate (Isfahan/A, Isfahan/B, Rose/A)", () => {
    const groups = groupStockItems(items);
    assert.deepEqual(
      groups.map((g) => [g.oilName, g.supplier, g.batchCount]),
      [
        ["Oud Isfahan", "Supplier A", 3],
        ["Oud Isfahan", "Supplier B", 1],
        ["Oud Rose", "Supplier A", 1],
      ],
    );
  });

  test("parent totals are calculated, children are FIFO ordered, batch numbers untouched", () => {
    const g = groupStockItems(items)[0];
    assert.equal(g.totalPurchased, 38);
    assert.equal(g.totalUsed, 6);
    assert.equal(g.totalRemaining, 32);
    assert.equal(g.batchCount, 3);
    assert.deepEqual(g.batches.map((b) => b.batchNumber), ["321", "551", "782"]);
    assert.deepEqual(g.batches.map((b) => b.fifoRank), [1, 2, 3]);
    assert.equal(g.nextBatch.batchNumber, "321");
    assert.equal(g.oldestPurchaseDate, "2026-01-10");
    assert.equal(g.newestPurchaseDate, "2026-09-10");
    // no fake batch number on the parent
    assert.equal("batchNumber" in g, false);
    assert.equal("id" in g, false);
  });

  test("nextBatch skips exhausted batches", () => {
    const g = groupStockItems([
      { ...purchase("a", "X", "S", "A", "2026-01-01", 5), totalUsed: 5, remaining: 0 },
      { ...purchase("b", "X", "S", "B", "2026-02-01", 5), totalUsed: 0, remaining: 5 },
    ])[0];
    assert.equal(g.nextBatch.batchNumber, "B");
  });
});

describe("buildInventoryGroups (10. reads existing historical data read-only)", () => {
  test("historical purchases + legacy usage produce the same remaining as before, and inputs are untouched", () => {
    const purchases = [
      purchase("p1", "Oud Isfahan", "Supplier A", "321", "2026-01-10", 8),
      purchase("p2", "Oud Isfahan", "Supplier A", "551", "2026-08-10", 7),
    ];
    const usage = [
      // legacy record — no allocations, attributed by batchNumber
      { id: "u1", batchNumber: "321", totalOilUsed: 3 },
      // FIFO record — attributed by allocations, NOT by batchNumber
      {
        id: "u2",
        batchNumber: "321",
        totalOilUsed: 6,
        allocations: [
          { purchaseId: "p1", batchNumber: "321", quantity: 5 },
          { purchaseId: "p2", batchNumber: "551", quantity: 1 },
        ],
      },
    ];
    // the FIFO record's consumption is mirrored on the purchase docs by the transaction:
    purchases[0].quantityAllocated = 5;
    purchases[1].quantityAllocated = 1;

    const before = JSON.stringify({ purchases, usage });
    const [g] = buildInventoryGroups(purchases, usage);
    assert.equal(JSON.stringify({ purchases, usage }), before, "inputs must not be mutated");

    assert.deepEqual(
      g.batches.map((b) => [b.batchNumber, b.legacyUsed, b.allocatedUsed, b.remaining]),
      [
        ["321", 3, 5, 0],
        ["551", 0, 1, 6],
      ],
    );
    assert.equal(g.totalRemaining, 6);
    assert.equal(g.totalUsed, 9);
  });

  test("purchases without quantityAllocated behave exactly like before (0 allocated)", () => {
    const purchases = [purchase("p1", "Rose", "S", "R1", "2026-01-01", 10)];
    const usage = [{ id: "u", batchNumber: "R1", totalOilUsed: 2.5 }];
    const [g] = buildInventoryGroups(purchases, usage);
    assert.equal(g.batches[0].remaining, 7.5);
    assert.equal(g.batches[0].allocatedUsed, 0);
  });
});

describe("eligibleBatchesForDate", () => {
  test("batches purchased after the usage date are excluded", () => {
    const batches = [
      purchase("a", "X", "S", "A", "2026-01-10", 5),
      purchase("b", "X", "S", "B", "2026-08-10", 5),
      purchase("c", "X", "S", "C", "2026-09-10", 5),
    ];
    assert.deepEqual(eligibleBatchesForDate(batches, "2026-08-10").map((b) => b.id), ["a", "b"]);
    assert.deepEqual(eligibleBatchesForDate(batches, null).map((b) => b.id), ["a", "b", "c"]);
  });
});
