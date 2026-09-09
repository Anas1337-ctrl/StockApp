// src/components/inventory/FifoAllocationPreview.js
// Shows, before saving, exactly which batches a usage will draw from.
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { S, T } from "../../config/theme";
import { fmtDateShort, fmtKg, pluralBatches } from "./inventoryFormat";

/**
 * @param {{result: ReturnType<import("../../services/inventory/inventoryAllocation").allocateFifo>|null, batches: Array}} props
 *   `batches` are the eligible batches (used for the "insufficient" message).
 */
export function FifoAllocationPreview({ result, batches = [] }) {
  if (!result) return null;

  const bottlesLabel = (n) => `${n} bottle${n === 1 ? "" : "s"}`;

  if (!result.ok) {
    if (result.reason !== "INSUFFICIENT_STOCK") return null;
    return (
      <View style={[styles.box, styles.boxError]}>
        <Text style={[styles.title, { color: T.red }]}>Insufficient stock</Text>
        {result.wholeBottles ? (
          <Text style={styles.errorTxt}>
            You need {bottlesLabel(result.totalRequiredBottles)} ({fmtKg(result.totalRequired)}) but only{" "}
            {result.totalAvailableBottles} complete bottle{result.totalAvailableBottles === 1 ? "" : "s"} (
            {fmtKg(result.totalAvailable)}) can be filled across{" "}
            {pluralBatches(result.eligibleBatchCount ?? batches.length)}. Short by{" "}
            {bottlesLabel(result.shortfallBottles)}.
            {result.skippedPartialBatches > 0
              ? ` ${pluralBatches(result.skippedPartialBatches)} with less than one bottle's worth left ${result.skippedPartialBatches === 1 ? "is" : "are"} skipped.`
              : ""}
          </Text>
        ) : (
          <Text style={styles.errorTxt}>
            You need {fmtKg(result.totalRequired)} but only {fmtKg(result.totalAvailable)} is available across{" "}
            {pluralBatches(result.eligibleBatchCount ?? batches.length)}. Short by {fmtKg(result.shortfall)}.
          </Text>
        )}
      </View>
    );
  }

  const multi = result.allocations.length > 1;
  return (
    <View style={styles.box}>
      <Text style={styles.title}>
        FIFO allocation · {multi ? `${result.allocations.length} batches` : "1 batch"} (oldest first
        {result.wholeBottles ? ", whole bottles" : ""})
      </Text>
      {result.allocations.map((a, i) => (
        <View key={`${a.purchaseId}-${i}`} style={styles.row}>
          <View style={styles.rank}>
            <Text style={styles.rankTxt}>{i + 1}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.batch}>Batch# {a.batchNumber}</Text>
            <Text style={styles.date}>Purchased {fmtDateShort(a.purchaseDate) || "—"}</Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            {typeof a.bottles === "number" ? <Text style={styles.bottles}>{bottlesLabel(a.bottles)}</Text> : null}
            <Text style={styles.qty}>{fmtKg(a.quantity)}</Text>
          </View>
        </View>
      ))}
      {result.wholeBottles && result.skippedPartialBatches > 0 ? (
        <Text style={styles.note}>
          {pluralBatches(result.skippedPartialBatches)} with less than one bottle&apos;s worth left{" "}
          {result.skippedPartialBatches === 1 ? "was" : "were"} skipped — that oil stays in stock.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: T.goldLight,
    borderWidth: 1,
    borderColor: T.gold + "60",
    borderRadius: S.radius,
    padding: 12,
    marginBottom: 8,
  },
  boxError: { backgroundColor: T.redLight, borderColor: T.red + "60" },
  title: { fontSize: 11, fontWeight: "800", color: T.gold, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 8 },
  errorTxt: { fontSize: 12, color: T.red, fontWeight: "600", lineHeight: 17 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 5 },
  rank: { width: 20, height: 20, borderRadius: 10, backgroundColor: T.gold, alignItems: "center", justifyContent: "center" },
  rankTxt: { fontSize: 10, fontWeight: "800", color: "#fff" },
  batch: { fontSize: 13, fontWeight: "700", color: T.text },
  date: { fontSize: 11, color: T.textSub, marginTop: 1 },
  qty: { fontSize: 14, fontWeight: "800", color: T.text },
  bottles: { fontSize: 11, fontWeight: "700", color: T.gold },
  note: { fontSize: 11, color: T.textSub, fontStyle: "italic", marginTop: 6 },
});
