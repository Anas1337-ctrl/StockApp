// src/services/inventory/inventoryGrouping.js
//
// Virtual parent grouping. Pure — no Firebase/React.
//
// A "virtual parent" is an in-memory grouping of purchase documents that
// share the same oil and supplier. It is NEVER persisted to Firestore and has
// no batch number of its own; its children are the real purchase docs, each
// keeping its own batchNumber untouched.

import { compareFifo, roundKg, sortFifo } from "./inventoryAllocation.js";
import { computeLegacyUsedByBatchNumber, getPurchaseStock, toNumber } from "./inventoryStock.js";

/** Same separator the Purchases screen already uses for oil|||supplier maps. */
export const GROUP_KEY_SEPARATOR = "|||";

/** trim, collapse inner whitespace, lowercase. */
export function normalizeKeyPart(value) {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/**
 * Stable per-oil key. The current schema has no oil id, so the normalised
 * `oilName` is used. If a record carries `oilId` it takes precedence, which
 * keeps records with different real ids apart even when names collide.
 */
export function getOilKey(purchase) {
  if (purchase?.oilId) return `id:${String(purchase.oilId)}`;
  return `name:${normalizeKeyPart(purchase?.oilName)}`;
}

/** Stable per-supplier key — same rule as getOilKey (supplierId → supplier). */
export function getSupplierKey(purchase) {
  if (purchase?.supplierId) return `id:${String(purchase.supplierId)}`;
  return `name:${normalizeKeyPart(purchase?.supplier)}`;
}

/** Virtual parent key. Batch number is deliberately NOT part of it. */
export function getGroupKey(purchase) {
  return `${getOilKey(purchase)}${GROUP_KEY_SEPARATOR}${getSupplierKey(purchase)}`;
}

/**
 * Batches that may supply a usage dated `usageDate` ("YYYY-MM-DD").
 * The app already forbids usage dated before its purchase; this generalises
 * that rule to a group. When either date is missing the batch stays eligible.
 */
export function eligibleBatchesForDate(batches, usageDate) {
  if (!usageDate) return [...(batches ?? [])];
  return (batches ?? []).filter((b) => !b?.date || b.date <= usageDate);
}

/** The FIFO "next to consume" batch: first in FIFO order with stock left. */
export function findNextFifoBatch(batches) {
  return sortFifo(batches).find((b) => roundKg(b?.remaining) > 0) ?? null;
}

/**
 * Group already-enriched stock items (each must carry `remaining`,
 * `totalUsed`, `quantityPurchased`) into virtual parents.
 *
 * Items are kept by reference (a `fifoRank` field is added on a shallow copy)
 * so callers can still open any individual batch.
 *
 * @returns {Array<{
 *   key, oilName, supplier, fragranceCode,
 *   batches (FIFO sorted), batchCount,
 *   totalPurchased, totalUsed, totalRemaining,
 *   oldestPurchaseDate, newestPurchaseDate, nextBatch
 * }>}
 */
export function groupStockItems(items) {
  const byKey = new Map();
  for (const item of items ?? []) {
    if (!item) continue;
    const key = getGroupKey(item);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(item);
  }

  const groups = [];
  for (const [key, members] of byKey) {
    const batches = sortFifo(members).map((b, i) => ({ ...b, fifoRank: i + 1 }));
    // Display names come from the newest purchase (latest spelling/casing).
    const newest = batches[batches.length - 1];
    const withCode = [...batches].reverse().find((b) => b.fragranceCode);
    const dated = batches.filter((b) => b.date);

    const totalPurchased = roundKg(
      batches.reduce((s, b) => s + toNumber(b.quantityPurchased), 0),
    );
    const totalUsed = roundKg(batches.reduce((s, b) => s + toNumber(b.totalUsed), 0));
    const totalRemaining = roundKg(
      batches.reduce((s, b) => s + toNumber(b.remaining), 0),
    );

    groups.push({
      key,
      oilName: newest?.oilName ?? "",
      supplier: newest?.supplier ?? "",
      fragranceCode: withCode?.fragranceCode ?? "",
      batches,
      batchCount: batches.length,
      totalPurchased,
      totalUsed,
      totalRemaining,
      oldestPurchaseDate: dated[0]?.date ?? null,
      newestPurchaseDate: dated[dated.length - 1]?.date ?? null,
      nextBatch: findNextFifoBatch(batches),
    });
  }

  // Stable output order: oil name, then supplier.
  groups.sort((a, b) => {
    const o = normalizeKeyPart(a.oilName).localeCompare(normalizeKeyPart(b.oilName));
    if (o !== 0) return o;
    const s = normalizeKeyPart(a.supplier).localeCompare(normalizeKeyPart(b.supplier));
    if (s !== 0) return s;
    return compareFifo(a.batches[0], b.batches[0]);
  });
  return groups;
}

/**
 * Convenience: enrich raw purchase docs with stock figures (read-only — the
 * docs are not modified) and group them.
 */
export function buildInventoryGroups(purchases, usage) {
  const legacyUsed = computeLegacyUsedByBatchNumber(usage);
  const items = (purchases ?? []).map((p) => ({ ...p, ...getPurchaseStock(p, legacyUsed) }));
  return groupStockItems(items);
}
