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

  if (!result.ok) {
    if (result.reason !== "INSUFFICIENT_STOCK") return null;
    return (
      <View style={[styles.box, styles.boxError]}>
        <Text style={[styles.title, { color: T.red }]}>Insufficient stock</Text>
        <Text style={styles.errorTxt}>
          You need {fmtKg(result.totalRequired)} but only {fmtKg(result.totalAvailable)} is available across{" "}
          {pluralBatches(result.eligibleBatchCount ?? batches.length)}. Short by {fmtKg(result.shortfall)}.
        </Text>
      </View>
    );
  }

  const multi = result.allocations.length > 1;
  return (
    <View style={styles.box}>
      <Text style={styles.title}>
        FIFO allocation · {multi ? `${result.allocations.length} batches` : "1 batch"} (oldest first)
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
          <Text style={styles.qty}>{fmtKg(a.quantity)}</Text>
        </View>
      ))}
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
});
