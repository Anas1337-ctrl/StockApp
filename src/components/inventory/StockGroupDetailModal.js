// src/components/inventory/StockGroupDetailModal.js
// Shows one virtual parent (oil + supplier) with its real purchase batches in
// FIFO order. Tapping a batch calls onSelectBatch(batch) — the parent screen
// renders the existing per-batch UsageModal as `children` so it stacks inside
// this modal's tree.
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { S, T } from "../../config/theme";
import { Badge } from "../UI";
import { fmtKg, pluralBatches } from "./inventoryFormat";

export function StockGroupDetailModal({ group, visible, onClose, fmtDate, onSelectBatch, children }) {
  if (!group) return null;
  const nextId = group.nextBatch?.id ?? null;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <SafeAreaView style={styles.container}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.oilName}>{group.oilName.toUpperCase()}</Text>
              {group.fragranceCode ? (
                <View style={styles.codePill}>
                  <Text style={styles.codePillTxt}>Frag Code: {group.fragranceCode}</Text>
                </View>
              ) : null}
              <Text style={styles.sub}>{group.supplier.toUpperCase()}</Text>
              <Text style={styles.sub}>
                {pluralBatches(group.batchCount)} · FIFO order (oldest purchase first)
              </Text>
            </View>
            <View style={{ alignItems: "flex-end", gap: 8 }}>
              <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7}>
                <Text style={styles.closeBtnTxt}>✕</Text>
              </TouchableOpacity>
              {group.status ? <Badge {...group.status} /> : null}
            </View>
          </View>

          <View style={styles.summaryStrip}>
            {[
              { label: "Purchased", value: fmtKg(group.totalPurchased) },
              { label: "Used", value: fmtKg(group.totalUsed) },
              { label: "Remaining", value: fmtKg(group.totalRemaining) },
            ].map((m) => (
              <View key={m.label} style={styles.summaryItem}>
                <Text
                  style={[
                    styles.summaryValue,
                    m.label === "Remaining" && group.totalRemaining <= 0 && { color: T.red },
                  ]}
                >
                  {m.value}
                </Text>
                <Text style={styles.summaryLabel}>{m.label}</Text>
              </View>
            ))}
          </View>

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>FIFO Batches</Text>
            <View style={styles.countBadge}>
              <Text style={styles.countTxt}>{group.batchCount}</Text>
            </View>
          </View>

          <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            {group.batches.map((b) => {
              const isNext = b.id === nextId;
              const isEmpty = (b.remaining ?? 0) <= 0;
              const usageCount = b.usageRecords?.length ?? 0;
              return (
                <TouchableOpacity
                  key={b.id}
                  onPress={() => onSelectBatch?.(b)}
                  activeOpacity={0.75}
                  style={[styles.batchRow, isNext && styles.batchRowNext, isEmpty && styles.batchRowEmpty]}
                >
                  <View style={[styles.rankCircle, isNext && styles.rankCircleNext, isEmpty && styles.rankCircleEmpty]}>
                    <Text style={[styles.rankTxt, (isNext || isEmpty) && { color: "#fff" }]}>{b.fifoRank}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.batchTop}>
                      <Text style={styles.batchNumber}>Batch# {b.batchNumber}</Text>
                      {isNext ? (
                        <View style={styles.nextPill}>
                          <Text style={styles.nextPillTxt}>NEXT TO USE</Text>
                        </View>
                      ) : null}
                      {b.status ? <Badge {...b.status} /> : null}
                    </View>
                    <Text style={styles.batchMeta}>
                      Purchase Date: {fmtDate(b.date) || "—"}
                      {b.createdByName ? ` · Added by ${b.createdByName}` : ""}
                    </Text>
                    <View style={styles.batchMetrics}>
                      <Text style={styles.batchMetric}>
                        Purchased <Text style={styles.batchMetricVal}>{fmtKg(b.quantityPurchased)}</Text>
                      </Text>
                      <Text style={styles.batchMetric}>
                        Used <Text style={styles.batchMetricVal}>{fmtKg(b.totalUsed)}</Text>
                      </Text>
                      <Text style={styles.batchMetric}>
                        Remaining{" "}
                        <Text style={[styles.batchMetricVal, isEmpty && { color: T.red }]}>{fmtKg(b.remaining)}</Text>
                      </Text>
                    </View>
                    <View style={styles.batchFooter}>
                      <Text style={styles.batchUsageTxt}>
                        {usageCount} usage record{usageCount !== 1 ? "s" : ""}
                      </Text>
                      <Ionicons name="chevron-forward" size={14} color={T.gold} />
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          {children}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
  container: {
    backgroundColor: T.bg,
    borderTopLeftRadius: S.radiusXl,
    borderTopRightRadius: S.radiusXl,
    maxHeight: "92%",
    minHeight: "60%",
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
    backgroundColor: T.surface,
    borderTopLeftRadius: S.radiusXl,
    borderTopRightRadius: S.radiusXl,
  },
  oilName: { fontSize: 18, fontWeight: "800", color: T.text, letterSpacing: -0.3 },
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
  sub: { fontSize: 12, color: T.textSub, marginTop: 2 },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: T.accentLight,
    alignItems: "center",
    justifyContent: "center",
  },
  closeBtnTxt: { fontSize: 13, color: T.textSub, fontWeight: "700" },
  summaryStrip: {
    flexDirection: "row",
    backgroundColor: T.surface,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
    gap: 8,
  },
  summaryItem: { flex: 1, alignItems: "center", backgroundColor: T.accentLight, borderRadius: S.radius, paddingVertical: 8 },
  summaryValue: { fontSize: 15, fontWeight: "700", color: T.text },
  summaryLabel: { fontSize: 10, color: T.textMuted, textTransform: "uppercase", letterSpacing: 0.6, marginTop: 2 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 6 },
  sectionTitle: { fontSize: 14, fontWeight: "700", color: T.text, letterSpacing: 0.2 },
  countBadge: { backgroundColor: T.gold, borderRadius: 10, minWidth: 20, height: 20, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  countTxt: { fontSize: 11, color: "#fff", fontWeight: "800" },
  scrollContent: { paddingHorizontal: 16, paddingBottom: 30, gap: 10 },
  batchRow: {
    flexDirection: "row",
    gap: 12,
    backgroundColor: T.surface,
    borderWidth: 1.5,
    borderColor: T.border,
    borderRadius: S.radius,
    padding: 12,
  },
  batchRowNext: { borderColor: T.gold, backgroundColor: T.goldLight },
  batchRowEmpty: { opacity: 0.65 },
  rankCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: T.accentLight,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  rankCircleNext: { backgroundColor: T.gold },
  rankCircleEmpty: { backgroundColor: T.textMuted },
  rankTxt: { fontSize: 12, fontWeight: "800", color: T.textSub },
  batchTop: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  batchNumber: { fontSize: 14, fontWeight: "800", color: T.text, letterSpacing: 0.2 },
  nextPill: { backgroundColor: T.gold, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 2 },
  nextPillTxt: { fontSize: 9, color: "#fff", fontWeight: "800", letterSpacing: 0.6 },
  batchMeta: { fontSize: 11, color: T.textSub, marginTop: 3 },
  batchMetrics: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 8 },
  batchMetric: { fontSize: 11, color: T.textMuted },
  batchMetricVal: { fontSize: 12, color: T.text, fontWeight: "700" },
  batchFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 },
  batchUsageTxt: { fontSize: 11, color: T.textSub },
});
