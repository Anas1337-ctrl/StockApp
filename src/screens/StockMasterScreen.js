// src/screens/StockMasterScreen.js
import { Ionicons } from "@expo/vector-icons";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import {
  deleteField,
  doc,
  getDoc,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  LayoutAnimation,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { EmptyState } from "../components/UI";
import { useAuth } from "../config/AuthContext";
import { db } from "../config/firebase";
import { S, T } from "../config/theme";
import { useCollection } from "../hooks/useFirestore";
import { StockGroupCard } from "../components/inventory/StockGroupCard";
import { StockGroupDetailModal } from "../components/inventory/StockGroupDetailModal";
import { groupStockItems } from "../services/inventory/inventoryGrouping";
import {
  computeLegacyUsedByBatchNumber,
  getPurchaseStock,
  isAllocatedUsage,
  usageRecordsForPurchase,
} from "../services/inventory/inventoryStock";

// Enable LayoutAnimation on Android
// if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
//   UIManager.setLayoutAnimationEnabledExperimental(true);
// }

// ── Firestore helpers for reminder done-state ────────────────────────────────
const REMINDERS_DOC = doc(db, "reminders", "done");

async function loadDoneMap() {
  try {
    const snap = await getDoc(REMINDERS_DOC);
    return snap.exists() ? (snap.data() ?? {}) : {};
  } catch {
    return {};
  }
}

async function markDone(batchId, displayName, initials) {
  try {
    await setDoc(
      REMINDERS_DOC,
      {
        [batchId]: {
          doneBy: displayName,
          initials,
          doneAt: new Date().toISOString(),
        },
      },
      { merge: true },
    );
  } catch (e) {
    console.error("markDone error", e);
  }
}

async function unmarkDone(batchId) {
  try {
    await updateDoc(REMINDERS_DOC, { [batchId]: deleteField() });
  } catch (e) {
    console.error("unmarkDone error", e);
  }
}

// ── Mini Calendar ─────────────────────────────────────────────────────────────
const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const MONTHS_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const DOW = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function MiniCalendar({ value, onChange, maxDate }) {
  const today = maxDate ? new Date(maxDate + "T00:00:00") : new Date();
  const init = value ? new Date(value + "T00:00:00") : today;
  const [viewYear, setViewYear] = useState(init.getFullYear());
  const [viewMonth, setViewMonth] = useState(init.getMonth());
  const [mode, setMode] = useState("day");
  const selected = value ? new Date(value + "T00:00:00") : null;
  const curYear = today.getFullYear();
  const curMonth = today.getMonth();
  const yearBase = Math.floor(viewYear / 12) * 12;
  const years = Array.from({ length: 12 }, (_, i) => yearBase + i);
  const firstDay = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  const rows = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  const isAfterMax = (d) => {
    if (!maxDate) return false;
    const c = new Date(viewYear, viewMonth, d);
    c.setHours(0, 0, 0, 0);
    const m = new Date(maxDate + "T00:00:00");
    m.setHours(0, 0, 0, 0);
    return c > m;
  };
  const isDaySel = (d) =>
    selected &&
    selected.getFullYear() === viewYear &&
    selected.getMonth() === viewMonth &&
    selected.getDate() === d;
  const isToday = (d) =>
    curYear === viewYear && curMonth === viewMonth && today.getDate() === d;
  const atCur = viewYear === curYear && viewMonth === curMonth;
  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else setViewMonth((m) => m - 1);
  };
  const nextMonth = () => {
    if (atCur) return;
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else setViewMonth((m) => m + 1);
  };
  const selectDay = (d) => {
    if (!d || isAfterMax(d)) return;
    const m = String(viewMonth + 1).padStart(2, "0");
    const dy = String(d).padStart(2, "0");
    onChange(`${viewYear}-${m}-${dy}`);
  };
  return (
    <View style={cal.wrap}>
      {mode === "day" && (
        <>
          <View style={cal.header}>
            <TouchableOpacity onPress={prevMonth} style={cal.navBtn}>
              <Text style={cal.navArrow}>‹</Text>
            </TouchableOpacity>
            <View style={cal.hCenter}>
              <TouchableOpacity
                onPress={() => setMode("month")}
                style={cal.pill}
              >
                <Text style={cal.hMonth}>{MONTHS_FULL[viewMonth]}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setMode("year")}
                style={[cal.pill, { marginLeft: 4 }]}
              >
                <Text style={cal.hYear}>{viewYear} ▾</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              onPress={nextMonth}
              style={cal.navBtn}
              disabled={atCur}
            >
              <Text style={[cal.navArrow, atCur && { color: T.border }]}>
                ›
              </Text>
            </TouchableOpacity>
          </View>
          <View style={cal.dowRow}>
            {DOW.map((d) => (
              <Text key={d} style={cal.dow}>
                {d}
              </Text>
            ))}
          </View>
          {rows.map((row, ri) => (
            <View key={ri} style={cal.row}>
              {Array(7)
                .fill(null)
                .map((_, ci) => {
                  const d = row[ci];
                  const dis = d ? isAfterMax(d) : false;
                  const sel = d ? isDaySel(d) : false;
                  const tod = d ? isToday(d) : false;
                  return (
                    <TouchableOpacity
                      key={ci}
                      style={[
                        cal.cell,
                        sel && cal.cellSel,
                        tod && !sel && cal.cellTod,
                      ]}
                      onPress={() => selectDay(d)}
                      disabled={!d || dis}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          cal.cellTxt,
                          sel && cal.cellTxtSel,
                          tod && !sel && { color: T.gold, fontWeight: "700" },
                          dis && { color: T.border },
                          !d && { color: "transparent" },
                        ]}
                      >
                        {d ?? "·"}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
            </View>
          ))}
        </>
      )}
      {mode === "month" && (
        <>
          <View style={cal.header}>
            <TouchableOpacity
              onPress={() => setViewYear((y) => y - 1)}
              style={cal.navBtn}
            >
              <Text style={cal.navArrow}>‹</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setMode("year")}>
              <Text style={cal.hMonth}>{viewYear} ▾</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setViewYear((y) => y + 1)}
              style={cal.navBtn}
              disabled={viewYear >= curYear}
            >
              <Text
                style={[
                  cal.navArrow,
                  viewYear >= curYear && { color: T.border },
                ]}
              >
                ›
              </Text>
            </TouchableOpacity>
          </View>
          <View style={cal.gridWrap}>
            {MONTHS_SHORT.map((m, i) => {
              const dis = viewYear === curYear && i > curMonth;
              const sel =
                selected &&
                selected.getFullYear() === viewYear &&
                selected.getMonth() === i;
              const cur = viewYear === curYear && i === curMonth;
              return (
                <TouchableOpacity
                  key={m}
                  style={[
                    cal.gridCell,
                    sel && cal.cellSel,
                    cur && !sel && cal.cellTod,
                  ]}
                  onPress={() => !dis && (setViewMonth(i), setMode("day"))}
                  disabled={dis}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      cal.gridTxt,
                      sel && cal.cellTxtSel,
                      cur && !sel && { color: T.gold, fontWeight: "700" },
                      dis && { color: T.border },
                    ]}
                  >
                    {m}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <TouchableOpacity onPress={() => setMode("day")} style={cal.todayBtn}>
            <Text style={cal.todayTxt}>← Back</Text>
          </TouchableOpacity>
        </>
      )}
      {mode === "year" && (
        <>
          <View style={cal.header}>
            <TouchableOpacity
              onPress={() => setViewYear(yearBase - 1)}
              style={cal.navBtn}
            >
              <Text style={cal.navArrow}>‹</Text>
            </TouchableOpacity>
            <Text style={cal.hMonth}>
              {yearBase} – {yearBase + 11}
            </Text>
            <TouchableOpacity
              onPress={() => setViewYear(yearBase + 12)}
              style={cal.navBtn}
              disabled={yearBase + 12 > curYear}
            >
              <Text
                style={[
                  cal.navArrow,
                  yearBase + 12 > curYear && { color: T.border },
                ]}
              >
                ›
              </Text>
            </TouchableOpacity>
          </View>
          <View style={cal.gridWrap}>
            {years.map((y) => {
              const dis = y > curYear;
              const sel = selected && selected.getFullYear() === y;
              const cur = y === curYear;
              return (
                <TouchableOpacity
                  key={y}
                  style={[
                    cal.gridCell,
                    sel && cal.cellSel,
                    cur && !sel && cal.cellTod,
                  ]}
                  onPress={() => !dis && (setViewYear(y), setMode("month"))}
                  disabled={dis}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      cal.gridTxt,
                      sel && cal.cellTxtSel,
                      cur && !sel && { color: T.gold, fontWeight: "700" },
                      dis && { color: T.border },
                    ]}
                  >
                    {y}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <TouchableOpacity
            onPress={() => setMode("month")}
            style={cal.todayBtn}
          >
            <Text style={cal.todayTxt}>← Back</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}
const cal = StyleSheet.create({
  wrap: {
    backgroundColor: T.surface,
    borderWidth: 1.5,
    borderColor: T.border,
    borderRadius: S.radius,
    padding: 10,
    marginTop: 6,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  hCenter: { flexDirection: "row", alignItems: "center" },
  pill: {
    backgroundColor: T.accentLight,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  hMonth: { fontSize: 13, fontWeight: "700", color: T.text },
  hYear: { fontSize: 12, fontWeight: "600", color: T.gold },
  navBtn: {
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  navArrow: { fontSize: 22, color: T.text, lineHeight: 26 },
  dowRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    marginBottom: 4,
  },
  dow: {
    width: 30,
    textAlign: "center",
    fontSize: 10,
    color: T.textMuted,
    fontWeight: "600",
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-around",
    marginBottom: 2,
  },
  cell: {
    width: 30,
    height: 28,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  cellSel: { backgroundColor: T.gold },
  cellTod: { backgroundColor: T.goldLight },
  cellTxt: { fontSize: 12, color: T.text },
  cellTxtSel: { color: "#fff", fontWeight: "700" },
  todayBtn: {
    marginTop: 8,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: T.accentLight,
  },
  todayTxt: { fontSize: 11, color: T.textSub, fontWeight: "600" },
  gridWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-around",
    rowGap: 6,
    paddingBottom: 4,
  },
  gridCell: {
    width: "22%",
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: "center",
  },
  gridTxt: { fontSize: 13, color: T.text, fontWeight: "500" },
});

// ── Stock Status ──────────────────────────────────────────────────────────────
function stockStatus(purchased, used) {
  const remaining = purchased - used;
  if (remaining <= 0)
    return { label: "Out of Stock", color: T.surface, bg: T.red };
  if (remaining <= 2)
    return { label: "Low Stock", color: T.black, bg: T.yellow };
  return { label: "In Stock", color: T.black, bg: T.greenLight };
}

// ── Smart kg/g formatter ──────────────────────────────────────────────────────
function fmtKg(kg) {
  if (kg === null || kg === undefined) return "";
  const n = parseFloat(kg);
  if (isNaN(n)) return "";
  if (Math.abs(n) < 1) return `${(n * 1000).toFixed(0)} g`;
  return `${n.toFixed(2)} kg`;
}

// ── Usage Detail Card ─────────────────────────────────────────────────────────
function UsageDetailCard({ record }) {
  const fmtDate = (d) => {
    try {
      return new Date(d + "T00:00:00").toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    } catch {
      return d;
    }
  };
  const isSample = record.isSample || record.category === "Sample";
  // FIFO records may have drawn only part of their total from this batch.
  const fromBatch =
    isAllocatedUsage(record) && typeof record.quantityFromBatch === "number"
      ? record.quantityFromBatch
      : null;
  const isPartial =
    fromBatch !== null &&
    Math.abs(fromBatch - (record.totalOilUsed ?? 0)) > 1e-6;
  // Bottles filled from THIS batch (e.g. 350 g at 50 g/bottle → 7 of 40).
  const bottlesFromBatch =
    isPartial && typeof record.bottlesFromBatch === "number"
      ? record.bottlesFromBatch
      : null;
  const fmtBottles = (n) =>
    `${Number.isInteger(n) ? n : n.toFixed(2).replace(/\.?0+$/, "")} ${n === 1 ? "BOTTLE" : "BOTTLES"}`;

  const renderTagWithHeading = (heading, value) => {
    if (!value) return null;
    return (
      <View style={udc.tagColumn}>
        <Text style={udc.tagHeading}>{heading}</Text>
        <View style={udc.tag}>
          <Text style={udc.tagTxt}>{value}</Text>
        </View>
      </View>
    );
  };

  return (
    <View style={udc.card}>
      <View style={udc.header}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text style={udc.variantName}>{record.client?.toUpperCase()}</Text>
            {isSample && (
              <View style={udc.sampleBadge}>
                <Text style={udc.sampleBadgeTxt}>🧪 Sample</Text>
              </View>
            )}
          </View>
          <Text style={udc.meta}>{fmtDate(record.date)}</Text>
        </View>
        <View style={udc.oilUsedBox}>
          <Text style={[udc.oilUsedValue, isSample && { color: T.green }]}>
            {fmtKg(fromBatch ?? record.totalOilUsed)}
          </Text>
          <Text style={udc.oilUsedLabel}>
            {isPartial
              ? `from this batch · ${fmtKg(record.totalOilUsed)} total (FIFO)`
              : "oil used"}
          </Text>
        </View>
      </View>

      <View style={udc.tagsRow}>
        {renderTagWithHeading("Variant", record.variantName?.toUpperCase())}
        {renderTagWithHeading("Category", record.category?.toUpperCase())}
        {renderTagWithHeading("Size", record.size ? `${record.size} ML` : null)}
        {renderTagWithHeading(
          "Qty/Bottle",
          record.qtyPerBottle ? `${record.qtyPerBottle} GRAMS` : null,
        )}
        {bottlesFromBatch !== null
          ? renderTagWithHeading(
              "Bottles (this batch)",
              `${fmtBottles(bottlesFromBatch)} OF ${record.noOfBottles ?? "?"}`,
            )
          : renderTagWithHeading(
              "No. Bottles",
              record.noOfBottles ? fmtBottles(record.noOfBottles) : null,
            )}
        {record.remarks &&
          renderTagWithHeading("Remarks", `📝 ${record.remarks.toUpperCase()}`)}
      </View>

      {record.createdByName && (
        <Text style={udc.addedBy}>Added by {record.createdByName}</Text>
      )}
    </View>
  );
}

const udc = StyleSheet.create({
  card: {
    backgroundColor: T.accentLight,
    borderRadius: S.radius,
    padding: 10,
    marginBottom: 10,
    borderLeftWidth: 3,
    borderLeftColor: T.gold,
  },
  header: { flexDirection: "row", alignItems: "flex-start", marginBottom: 6 },
  variantName: { fontSize: 13, fontWeight: "700", color: T.text },
  meta: { fontSize: 11, color: T.textSub, marginTop: 2 },
  oilUsedBox: { alignItems: "flex-end" },
  oilUsedValue: { fontSize: 14, fontWeight: "700", color: T.red },
  oilUsedLabel: { fontSize: 10, color: T.textMuted, marginTop: 1 },
  tagsRow: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 4 },
  tagColumn: { flexDirection: "column", alignItems: "center" },
  tag: {
    backgroundColor: T.surface,
    borderRadius: 5,
    paddingHorizontal: 7,
    paddingVertical: 3,
    marginTop: 2,
  },
  tagTxt: { fontSize: 10, color: T.textSub, fontWeight: "600" },
  tagHeading: { fontSize: 9, color: T.textMuted, fontWeight: "700" },
  sampleBadge: {
    backgroundColor: T.greenLight,
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  sampleBadgeTxt: { fontSize: 10, color: T.green, fontWeight: "700" },
  addedBy: {
    fontSize: 10,
    color: T.textMuted,
    fontStyle: "italic",
    marginTop: 2,
  },
});

// ── Usage Modal ───────────────────────────────────────────────────────────────
function UsageModal({ item, visible, onClose, fmtDate }) {
  if (!item) return null;
  const sortedRecords = item.usageRecords
    .slice()
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={um.overlay}>
        <SafeAreaView style={um.container}>
          <View style={um.header}>
            <View style={{ flex: 1 }}>
              <Text style={um.oilName}>{item.oilName.toUpperCase()}</Text>
              {item.fragranceCode ? (
                <View style={styles.codePill}>
                  <Text style={styles.codePillTxt}>
                    Frag Code: {item.fragranceCode}
                  </Text>
                </View>
              ) : null}
              <Text style={um.batchInfo}>{item.supplier.toUpperCase()}</Text>
              <Text style={um.batchInfo}>Batch# {item.batchNumber}</Text>
              <Text style={um.batchInfo}>{fmtDate(item.date)} </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={um.closeBtn}
              activeOpacity={0.7}
            >
              <Text style={um.closeBtnTxt}>✕</Text>
            </TouchableOpacity>
          </View>
          <View style={um.summaryStrip}>
            {[
              { label: "Purchased", value: fmtKg(item.quantityPurchased) },
              { label: "Used", value: fmtKg(item.totalUsed) },
              { label: "Remaining", value: fmtKg(item.remaining) },
            ].map((m) => (
              <View key={m.label} style={um.summaryItem}>
                <Text
                  style={[
                    um.summaryValue,
                    m.label === "Remaining" &&
                      item.remaining <= 0 && { color: T.red },
                  ]}
                >
                  {m.value}
                </Text>
                <Text style={um.summaryLabel}>{m.label}</Text>
              </View>
            ))}
          </View>
          <View style={um.sectionHeader}>
            <Text style={um.sectionTitle}>Usage Records</Text>
            <View style={um.recordCountBadge}>
              <Text style={um.recordCountTxt}>{item.usageRecords.length}</Text>
            </View>
          </View>
          <ScrollView
            style={um.scroll}
            contentContainerStyle={um.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {sortedRecords.length === 0 ? (
              <View style={um.emptyWrap}>
                <Text style={um.emptyIcon}>📭</Text>
                <Text style={um.emptyText}>No usage records yet</Text>
              </View>
            ) : (
              sortedRecords.map((u, idx) => (
                <UsageDetailCard key={u.id ?? idx} record={u} />
              ))
            )}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
const um = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "flex-end",
  },
  container: {
    height: "80%",
    backgroundColor: T.bg,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
    backgroundColor: T.surface,
  },
  oilName: {
    fontSize: 17,
    fontWeight: "800",
    color: T.text,
    letterSpacing: 0.3,
  },
  batchInfo: { fontSize: 12, color: T.textSub, marginTop: 3 },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: T.accentLight,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 10,
  },
  closeBtnTxt: {
    fontSize: 14,
    color: T.textSub,
    fontWeight: "700",
    lineHeight: 18,
  },
  summaryStrip: {
    flexDirection: "row",
    backgroundColor: T.surface,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
    paddingVertical: 10,
    paddingHorizontal: 16,
    gap: 8,
  },
  summaryItem: {
    flex: 1,
    backgroundColor: T.accentLight,
    borderRadius: S.radius,
    paddingVertical: 8,
    alignItems: "center",
  },
  summaryValue: { fontSize: 15, fontWeight: "700", color: T.text },
  summaryLabel: {
    fontSize: 12,
    color: T.textSub,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: 2,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    gap: 8,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: T.textSub,
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  recordCountBadge: {
    backgroundColor: T.gold,
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  recordCountTxt: { fontSize: 11, color: "#fff", fontWeight: "800" },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 16, paddingBottom: 32 },
  emptyWrap: { alignItems: "center", paddingVertical: 48 },
  emptyIcon: { fontSize: 36, marginBottom: 10 },
  emptyText: { fontSize: 14, color: T.textMuted, fontStyle: "italic" },
  codePill: {
    backgroundColor: T.accentLight,
    borderRadius: 5,
    paddingHorizontal: 7,
    paddingVertical: 2,
    alignSelf: "flex-start",
  },
  codePillTxt: {
    fontSize: 10,
    color: T.textSub,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
});

// ── Reminder Row ──────────────────────────────────────────────────────────────
function ReminderRow({
  item,
  doneMap,
  isLoggedIn,
  isMaster,
  onMarkDone,
  onUnmarkDone,
  inDoneSection,
  siblingBatches = [],
}) {
  const isOut = item.status?.label === "Out of Stock";
  const entry = doneMap[item.id];
  const isDone = !!entry;

  const handlePress = () => {
    if (!isLoggedIn) return;
    if (isDone) {
      if (isMaster) onUnmarkDone(item);
      return;
    }
    onMarkDone(item, siblingBatches);
  };

  return (
    <TouchableOpacity
      onPress={handlePress}
      activeOpacity={isLoggedIn && (!isDone || isMaster) ? 0.7 : 1}
      style={[rm.row, isOut ? rm.rowOut : rm.rowLow, isDone && rm.rowStruck]}
    >
      <View
        style={[
          rm.accentBar,
          { backgroundColor: isDone ? T.green : isOut ? T.red : T.yellow },
        ]}
      />

      <View style={{ flex: 1 }}>
        <View style={rm.rowHeader}>
          <Text style={[rm.oilName, isDone && rm.textStruck]} numberOfLines={1}>
            {item.oilName.toUpperCase()}
          </Text>
          <View
            style={[
              rm.statusPill,
              { backgroundColor: isDone ? T.green : isOut ? T.red : T.yellow },
            ]}
          >
            <Text
              style={[
                rm.statusPillTxt,
                { color: isDone ? "#fff" : isOut ? "#fff" : T.black },
              ]}
            >
              {isDone ? "✓ Done" : isOut ? "❌ Out of Stock" : "⚠️ Low Stock"}
            </Text>
          </View>
        </View>

        <Text style={[rm.sub, isDone && rm.textStruck]} numberOfLines={1}>
          {item.supplier.toUpperCase()} · Batch# {item.batchNumber}
        </Text>
        <Text style={[rm.remaining, isDone && rm.textStruck]}>
          {fmtKg(item.remaining)} remaining
        </Text>

        {/* ADD THIS: sibling batch notice */}
        {siblingBatches.length > 0 && !isDone && (
          <View style={rm.siblingNotice}>
            <Text style={rm.siblingNoticeHeader}>
              ✅ {siblingBatches.length} healthy batch
              {siblingBatches.length > 1 ? "es" : ""} already available:
            </Text>
            {siblingBatches.map((s) => (
              <Text key={s.id} style={rm.siblingNoticeRow}>
                • Batch# {s.batchNumber} · {fmtKg(s.remaining)} left
              </Text>
            ))}
          </View>
        )}

        {isDone && entry?.doneBy && (
          <Text style={rm.doneByTxt}>
            Ordered by {entry.doneBy}
            {isMaster ? "  ·  Tap to revert" : ""}
          </Text>
        )}

        {!isLoggedIn && !isDone && (
          <Text style={rm.viewOnlyHint}>Sign in to mark as ordered</Text>
        )}
      </View>

      {isDone && entry?.initials ? (
        <View style={[rm.initialsBox, isMaster && { backgroundColor: T.red }]}>
          {isMaster ? (
            <Text style={rm.initialsTxt}>↩</Text>
          ) : (
            <Text style={rm.initialsTxt}>{entry.initials}</Text>
          )}
        </View>
      ) : (
        <View style={[rm.checkbox, isDone && rm.checkboxDone]}>
          {isDone && <Text style={rm.checkmark}>✓</Text>}
        </View>
      )}
    </TouchableOpacity>
  );
}

const rm = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: S.radius,
    marginBottom: 10,
    overflow: "hidden",
    backgroundColor: T.surface,
    borderWidth: 1,
    borderColor: T.border,
  },
  rowOut: { borderColor: T.red + "60" },
  rowLow: { borderColor: T.yellow + "80" },
  rowStruck: { opacity: 0.45 },
  accentBar: { width: 4, alignSelf: "stretch" },
  rowHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 3,
    paddingTop: 12,
    paddingRight: 12,
    paddingLeft: 12,
  },
  oilName: {
    fontSize: 14,
    fontWeight: "800",
    color: T.text,
    flex: 1,
    letterSpacing: 0.2,
  },
  textStruck: { textDecorationLine: "line-through", color: T.textMuted },
  sub: {
    fontSize: 11,
    color: T.textSub,
    paddingHorizontal: 12,
    marginBottom: 2,
  },
  remaining: {
    fontSize: 11,
    color: T.textMuted,
    paddingHorizontal: 12,
    paddingBottom: 12,
    fontStyle: "italic",
  },
  statusPill: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  statusPillTxt: { fontSize: 10, fontWeight: "700" },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: T.border,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  checkboxDone: { backgroundColor: T.green, borderColor: T.green },
  checkmark: { fontSize: 12, color: "#fff", fontWeight: "800" },
  initialsBox: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: T.gold,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  initialsTxt: {
    fontSize: 10,
    fontWeight: "800",
    color: "#fff",
    letterSpacing: 0.3,
  },
  doneByTxt: {
    fontSize: 10,
    color: T.green,
    fontStyle: "italic",
    paddingHorizontal: 12,
    paddingBottom: 10,
    marginTop: 2,
  },
  viewOnlyHint: {
    fontSize: 10,
    color: T.textMuted,
    fontStyle: "italic",
    paddingHorizontal: 12,
    paddingBottom: 10,
    marginTop: 2,
  },
  siblingNotice: {
    marginHorizontal: 12,
    marginBottom: 10,
    marginTop: 2,
    backgroundColor: "#e8f5e9", // or T.greenLight
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderLeftWidth: 3,
    borderLeftColor: T.green,
  },
  siblingNoticeTxt: {
    fontSize: 11,
    color: T.green,
    fontWeight: "600",
    lineHeight: 16,
  },
  siblingNotice: {
    marginHorizontal: 12,
    marginBottom: 10,
    marginTop: 2,
    backgroundColor: T.greenLight,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderLeftWidth: 3,
    borderLeftColor: T.green,
    gap: 3,
  },
  siblingNoticeHeader: {
    fontSize: 11,
    color: T.green,
    fontWeight: "700",
    marginBottom: 2,
  },
  siblingNoticeRow: {
    fontSize: 11,
    color: T.green,
    fontWeight: "500",
    lineHeight: 16,
  },
});

// ── Reminder Modal ────────────────────────────────────────────────────────────
function ReminderModal({ visible, onClose, alertItems, summary }) {
  const { user, initials, displayName, isMaster } = useAuth();
  const isLoggedIn = !!user;

  const [doneMap, setDoneMap] = useState({});
  const [loaded, setLoaded] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [modalStatusFilter, setModalStatusFilter] = useState(null);

  React.useEffect(() => {
    if (!visible) return;
    setLoaded(false);
    setModalStatusFilter(null);
    loadDoneMap().then((map) => {
      setDoneMap(map);
      setLoaded(true);
    });
  }, [visible]);

  const findSiblingBatches = (item) =>
    summary
      .filter(
        (s) =>
          s.id !== item.id &&
          s.oilName?.trim().toLowerCase() ===
            item.oilName?.trim().toLowerCase() &&
          s.supplier?.trim().toLowerCase() ===
            item.supplier?.trim().toLowerCase() &&
          s.remaining > 0 &&
          s.status?.label === "In Stock",
      )
      .sort((a, b) => b.remaining - a.remaining); // most stock first

  const handleMarkDone = useCallback(
    (item, siblingBatches = []) => {
      const siblingMsg =
        siblingBatches.length > 0
          ? `\n\n⚠️ Note: ${siblingBatches.length} healthy batch${siblingBatches.length > 1 ? "es" : ""} of this oil already exist:\n` +
            siblingBatches
              .map(
                (s) => `• Batch# ${s.batchNumber} · ${fmtKg(s.remaining)} left`,
              )
              .join("\n") +
            `\n\nYou may not need to reorder.`
          : "";

      Alert.alert(
        "Mark as Ordered?",
        `Mark "${item.oilName.toUpperCase()}" (Batch# ${item.batchNumber}) as ordered?${siblingMsg}`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Yes, Ordered",
            onPress: async () => {
              const entry = {
                doneBy: displayName ?? "Unknown",
                initials: initials ?? "?",
                doneAt: new Date().toISOString(),
              };
              setDoneMap((m) => ({ ...m, [item.id]: entry }));
              await markDone(
                item.id,
                displayName ?? "Unknown",
                initials ?? "?",
              );
            },
          },
        ],
      );
    },
    [displayName, initials],
  );

  const handleUnmarkDone = useCallback((item) => {
    Alert.alert(
      "Revert Order?",
      `Revert "${item.oilName.toUpperCase()}" (Batch# ${item.batchNumber}) back to pending?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Yes, Revert",
          style: "destructive",
          onPress: async () => {
            setDoneMap((m) => {
              const next = { ...m };
              delete next[item.id];
              return next;
            });
            await unmarkDone(item.id);
          },
        },
      ],
    );
  }, []);

  if (!loaded) return null;

  const allActive = alertItems
    .filter((i) => !doneMap[i.id])
    .sort((a, b) => a.oilName.localeCompare(b.oilName));

  const done = alertItems
    .filter((i) => !!doneMap[i.id])
    .sort((a, b) => a.oilName.localeCompare(b.oilName));

  const active =
    modalStatusFilter === "Out of Stock"
      ? allActive.filter((i) => i.status?.label === "Out of Stock")
      : modalStatusFilter === "Low Stock"
        ? allActive.filter((i) => i.status?.label === "Low Stock")
        : [
            ...allActive.filter((i) => i.status?.label === "Out of Stock"), // already alpha sorted within group
            ...allActive.filter((i) => i.status?.label === "Low Stock"),
          ];

  const outCount = allActive.filter(
    (i) => i.status?.label === "Out of Stock",
  ).length;
  const lowCount = allActive.filter(
    (i) => i.status?.label === "Low Stock",
  ).length;

  // When "Done" pill active, show done items in main body; hide the done toggle
  const showingDoneOnly = modalStatusFilter === "Done";
  const mainItems = showingDoneOnly ? done : active;

  const handlePillPress = (status) => {
    setModalStatusFilter((f) => (f === status ? null : status));
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={rmod.overlay}>
        <SafeAreaView style={rmod.container}>
          {/* Header */}
          <View style={rmod.header}>
            <View
              style={{ flex: 1, flexDirection: "row", alignItems: "center" }}
            >
              <Ionicons name="notifications" size={18} color={T.red} />
              <Text style={[rmod.title, { marginLeft: 6 }]}>
                Purchase Reminders
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={rmod.closeBtn}
              activeOpacity={0.7}
            >
              <Text style={rmod.closeBtnTxt}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* View-only banner when logged out */}
          {!isLoggedIn && (
            <View style={rmod.viewOnlyBanner}>
              <Text style={rmod.viewOnlyBannerTxt}>
                👁 View-only — sign in to mark items as ordered
              </Text>
            </View>
          )}

          {/* Tappable summary pills */}
          {alertItems.length > 0 && (
            <View style={rmod.pillRow}>
              <TouchableOpacity
                style={[
                  rmod.pill,
                  { backgroundColor: T.redLight, borderColor: T.red + "40" },
                  modalStatusFilter === "Out of Stock" && rmod.pillActive,
                ]}
                onPress={() => handlePillPress("Out of Stock")}
                activeOpacity={0.7}
              >
                <Text style={[rmod.pillTxt, { color: T.red }]}>
                  ❌ {outCount} Out of Stock
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  rmod.pill,
                  {
                    backgroundColor: T.amberLight ?? T.goldLight,
                    borderColor: T.yellow + "60",
                  },
                  modalStatusFilter === "Low Stock" && rmod.pillActive,
                ]}
                onPress={() => handlePillPress("Low Stock")}
                activeOpacity={0.7}
              >
                <Text style={[rmod.pillTxt, { color: T.amber ?? T.gold }]}>
                  ⚠️ {lowCount} Low Stock
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  rmod.pill,
                  {
                    backgroundColor: T.greenLight,
                    borderColor: T.green + "40",
                  },
                  modalStatusFilter === "Done" && rmod.pillActive,
                ]}
                onPress={() => handlePillPress("Done")}
                activeOpacity={0.7}
              >
                <Text style={[rmod.pillTxt, { color: T.green }]}>
                  ✓ {done.length} Done
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Active filter bar */}
          {modalStatusFilter && (
            <View style={rmod.filterBar}>
              <Text style={rmod.filterBarLabel}>Showing: </Text>
              <Text style={rmod.filterBarValue}>{modalStatusFilter}</Text>
              <TouchableOpacity
                onPress={() => setModalStatusFilter(null)}
                style={rmod.filterBarClear}
              >
                <Text style={rmod.filterBarClearTxt}>Clear ✕</Text>
              </TouchableOpacity>
            </View>
          )}

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={rmod.content}
            showsVerticalScrollIndicator={false}
          >
            {alertItems.length === 0 ? (
              <View style={rmod.emptyWrap}>
                <Text style={rmod.emptyIcon}>✅</Text>
                <Text style={rmod.emptyTitle}>All stocked up!</Text>
                <Text style={rmod.emptyText}>
                  No batches are low or out of stock right now.
                </Text>
              </View>
            ) : (
              <>
                {/* Main items (active or done-only depending on filter) */}
                <Text style={rmod.sectionLabel}>
                  {showingDoneOnly ? "ORDERED / DONE" : "TO REORDER"}
                </Text>
                {mainItems.length === 0 ? (
                  <View style={rmod.emptyFilterWrap}>
                    <Text style={rmod.emptyFilterTxt}>
                      No items match this filter
                    </Text>
                  </View>
                ) : (
                  mainItems.map((item) => (
                    <ReminderRow
                      key={item.id}
                      item={item}
                      doneMap={doneMap}
                      isLoggedIn={isLoggedIn}
                      isMaster={isMaster}
                      onMarkDone={handleMarkDone}
                      onUnmarkDone={handleUnmarkDone}
                      siblingBatches={findSiblingBatches(item)}
                    />
                  ))
                )}

                {/* Done toggle section (hidden when "Done" pill is active) */}
                {!showingDoneOnly && done.length > 0 && (
                  <>
                    <TouchableOpacity
                      style={rmod.doneToggle}
                      onPress={() => setShowDone((v) => !v)}
                      activeOpacity={0.7}
                    >
                      <Text style={rmod.doneToggleTxt}>
                        {showDone ? "▾" : "▸"} {done.length} ordered / done
                      </Text>
                    </TouchableOpacity>
                    {showDone &&
                      done.map((item) => (
                        <ReminderRow
                          key={item.id}
                          item={item}
                          doneMap={doneMap}
                          isLoggedIn={isLoggedIn}
                          isMaster={isMaster}
                          onMarkDone={handleMarkDone}
                          onUnmarkDone={handleUnmarkDone}
                          inDoneSection
                        />
                      ))}
                  </>
                )}
              </>
            )}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const rmod = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "flex-end",
  },
  container: {
    height: "80%",
    backgroundColor: T.bg,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
    backgroundColor: T.surface,
    alignItems: "center",
  },
  title: { fontSize: 17, fontWeight: "800", color: T.text },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: T.accentLight,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 10,
  },
  closeBtnTxt: {
    fontSize: 14,
    color: T.textSub,
    fontWeight: "700",
    lineHeight: 18,
  },
  pillRow: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: T.surface,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
    flexWrap: "wrap",
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  pillActive: { borderWidth: 2, borderColor: T.gold },
  pillTxt: { fontSize: 12, fontWeight: "700" },
  filterBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: T.accentLight,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
    gap: 6,
  },
  filterBarLabel: {
    fontSize: 11,
    color: T.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  filterBarValue: { fontSize: 12, fontWeight: "700", color: T.text, flex: 1 },
  filterBarClear: {
    backgroundColor: T.goldLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  filterBarClearTxt: { fontSize: 11, color: T.gold, fontWeight: "600" },
  content: { padding: 16, paddingBottom: 40 },
  emptyWrap: { alignItems: "center", paddingVertical: 56 },
  emptyIcon: { fontSize: 48, marginBottom: 12 },
  emptyTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: T.text,
    marginBottom: 6,
  },
  emptyText: { fontSize: 13, color: T.textMuted, textAlign: "center" },
  emptyFilterWrap: { alignItems: "center", paddingVertical: 24 },
  emptyFilterTxt: { fontSize: 13, color: T.textMuted, fontStyle: "italic" },
  sectionLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: T.textMuted,
    letterSpacing: 1,
    marginBottom: 10,
    textTransform: "uppercase",
  },
  doneToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    marginBottom: 8,
    borderTopWidth: 1,
    borderTopColor: T.border,
  },
  doneToggleTxt: { fontSize: 12, fontWeight: "600", color: T.textSub },
  viewOnlyBanner: {
    backgroundColor: T.accentLight,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  viewOnlyBannerTxt: { fontSize: 12, color: T.textSub, fontStyle: "italic" },
});

// ── Dropdown Filter ───────────────────────────────────────────────────────────
function DropdownFilter({ label, options, selected, onToggle }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const searchRef = useRef(null);
  const filteredOpts = options.filter((o) =>
    o.toLowerCase().includes(search.toLowerCase()),
  );
  const count = selected.length;

  return (
    <View style={dd.wrap}>
      <View style={dd.labelRow}>
        <Text style={fp.label}>{label}</Text>
        {count > 0 && (
          <View style={dd.badge}>
            <Text style={dd.badgeTxt}>{count}</Text>
          </View>
        )}
      </View>

      <TouchableOpacity
        style={[dd.trigger, open && dd.triggerOpen]}
        onPress={() => {
          setOpen((v) => !v);
          setSearch("");
        }}
        activeOpacity={0.8}
      >
        <Text style={[dd.triggerTxt, count === 0 && dd.placeholder]}>
          {count > 0 ? `${count} selected` : `Select ${label.toLowerCase()}…`}
        </Text>
        <Text style={[dd.arrow, open && dd.arrowOpen]}>▾</Text>
      </TouchableOpacity>

      {open && (
        <View style={dd.menu}>
          <View style={dd.searchWrap}>
            <Text style={dd.searchIcon}>🔍</Text>
            <TextInput
              ref={searchRef}
              value={search}
              onChangeText={setSearch}
              placeholder={`Search ${label.toLowerCase()}…`}
              placeholderTextColor={T.textMuted}
              style={dd.searchInput}
              autoFocus
              autoCorrect={false}
              autoCapitalize="none"
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              returnKeyType="done"
              onSubmitEditing={() => Keyboard.dismiss()}
            />
            {search ? (
              <TouchableOpacity onPress={() => setSearch("")}>
                <Text style={dd.searchClear}>✕</Text>
              </TouchableOpacity>
            ) : null}
            {searchFocused ? (
              <TouchableOpacity
                onPress={() => {
                  Keyboard.dismiss();
                  setSearchFocused(false);
                  setOpen(false);
                  setSearch("");
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={dd.kbDoneBtn}
              >
                <Text style={dd.kbDoneTxt}>Done</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <ScrollView
            style={dd.list}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
          >
            {filteredOpts.length === 0 ? (
              <Text style={dd.empty}>No results for "{search}"</Text>
            ) : (
              filteredOpts.map((opt) => {
                const isSel = selected.includes(opt);
                return (
                  <TouchableOpacity
                    key={opt}
                    style={[dd.item, isSel && dd.itemSelected]}
                    onPress={() => onToggle(opt)}
                    activeOpacity={0.7}
                  >
                    <View style={[dd.itemCheck, isSel && dd.itemCheckSelected]}>
                      {isSel && <Text style={dd.itemCheckMark}>✓</Text>}
                    </View>
                    <Text
                      style={[dd.itemTxt, isSel && dd.itemTxtSelected]}
                      numberOfLines={1}
                    >
                      {opt.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        </View>
      )}

      {/* Selected chips below trigger */}
      {selected.length > 0 && (
        <View style={dd.chips}>
          {selected.map((s) => (
            <TouchableOpacity
              key={s}
              style={dd.chip}
              onPress={() => onToggle(s)}
              activeOpacity={0.7}
            >
              <Text style={dd.chipTxt} numberOfLines={1}>
                {s.toUpperCase()}
              </Text>
              <Text style={dd.chipX}> ✕</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

const dd = StyleSheet.create({
  wrap: { marginBottom: 18 },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  badge: {
    backgroundColor: T.gold,
    borderRadius: 10,
    minWidth: 20,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  badgeTxt: { fontSize: 10, color: "#fff", fontWeight: "800" },
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: T.surface,
    borderWidth: 1.5,
    borderColor: T.borderDark,
    borderRadius: S.radius,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 8,
  },
  triggerOpen: { borderColor: T.gold },
  triggerTxt: { flex: 1, fontSize: 13, color: T.text },
  placeholder: { color: T.textMuted },
  arrow: { fontSize: 12, color: T.textMuted },
  arrowOpen: { transform: [{ rotate: "180deg" }] },
  menu: {
    backgroundColor: T.surface,
    borderWidth: 1.5,
    borderColor: T.gold,
    borderRadius: S.radius,
    marginTop: 4,
    overflow: "hidden",
    maxHeight: 260,
  },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: T.border,
    paddingHorizontal: 10,
    gap: 6,
  },
  searchIcon: { fontSize: 13 },
  searchInput: { flex: 1, paddingVertical: 9, fontSize: 13, color: T.text },
  searchClear: { fontSize: 13, color: T.textMuted, paddingLeft: 6 },
  kbDoneBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: T.accentLight,
    marginLeft: 2,
  },
  kbDoneTxt: { fontSize: 12, fontWeight: "700", color: T.gold },
  list: { maxHeight: 180 },
  item: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  itemSelected: { backgroundColor: T.goldLight },
  itemCheck: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: T.border,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  itemCheckSelected: { backgroundColor: T.gold, borderColor: T.gold },
  itemCheckMark: { fontSize: 11, color: "#fff", fontWeight: "700" },
  itemTxt: { fontSize: 13, color: T.text, flex: 1 },
  itemTxtSelected: { fontWeight: "600", color: T.text },
  empty: {
    padding: 14,
    fontSize: 12,
    color: T.textMuted,
    textAlign: "center",
    fontStyle: "italic",
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 5, marginTop: 7 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
    backgroundColor: T.goldLight,
    borderWidth: 1,
    borderColor: T.gold + "50",
  },
  chipTxt: { fontSize: 11, color: T.gold, fontWeight: "600", maxWidth: 120 },
  chipX: { fontSize: 10, color: T.gold, fontWeight: "700" },
});

// ── Filter Panel ──────────────────────────────────────────────────────────────
function FilterPanel({
  filters,
  setFilters,
  clients,
  oils,
  suppliers,
  status,
  onClose,
  onClear,
}) {
  const [activeCal, setActiveCal] = useState(null);
  const [sections, setSections] = useState({
    status: true,
    supplier: true,
    oil: false,
    client: false,
    date: false,
  });
  const set = (k, v) => setFilters((f) => ({ ...f, [k]: v }));
  const fmtDate = (d) =>
    d
      ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
      : null;
  const today = new Date().toISOString().slice(0, 10);

  const toggle = (key, val) =>
    setFilters((f) => ({
      ...f,
      [key]: f[key].includes(val)
        ? f[key].filter((x) => x !== val)
        : [...f[key], val],
    }));

  const activeCount = [
    filters.search,
    filters.status && filters.status !== "all" ? filters.status : "",
    ...filters.supplier,
    ...filters.oil,
    ...filters.client,
    filters.dateFrom,
    filters.dateTo,
  ].filter(Boolean).length;

  const STATUS_OPTIONS = [
    {
      key: "all",
      label: "All",
      bg: T.accentLight,
      color: T.textSub,
      border: T.border,
    },
    {
      key: "in",
      label: "In Stock",
      bg: T.greenLight,
      color: T.green,
      border: T.green + "50",
    },
    {
      key: "low",
      label: "Low Stock",
      bg: T.goldLight,
      color: T.gold,
      border: T.gold + "50",
    },
    {
      key: "out",
      label: "Out of Stock",
      bg: T.redLight,
      color: T.red,
      border: T.red + "50",
    },
  ];

  const toggleSection = (key) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setSections((s) => {
      const nextOpen = !s[key];
      if (key === "date" && !nextOpen) setActiveCal(null);
      return { ...s, [key]: nextOpen };
    });
  };

  const Section = ({ id, title, children, right }) => {
    const open = !!sections[id];
    return (
      <View style={fp.sectionWrap}>
        <TouchableOpacity
          onPress={() => toggleSection(id)}
          style={fp.sectionHeader}
          activeOpacity={0.7}
        >
          <Text style={fp.sectionTitle}>{title}</Text>
          <View style={fp.sectionHeaderRight}>
            {right ? <View style={{ marginRight: 8 }}>{right}</View> : null}
            <Text style={[fp.sectionChevron, open && fp.sectionChevronOpen]}>
              ▾
            </Text>
          </View>
        </TouchableOpacity>
        {open ? <View style={fp.sectionBody}>{children}</View> : null}
      </View>
    );
  };

  return (
    <View style={fp.panel}>
      <View style={fp.header}>
        <Text style={fp.title}>
          Filters
          {activeCount > 0 && (
            <Text style={fp.badge}> {activeCount} active</Text>
          )}
        </Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <TouchableOpacity onPress={onClear} style={fp.clearBtn}>
            <Text style={fp.clearTxt}>Clear all</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onClose} style={fp.closeBtn}>
            <Text style={fp.closeTxt}>Done</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: 120 }}
      >
        <Section
          id="status"
          title="Status"
          right={
            filters.status && filters.status !== "all" ? (
              <View style={fp.sectionPill}>
                <Text style={fp.sectionPillTxt}>
                  {STATUS_LABEL_MAP[filters.status] ?? filters.status}
                </Text>
              </View>
            ) : null
          }
        >
          <View style={fp.statusRow}>
            {STATUS_OPTIONS.map(({ key, label, bg, color, border }) => (
              <TouchableOpacity
                key={key}
                style={[
                  fp.statusChip,
                  { backgroundColor: bg, borderColor: border },
                  (filters.status ?? "all") === key && fp.statusChipActive,
                ]}
                onPress={() => set("status", key)}
                activeOpacity={0.7}
              >
                <Text style={[fp.statusChipTxt, { color }]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </Section>

        <Section
          id="supplier"
          title="Supplier"
          right={
            filters.supplier?.length ? (
              <View style={fp.sectionPill}>
                <Text style={fp.sectionPillTxt}>
                  {filters.supplier.length} selected
                </Text>
              </View>
            ) : null
          }
        >
          <DropdownFilter
            label="Supplier"
            options={suppliers}
            selected={filters.supplier}
            onToggle={(val) => toggle("supplier", val)}
          />
        </Section>

        <Section
          id="oil"
          title="Oil Name"
          right={
            filters.oil?.length ? (
              <View style={fp.sectionPill}>
                <Text style={fp.sectionPillTxt}>
                  {filters.oil.length} selected
                </Text>
              </View>
            ) : null
          }
        >
          <DropdownFilter
            label="Oil Name"
            options={oils}
            selected={filters.oil}
            onToggle={(val) => toggle("oil", val)}
          />
        </Section>

        <Section
          id="client"
          title="Client"
          right={
            filters.client?.length ? (
              <View style={fp.sectionPill}>
                <Text style={fp.sectionPillTxt}>
                  {filters.client.length} selected
                </Text>
              </View>
            ) : null
          }
        >
          <DropdownFilter
            label="Client"
            options={clients}
            selected={filters.client}
            onToggle={(val) => toggle("client", val)}
          />
        </Section>

        <Section
          id="date"
          title="Date Range"
          right={
            filters.dateFrom || filters.dateTo ? (
              <View style={fp.sectionPill}>
                <Text style={fp.sectionPillTxt}>Active</Text>
              </View>
            ) : null
          }
        >
          <View style={fp.dateRow}>
            <TouchableOpacity
              style={fp.dateTrigger}
              onPress={() => setActiveCal(activeCal === "from" ? null : "from")}
              activeOpacity={0.7}
            >
              <Text
                style={[
                  fp.dateTriggerTxt,
                  !filters.dateFrom && { color: T.textMuted },
                ]}
              >
                {fmtDate(filters.dateFrom) ?? "From date"}
              </Text>
              <Text style={{ fontSize: 13 }}>📅</Text>
            </TouchableOpacity>
            <Text style={fp.dateArrow}>→</Text>
            <TouchableOpacity
              style={fp.dateTrigger}
              onPress={() => setActiveCal(activeCal === "to" ? null : "to")}
              activeOpacity={0.7}
            >
              <Text
                style={[
                  fp.dateTriggerTxt,
                  !filters.dateTo && { color: T.textMuted },
                ]}
              >
                {fmtDate(filters.dateTo) ?? "To date"}
              </Text>
              <Text style={{ fontSize: 13 }}>📅</Text>
            </TouchableOpacity>
          </View>
          {activeCal === "from" && (
            <MiniCalendar
              value={filters.dateFrom}
              maxDate={filters.dateTo || today}
              onChange={(d) => {
                set("dateFrom", d);
                setActiveCal(null);
              }}
            />
          )}
          {activeCal === "to" && (
            <MiniCalendar
              value={filters.dateTo}
              maxDate={today}
              onChange={(d) => {
                set("dateTo", d);
                setActiveCal(null);
              }}
            />
          )}
          {(filters.dateFrom || filters.dateTo) && (
            <TouchableOpacity
              onPress={() => {
                set("dateFrom", "");
                set("dateTo", "");
              }}
              style={fp.clearDates}
            >
              <Text style={fp.clearDatesTxt}>✕ Clear dates</Text>
            </TouchableOpacity>
          )}
        </Section>

        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

const fp = StyleSheet.create({
  panel: {
    flex: 1,
    backgroundColor: T.bg,
    padding: 16,
    paddingTop: 12,
    minHeight: "100%",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  title: { fontSize: 17, fontWeight: "700", color: T.text },
  badge: { fontSize: 13, color: T.gold, fontWeight: "600" },
  clearBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: T.accentLight,
  },
  clearTxt: { fontSize: 12, color: T.textSub, fontWeight: "600" },
  closeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: T.gold,
  },
  closeTxt: { fontSize: 12, color: "#fff", fontWeight: "700" },
  label: {
    fontSize: 11,
    fontWeight: "700",
    color: T.textSub,
    textTransform: "uppercase",
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: T.surface,
    borderWidth: 1.5,
    borderColor: T.borderDark,
    borderRadius: S.radius,
    paddingHorizontal: 12,
    marginBottom: 18,
  },
  textInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: T.text },
  chipX: { fontSize: 14, color: T.textMuted, paddingLeft: 8 },
  statusRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 18,
  },
  statusChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1.5,
  },
  statusChipActive: { borderWidth: 2, borderColor: T.gold },
  statusChipTxt: { fontSize: 12, fontWeight: "600" },
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  dateArrow: { fontSize: 16, color: T.textMuted },
  dateTrigger: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: T.surface,
    borderWidth: 1.5,
    borderColor: T.borderDark,
    borderRadius: S.radius,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  dateTriggerTxt: { fontSize: 12, color: T.text },
  clearDates: {
    alignSelf: "flex-start",
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: T.redLight,
  },
  clearDatesTxt: { fontSize: 12, color: T.red, fontWeight: "600" },

  // Collapsible sections
  sectionWrap: {
    marginBottom: 12,
    borderWidth: 1.5,
    borderColor: T.border,
    borderRadius: S.radius,
    backgroundColor: T.surface,
    overflow: "hidden",
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: T.accentLight,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: T.textSub,
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  sectionHeaderRight: { flexDirection: "row", alignItems: "center" },
  sectionChevron: { fontSize: 12, color: T.textMuted },
  sectionChevronOpen: { transform: [{ rotate: "180deg" }] },
  sectionBody: { padding: 12, paddingBottom: 6 },
  sectionPill: {
    backgroundColor: T.goldLight,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: T.gold + "55",
  },
  sectionPillTxt: { fontSize: 11, color: T.gold, fontWeight: "700" },
});

// ── CSV Export ────────────────────────────────────────────────────────────────
function toCSV(rows) {
  const escape = (v) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return s.includes(",") || s.includes('"') || s.includes("\n")
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  return rows.map((r) => r.map(escape).join(",")).join("\n");
}
async function exportToCSV(data, filename) {
  try {
    const purchaseRows = [
      ["=== STOCK MASTER SUMMARY ==="],
      [
        "Batch No.",
        "Oil Name",
        "Supplier",
        "Date",
        "Purchased (kg)",
        "Used (kg)",
        "Remaining (kg)",
        "Status",
        "Added By",
      ],
      ...data.map((d) => [
        d.batchNumber,
        d.oilName.toUpperCase(),
        d.supplier.toUpperCase(),
        d.date,
        d.quantityPurchased,
        Number(d.totalUsed ?? 0).toFixed(4),
        Number(d.remaining ?? 0).toFixed(4),
        d.status?.label.toUpperCase() ?? "",
        d.createdByName ?? "",
      ]),
      [],
      ["=== USAGE DETAIL ==="],
      [
        "Date",
        "Batch No.",
        "Oil Name",
        "Supplier",
        "Client",
        "Category",
        "Variant",
        "Size (ml)",
        "EDT (g)",
        "Bottles (from this batch)",
        "Oil Used from this batch (kg)",
        "Total Bottles",
        "Total Oil Used (kg)",
        "Added By",
      ],
      // One row per (batch, usage record). For FIFO records split across
      // batches the per-batch columns show only this batch's share.
      ...data.flatMap((d) =>
        (d.usageRecords ?? []).map((u) => [
          u.date,
          d.batchNumber,
          u.oilName.toUpperCase(),
          u.supplier.toUpperCase(),
          u.client.toUpperCase(),
          u.category.toUpperCase(),
          u.variantName.toUpperCase(),
          u.size,
          u.qtyPerBottle,
          u.bottlesFromBatch ?? u.noOfBottles,
          Number(u.quantityFromBatch ?? u.totalOilUsed ?? 0).toFixed(4),
          u.noOfBottles,
          Number(u.totalOilUsed ?? 0).toFixed(4),
          u.createdByName ?? "",
        ]),
      ),
    ];
    const csv = toCSV(purchaseRows);
    const file = new File(Paths.cache, `${filename}.csv`);
    await file.write(csv);
    return file.uri;
  } catch (error) {
    console.error("Export error:", error);
    throw error;
  }
}

// ── Active Filter Chip ────────────────────────────────────────────────────────
function ActiveChip({ label, onRemove }) {
  return (
    <TouchableOpacity
      onPress={onRemove}
      style={styles.activeChip}
      activeOpacity={0.7}
    >
      <Text style={styles.activeChipTxt} numberOfLines={1}>
        {label}
      </Text>
      <Text style={styles.activeChipX}> ✕</Text>
    </TouchableOpacity>
  );
}

// ── Main Screen ───────────────────────────────────────────────────────────────
const EMPTY_FILTERS = {
  search: "",
  supplier: [],
  oil: [],
  client: [],
  dateFrom: "",
  dateTo: "",
  status: "all",
};

export default function StockMasterScreen() {
  const { data: purchases, loading: pLoading } = useCollection(
    "purchases",
    "createdAt",
  );
  const { data: usage, loading: uLoading } = useCollection(
    "usage",
    "createdAt",
  );
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [exporting, setExporting] = useState(false);
  // Selection is stored as keys/ids and resolved against live data below, so
  // the open modals always show current stock.
  const [selectedGroupKey, setSelectedGroupKey] = useState(null);
  const [selectedBatchId, setSelectedBatchId] = useState(null);
  const [showReminder, setShowReminder] = useState(false);
  const [bellDoneMap, setBellDoneMap] = useState({});
  const [searchFocused, setSearchFocused] = useState(false);
  const searchRef = useRef(null);

  React.useEffect(() => {
    loadDoneMap().then(setBellDoneMap);
  }, []);

  const loading = pLoading || uLoading;

  // ── Build summary (one entry per purchase / batch) ────────────────────────
  // Stock arithmetic lives in services/inventory/inventoryStock so legacy usage
  // (matched by batchNumber) and FIFO usage (matched by allocation) are never
  // double counted. Purchase docs are read only — nothing is written here.
  const summary = useMemo(() => {
    const legacyUsed = computeLegacyUsedByBatchNumber(usage);
    return purchases.map((p) => {
      const usageRecords = usageRecordsForPurchase(p, usage).sort(
        (a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0),
      );

      const stock = getPurchaseStock(p, legacyUsed);
      const totalUsed = stock.totalUsed;
      const status = stockStatus(stock.quantityPurchased, totalUsed);

      // Latest createdAt timestamp across purchase + all usage records
      const allTimestamps = [
        p.createdAt?.seconds ?? 0,
        ...usageRecords.map((u) => u.createdAt?.seconds ?? 0),
      ];
      const lastActivityAt = Math.max(...allTimestamps);

      // Last updated display date (for the pill label)
      const allDates = [p.date, ...usageRecords.map((u) => u.date)].filter(
        Boolean,
      );
      const lastUpdated =
        allDates.length > 0
          ? allDates.reduce((max, d) => (d > max ? d : max), allDates[0])
          : p.date;

      return {
        ...p,
        usageRecords,
        totalUsed,
        legacyUsed: stock.legacyUsed,
        allocatedUsed: stock.allocatedUsed,
        remaining: stock.remaining,
        status,
        lastUpdated,
        lastActivityAt, // actual Firestore timestamp in seconds
      };
    });
  }, [purchases, usage]);

  // ── Virtual parents (oil + supplier) ──────────────────────────────────────
  // Calculated in memory from the batches above. Never persisted, no batch
  // number of its own; children are the real purchase docs in FIFO order.
  const groups = useMemo(
    () =>
      groupStockItems(summary).map((g) => {
        const seen = new Set();
        const usageRecords = [];
        g.batches.forEach((b) =>
          (b.usageRecords ?? []).forEach((u) => {
            if (!seen.has(u.id)) {
              seen.add(u.id);
              usageRecords.push(u);
            }
          }),
        );
        const lastUpdated = g.batches.reduce(
          (max, b) =>
            b.lastUpdated && b.lastUpdated > max ? b.lastUpdated : max,
          "",
        );
        return {
          ...g,
          usageRecords,
          status: stockStatus(g.totalPurchased, g.totalUsed),
          lastUpdated: lastUpdated || null,
          lastActivityAt: Math.max(
            0,
            ...g.batches.map((b) => b.lastActivityAt ?? 0),
          ),
        };
      }),
    [summary],
  );

  const selectedGroup = useMemo(
    () => groups.find((g) => g.key === selectedGroupKey) ?? null,
    [groups, selectedGroupKey],
  );
  const selectedItem = useMemo(
    () =>
      selectedGroup?.batches.find((b) => b.id === selectedBatchId) ?? null,
    [selectedGroup, selectedBatchId],
  );

  // ── Alert items ───────────────────────────────────────────────────────────
  const alertItems = useMemo(
    () =>
      summary
        .filter(
          (i) =>
            i.status?.label === "Out of Stock" ||
            i.status?.label === "Low Stock",
        )
        .sort((a, b) => {
          const rank = { "Out of Stock": 0, "Low Stock": 1 };
          return (rank[a.status?.label] ?? 2) - (rank[b.status?.label] ?? 2);
        }),
    [summary],
  );

  const pendingCount = useMemo(
    () => alertItems.filter((i) => !bellDoneMap[i.id]).length,
    [alertItems, bellDoneMap],
  );

  const filterOptions = useMemo(
    () => ({
      suppliers: [
        ...new Set(purchases.map((p) => p.supplier).filter(Boolean)),
      ].sort(),
      oils: [...new Set(purchases.map((p) => p.oilName))].sort(),
      clients: [...new Set(usage.map((u) => u.client).filter(Boolean))].sort(),
    }),
    [purchases, usage],
  );

  // ── Status label map ──────────────────────────────────────────────────────
  const STATUS_LABEL_MAP = {
    in: "In Stock",
    low: "Low Stock",
    out: "Out of Stock",
  };

  // ── Filtered + sorted list (virtual parents) ──────────────────────────────
  // Search / supplier / oil / client / date filters match individual batches;
  // a parent is shown when any of its batches matches. The status filter
  // applies to the parent's aggregate stock.
  const filtered = useMemo(() => {
    const {
      search,
      supplier = [],
      oil = [],
      client = [],
      dateFrom,
      dateTo,
      status,
    } = filters;
    const batchMatches = (item) => {
      if (search) {
        const q = search.toLowerCase();
        if (
          ![item.batchNumber, item.oilName, item.supplier].some((f) =>
            f?.toLowerCase().includes(q),
          )
        )
          return false;
      }
      if (supplier.length > 0 && !supplier.includes(item.supplier))
        return false;
      if (oil.length > 0 && !oil.includes(item.oilName)) return false;
      if (
        client.length > 0 &&
        !item.usageRecords.some((u) => client.includes(u.client))
      )
        return false;
      if (dateFrom && item.date < dateFrom) return false;
      if (dateTo && item.date > dateTo) return false;
      return true;
    };
    return groups
      .filter((g) => {
        if (!g.batches.some(batchMatches)) return false;
        if (
          status &&
          status !== "all" &&
          g.status?.label !== STATUS_LABEL_MAP[status]
        )
          return false;
        return true;
      })
      .sort((a, b) => b.lastActivityAt - a.lastActivityAt);
  }, [groups, filters]);

  // The real batches behind the visible parents (CSV export keeps its
  // per-batch format).
  const filteredBatches = useMemo(
    () => filtered.flatMap((g) => g.batches),
    [filtered],
  );

  const activeFilterCount = [
    filters.search,
    filters.status && filters.status !== "all" ? filters.status : "",
    ...(filters.supplier ?? []),
    ...(filters.oil ?? []),
    ...(filters.client ?? []),
    filters.dateFrom,
    filters.dateTo,
  ].filter(Boolean).length;

  const hasActiveFilters = activeFilterCount > 0;

  const toggleFilter = (key, val) =>
    setFilters((f) => ({
      ...f,
      [key]: f[key].includes(val)
        ? f[key].filter((x) => x !== val)
        : [...f[key], val],
    }));

  const handleExport = useCallback(async () => {
    if (filteredBatches.length === 0) {
      Alert.alert("Nothing to export", "No records match the current filters.");
      return;
    }
    const canShare = await Sharing.isAvailableAsync();
    if (!canShare) {
      Alert.alert(
        "Sharing not available",
        "Your device does not support file sharing.",
      );
      return;
    }
    setExporting(true);
    try {
      const ts = new Date().toISOString().slice(0, 10);
      const tag = activeFilterCount > 0 ? "_filtered" : "_all";
      const path = await exportToCSV(
        filteredBatches,
        `StockMaster${tag}_${ts}`,
      );
      await Sharing.shareAsync(path, {
        mimeType: "text/csv",
        dialogTitle: "Export Stock Data",
        UTI: "public.comma-separated-values-text",
      });
    } catch (e) {
      Alert.alert("Export failed", e?.message ?? "Could not export file.");
    } finally {
      setExporting(false);
    }
  }, [filteredBatches, activeFilterCount]);

  const fmtDate = (d) => {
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
  };

  return (
    <View style={{ flex: 1, backgroundColor: T.bg }}>
      {/* Top bar */}
      <View style={styles.topBar}>
        <TouchableOpacity
          onPress={() => setShowFilters(true)}
          style={styles.filterBtn}
          activeOpacity={0.7}
        >
          <Ionicons name="settings-sharp" size={16} color={T.accent} />
          <Text style={styles.filterTxt}>Filter</Text>
          {activeFilterCount > 0 && (
            <View style={styles.filterBadge}>
              <Text style={styles.filterBadgeTxt}>{activeFilterCount}</Text>
            </View>
          )}
        </TouchableOpacity>

        <Text style={styles.resultCount}>
          {filtered.length} of {groups.length} oil
          {groups.length !== 1 ? "s" : ""} · {filteredBatches.length} batch
          {filteredBatches.length !== 1 ? "es" : ""}
        </Text>

        <TouchableOpacity
          onPress={() => setShowReminder(true)}
          style={styles.reminderBtn}
          activeOpacity={0.7}
        >
          <Ionicons
            name={pendingCount > 0 ? "notifications" : "notifications-outline"}
            size={20}
            color={pendingCount > 0 ? T.red : T.textSub}
          />
          {pendingCount > 0 && (
            <View style={styles.reminderBadge}>
              <Text style={styles.reminderBadgeTxt}>{pendingCount}</Text>
            </View>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handleExport}
          style={styles.exportBtn}
          activeOpacity={0.7}
          disabled={exporting}
        >
          <Ionicons
            name={exporting ? "hourglass-outline" : "download-outline"}
            size={15}
            color={T.green}
          />
          <Text style={styles.exportTxt}>
            {exporting ? "Exporting…" : "Export"}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Main search (moved out of filters) */}
      <View style={styles.searchBarRow}>
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => searchRef.current?.focus()}
          style={[
            styles.searchBarWrap,
            searchFocused && styles.searchBarWrapFocused,
          ]}
        >
          <Text style={styles.searchIcon}>🔍</Text>

          <TextInput
            ref={searchRef}
            value={filters.search}
            onChangeText={(v) => setFilters((f) => ({ ...f, search: v }))}
            placeholder="Search oil, supplier, batch…"
            placeholderTextColor={T.textMuted}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            style={styles.searchInput}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
            onSubmitEditing={() => Keyboard.dismiss()}
          />

          {filters.search?.length > 0 && (
            <TouchableOpacity
              onPress={() => {
                setFilters((f) => ({ ...f, search: "" }));
                searchRef.current?.focus();
              }}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={styles.searchClearBtn}
            >
              <View style={styles.searchClearCircle}>
                <Text style={styles.searchClearTxt}>✕</Text>
              </View>
            </TouchableOpacity>
          )}
        </TouchableOpacity>
        {searchFocused && (
          <TouchableOpacity
            onPress={() => {
              Keyboard.dismiss();
              setSearchFocused(false);
            }}
            style={styles.kbDismissBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.kbDismissTxt}>Done</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Active filter chips */}
      {hasActiveFilters && (
        <View style={styles.activeChipsBar}>
          <View style={styles.activeChipsContent}>
            {filters.search ? (
              <ActiveChip
                label={`"${filters.search}"`}
                onRemove={() => setFilters((f) => ({ ...f, search: "" }))}
              />
            ) : null}
            {filters.status && filters.status !== "all" ? (
              <ActiveChip
                label={STATUS_LABEL_MAP[filters.status] ?? filters.status}
                onRemove={() => setFilters((f) => ({ ...f, status: "all" }))}
              />
            ) : null}
            {(filters.supplier ?? []).map((s) => (
              <ActiveChip
                key={`supplier-${s}`}
                label={s}
                onRemove={() => toggleFilter("supplier", s)}
              />
            ))}
            {(filters.oil ?? []).map((o) => (
              <ActiveChip
                key={`oil-${o}`}
                label={o}
                onRemove={() => toggleFilter("oil", o)}
              />
            ))}
            {(filters.client ?? []).map((c) => (
              <ActiveChip
                key={`client-${c}`}
                label={c}
                onRemove={() => toggleFilter("client", c)}
              />
            ))}
            {(filters.dateFrom || filters.dateTo) && (
              <ActiveChip
                label={`${fmtDate(filters.dateFrom) || "Start"} → ${fmtDate(filters.dateTo) || "End"}`}
                onRemove={() =>
                  setFilters((f) => ({ ...f, dateFrom: "", dateTo: "" }))
                }
              />
            )}
            <TouchableOpacity
              onPress={() => setFilters(EMPTY_FILTERS)}
              style={styles.clearAllChip}
            >
              <Text style={styles.clearAllChipTxt}>Clear all ✕</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={loading} tintColor={T.gold} />
        }
      >
        {filtered.length === 0 ? (
          <EmptyState
            icon="🫙"
            title="No records match"
            subtitle="Try adjusting your filters"
          />
        ) : (
          filtered.map((group) => (
            <StockGroupCard
              key={group.key}
              group={group}
              fmtDate={fmtDate}
              onPress={() => setSelectedGroupKey(group.key)}
            />
          ))
        )}
      </ScrollView>

      {/* Virtual parent → FIFO batch list → per-batch usage modal */}
      <StockGroupDetailModal
        group={selectedGroup}
        visible={!!selectedGroup}
        onClose={() => {
          setSelectedBatchId(null);
          setSelectedGroupKey(null);
        }}
        fmtDate={fmtDate}
        onSelectBatch={(batch) => setSelectedBatchId(batch.id)}
      >
        <UsageModal
          item={selectedItem}
          visible={!!selectedItem}
          onClose={() => setSelectedBatchId(null)}
          fmtDate={fmtDate}
        />
      </StockGroupDetailModal>

      {/* Reminder Modal */}
      <ReminderModal
        visible={showReminder}
        onClose={() => {
          setShowReminder(false);
          loadDoneMap().then(setBellDoneMap);
        }}
        alertItems={alertItems}
        summary={summary}
      />

      {/* Filter Modal */}
      <Modal
        visible={showFilters}
        animationType="slide"
        transparent
        onRequestClose={() => setShowFilters(false)}
      >
        <View style={styles.overlay}>
          <SafeAreaView style={styles.container}>
            <KeyboardAvoidingView
              style={{ flex: 1 }}
              behavior={Platform.OS === "ios" ? "padding" : "height"}
            >
              <FilterPanel
                filters={filters}
                setFilters={setFilters}
                clients={filterOptions.clients}
                oils={filterOptions.oils}
                suppliers={filterOptions.suppliers}
                status={STATUS_LABEL_MAP}
                onClose={() => setShowFilters(false)}
                onClear={() => setFilters(EMPTY_FILTERS)}
              />
            </KeyboardAvoidingView>
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: T.surface,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  filterBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: T.accentLight,
    position: "relative",
  },
  filterIcon: { fontSize: 14 },
  filterTxt: { fontSize: 13, fontWeight: "600", color: T.text },
  filterBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: T.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  filterBadgeTxt: { fontSize: 9, color: "#fff", fontWeight: "800" },
  resultCount: { fontSize: 12, color: T.textSub },
  reminderBtn: {
    position: "relative",
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: T.accentLight,
    alignItems: "center",
    justifyContent: "center",
  },
  reminderIcon: { fontSize: 18 },
  reminderBadge: {
    position: "absolute",
    top: -3,
    right: -3,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: T.red,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  reminderBadgeTxt: { fontSize: 9, color: "#fff", fontWeight: "800" },
  exportBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: T.greenLight,
    borderWidth: 1,
    borderColor: T.greenBorder,
  },
  exportIcon: { fontSize: 14 },
  exportTxt: { fontSize: 12, fontWeight: "600", color: T.green },
  searchBarRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: T.bg,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
    gap: 8,
  },
  searchBarWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === "ios" ? 10 : 7,
    borderWidth: 1.5,
    borderColor: T.border,
    borderRadius: S.radius,
    backgroundColor: T.surface,
    gap: 8,
  },
  searchBarWrapFocused: {
    borderColor: T.gold,
    backgroundColor: T.goldLight + "aa",
  },
  searchIcon: { fontSize: 15 },
  searchInput: { flex: 1, fontSize: 14, color: T.text, padding: 0, margin: 0 },
  searchClearBtn: { padding: 2 },
  searchClearCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: T.border,
    alignItems: "center",
    justifyContent: "center",
  },
  searchClearTxt: { fontSize: 9, color: T.textSub, fontWeight: "800" },
  kbDismissBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: S.radius,
    backgroundColor: T.accentLight,
    borderWidth: 1,
    borderColor: T.border,
  },
  kbDismissTxt: { fontSize: 13, fontWeight: "700", color: T.gold },
  activeChipsBar: {
    backgroundColor: T.surface,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  activeChipsContent: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 6,
    gap: 6,
  },
  activeChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: T.goldLight,
    borderWidth: 1,
    borderColor: T.gold + "60",
  },
  activeChipTxt: {
    fontSize: 12,
    color: T.gold,
    fontWeight: "600",
    flexShrink: 1,
  },
  activeChipX: { fontSize: 11, color: T.gold, fontWeight: "700" },
  clearAllChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: T.redLight,
    borderWidth: 1,
    borderColor: T.red + "40",
  },
  clearAllChipTxt: { fontSize: 12, color: T.red, fontWeight: "600" },
  content: { padding: 16, paddingBottom: 40 },
  cardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 12,
  },
  oilName: { fontSize: 17, fontWeight: "700", color: T.text },
  batchInfo: { fontSize: 13, color: T.textSub, marginTop: 2 },
  dateText: { fontSize: 12, color: T.textMuted, marginTop: 1 },
  addedBy: {
    fontSize: 10,
    color: T.textMuted,
    marginTop: 2,
    fontStyle: "italic",
  },
  metricsRow: { flexDirection: "row", gap: 8 },
  metric: {
    flex: 1,
    backgroundColor: T.accentLight,
    borderRadius: S.radius,
    paddingVertical: 8,
    paddingHorizontal: 4,
    alignItems: "center",
  },
  metricValue: { fontSize: 16, fontWeight: "700", color: T.text },
  metricLabel: {
    fontSize: 12,
    color: T.textSub,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: 2,
  },
  usageHint: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: T.border,
  },
  usageHintTxt: {
    fontSize: 11,
    color: T.textSub,
    fontStyle: "italic",
    flex: 1,
  },
  usageHintArrow: {
    fontSize: 16,
    color: T.gold,
    marginLeft: 6,
    fontWeight: "700",
  },
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.35)",
    justifyContent: "flex-end",
  },
  container: {
    height: "85%",
    backgroundColor: T.bg,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    overflow: "hidden",
  },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  codePill: {
    backgroundColor: T.accentLight,
    borderRadius: 5,
    paddingHorizontal: 7,
    paddingVertical: 2,
    alignSelf: "flex-start",
  },
  codePillTxt: {
    fontSize: 10,
    color: T.textSub,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  lastUpdatedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: T.accentLight,
    borderWidth: 1,
    borderColor: T.border,
  },
  lastUpdatedPillUsage: {
    backgroundColor: T.goldLight,
    borderColor: T.gold + "55",
  },
  lastUpdatedDot: { fontSize: 9 },
  lastUpdatedTxt: {
    fontSize: 10,
    color: T.textSub,
    fontWeight: "600",
  },
});
