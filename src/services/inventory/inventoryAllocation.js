// src/services/inventory/inventoryAllocation.js
//
// Pure FIFO allocation algorithm.
// No Firebase, React or React Native imports — safe to unit test with Node.
//
// Vocabulary (matches the existing Firestore schema):
//   • A "batch" is a document from the `purchases` collection.
//     Relevant fields: id (doc id), batchNumber, date ("YYYY-MM-DD"),
//     createdAt (Firestore Timestamp | Date | ms | ISO string | null)
//     and `remaining` (kg) which the caller must have already computed
//     via inventoryStock.getPurchaseStock().
//   • All quantities are kilograms — the app's canonical inventory unit
//     (purchases.quantityPurchased and usage.totalOilUsed are both kg).

/** 1 mg tolerance for floating point comparisons in kg. */
export const KG_EPSILON = 1e-6;

/** Round a kg amount to 6 decimals (1 mg) to avoid float drift. */
export function roundKg(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1e6) / 1e6;
}

/**
 * Normalise the many shapes a "createdAt" can have into epoch millis.
 * Returns null when unknown (e.g. pending serverTimestamp()).
 */
export function toMillis(ts) {
  if (ts === null || ts === undefined) return null;
  if (typeof ts === "number") return Number.isFinite(ts) ? ts : null;
  if (ts instanceof Date) {
    const t = ts.getTime();
    return Number.isNaN(t) ? null : t;
  }
  if (typeof ts === "object") {
    if (typeof ts.toMillis === "function") {
      try {
        return ts.toMillis();
      } catch {
        return null;
      }
    }
    if (typeof ts.seconds === "number") {
      return ts.seconds * 1000 + Math.floor((ts.nanoseconds ?? 0) / 1e6);
    }
    return null;
  }
  if (typeof ts === "string") {
    const t = Date.parse(ts);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

/**
 * FIFO comparator — the single authoritative ordering rule.
 *   1. purchase `date` ascending (oldest first). Missing dates sort last.
 *   2. tie-break: `createdAt` ascending. Missing timestamps sort last.
 *   3. tie-break: document `id` ascending (always deterministic).
 */
export function compareFifo(a, b) {
  const da = typeof a?.date === "string" ? a.date : "";
  const db = typeof b?.date === "string" ? b.date : "";
  if (da !== db) {
    if (!da) return 1;
    if (!db) return -1;
    return da < db ? -1 : 1;
  }
  const ca = toMillis(a?.createdAt);
  const cb = toMillis(b?.createdAt);
  if (ca !== cb) {
    if (ca === null) return 1;
    if (cb === null) return -1;
    return ca - cb;
  }
  const ia = String(a?.id ?? "");
  const ib = String(b?.id ?? "");
  if (ia === ib) return 0;
  return ia < ib ? -1 : 1;
}

/** Returns a new array sorted in FIFO order. Does not mutate the input. */
export function sortFifo(batches) {
  return [...(batches ?? [])].sort(compareFifo);
}

export const ALLOCATION_ERRORS = Object.freeze({
  INVALID_QUANTITY: "INVALID_QUANTITY",
  INSUFFICIENT_STOCK: "INSUFFICIENT_STOCK",
});

/**
 * Allocate `requiredQty` kg across `batches` using FIFO.
 *
 * @param {Array<{id:string,batchNumber:string,date?:string,createdAt?:any,remaining:number}>} batches
 * @param {number} requiredQty  kilograms required
 * @returns {{
 *   ok: boolean,
 *   reason: null | "INVALID_QUANTITY" | "INSUFFICIENT_STOCK",
 *   allocations: Array<{purchaseId:string,batchNumber:string,purchaseDate:string|null,quantity:number}>,
 *   totalRequired: number,
 *   totalAvailable: number,
 *   shortfall: number,
 *   eligibleBatchCount: number,
 * }}
 *
 * Rules:
 *  • Batches with remaining <= 0 are skipped.
 *  • Batches are consumed strictly in FIFO order (see compareFifo).
 *  • If total available < required the result is ok:false with NO allocations
 *    (all-or-nothing — the caller must not persist anything).
 */
export function allocateFifo(batches, requiredQty) {
  const required = roundKg(requiredQty);
  const base = {
    allocations: [],
    totalRequired: required,
    totalAvailable: 0,
    shortfall: 0,
    eligibleBatchCount: 0,
  };

  if (!Number.isFinite(Number(requiredQty)) || required <= 0) {
    return { ...base, ok: false, reason: ALLOCATION_ERRORS.INVALID_QUANTITY };
  }

  const eligible = sortFifo(
    (batches ?? []).filter((b) => roundKg(b?.remaining) > KG_EPSILON),
  );
  const totalAvailable = roundKg(
    eligible.reduce((sum, b) => sum + roundKg(b.remaining), 0),
  );

  if (totalAvailable + KG_EPSILON < required) {
    return {
      ...base,
      ok: false,
      reason: ALLOCATION_ERRORS.INSUFFICIENT_STOCK,
      totalAvailable,
      shortfall: roundKg(required - totalAvailable),
      eligibleBatchCount: eligible.length,
    };
  }

  const allocations = [];
  let left = required;
  for (const batch of eligible) {
    if (left <= KG_EPSILON) break;
    const take = roundKg(Math.min(roundKg(batch.remaining), left));
    if (take <= 0) continue;
    allocations.push({
      purchaseId: String(batch.id),
      batchNumber: batch.batchNumber ?? null,
      purchaseDate: batch.date ?? null,
      quantity: take,
    });
    left = roundKg(left - take);
  }

  return {
    ...base,
    ok: true,
    reason: null,
    allocations,
    totalAvailable,
    eligibleBatchCount: eligible.length,
  };
}

/**
 * Apply an allocation result to a list of batches and return the new
 * remaining per batch. Pure helper used for previews and tests.
 */
export function applyAllocations(batches, allocations) {
  const taken = new Map();
  for (const a of allocations ?? []) {
    taken.set(a.purchaseId, roundKg((taken.get(a.purchaseId) ?? 0) + a.quantity));
  }
  return (batches ?? []).map((b) => ({
    ...b,
    remaining: roundKg(roundKg(b.remaining) - (taken.get(String(b.id)) ?? 0)),
  }));
}
