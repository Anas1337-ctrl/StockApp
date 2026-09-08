// src/components/inventory/inventoryFormat.js
// Small display helpers shared by the inventory UI components.
import { getUsageBatchNumbers, isAllocatedUsage } from "../../services/inventory/inventoryStock";

/** Same smart kg/g formatter used across the screens. */
export function fmtKg(kg) {
  if (kg === null || kg === undefined) return "";
  const n = parseFloat(kg);
  if (isNaN(n)) return "";
  if (Math.abs(n) < 1) return `${(n * 1000).toFixed(0)} g`;
  return `${n.toFixed(2)} kg`;
}

export function fmtDateShort(d) {
  if (!d) return "";
  try {
    return new Date(d + "T00:00:00").toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return d;
  }
}

/**
 * "Batch# 321" for legacy / single-batch records,
 * "Batches# 321 + 551 + 782 (FIFO)" for multi-batch FIFO records.
 */
export function describeUsageBatches(usageDoc) {
  const numbers = getUsageBatchNumbers(usageDoc);
  if (numbers.length === 0) return "Batch# —";
  if (numbers.length === 1) return `Batch# ${numbers[0]}`;
  return `Batches# ${numbers.join(" + ")}${isAllocatedUsage(usageDoc) ? " (FIFO)" : ""}`;
}

/** "321: 5.0000; 551: 7.0000" — used for CSV export. */
export function describeAllocationsForCsv(usageDoc) {
  if (!isAllocatedUsage(usageDoc)) return "";
  return usageDoc.allocations
    .map((a) => `${a.batchNumber ?? a.purchaseId}: ${Number(a.quantity ?? 0).toFixed(4)}`)
    .join("; ");
}

export const pluralBatches = (n) => `${n} batch${n === 1 ? "" : "es"}`;
