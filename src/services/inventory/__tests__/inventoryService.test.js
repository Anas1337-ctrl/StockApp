// Transaction-level tests for inventoryService using an in-memory fake of the
// Firestore transaction API. Requires Node's module mocks:
//   node --experimental-test-module-mocks --test src/services/inventory/__tests__/inventoryService.test.js
import assert from "node:assert/strict";
import { before, beforeEach, describe, mock, test } from "node:test";

// ── In-memory Firestore fake ─────────────────────────────────────────────────
const store = new Map(); // "collection/id" -> data
let idCounter = 0;
const SERVER_TS = { __serverTimestamp: true };

function fakeDoc(dbOrCollectionRef, collectionName, id) {
  // doc(collectionRef) → auto id (the form used for new usage docs)
  if (dbOrCollectionRef && dbOrCollectionRef.__collection) {
    const autoId = `auto_${++idCounter}`;
    return { path: `${dbOrCollectionRef.__collection}/${autoId}`, id: autoId };
  }
  // doc(db, "collection", id)
  return { path: `${collectionName}/${id}`, id };
}
function fakeCollection(_db, name) {
  return { __collection: name };
}
// Emulates: all reads happen before writes; writes are staged and applied on
// commit; a thrown error discards staged writes. `onBeforeCommit` lets a test
// simulate a concurrent writer that changed a document read by the
// transaction — Firestore would then retry; we emulate one retry.
let onBeforeCommit = null;
let attempts = 0;
async function fakeRunTransaction(_db, fn) {
  attempts = 0;
  for (;;) {
    attempts++;
    const reads = new Map();
    const staged = [];
    const tx = {
      async get(ref) {
        const data = store.get(ref.path);
        reads.set(ref.path, JSON.stringify(data ?? null));
        return {
          id: ref.id,
          exists: () => data !== undefined,
          data: () => (data === undefined ? undefined : { ...data }),
        };
      },
      update(ref, fields) {
        staged.push(() => {
          if (!store.has(ref.path)) throw new Error(`update on missing doc ${ref.path}`);
          store.set(ref.path, { ...store.get(ref.path), ...fields });
        });
      },
      set(ref, fields) {
        staged.push(() => store.set(ref.path, { ...fields }));
      },
      delete(ref) {
        staged.push(() => store.delete(ref.path));
      },
    };
    const result = await fn(tx); // throws → nothing staged is applied
    if (onBeforeCommit) {
      const hook = onBeforeCommit;
      onBeforeCommit = null;
      hook();
    }
    // contention check: any doc we read changed since we read it? → retry
    const conflict = [...reads].some(([path, snap]) => JSON.stringify(store.get(path) ?? null) !== snap);
    if (conflict) {
      if (attempts >= 5) throw new Error("too much contention");
      continue;
    }
    staged.forEach((apply) => apply());
    return result;
  }
}

let svc;
before(async () => {
  mock.module("firebase/firestore", {
    namedExports: {
      doc: fakeDoc,
      collection: fakeCollection,
      runTransaction: fakeRunTransaction,
      serverTimestamp: () => SERVER_TS,
    },
  });
  mock.module(new URL("../../../config/firebase.js", import.meta.url).href, {
    namedExports: { db: {} },
    defaultExport: {},
  });
  svc = await import("../inventoryService.js");
});

const seedPurchase = (id, batchNumber, date, quantityPurchased, extra = {}) =>
  store.set(`purchases/${id}`, {
    batchNumber,
    date,
    oilName: "Oud Isfahan",
    supplier: "Supplier A",
    quantityPurchased,
    ...extra,
  });
const purchase = (id) => store.get(`purchases/${id}`);
const usageDocs = () => [...store].filter(([k]) => k.startsWith("usage/")).map(([k, v]) => ({ id: k.split("/")[1], ...v }));

const GROUP_KEY = "name:oud isfahan|||name:supplier a";
const baseArgs = () => ({
  groupKey: GROUP_KEY,
  candidatePurchaseIds: ["p1", "p2", "p3"],
  usage: [],
  usageDate: "2026-09-10",
  usagePayload: { client: "ACME", oilName: "Oud Isfahan", supplier: "Supplier A" },
});

beforeEach(() => {
  store.clear();
  idCounter = 0;
  onBeforeCommit = null;
  seedPurchase("p1", "321", "2026-01-10", 5);
  seedPurchase("p2", "551", "2026-08-10", 7);
  seedPurchase("p3", "782", "2026-09-10", 20);
});

describe("recordFifoUsage (transaction)", () => {
  test("multi-batch FIFO: 15 kg → 5 + 7 + 3, counters updated, usage doc carries breakdown", async () => {
    const res = await svc.recordFifoUsage({ ...baseArgs(), requiredKg: 15 });
    assert.deepEqual(res.allocations.map((a) => [a.batchNumber, a.quantity]), [["321", 5], ["551", 7], ["782", 3]]);
    assert.equal(purchase("p1").quantityAllocated, 5);
    assert.equal(purchase("p2").quantityAllocated, 7);
    assert.equal(purchase("p3").quantityAllocated, 3);
    // existing fields untouched
    assert.equal(purchase("p1").quantityPurchased, 5);
    assert.equal(purchase("p1").batchNumber, "321");
    const [u] = usageDocs();
    assert.equal(u.totalOilUsed, 15);
    assert.equal(u.batchNumber, "321"); // a REAL batch number (oldest consumed)
    assert.deepEqual(u.allocatedBatchNumbers, ["321", "551", "782"]);
    assert.equal(u.allocationMethod, "fifo");
    assert.equal(u.client, "ACME");
    assert.equal(u.createdAt, SERVER_TS);
    // no virtual parent document was created
    assert.equal([...store.keys()].filter((k) => !k.startsWith("purchases/") && !k.startsWith("usage/")).length, 0);
  });

  test("insufficient stock aborts atomically: no counters changed, no usage doc", async () => {
    await assert.rejects(
      svc.recordFifoUsage({ ...baseArgs(), requiredKg: 40 }),
      (e) => e.code === "INSUFFICIENT_STOCK" && e.totalAvailable === 32 && e.totalRequired === 40 && e.shortfall === 8,
    );
    assert.equal(purchase("p1").quantityAllocated, undefined);
    assert.equal(purchase("p2").quantityAllocated, undefined);
    assert.equal(purchase("p3").quantityAllocated, undefined);
    assert.equal(usageDocs().length, 0);
  });

  test("legacy usage (matched by batchNumber) reduces availability", async () => {
    const usage = [{ id: "legacy1", batchNumber: "321", totalOilUsed: 4 }]; // p1 has 1 kg left
    const res = await svc.recordFifoUsage({ ...baseArgs(), usage, requiredKg: 3 });
    assert.deepEqual(res.allocations.map((a) => [a.batchNumber, a.quantity]), [["321", 1], ["551", 2]]);
  });

  test("uses FRESH data from the transaction read, not the client snapshot", async () => {
    // Someone already consumed 5 kg from p1 through FIFO (counter on the doc)
    store.set("purchases/p1", { ...purchase("p1"), quantityAllocated: 5 });
    const res = await svc.recordFifoUsage({ ...baseArgs(), requiredKg: 2 });
    assert.deepEqual(res.allocations.map((a) => [a.batchNumber, a.quantity]), [["551", 2]]);
    assert.equal(purchase("p1").quantityAllocated, 5);
    assert.equal(purchase("p2").quantityAllocated, 2);
  });

  test("concurrent writer: conflict is retried and re-validated against the new counter", async () => {
    // First attempt reads p1=5 available; before commit another user takes 5 kg of p1.
    onBeforeCommit = () => store.set("purchases/p1", { ...purchase("p1"), quantityAllocated: 5 });
    const res = await svc.recordFifoUsage({ ...baseArgs(), requiredKg: 5 });
    assert.equal(attempts, 2, "transaction should have retried once");
    // Retry saw p1 exhausted and moved on to p2 — no double consumption.
    assert.deepEqual(res.allocations.map((a) => [a.batchNumber, a.quantity]), [["551", 5]]);
    assert.equal(purchase("p1").quantityAllocated, 5);
    assert.equal(purchase("p2").quantityAllocated, 5);
    assert.equal(usageDocs().length, 1);
  });

  test("concurrent writer that leaves too little: second transaction fails cleanly", async () => {
    onBeforeCommit = () => {
      store.set("purchases/p1", { ...purchase("p1"), quantityAllocated: 5 });
      store.set("purchases/p2", { ...purchase("p2"), quantityAllocated: 7 });
      store.set("purchases/p3", { ...purchase("p3"), quantityAllocated: 19 });
    };
    await assert.rejects(svc.recordFifoUsage({ ...baseArgs(), requiredKg: 5 }), (e) => e.code === "INSUFFICIENT_STOCK");
    assert.equal(usageDocs().length, 0);
    assert.equal(purchase("p3").quantityAllocated, 19); // only the other writer's change remains
  });

  test("batches purchased after the usage date are not eligible", async () => {
    await assert.rejects(
      svc.recordFifoUsage({ ...baseArgs(), usageDate: "2026-08-15", requiredKg: 13 }),
      (e) => e.code === "INSUFFICIENT_STOCK" && e.totalAvailable === 12,
    );
    const res = await svc.recordFifoUsage({ ...baseArgs(), usageDate: "2026-08-15", requiredKg: 12 });
    assert.deepEqual(res.allocations.map((a) => a.batchNumber), ["321", "551"]);
  });

  test("purchases that no longer belong to the group are ignored", async () => {
    store.set("purchases/p1", { ...purchase("p1"), supplier: "Supplier B" });
    const res = await svc.recordFifoUsage({ ...baseArgs(), requiredKg: 8 });
    assert.deepEqual(res.allocations.map((a) => [a.batchNumber, a.quantity]), [["551", 7], ["782", 1]]);
    assert.equal(purchase("p1").quantityAllocated, undefined);
  });

  test("invalid quantity / no candidates are rejected before any transaction", async () => {
    await assert.rejects(svc.recordFifoUsage({ ...baseArgs(), requiredKg: 0 }), (e) => e.code === "INVALID_QUANTITY");
    await assert.rejects(svc.recordFifoUsage({ ...baseArgs(), candidatePurchaseIds: [], requiredKg: 1 }), (e) => e.code === "NO_BATCHES");
    assert.equal(usageDocs().length, 0);
  });
});

describe("updateFifoUsage / deleteFifoUsage", () => {
  test("metadata-only edit keeps the original allocation breakdown", async () => {
    const { id } = await svc.recordFifoUsage({ ...baseArgs(), requiredKg: 15 });
    const res = await svc.updateFifoUsage({ ...baseArgs(), usageId: id, requiredKg: 15, usagePayload: { client: "NEW" } });
    assert.equal(res.reallocated, false);
    assert.deepEqual(res.allocations.map((a) => a.quantity), [5, 7, 3]);
    assert.equal(store.get(`usage/${id}`).client, "NEW");
    assert.equal(purchase("p3").quantityAllocated, 3);
  });

  test("quantity edit releases old allocations and re-runs FIFO", async () => {
    const { id } = await svc.recordFifoUsage({ ...baseArgs(), requiredKg: 15 });
    const res = await svc.updateFifoUsage({ ...baseArgs(), usageId: id, requiredKg: 6 });
    assert.equal(res.reallocated, true);
    assert.deepEqual(res.allocations.map((a) => [a.batchNumber, a.quantity]), [["321", 5], ["551", 1]]);
    assert.equal(purchase("p1").quantityAllocated, 5);
    assert.equal(purchase("p2").quantityAllocated, 1);
    assert.equal(purchase("p3").quantityAllocated, 0);
    assert.equal(store.get(`usage/${id}`).totalOilUsed, 6);
  });

  test("quantity edit beyond total stock is rejected and leaves everything unchanged", async () => {
    const { id } = await svc.recordFifoUsage({ ...baseArgs(), requiredKg: 15 });
    await assert.rejects(svc.updateFifoUsage({ ...baseArgs(), usageId: id, requiredKg: 33 }), (e) => e.code === "INSUFFICIENT_STOCK");
    assert.deepEqual([purchase("p1").quantityAllocated, purchase("p2").quantityAllocated, purchase("p3").quantityAllocated], [5, 7, 3]);
    assert.equal(store.get(`usage/${id}`).totalOilUsed, 15);
  });

  test("editing can use the record's own stock (32 kg total, record holds 15, new total 32 ok)", async () => {
    const { id } = await svc.recordFifoUsage({ ...baseArgs(), requiredKg: 15 });
    const res = await svc.updateFifoUsage({ ...baseArgs(), usageId: id, requiredKg: 32 });
    assert.deepEqual(res.allocations.map((a) => a.quantity), [5, 7, 20]);
  });

  test("delete releases allocations back to the batches", async () => {
    const { id } = await svc.recordFifoUsage({ ...baseArgs(), requiredKg: 15 });
    const res = await svc.deleteFifoUsage({ usageId: id });
    assert.equal(store.has(`usage/${id}`), false);
    assert.deepEqual([purchase("p1").quantityAllocated, purchase("p2").quantityAllocated, purchase("p3").quantityAllocated], [0, 0, 0]);
    assert.equal(res.released.length, 3);
  });

  test("delete of a legacy record just deletes it (no purchase touched)", async () => {
    store.set("usage/legacy", { batchNumber: "321", totalOilUsed: 2 });
    await svc.deleteFifoUsage({ usageId: "legacy" });
    assert.equal(store.has("usage/legacy"), false);
    assert.equal(purchase("p1").quantityAllocated, undefined);
  });

  test("updateFifoUsage refuses legacy records (they keep the standard update path)", async () => {
    store.set("usage/legacy", { batchNumber: "321", totalOilUsed: 2 });
    await assert.rejects(svc.updateFifoUsage({ ...baseArgs(), usageId: "legacy", requiredKg: 1 }), (e) => e.code === "NOT_ALLOCATED");
  });
});

describe("whole-bottle FIFO through the transaction", () => {
  test("allocations carry bottle counts and leftovers stay on the batch", async () => {
    store.clear();
    seedPurchase("p1", "LW-1", "2026-01-01", 0.35);
    seedPurchase("p2", "LW-2", "2026-02-01", 5);
    const res = await svc.recordFifoUsage({
      ...baseArgs(),
      candidatePurchaseIds: ["p1", "p2"],
      requiredKg: 2,
      bottleKg: 0.05,
      bottles: 40,
      usagePayload: { qtyPerBottle: 50, noOfBottles: 40 },
    });
    assert.deepEqual(res.allocations.map((a) => [a.batchNumber, a.bottles, a.quantity]), [["LW-1", 7, 0.35], ["LW-2", 33, 1.65]]);
    const [u] = usageDocs();
    assert.deepEqual(u.allocations.map((a) => a.bottles), [7, 33]);
    assert.equal(purchase("p1").quantityAllocated, 0.35);
    assert.equal(purchase("p2").quantityAllocated, 1.65);
  });

  test("a batch with less than a bottle's worth is skipped; insufficient aborts", async () => {
    store.clear();
    seedPurchase("p1", "A", "2026-01-01", 0.325);
    seedPurchase("p2", "B", "2026-02-01", 0.325);
    await assert.rejects(
      svc.recordFifoUsage({ ...baseArgs(), candidatePurchaseIds: ["p1", "p2"], requiredKg: 0.65, bottleKg: 0.05, bottles: 13 }),
      (e) => e.code === "INSUFFICIENT_STOCK" && e.wholeBottles === true && e.totalAvailableBottles === 12,
    );
    assert.equal(usageDocs().length, 0);
    const res = await svc.recordFifoUsage({ ...baseArgs(), candidatePurchaseIds: ["p1", "p2"], requiredKg: 0.6, bottleKg: 0.05, bottles: 12 });
    assert.deepEqual(res.allocations.map((a) => [a.batchNumber, a.bottles]), [["A", 6], ["B", 6]]);
    assert.equal(purchase("p1").quantityAllocated, 0.3); // 25 g leftover remains
  });

  test("editing with a new bottle size re-allocates when old split is not whole bottles", async () => {
    store.clear();
    seedPurchase("p1", "A", "2026-01-01", 0.35);
    seedPurchase("p2", "B", "2026-02-01", 5);
    const { id } = await svc.recordFifoUsage({ ...baseArgs(), candidatePurchaseIds: ["p1", "p2"], requiredKg: 2, bottleKg: 0.05, bottles: 40 });
    // same 2 kg total, now 20 bottles × 100 g: batch A (350 g) fills 3, not 3.5
    const res = await svc.updateFifoUsage({ ...baseArgs(), candidatePurchaseIds: ["p1", "p2"], usageId: id, requiredKg: 2, bottleKg: 0.1, bottles: 20 });
    assert.equal(res.reallocated, true);
    assert.deepEqual(res.allocations.map((a) => [a.batchNumber, a.bottles, a.quantity]), [["A", 3, 0.3], ["B", 17, 1.7]]);
    assert.equal(purchase("p1").quantityAllocated, 0.3);
    assert.equal(purchase("p2").quantityAllocated, 1.7);
  });
});
