// Run with: npm test   (node --test, no extra dependencies)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  ALLOCATION_ERRORS,
  allocateFifo,
  applyAllocations,
  compareFifo,
  isWholeBottles,
  roundKg,
  sortFifo,
  toMillis,
} from "../inventoryAllocation.js";

const batch = (id, batchNumber, date, remaining, extra = {}) => ({
  id,
  batchNumber,
  date,
  remaining,
  ...extra,
});

describe("allocateFifo", () => {
  test("1. one batch has enough stock → allocation from batch 1 only", () => {
    const r = allocateFifo([batch("p1", "321", "2026-01-10", 10)], 5);
    assert.equal(r.ok, true);
    assert.deepEqual(r.allocations, [
      { purchaseId: "p1", batchNumber: "321", purchaseDate: "2026-01-10", quantity: 5 },
    ]);
    assert.equal(r.totalAvailable, 10);
    assert.equal(r.shortfall, 0);
  });

  test("2. multiple batches required: 5 + 7 + 20 available, 15 required → 5 + 7 + 3", () => {
    const batches = [
      batch("p3", "782", "2026-09-10", 20),
      batch("p1", "321", "2026-01-10", 5),
      batch("p2", "551", "2026-08-10", 7),
    ];
    const r = allocateFifo(batches, 15);
    assert.equal(r.ok, true);
    assert.deepEqual(
      r.allocations.map((a) => [a.batchNumber, a.quantity]),
      [["321", 5], ["551", 7], ["782", 3]],
    );
    const after = applyAllocations(sortFifo(batches), r.allocations);
    assert.deepEqual(after.map((b) => [b.batchNumber, b.remaining]), [
      ["321", 0],
      ["551", 0],
      ["782", 17],
    ]);
  });

  test("3. exact stock consumption: 5 + 7 available, 12 required → both become zero", () => {
    const batches = [batch("a", "A", "2026-01-01", 5), batch("b", "B", "2026-02-01", 7)];
    const r = allocateFifo(batches, 12);
    assert.equal(r.ok, true);
    assert.deepEqual(r.allocations.map((a) => a.quantity), [5, 7]);
    const after = applyAllocations(batches, r.allocations);
    assert.deepEqual(after.map((b) => b.remaining), [0, 0]);
  });

  test("3b. exact consumption with float amounts does not leave 1e-17 residue", () => {
    const batches = [batch("a", "A", "2026-01-01", 0.1), batch("b", "B", "2026-02-01", 0.2)];
    const r = allocateFifo(batches, 0.3);
    assert.equal(r.ok, true);
    assert.deepEqual(r.allocations.map((a) => a.quantity), [0.1, 0.2]);
    assert.deepEqual(applyAllocations(batches, r.allocations).map((b) => b.remaining), [0, 0]);
  });

  test("4. insufficient stock: 5 + 7 + 2 available, 20 required → rejected, no allocations", () => {
    const batches = [
      batch("a", "A", "2026-01-01", 5),
      batch("b", "B", "2026-02-01", 7),
      batch("c", "C", "2026-03-01", 2),
    ];
    const r = allocateFifo(batches, 20);
    assert.equal(r.ok, false);
    assert.equal(r.reason, ALLOCATION_ERRORS.INSUFFICIENT_STOCK);
    assert.deepEqual(r.allocations, []);
    assert.equal(r.totalAvailable, 14);
    assert.equal(r.shortfall, 6);
    // input untouched
    assert.deepEqual(batches.map((b) => b.remaining), [5, 7, 2]);
  });

  test("5. FIFO ordering: older batch with MORE stock is still consumed first", () => {
    const batches = [
      batch("new", "NEW", "2026-09-01", 2), // newer, smaller
      batch("old", "OLD", "2026-01-01", 50), // older, larger
    ];
    const r = allocateFifo(batches, 10);
    assert.equal(r.ok, true);
    assert.deepEqual(r.allocations, [
      { purchaseId: "old", batchNumber: "OLD", purchaseDate: "2026-01-01", quantity: 10 },
    ]);
  });

  test("5b. never chooses by smallest quantity — date decides", () => {
    const batches = [
      batch("x", "X", "2026-05-01", 1),
      batch("y", "Y", "2026-04-01", 100),
      batch("z", "Z", "2026-06-01", 0.5),
    ];
    const r = allocateFifo(batches, 101);
    assert.deepEqual(
      r.allocations.map((a) => [a.batchNumber, a.quantity]),
      [["Y", 100], ["X", 1]],
    );
  });

  test("6. same purchase date → deterministic tie-break by createdAt, then by id", () => {
    const sameDay = [
      batch("c", "C", "2026-03-03", 5, { createdAt: { seconds: 300, nanoseconds: 0 } }),
      batch("a", "A", "2026-03-03", 5, { createdAt: { seconds: 100, nanoseconds: 0 } }),
      batch("b", "B", "2026-03-03", 5, { createdAt: { seconds: 200, nanoseconds: 0 } }),
    ];
    assert.deepEqual(sortFifo(sameDay).map((b) => b.batchNumber), ["A", "B", "C"]);
    // shuffled input gives identical output
    assert.deepEqual(sortFifo([sameDay[1], sameDay[2], sameDay[0]]).map((b) => b.batchNumber), ["A", "B", "C"]);

    const noTimestamps = [
      batch("id-2", "T2", "2026-03-03", 5),
      batch("id-1", "T1", "2026-03-03", 5),
    ];
    assert.deepEqual(sortFifo(noTimestamps).map((b) => b.id), ["id-1", "id-2"]);

    // a pending serverTimestamp (null createdAt) sorts after known timestamps
    const mixed = [
      batch("p", "P", "2026-03-03", 5, { createdAt: null }),
      batch("q", "Q", "2026-03-03", 5, { createdAt: new Date("2026-03-03T10:00:00Z") }),
    ];
    assert.deepEqual(sortFifo(mixed).map((b) => b.id), ["q", "p"]);

    const r = allocateFifo(sameDay, 7);
    assert.deepEqual(r.allocations.map((a) => [a.batchNumber, a.quantity]), [["A", 5], ["B", 2]]);
  });

  test("6b. missing purchase date sorts last", () => {
    const batches = [batch("n", "N", undefined, 5), batch("d", "D", "2026-01-01", 5)];
    assert.deepEqual(sortFifo(batches).map((b) => b.id), ["d", "n"]);
  });

  test("7. zero-stock (and negative-stock) batches are skipped", () => {
    const batches = [
      batch("empty", "E", "2025-01-01", 0),
      batch("neg", "N", "2025-02-01", -1),
      batch("ok", "OK", "2026-01-01", 4),
    ];
    const r = allocateFifo(batches, 3);
    assert.equal(r.ok, true);
    assert.deepEqual(r.allocations.map((a) => a.purchaseId), ["ok"]);
    assert.equal(r.eligibleBatchCount, 1);
    assert.equal(r.totalAvailable, 4);
  });

  test("invalid quantities are rejected without allocations", () => {
    for (const bad of [0, -3, NaN, undefined, null, "abc"]) {
      const r = allocateFifo([batch("a", "A", "2026-01-01", 5)], bad);
      assert.equal(r.ok, false, `expected ${bad} to be invalid`);
      assert.equal(r.reason, ALLOCATION_ERRORS.INVALID_QUANTITY);
      assert.deepEqual(r.allocations, []);
    }
  });

  test("does not mutate the input batches", () => {
    const batches = [batch("b", "B", "2026-02-01", 7), batch("a", "A", "2026-01-01", 5)];
    const snapshot = JSON.stringify(batches);
    allocateFifo(batches, 6);
    assert.equal(JSON.stringify(batches), snapshot);
  });
});

describe("compareFifo / toMillis", () => {
  test("toMillis accepts Timestamp-like, Date, number, ISO string, null", () => {
    assert.equal(toMillis({ seconds: 1, nanoseconds: 5_000_000 }), 1005);
    assert.equal(toMillis({ toMillis: () => 42 }), 42);
    assert.equal(toMillis(new Date(1000)), 1000);
    assert.equal(toMillis(7), 7);
    assert.equal(toMillis("1970-01-01T00:00:01.000Z"), 1000);
    assert.equal(toMillis(null), null);
    assert.equal(toMillis(undefined), null);
    assert.equal(toMillis("not a date"), null);
  });

  test("comparator is antisymmetric and consistent", () => {
    const a = batch("a", "A", "2026-01-01", 1);
    const b = batch("b", "B", "2026-01-02", 1);
    assert.ok(compareFifo(a, b) < 0);
    assert.ok(compareFifo(b, a) > 0);
    assert.equal(compareFifo(a, { ...a }), 0);
  });
});

describe("allocateFifo — whole-bottle mode", () => {
  const batch = (id, batchNumber, date, remaining) => ({ id, batchNumber, date, remaining });
  const B50 = { bottleKg: 0.05 }; // 50 g per bottle

  test("350 g batch fills 7 of 40 bottles at 50 g; next batch supplies the other 33", () => {
    const r = allocateFifo(
      [batch("p1", "LW-1", "2026-01-01", 0.35), batch("p2", "LW-2", "2026-02-01", 5)],
      2, // 40 × 50 g
      { ...B50, bottles: 40 },
    );
    assert.equal(r.ok, true);
    assert.equal(r.wholeBottles, true);
    assert.deepEqual(
      r.allocations.map((a) => [a.batchNumber, a.bottles, a.quantity]),
      [["LW-1", 7, 0.35], ["LW-2", 33, 1.65]],
    );
    assert.equal(r.totalRequiredBottles, 40);
  });

  test("a batch that cannot fill a full bottle is skipped and its leftover stays", () => {
    const batches = [
      batch("p1", "A", "2026-01-01", 0.325), // 6 bottles + 25 g leftover
      batch("p2", "B", "2026-02-01", 0.03), // < 1 bottle → skipped entirely
      batch("p3", "C", "2026-03-01", 1),
    ];
    const r = allocateFifo(batches, 0.5, { ...B50, bottles: 10 });
    assert.equal(r.ok, true);
    assert.deepEqual(
      r.allocations.map((a) => [a.batchNumber, a.bottles, a.quantity]),
      [["A", 6, 0.3], ["C", 4, 0.2]],
    );
    assert.equal(r.skippedPartialBatches, 1);
    const after = applyAllocations(batches, r.allocations);
    assert.deepEqual(after.map((b) => [b.batchNumber, b.remaining]), [["A", 0.025], ["B", 0.03], ["C", 0.8]]);
  });

  test("insufficient in whole bottles even though total kg would be enough", () => {
    // 0.325 + 0.325 = 0.65 kg ≥ 13 × 50 g, but only 6 + 6 = 12 complete bottles
    const r = allocateFifo(
      [batch("p1", "A", "2026-01-01", 0.325), batch("p2", "B", "2026-02-01", 0.325)],
      0.65,
      { ...B50, bottles: 13 },
    );
    assert.equal(r.ok, false);
    assert.equal(r.reason, ALLOCATION_ERRORS.INSUFFICIENT_STOCK);
    assert.deepEqual(r.allocations, []);
    assert.equal(r.totalAvailableBottles, 12);
    assert.equal(r.totalAvailable, 0.6);
    assert.equal(r.shortfallBottles, 1);
  });

  test("sum of allocations equals the recorded total exactly", () => {
    const r = allocateFifo(
      [batch("p1", "A", "2026-01-01", 0.0331), batch("p2", "B", "2026-02-01", 9)],
      roundKg((0.3 * 777) / 1000), // 777 bottles × 0.3 g
      { bottleKg: roundKg(0.3 / 1000), bottles: 777 },
    );
    assert.equal(r.ok, true);
    const sum = roundKg(r.allocations.reduce((s, a) => s + a.quantity, 0));
    assert.equal(sum, roundKg((0.3 * 777) / 1000));
    assert.equal(r.allocations.reduce((s, a) => s + a.bottles, 0), 777);
    assert.deepEqual(r.allocations.map((a) => a.bottles), [110, 667]);
  });

  test("bottles derived from kg when `bottles` is omitted; FIFO order still by date", () => {
    const r = allocateFifo(
      [batch("new", "NEW", "2026-09-01", 1), batch("old", "OLD", "2026-01-01", 0.1)],
      0.15,
      B50,
    );
    assert.deepEqual(r.allocations.map((a) => [a.batchNumber, a.bottles]), [["OLD", 2], ["NEW", 1]]);
  });

  test("isWholeBottles", () => {
    assert.equal(isWholeBottles(0.35, 0.05), true);
    assert.equal(isWholeBottles(0.325, 0.05), false);
    assert.equal(isWholeBottles(1.65, 0.05), true);
    assert.equal(isWholeBottles(1.23, 0), true); // no bottle size → not constrained
  });

  test("plain kg mode is unchanged when no bottle size is given", () => {
    const r = allocateFifo([batch("p1", "A", "2026-01-01", 0.325)], 0.3);
    assert.equal(r.wholeBottles, false);
    assert.deepEqual(r.allocations.map((a) => [a.quantity, a.bottles]), [[0.3, undefined]]);
  });
});
