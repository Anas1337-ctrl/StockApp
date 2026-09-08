// src/components/inventory/StockGroupCard.js
// Virtual parent card for the Stock Master list: one oil + supplier, all batches.
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { S, T } from "../../config/theme";
import { Badge, Card } from "../UI";
import { fmtKg, pluralBatches } from "./inventoryFormat";

export function StockGroupCard({ group, fmtDate, onPress }) {
  const usageRecords = group.usageRecords ?? [];
  const usageClients = [...new Set(usageRecords.map((u) => u.client).filter(Boolean))];
  const visibleClients = usageClients.slice(0, 3).map((c) => c.toUpperCase());
  const moreClients = usageClients.length - visibleClients.length;
  const updatedByUsage = group.lastUpdated && group.lastUpdated !== group.newestPurchaseDate;
  const next = group.nextBatch;

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.75}>
      <Card style={{ marginBottom: 10 }}>
        <View style={styles.cardHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.oilName}>{group.oilName.toUpperCase()}</Text>
            {group.fragranceCode ? (
              <View style={styles.codePill}>
                <Text style={styles.codePillTxt}>Frag Code: {group.fragranceCode}</Text>
              </View>
            ) : null}
            <Text style={styles.supplier}>{group.supplier.toUpperCase()}</Text>
            <View style={styles.batchRow}>
              <View style={styles.batchCountPill}>
                <Ionicons name="layers-outline" size={11} color={T.gold} />
                <Text style={styles.batchCountTxt}>{pluralBatches(group.batchCount)}</Text>
              </View>
              {next ? (
                <Text style={styles.nextTxt} numberOfLines={1}>
                  FIFO next: Batch# {next.batchNumber}
                </Text>
              ) : (
                <Text style={[styles.nextTxt, { color: T.red }]}>No stock left</Text>
              )}
            </View>
            <Text style={styles.dateText}>
              Purchases: {fmtDate(group.oldestPurchaseDate)}
              {group.batchCount > 1 && group.newestPurchaseDate !== group.oldestPurchaseDate
                ? ` → ${fmtDate(group.newestPurchaseDate)}`
                : ""}
            </Text>
          </View>
          <View style={{ alignItems: "flex-end", gap: 6 }}>
            {group.status ? <Badge {...group.status} /> : null}
            {group.lastUpdated ? (
              <View style={[styles.lastUpdatedPill, updatedByUsage && styles.lastUpdatedPillUsage]}>
                <Text style={styles.lastUpdatedDot}>{updatedByUsage ? "🔄" : "📦"}</Text>
                <Text style={styles.lastUpdatedTxt}>
                  {updatedByUsage ? "Used " : "Added "}
                  {fmtDate(group.lastUpdated)}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        <View style={styles.metricsRow}>
          {[
            { label: "Purchased", value: fmtKg(group.totalPurchased) },
            { label: "Used", value: fmtKg(group.totalUsed) },
            { label: "Remaining", value: fmtKg(group.totalRemaining) },
          ].map((m) => (
            <View
              key={m.label}
              style={[
                styles.metric,
                m.label === "Remaining" && group.totalRemaining <= 0 && { backgroundColor: T.redLight },
              ]}
            >
              <Text
                style={[
                  styles.metricValue,
                  m.label === "Remaining" && group.totalRemaining <= 0 && { color: T.red },
                ]}
              >
                {m.value}
              </Text>
              <Text style={styles.metricLabel}>{m.label}</Text>
            </View>
          ))}
        </View>

        <View style={styles.hint}>
          <Text style={styles.hintTxt} numberOfLines={1}>
            {usageRecords.length > 0
              ? `${usageRecords.length} usage record${usageRecords.length !== 1 ? "s" : ""} · ${visibleClients.join(", ")}${moreClients > 0 ? `, +${moreClients}` : ""}`
              : `Tap to view ${pluralBatches(group.batchCount)} in FIFO order`}
          </Text>
          <Text style={styles.hintArrow}>›</Text>
        </View>
      </Card>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 },
  oilName: { fontSize: 17, fontWeight: "700", color: T.text },
  supplier: { fontSize: 13, color: T.textSub, marginTop: 2 },
  codePill: {
    alignSelf: "flex-start",
    backgroundColor: T.goldLight,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginTop: 4,
    marginBottom: 2,
  },
  codePillTxt: { fontSize: 11, color: T.gold, fontWeight: "700", letterSpacing: 0.3 },
  batchRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6, flexWrap: "wrap" },
  batchCountPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: T.goldLight,
    borderWidth: 1,
    borderColor: T.gold + "40",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  batchCountTxt: { fontSize: 11, color: T.gold, fontWeight: "700" },
  nextTxt: { fontSize: 11, color: T.textSub, fontWeight: "600", flexShrink: 1 },
  dateText: { fontSize: 12, color: T.textMuted, marginTop: 4 },
  lastUpdatedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: T.accentLight,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  lastUpdatedPillUsage: { backgroundColor: T.goldLight },
  lastUpdatedDot: { fontSize: 9 },
  lastUpdatedTxt: { fontSize: 10, color: T.textSub, fontWeight: "600" },
  metricsRow: { flexDirection: "row", gap: 8 },
  metric: {
    flex: 1,
    backgroundColor: T.accentLight,
    borderRadius: S.radius,
    paddingVertical: 8,
    alignItems: "center",
  },
  metricValue: { fontSize: 16, fontWeight: "700", color: T.text },
  metricLabel: { fontSize: 10, color: T.textMuted, textTransform: "uppercase", letterSpacing: 0.6, marginTop: 2 },
  hint: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: T.border,
  },
  hintTxt: { fontSize: 12, color: T.textSub, flex: 1 },
  hintArrow: { fontSize: 18, color: T.gold, marginLeft: 8 },
});
