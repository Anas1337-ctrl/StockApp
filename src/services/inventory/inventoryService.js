// src/services/inventory/inventoryService.js
//
// Firebase-specific inventory operations. Every write here runs inside a
// Firestore transaction so that stock validation, purchase counter updates
// and the usage document are committed atomically (or not at all).
//
// Why a stored counter (`purchases.quantityAllocated`)?
//   The web SDK cannot run collection queries inside a transaction, and the
//   app derives "remaining" from usage documents that another user may be
//   creating at the same moment. Reading every candidate purchase by
//   reference inside the transaction and keeping the FIFO consumption on the
//   purchase doc means two concurrent writers conflict on the same documents,
//   Firestore retries the loser, and it re-validates against fresh data.
//
//   Historical (legacy) usage is still subtracted from the client's real-time
//   snapshot (it is historical state and is not created concurrently by this
//   code path).

import { collection, doc, runTransaction, serverTimestamp } from "firebase/firestore";
import { db } from "../../config/firebase.js";
import { allocateFifo, isWholeBottles, roundKg } from "./inventoryAllocation.js";
import { eligibleBatchesForDate, getGroupKey } from "./inventoryGrouping.js";
import {
  computeLegacyUsedByBatchNumber,
  getPurchaseStock,
  isAllocatedUsage,
  toNumber,
} from "./inventoryStock.js";

export const PURCHASES_COLLECTION = "purchases";
export const USAGE_COLLECTION = "usage";
export const ALLOCATION_METHOD_FIFO = "fifo";

export class InsufficientStockError extends Error {
  constructor(details = {}) {
    const { totalRequired = 0, totalAvailable = 0 } = details;
    super(
      `Insufficient stock: ${totalRequired} kg required but only ${totalAvailable} kg available`,
    );
    this.name = "InsufficientStockError";
    this.code = "INSUFFICIENT_STOCK";
    Object.assign(this, details);
  }
}

export class InventoryError extends Error {
  constructor(message, code = "INVENTORY_ERROR") {
    super(message);
    this.name = "InventoryError";
    this.code = code;
  }
}

export const isInsufficientStockError = (e) => e?.code === "INSUFFICIENT_STOCK";

// ── internals ────────────────────────────────────────────────────────────────

function uniqueIds(ids) {
  return [...new Set((ids ?? []).filter(Boolean).map(String))];
}

/** Read purchase docs by id inside the transaction. Missing docs are skipped. */
async function readPurchases(tx, ids) {
  const snaps = await Promise.all(
    ids.map((id) => tx.get(doc(db, PURCHASES_COLLECTION, id))),
  );
  return snaps.filter((s) => s.exists()).map((s) => ({ id: s.id, ...s.data() }));
}

/**
 * Turn fresh purchase docs into FIFO batches with `remaining` computed from
 * fresh quantityPurchased / quantityAllocated, minus legacy usage, plus any
 * kg released back by the record being edited/deleted.
 */
function toBatches(freshPurchases, legacyUsedMap, releasedByPurchaseId) {
  return freshPurchases.map((p) => {
    const stock = getPurchaseStock(p, legacyUsedMap);
    const released = roundKg(releasedByPurchaseId.get(p.id) ?? 0);
    const allocatedUsed = roundKg(Math.max(0, stock.allocatedUsed - released));
    const totalUsed = roundKg(stock.legacyUsed + allocatedUsed);
    return {
      ...p,
      ...stock,
      allocatedUsed,
      totalUsed,
      remaining: roundKg(stock.quantityPurchased - totalUsed),
    };
  });
}

function buildUsageDocFields(allocations, requiredKg) {
  return {
    // Keep `batchNumber` a REAL batch number (the oldest one consumed) so
    // existing display/search/rename code keeps working.
    batchNumber: allocations[0]?.batchNumber ?? null,
    allocations,
    allocatedBatchNumbers: [...new Set(allocations.map((a) => a.batchNumber))],
    allocationMethod: ALLOCATION_METHOD_FIFO,
    totalOilUsed: roundKg(requiredKg),
  };
}

function assertPositiveKg(requiredKg) {
  const n = Number(requiredKg);
  if (!Number.isFinite(n) || n <= 0) {
    throw new InventoryError("Required quantity must be a positive number of kg", "INVALID_QUANTITY");
  }
}

function insufficientFrom(result) {
  return new InsufficientStockError({
    totalRequired: result.totalRequired,
    totalAvailable: result.totalAvailable,
    shortfall: result.shortfall,
    reason: result.reason,
    eligibleBatchCount: result.eligibleBatchCount,
    wholeBottles: result.wholeBottles,
    totalRequiredBottles: result.totalRequiredBottles,
    totalAvailableBottles: result.totalAvailableBottles,
    shortfallBottles: result.shortfallBottles,
    skippedPartialBatches: result.skippedPartialBatches,
  });
}

// ── public API ───────────────────────────────────────────────────────────────

/**
 * Create a usage record, consuming stock FIFO across the batches of one
 * virtual parent, atomically.
 *
 * @param {object} args
 * @param {string}   args.groupKey              getGroupKey() of the selected oil+supplier
 * @param {string[]} args.candidatePurchaseIds  ids of the group's purchase docs (from the live snapshot)
 * @param {Array}    args.usage                 live usage docs (for legacy consumption)
 * @param {string}   args.usageDate             "YYYY-MM-DD" — batches purchased after it are not eligible
 * @param {number}   args.requiredKg            kg to consume
 * @param {number}   [args.bottleKg]            oil per bottle in kg → whole-bottle FIFO (a batch
 *                                              only supplies complete bottles; leftovers stay)
 * @param {number}   [args.bottles]             number of bottles required (with bottleKg)
 * @param {object}   args.usagePayload          remaining usage fields (client, category, createdBy…)
 * @returns {Promise<{id:string, allocations:Array}>}
 * @throws {InsufficientStockError} nothing is written when stock is short
 */
export async function recordFifoUsage({
  groupKey,
  candidatePurchaseIds,
  usage,
  usageDate,
  requiredKg,
  bottleKg,
  bottles,
  usagePayload,
}) {
  assertPositiveKg(requiredKg);
  const ids = uniqueIds(candidatePurchaseIds);
  if (!groupKey || ids.length === 0) {
    throw new InventoryError("No purchase batches available for this oil", "NO_BATCHES");
  }
  const legacyUsed = computeLegacyUsedByBatchNumber(usage);

  return runTransaction(db, async (tx) => {
    // 1–2. read every candidate purchase (fresh, locked for this commit)
    const fresh = (await readPurchases(tx, ids)).filter((p) => getGroupKey(p) === groupKey);
    // 3–4. FIFO allocate over eligible batches
    const batches = eligibleBatchesForDate(toBatches(fresh, legacyUsed, new Map()), usageDate);
    const result = allocateFifo(batches, requiredKg, { bottleKg, bottles });
    // 5–6. verify, abort if short (throwing aborts the transaction — nothing is written)
    if (!result.ok) throw insufficientFrom(result);
    // 7. update affected purchases
    for (const a of result.allocations) {
      const b = batches.find((x) => x.id === a.purchaseId);
      tx.update(doc(db, PURCHASES_COLLECTION, a.purchaseId), {
        quantityAllocated: roundKg(b.allocatedUsed + a.quantity),
        allocationUpdatedAt: serverTimestamp(),
      });
    }
    // 8. create the usage record with the full breakdown
    const usageRef = doc(collection(db, USAGE_COLLECTION));
    tx.set(usageRef, {
      ...usagePayload,
      ...buildUsageDocFields(result.allocations, requiredKg),
      createdAt: serverTimestamp(),
    });
    // 9. commit happens when this callback resolves
    return { id: usageRef.id, allocations: result.allocations };
  });
}

/**
 * Update an existing FIFO usage record atomically.
 * Old allocations are released back to their batches first. If the total
 * quantity is unchanged and every previously used batch is still eligible,
 * the original allocation breakdown is preserved (metadata-only edit);
 * otherwise FIFO is re-run.
 */
export async function updateFifoUsage({
  usageId,
  groupKey,
  candidatePurchaseIds,
  usage,
  usageDate,
  requiredKg,
  bottleKg,
  bottles,
  usagePayload,
}) {
  assertPositiveKg(requiredKg);
  if (!usageId) throw new InventoryError("usageId is required", "INVALID_ARGUMENT");
  const legacyUsed = computeLegacyUsedByBatchNumber(usage, { excludeUsageId: usageId });

  return runTransaction(db, async (tx) => {
    const usageRef = doc(db, USAGE_COLLECTION, usageId);
    const usageSnap = await tx.get(usageRef);
    if (!usageSnap.exists()) throw new InventoryError("Usage record no longer exists", "NOT_FOUND");
    const existing = { id: usageSnap.id, ...usageSnap.data() };
    if (!isAllocatedUsage(existing)) {
      throw new InventoryError(
        "This record was not created with FIFO allocation; use the standard update",
        "NOT_ALLOCATED",
      );
    }

    const released = new Map();
    for (const a of existing.allocations) {
      released.set(a.purchaseId, roundKg((released.get(a.purchaseId) ?? 0) + toNumber(a.quantity)));
    }

    const ids = uniqueIds([...(candidatePurchaseIds ?? []), ...released.keys()]);
    const fresh = await readPurchases(tx, ids);
    const allBatches = toBatches(fresh, legacyUsed, released);
    const eligible = eligibleBatchesForDate(
      allBatches.filter((p) => !groupKey || getGroupKey(p) === groupKey),
      usageDate,
    );

    const oldTotal = roundKg(existing.allocations.reduce((s, a) => s + toNumber(a.quantity), 0));
    const eligibleIds = new Set(eligible.map((b) => b.id));
    const unit = roundKg(bottleKg);
    // Keep the original breakdown only for metadata-only edits: same total,
    // every batch still eligible, and (in whole-bottle mode) every allocation
    // still a whole number of bottles of the current bottle size.
    const canKeep =
      oldTotal === roundKg(requiredKg) &&
      existing.allocations.every(
        (a) => eligibleIds.has(a.purchaseId) && isWholeBottles(a.quantity, unit),
      );

    let allocations;
    if (canKeep) {
      allocations = existing.allocations.map((a) => ({
        purchaseId: a.purchaseId,
        batchNumber: a.batchNumber ?? null,
        purchaseDate: a.purchaseDate ?? null,
        quantity: roundKg(a.quantity),
        ...(unit > 0 ? { bottles: Math.round(roundKg(a.quantity) / unit) } : {}),
      }));
    } else {
      const result = allocateFifo(eligible, requiredKg, { bottleKg, bottles });
      if (!result.ok) throw insufficientFrom(result);
      allocations = result.allocations;
    }

    // Write new counters for every purchase touched by old or new allocations.
    const newlyAllocated = new Map();
    for (const a of allocations) {
      newlyAllocated.set(a.purchaseId, roundKg((newlyAllocated.get(a.purchaseId) ?? 0) + a.quantity));
    }
    for (const b of allBatches) {
      const before = roundKg(toNumber(b.quantityAllocated));
      const after = roundKg(b.allocatedUsed + (newlyAllocated.get(b.id) ?? 0));
      if (before !== after) {
        tx.update(doc(db, PURCHASES_COLLECTION, b.id), {
          quantityAllocated: after,
          allocationUpdatedAt: serverTimestamp(),
        });
      }
    }

    tx.update(usageRef, {
      ...usagePayload,
      ...buildUsageDocFields(allocations, requiredKg),
      updatedAt: serverTimestamp(),
    });
    return { id: usageId, allocations, reallocated: !canKeep };
  });
}

/**
 * Delete a usage record atomically, releasing its FIFO allocations back to
 * the purchases. Legacy (non-allocated) records are simply deleted.
 */
export async function deleteFifoUsage({ usageId }) {
  if (!usageId) throw new InventoryError("usageId is required", "INVALID_ARGUMENT");
  return runTransaction(db, async (tx) => {
    const usageRef = doc(db, USAGE_COLLECTION, usageId);
    const snap = await tx.get(usageRef);
    if (!snap.exists()) return { id: usageId, released: [] };
    const existing = { id: snap.id, ...snap.data() };
    if (!isAllocatedUsage(existing)) {
      tx.delete(usageRef);
      return { id: usageId, released: [] };
    }
    const released = new Map();
    for (const a of existing.allocations) {
      released.set(a.purchaseId, roundKg((released.get(a.purchaseId) ?? 0) + toNumber(a.quantity)));
    }
    const fresh = await readPurchases(tx, [...released.keys()]);
    for (const p of fresh) {
      const current = roundKg(toNumber(p.quantityAllocated));
      tx.update(doc(db, PURCHASES_COLLECTION, p.id), {
        quantityAllocated: roundKg(Math.max(0, current - (released.get(p.id) ?? 0))),
        allocationUpdatedAt: serverTimestamp(),
      });
    }
    tx.delete(usageRef);
    return { id: usageId, released: [...released.entries()].map(([purchaseId, quantity]) => ({ purchaseId, quantity })) };
  });
}
