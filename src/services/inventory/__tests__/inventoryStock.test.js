import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  computeLegacyUsedByBatchNumber,
  getPurchaseStock,
  getUsageBatchNumbers,
  getUsageQuantityForPurchase,
  isAllocatedUsage,
  usageRecordsForPurchase,
} from "../inventoryStock.js";

describe("inventoryStock", () => {
  const p1 = { id: "p1", batchNumber: "321", quantityPurchased: 10 };
  const p2 = { id: "p2", batchNumber: "551", quantityPurchased: 7, quantityAllocated: 2 };
  const legacy = { id: "u1", batchNumber: "321", totalOilUsed: 4 };
  const legacyStr = { id: "u1b", batchNumber: "321", totalOilUsed: "1.5" }; // old string number
  const fifo = {
    id: "u2",
    batchNumber: "551", // primary (oldest consumed) batch — must NOT be used for attribution
    totalOilUsed: 2,
    allocations: [{ purchaseId: "p2", batchNumber: "551", quantity: 2 }],
  };
  const usage = [legacy, legacyStr, fifo];

  test("legacy usage is attributed by batchNumber, FIFO usage is not double counted", () => {
    const map = computeLegacyUsedByBatchNumber(usage);
    assert.equal(map.get("321"), 5.5);
    assert.equal(map.has("551"), false);
  });

  test("excludeUsageId removes the record being edited", () => {
    const map = computeLegacyUsedByBatchNumber(usage, { excludeUsageId: "u1" });
    assert.equal(map.get("321"), 1.5);
  });

  test("getPurchaseStock combines legacy usage and the allocated counter", () => {
    assert.deepEqual(getPurchaseStock(p1, usage), {
      quantityPurchased: 10,
      legacyUsed: 5.5,
      allocatedUsed: 0,
      totalUsed: 5.5,
      remaining: 4.5,
    });
    assert.deepEqual(getPurchaseStock(p2, usage), {
      quantityPurchased: 7,
      legacyUsed: 0,
      allocatedUsed: 2,
      totalUsed: 2,
      remaining: 5,
    });
  });

  test("usageRecordsForPurchase finds legacy by batchNumber and FIFO by allocation", () => {
    const forP1 = usageRecordsForPurchase(p1, usage);
    assert.deepEqual(forP1.map((u) => [u.id, u.quantityFromBatch]), [["u1", 4], ["u1b", 1.5]]);
    const forP2 = usageRecordsForPurchase(p2, usage);
    assert.deepEqual(forP2.map((u) => [u.id, u.quantityFromBatch]), [["u2", 2]]);
  });

  test("helpers", () => {
    assert.equal(isAllocatedUsage(legacy), false);
    assert.equal(isAllocatedUsage(fifo), true);
    assert.equal(isAllocatedUsage({ allocations: [] }), false);
    assert.deepEqual(getUsageBatchNumbers(legacy), ["321"]);
    assert.deepEqual(
      getUsageBatchNumbers({
        allocations: [
          { batchNumber: "A", quantity: 1 },
          { batchNumber: "B", quantity: 1 },
          { batchNumber: "A", quantity: 1 },
        ],
      }),
      ["A", "B"],
    );
    assert.equal(getUsageQuantityForPurchase(fifo, p1), 0);
    assert.equal(getUsageQuantityForPurchase(fifo, p2), 2);
  });
});
