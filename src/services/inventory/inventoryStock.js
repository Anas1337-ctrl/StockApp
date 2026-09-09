// src/services/inventory/inventoryStock.js
//
// Centralised, allocation-aware stock arithmetic. Pure — no Firebase/React.
//
// Before this module, "used" for a purchase was computed inline in several
// screens as: Σ usage.totalOilUsed where usage.batchNumber === purchase.batchNumber.
//
// That rule is still applied to HISTORICAL ("legacy") usage records.
// New FIFO usage records carry an `allocations` array and may draw from
// several purchases, so their consumption is attributed per allocation
// instead (and is mirrored on the purchase doc as `quantityAllocated`,
// which the Firestore transaction keeps in sync).
//
//   remaining(purchase) =
//       quantityPurchased
//     − legacyUsed        (Σ totalOilUsed of usage docs WITHOUT allocations, matched by batchNumber)
//     − allocatedUsed     (purchase.quantityAllocated — written only by inventoryService transactions)
//
// Historical purchases have no `quantityAllocated`, so allocatedUsed = 0 and
// their remaining is byte-for-byte what the app showed before this feature.

import { roundKg } from "./inventoryAllocation.js";

/** Safe numeric coercion (old records may store numbers as strings). */
export function toNumber(value) {
  const n = typeof value === "string" ? parseFloat(value) : Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** True when a usage document was created by the FIFO allocation service. */
export function isAllocatedUsage(usageDoc) {
  return (
    !!usageDoc &&
    Array.isArray(usageDoc.allocations) &&
    usageDoc.allocations.length > 0
  );
}

/**
 * Σ totalOilUsed of legacy (non-allocated) usage docs, keyed by batchNumber.
 * @param {Array} usage all usage docs
 * @param {{excludeUsageId?: string}} [opts] exclude a record (e.g. the one being edited)
 * @returns {Map<string, number>}
 */
export function computeLegacyUsedByBatchNumber(usage, opts = {}) {
  const map = new Map();
  for (const u of usage ?? []) {
    if (!u || isAllocatedUsage(u)) continue;
    if (opts.excludeUsageId && u.id === opts.excludeUsageId) continue;
    const key = u.batchNumber;
    if (key === undefined || key === null || key === "") continue;
    map.set(key, roundKg((map.get(key) ?? 0) + toNumber(u.totalOilUsed)));
  }
  return map;
}

/** kg consumed from this purchase through FIFO allocations (stored counter). */
export function getAllocatedQuantity(purchase) {
  return roundKg(toNumber(purchase?.quantityAllocated));
}

/**
 * Compute the stock figures for one purchase.
 * @param {object} purchase  purchase doc ({ id, batchNumber, quantityPurchased, quantityAllocated? })
 * @param {Map<string,number>|Array} legacyUsedOrUsage  result of computeLegacyUsedByBatchNumber, or the raw usage array
 */
export function getPurchaseStock(purchase, legacyUsedOrUsage) {
  const legacyMap =
    legacyUsedOrUsage instanceof Map
      ? legacyUsedOrUsage
      : computeLegacyUsedByBatchNumber(legacyUsedOrUsage ?? []);
  const quantityPurchased = roundKg(toNumber(purchase?.quantityPurchased));
  const legacyUsed = roundKg(legacyMap.get(purchase?.batchNumber) ?? 0);
  const allocatedUsed = getAllocatedQuantity(purchase);
  const totalUsed = roundKg(legacyUsed + allocatedUsed);
  return {
    quantityPurchased,
    legacyUsed,
    allocatedUsed,
    totalUsed,
    remaining: roundKg(quantityPurchased - totalUsed),
  };
}

/**
 * The batch numbers a usage record drew from (legacy → its single batchNumber).
 * @returns {string[]}
 */
export function getUsageBatchNumbers(usageDoc) {
  if (isAllocatedUsage(usageDoc)) {
    const seen = new Set();
    const out = [];
    for (const a of usageDoc.allocations) {
      const bn = a?.batchNumber;
      if (bn === undefined || bn === null || bn === "" || seen.has(bn)) continue;
      seen.add(bn);
      out.push(String(bn));
    }
    if (out.length) return out;
  }
  return usageDoc?.batchNumber ? [String(usageDoc.batchNumber)] : [];
}

/**
 * kg that a usage record took from a specific purchase.
 * Legacy records: totalOilUsed when batchNumber matches, else 0.
 * FIFO records: Σ allocations for that purchase id.
 */
export function getUsageQuantityForPurchase(usageDoc, purchase) {
  if (!usageDoc || !purchase) return 0;
  if (isAllocatedUsage(usageDoc)) {
    return roundKg(
      usageDoc.allocations
        .filter((a) => a?.purchaseId === purchase.id)
        .reduce((s, a) => s + toNumber(a.quantity), 0),
    );
  }
  return usageDoc.batchNumber === purchase.batchNumber
    ? roundKg(toNumber(usageDoc.totalOilUsed))
    : 0;
}

/**
 * Number of bottles a quantity of oil (kg) fills at `qtyPerBottle` grams per
 * bottle. Rounded to 2 decimals — a batch may run out mid-bottle, in which
 * case the fraction is genuinely what that batch contributed.
 * Returns null when qtyPerBottle is missing/zero.
 *
 * Example: 0.35 kg from a batch at 50 g per bottle → 7 bottles.
 */
export function bottlesFromKg(kg, qtyPerBottleGrams) {
  const grams = toNumber(kg) * 1000;
  const perBottle = toNumber(qtyPerBottleGrams);
  if (perBottle <= 0) return null;
  return Math.round((grams / perBottle) * 100) / 100;
}

/**
 * All usage records that consumed from a purchase. Each record is annotated
 * with `quantityFromBatch` (kg taken from THIS purchase) and
 * `bottlesFromBatch` (how many bottles that quantity filled — for a FIFO
 * record split across batches this is less than `noOfBottles`).
 * Original docs are not mutated.
 */
export function usageRecordsForPurchase(purchase, usage) {
  const out = [];
  for (const u of usage ?? []) {
    const qty = getUsageQuantityForPurchase(u, purchase);
    const matches = isAllocatedUsage(u)
      ? u.allocations.some((a) => a?.purchaseId === purchase?.id)
      : u?.batchNumber === purchase?.batchNumber;
    if (matches) {
      // Prefer the whole-bottle count stored on the allocation (new records);
      // fall back to deriving it from grams for older FIFO/legacy records.
      const own = isAllocatedUsage(u)
        ? u.allocations.filter((a) => a?.purchaseId === purchase?.id)
        : [];
      const storedBottles =
        own.length > 0 && own.every((a) => Number.isFinite(Number(a.bottles)))
          ? own.reduce((s, a) => s + Number(a.bottles), 0)
          : null;
      out.push({
        ...u,
        quantityFromBatch: qty,
        bottlesFromBatch: storedBottles ?? bottlesFromKg(qty, u.qtyPerBottle),
      });
    }
  }
  return out;
}
