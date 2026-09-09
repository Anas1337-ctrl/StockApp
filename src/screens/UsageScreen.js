// src/screens/UsageScreen.js
import { Ionicons } from "@expo/vector-icons";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-aware-scroll-view";
import { AuthModal } from "../components/AuthModal";
import {
  Btn,
  Card,
  EmptyState,
  Field,
  InfoBanner,
  Input,
  Toast,
} from "../components/UI";
import { useAuth } from "../config/AuthContext";
import { S, T } from "../config/theme";
import { useCollection } from "../hooks/useFirestore";
import { usePersistedList } from "../hooks/Usepersistedlist";
import { FifoAllocationPreview } from "../components/inventory/FifoAllocationPreview";
import { StockPickerScreen } from "../components/inventory/StockPickerScreen";
import {
  describeAllocationsForCsv,
  describeUsageBatches,
} from "../components/inventory/inventoryFormat";
import {
  allocateFifo,
  roundKg,
} from "../services/inventory/inventoryAllocation";
import {
  buildInventoryGroups,
  eligibleBatchesForDate,
  getGroupKey,
} from "../services/inventory/inventoryGrouping";
import {
  deleteFifoUsage,
  isInsufficientStockError,
  recordFifoUsage,
  updateFifoUsage,
} from "../services/inventory/inventoryService";
import {
  computeLegacyUsedByBatchNumber,
  getPurchaseStock,
  getUsageBatchNumbers,
  isAllocatedUsage,
} from "../services/inventory/inventoryStock";

const EMPTY = {
  date: "",
  batchNumber: "",
  groupKey: "", // selected oil + supplier (virtual parent); batches are chosen by FIFO
  oilName: "",
  supplier: "",
  client: "",
  category: "",
  variantName: "",
  size: "",
  qtyPerBottle: "",
  noOfBottles: "",
  fragranceCode: "",
  remarks: "",
};

const DEFAULT_CLIENTS = [];
const DEFAULT_CATEGORIES = ["Parfum", "Body Spray", "Body Mist"];
const DEFAULT_VARIANTS = [];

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

function fmtKg(kg) {
  if (kg === null || kg === undefined) return "";
  const n = parseFloat(kg);
  if (isNaN(n)) return "";
  if (Math.abs(n) < 1) return `${(n * 1000).toFixed(0)} g`;
  return `${n.toFixed(2)} kg`;
}

function isWithinEditWindow(record) {
  if (!record?.date) return false;
  const recordDate = new Date(record.date + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const cutoff = new Date(today);
  cutoff.setDate(today.getDate() - 2);
  return recordDate >= cutoff;
}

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

async function exportUsageToCSV(data, filename) {
  try {
    const rows = [
      ["=== USAGE EXPORT ==="],
      [
        "Date",
        "Batch Number",
        "Oil Name",
        "Supplier",
        "Fragrance Code",
        "Client",
        "Category",
        "Variant Name",
        "Size (ml)",
        "EDP/EDT (g)",
        "No. of Bottles",
        "Total Oil Used (kg)",
        "Remarks",
        "Added By",
        "FIFO Allocation (batch: kg)",
      ],
      ...data.map((u) => [
        u.date,
        getUsageBatchNumbers(u).join(" + "),
        u.oilName.toUpperCase(),
        u.supplier.toUpperCase(),
        u.fragranceCode ?? "",
        u.client.toUpperCase(),
        u.category.toUpperCase(),
        u.variantName.toUpperCase(),
        u.size ?? "",
        u.qtyPerBottle ?? "",
        u.noOfBottles ?? "",
        Number(u.totalOilUsed ?? 0).toFixed(4),
        u.remarks ?? "",
        u.createdByName ?? "",
        describeAllocationsForCsv(u),
      ]),
    ];
    const csv = toCSV(rows);
    const file = new File(Paths.cache, `${filename}.csv`);
    await file.write(csv);
    return file.uri;
  } catch (error) {
    console.error("Export error:", error);
    throw error;
  }
}

function InitialsBadge({ initials, style }) {
  if (!initials) return null;
  return (
    <View style={[badge.wrap, style]}>
      <Text style={badge.text}>{initials}</Text>
    </View>
  );
}
const badge = StyleSheet.create({
  wrap: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: T.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  text: { fontSize: 10, fontWeight: "800", color: "#fff", letterSpacing: 0.5 },
});

function MiniCalendar({ value, onChange, maxDate, minDate }) {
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
  const isFuture = (d) => {
    if (minDate) {
      const c = new Date(viewYear, viewMonth, d);
      c.setHours(0, 0, 0, 0);
      const m = new Date(minDate + "T00:00:00");
      m.setHours(0, 0, 0, 0);
      if (c < m) return true;
    }
    if (maxDate) {
      const c = new Date(viewYear, viewMonth, d);
      c.setHours(0, 0, 0, 0);
      const mx = new Date(maxDate + "T00:00:00");
      mx.setHours(0, 0, 0, 0);
      return c > mx;
    }
    const c = new Date(viewYear, viewMonth, d);
    c.setHours(0, 0, 0, 0);
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return c > t;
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
    if (!d || isFuture(d)) return;
    const m = String(viewMonth + 1).padStart(2, "0");
    const dy = String(d).padStart(2, "0");
    const selectedDate = `${viewYear}-${m}-${dy}`;
    if (minDate && selectedDate < minDate) return;
    onChange(selectedDate);
  };
  const goToday = () => {
    setViewYear(curYear);
    setViewMonth(curMonth);
    const m = String(curMonth + 1).padStart(2, "0");
    const dy = String(today.getDate()).padStart(2, "0");
    onChange(`${curYear}-${m}-${dy}`);
    setMode("day");
  };
  return (
    <View style={cal.wrap}>
      {mode === "day" && (
        <>
          <View style={cal.header}>
            <TouchableOpacity onPress={prevMonth} style={cal.navBtn}>
              <Ionicons name="chevron-back" size={20} color={T.text} />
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
              <Ionicons
                name="chevron-forward"
                size={20}
                color={atCur ? T.border : T.text}
              />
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
                  const fut = d ? isFuture(d) : false;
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
                      disabled={!d || fut}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          cal.cellTxt,
                          sel && cal.cellTxtSel,
                          tod && !sel && { color: T.gold, fontWeight: "700" },
                          fut && { color: T.border },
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
          <TouchableOpacity onPress={goToday} style={cal.todayBtn}>
            <Text style={cal.todayTxt}>Today</Text>
          </TouchableOpacity>
        </>
      )}
      {mode === "month" && (
        <>
          <View style={cal.header}>
            <TouchableOpacity
              onPress={() => setViewYear((y) => y - 1)}
              style={cal.navBtn}
            >
              <Ionicons name="chevron-back" size={20} color={T.text} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setMode("year")}>
              <Text style={cal.hMonth}>{viewYear} ▾</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setViewYear((y) => y + 1)}
              style={cal.navBtn}
              disabled={viewYear >= curYear}
            >
              <Ionicons
                name="chevron-forward"
                size={20}
                color={viewYear >= curYear ? T.border : T.text}
              />
            </TouchableOpacity>
          </View>
          <View style={cal.gridWrap}>
            {MONTHS_SHORT.map((m, i) => {
              const fut = viewYear === curYear && i > curMonth;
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
                  onPress={() => !fut && (setViewMonth(i), setMode("day"))}
                  disabled={fut}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      cal.gridTxt,
                      sel && cal.cellTxtSel,
                      cur && !sel && { color: T.gold, fontWeight: "700" },
                      fut && { color: T.border },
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
              <Ionicons name="chevron-back" size={20} color={T.text} />
            </TouchableOpacity>
            <Text style={cal.hMonth}>
              {yearBase} – {yearBase + 11}
            </Text>
            <TouchableOpacity
              onPress={() => setViewYear(yearBase + 12)}
              style={cal.navBtn}
              disabled={yearBase + 12 > curYear}
            >
              <Ionicons
                name="chevron-forward"
                size={20}
                color={yearBase + 12 > curYear ? T.border : T.text}
              />
            </TouchableOpacity>
          </View>
          <View style={cal.gridWrap}>
            {years.map((y) => {
              const fut = y > curYear;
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
                  onPress={() => !fut && (setViewYear(y), setMode("month"))}
                  disabled={fut}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      cal.gridTxt,
                      sel && cal.cellTxtSel,
                      cur && !sel && { color: T.gold, fontWeight: "700" },
                      fut && { color: T.border },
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

function ExportModal({ visible, onClose, usage }) {
  const today = new Date().toISOString().slice(0, 10);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [activeCal, setActiveCal] = useState(null);
  const [exporting, setExporting] = useState(false);
  const fmtDateLabel = (d) => {
    if (!d) return null;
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
  const filteredForExport = useMemo(
    () =>
      usage.filter((u) => {
        if (dateFrom && u.date < dateFrom) return false;
        if (dateTo && u.date > dateTo) return false;
        return true;
      }),
    [usage, dateFrom, dateTo],
  );
  const hasDateFilter = !!(dateFrom || dateTo);
  const handleExport = async () => {
    if (filteredForExport.length === 0) {
      Alert.alert(
        "Nothing to export",
        "No usage records match the selected date range.",
      );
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
      const tag = hasDateFilter ? "_filtered" : "_all";
      const path = await exportUsageToCSV(
        filteredForExport,
        `Usage${tag}_${ts}`,
      );
      await Sharing.shareAsync(path, {
        mimeType: "text/csv",
        dialogTitle: "Export Usage Records",
        UTI: "public.comma-separated-values-text",
      });
    } catch (e) {
      Alert.alert("Export failed", e?.message ?? "Could not export file.");
    } finally {
      setExporting(false);
    }
  };
  const handleClose = () => {
    setDateFrom("");
    setDateTo("");
    setActiveCal(null);
    onClose();
  };
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
    >
      <View style={exp.overlay}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={exp.sheet}
        >
          <View style={exp.handle} />
          <View style={exp.header}>
            <View style={{ flex: 1 }}>
              <Text style={exp.title}>Export Usage Records</Text>
              <Text style={exp.subtitle}>
                Export as CSV to share or open in Excel
              </Text>
            </View>
            <TouchableOpacity onPress={handleClose} style={exp.closeBtn}>
              <Ionicons name="close" size={14} color={T.textSub} />
            </TouchableOpacity>
          </View>
          <ScrollView
            contentContainerStyle={exp.content}
            keyboardShouldPersistTaps="handled"
          >
            <View style={exp.summaryPill}>
              <Ionicons name="flask-outline" size={18} color={T.gold} />
              <Text style={exp.summaryTxt}>
                {filteredForExport.length} of {usage.length} record
                {usage.length !== 1 ? "s" : ""} will be exported
              </Text>
            </View>
            <Text style={exp.sectionLabel}>DATE RANGE (OPTIONAL)</Text>
            <Text style={exp.sectionHint}>
              Leave blank to export all usage records
            </Text>
            <View style={exp.dateRow}>
              <TouchableOpacity
                style={[
                  exp.dateTrigger,
                  activeCal === "from" && exp.dateTriggerActive,
                ]}
                onPress={() =>
                  setActiveCal((v) => (v === "from" ? null : "from"))
                }
                activeOpacity={0.7}
              >
                <Text style={exp.dateLabel}>FROM</Text>
                <Text
                  style={[exp.dateValue, !dateFrom && { color: T.textMuted }]}
                >
                  {fmtDateLabel(dateFrom) ?? "Any date"}
                </Text>
                <Ionicons
                  name="calendar-outline"
                  size={13}
                  color={T.textMuted}
                />
              </TouchableOpacity>
              <View style={exp.dateArrowWrap}>
                <Ionicons name="arrow-forward" size={16} color={T.textMuted} />
              </View>
              <TouchableOpacity
                style={[
                  exp.dateTrigger,
                  activeCal === "to" && exp.dateTriggerActive,
                ]}
                onPress={() => setActiveCal((v) => (v === "to" ? null : "to"))}
                activeOpacity={0.7}
              >
                <Text style={exp.dateLabel}>TO</Text>
                <Text
                  style={[exp.dateValue, !dateTo && { color: T.textMuted }]}
                >
                  {fmtDateLabel(dateTo) ?? "Any date"}
                </Text>
                <Ionicons
                  name="calendar-outline"
                  size={13}
                  color={T.textMuted}
                />
              </TouchableOpacity>
            </View>
            {activeCal === "from" && (
              <MiniCalendar
                value={dateFrom}
                maxDate={dateTo || today}
                onChange={(d) => {
                  setDateFrom(d);
                  setActiveCal(null);
                }}
              />
            )}
            {activeCal === "to" && (
              <MiniCalendar
                value={dateTo}
                maxDate={today}
                onChange={(d) => {
                  setDateTo(d);
                  setActiveCal(null);
                }}
              />
            )}
            {hasDateFilter && (
              <TouchableOpacity
                onPress={() => {
                  setDateFrom("");
                  setDateTo("");
                }}
                style={exp.clearDates}
              >
                <Text style={exp.clearDatesTxt}>✕ Clear date range</Text>
              </TouchableOpacity>
            )}
            <Text style={[exp.sectionLabel, { marginTop: 20 }]}>
              COLUMNS INCLUDED
            </Text>
            <View style={exp.columnsWrap}>
              {[
                "Date",
                "Batch Number",
                "Oil Name",
                "Supplier",
                "Fragrance Code",
                "Client",
                "Category",
                "Variant Name",
                "Size (ml)",
                "EDP/EDT (g)",
                "No. of Bottles",
                "Total Oil Used (kg)",
                "Remarks",
                "Added By",
              ].map((col) => (
                <View key={col} style={exp.columnChip}>
                  <Ionicons name="checkmark" size={11} color={T.textSub} />
                  <Text style={exp.columnChipTxt}>{col}</Text>
                </View>
              ))}
            </View>
          </ScrollView>
          <View style={exp.actions}>
            <Btn onPress={handleClose} variant="secondary" style={{ flex: 1 }}>
              Cancel
            </Btn>
            <Btn
              onPress={handleExport}
              variant="gold"
              style={{ flex: 2 }}
              loading={exporting}
              disabled={filteredForExport.length === 0}
            >
              {exporting
                ? "Exporting…"
                : `Export ${filteredForExport.length} Record${filteredForExport.length !== 1 ? "s" : ""}`}
            </Btn>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const exp = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(26,25,22,0.55)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: T.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "85%",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 20,
  },
  handle: {
    width: 36,
    height: 4,
    backgroundColor: T.border,
    borderRadius: 2,
    alignSelf: "center",
    marginTop: 12,
    marginBottom: 4,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  title: {
    fontSize: 17,
    fontWeight: "800",
    color: T.text,
    letterSpacing: -0.3,
  },
  subtitle: { fontSize: 12, color: T.textSub, marginTop: 2 },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: T.accentLight,
    alignItems: "center",
    justifyContent: "center",
  },
  content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12 },
  summaryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: T.goldLight,
    borderRadius: S.radius,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: T.gold + "50",
    marginBottom: 20,
  },
  summaryTxt: { fontSize: 14, fontWeight: "600", color: T.gold, flex: 1 },
  sectionLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: T.textMuted,
    letterSpacing: 1,
    textTransform: "uppercase",
    marginBottom: 4,
  },
  sectionHint: {
    fontSize: 11,
    color: T.textMuted,
    marginBottom: 12,
    fontStyle: "italic",
  },
  dateRow: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 8,
    marginBottom: 8,
  },
  dateArrowWrap: { justifyContent: "center", paddingTop: 18 },
  dateTrigger: {
    flex: 1,
    backgroundColor: T.bg,
    borderWidth: 1.5,
    borderColor: T.border,
    borderRadius: S.radius,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 2,
  },
  dateTriggerActive: {
    borderColor: T.gold,
    backgroundColor: T.goldLight + "55",
  },
  dateLabel: {
    fontSize: 9,
    fontWeight: "800",
    color: T.textMuted,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginBottom: 2,
  },
  dateValue: {
    fontSize: 13,
    fontWeight: "600",
    color: T.text,
    marginBottom: 4,
  },
  clearDates: {
    alignSelf: "flex-start",
    marginTop: 6,
    marginBottom: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: T.redLight ?? "#fff0f0",
  },
  clearDatesTxt: { fontSize: 12, color: T.red, fontWeight: "600" },
  columnsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  columnChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: T.accentLight,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: T.border,
  },
  columnChipTxt: { fontSize: 11, color: T.textSub, fontWeight: "600" },
  actions: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderTopWidth: 1,
    borderTopColor: T.border,
  },
});

function InlinePicker({
  value,
  onChange,
  options,
  addItem,
  editItem,
  placeholder,
  onOpenPicker,
}) {
  return (
    <TouchableOpacity
      onPress={() =>
        onOpenPicker({
          value,
          onChange,
          options,
          addItem,
          editItem,
          placeholder,
        })
      }
      style={styles.pickerTrigger}
      activeOpacity={0.7}
    >
      <Text
        style={[styles.pickerTriggerText, !value && { color: T.textMuted }]}
      >
        {value ? value.toUpperCase() : placeholder}
      </Text>
      <Ionicons name="chevron-down" size={14} color={T.textSub} />
    </TouchableOpacity>
  );
}

function PickerScreen({ config, onClose }) {
  const [addingNew, setAddingNew] = useState(false);
  const [newVal, setNewVal] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const searchRef = useRef(null);
  if (!config) return null;
  const { value, onChange, options, addItem, editItem, placeholder } = config;
  const filteredOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? options.filter((o) => o.toLowerCase().includes(q))
      : [...options];
    return filtered.sort((a, b) => a.localeCompare(b));
  }, [options, searchQuery]);
  const handleClose = () => {
    Keyboard.dismiss();
    setSearchQuery("");
    setAddingNew(false);
    setEditingItem(null);
    setNewVal("");
    onClose();
  };
  const handlePick = (item) => {
    onChange(item);
    handleClose();
  };
  const confirmNew = async () => {
    const trimmed = newVal.trim();
    if (!trimmed) return;
    setSaving(true);
    await addItem(trimmed);
    onChange(trimmed);
    setSaving(false);
    handleClose();
  };
  const confirmEdit = async () => {
    if (!editingItem) return;
    const trimmed = editingItem.draft.trim();
    if (!trimmed || trimmed === editingItem.original) {
      setEditingItem(null);
      return;
    }
    setSaving(true);
    if (editItem) await editItem(editingItem.original, trimmed);
    if (value === editingItem.original) onChange(trimmed);
    setEditingItem(null);
    setSaving(false);
  };
  const isFiltered = searchQuery.trim() !== "";
  const showNoResults = isFiltered && filteredOptions.length === 0;
  return (
    <View style={{ flex: 1, backgroundColor: T.bg }}>
      <View style={ps.header}>
        <TouchableOpacity
          onPress={handleClose}
          style={ps.backBtn}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Text style={ps.backTxt}>← Back</Text>
        </TouchableOpacity>
        <Text style={ps.title} numberOfLines={1}>
          {placeholder}
        </Text>
        <View style={{ width: 60 }} />
      </View>
      <View style={ps.searchRow}>
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => searchRef.current?.focus()}
          style={[ps.searchWrap, searchFocused && ps.searchWrapFocused]}
        >
          <Ionicons name="search" size={15} color={T.textMuted} />
          <TextInput
            ref={searchRef}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search…"
            placeholderTextColor={T.textMuted}
            autoCorrect={false}
            autoCapitalize="none"
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            style={ps.searchInput}
            returnKeyType="search"
            onSubmitEditing={() => Keyboard.dismiss()}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity
              onPress={() => {
                setSearchQuery("");
                searchRef.current?.focus();
              }}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <View style={ps.clearCircle}>
                <Ionicons name="close" size={9} color={T.textSub} />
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
            style={ps.doneBtn}
          >
            <Text style={ps.doneTxt}>Done</Text>
          </TouchableOpacity>
        )}
      </View>
      {isFiltered && (
        <Text style={ps.resultCount}>
          {filteredOptions.length > 0
            ? `${filteredOptions.length} of ${options.length} result${filteredOptions.length !== 1 ? "s" : ""}`
            : "No matches"}
        </Text>
      )}
      {showNoResults && (
        <View style={styles.noResultsWrap}>
          <Ionicons
            name="search"
            size={28}
            color={T.textMuted}
            style={{ marginBottom: 8 }}
          />
          <Text style={styles.noResultsTitle}>
            No matches for "{searchQuery}"
          </Text>
          <Text style={styles.noResultsHint}>
            Try a different term or add a new entry below
          </Text>
        </View>
      )}
      <FlatList
        data={["__add__", ...filteredOptions]}
        keyExtractor={(item) => item}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: 40 }}
        renderItem={({ item }) => {
          if (item === "__add__") {
            return addingNew ? (
              <View style={ps.addRow}>
                <View style={{ flex: 1 }}>
                  <Input
                    value={newVal}
                    onChangeText={setNewVal}
                    placeholder={`New ${placeholder.replace("Select a ", "").replace("Select ", "")}…`}
                    autoFocus
                  />
                </View>
                <TouchableOpacity
                  onPress={confirmNew}
                  style={[ps.addBtn, saving && { opacity: 0.6 }]}
                  disabled={saving}
                >
                  <Text style={ps.addBtnTxt}>{saving ? "…" : "Add"}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                style={ps.addNewRow}
                onPress={() => {
                  setAddingNew(true);
                  setEditingItem(null);
                }}
                activeOpacity={0.7}
              >
                <View style={ps.addIconWrap}>
                  <Ionicons name="add" size={18} color={T.gold} />
                </View>
                <Text style={ps.addNewTxt}>Add New</Text>
              </TouchableOpacity>
            );
          }
          if (editingItem?.original === item) {
            return (
              <View style={ps.addRow}>
                <View style={{ flex: 1 }}>
                  <Input
                    value={editingItem.draft}
                    onChangeText={(v) =>
                      setEditingItem((e) => ({ ...e, draft: v }))
                    }
                    autoFocus
                  />
                </View>
                <TouchableOpacity
                  onPress={confirmEdit}
                  style={[ps.addBtn, saving && { opacity: 0.6 }]}
                  disabled={saving}
                >
                  <Text style={ps.addBtnTxt}>{saving ? "…" : "Save"}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setEditingItem(null)}
                  style={[
                    ps.addBtn,
                    { backgroundColor: T.border, marginLeft: 6 },
                  ]}
                >
                  <Text style={[ps.addBtnTxt, { color: T.textSub }]}>✕</Text>
                </TouchableOpacity>
              </View>
            );
          }
          const isSelected = item === value;
          return (
            <TouchableOpacity
              style={[ps.option, isSelected && ps.optionSel]}
              onPress={() => handlePick(item)}
              activeOpacity={0.65}
            >
              <Text style={[ps.optionTxt, isSelected && ps.optionTxtSel]}>
                {item.toUpperCase()}
              </Text>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
              >
                {isSelected && (
                  <View style={styles.checkBadge}>
                    <Ionicons name="checkmark" size={10} color="#fff" />
                  </View>
                )}
                {editItem && (
                  <TouchableOpacity
                    onPress={() => {
                      setEditingItem({ original: item, draft: item });
                      setAddingNew(false);
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 12, right: 12 }}
                  >
                    <Ionicons name="pencil" size={13} color={T.textSub} />
                  </TouchableOpacity>
                )}
              </View>
            </TouchableOpacity>
          );
        }}
        ItemSeparatorComponent={() => (
          <View
            style={{
              height: 1,
              backgroundColor: T.border,
              opacity: 0.5,
              marginHorizontal: 16,
            }}
          />
        )}
      />
    </View>
  );
}

function StockSummaryBanner({ available, using, overStock }) {
  if (available === null || using === null) return null;
  const left = parseFloat(available) - parseFloat(using);
  const isOver = overStock;
  const isLow = !isOver && left < parseFloat(available) * 0.2;
  const bannerStyle = isOver
    ? styles.stockBannerError
    : isLow
      ? styles.stockBannerWarn
      : styles.stockBannerOk;
  const accentColor = isOver ? T.red : isLow ? T.amber : T.green;
  return (
    <View style={[styles.stockSummaryBanner, bannerStyle]}>
      <View style={styles.stockSummaryRow}>
        <Text style={styles.stockSummaryLabel}>Available</Text>
        <Text style={[styles.stockSummaryValue, { color: T.textSub }]}>
          {fmtKg(available)}
        </Text>
      </View>
      <View style={styles.stockSummaryRow}>
        <Text style={styles.stockSummaryLabel}>Using now</Text>
        <Text
          style={[styles.stockSummaryValue, { color: isOver ? T.red : T.text }]}
        >
          {fmtKg(using)}
        </Text>
      </View>
      <View style={styles.stockSummaryDivider} />
      <View style={styles.stockSummaryRow}>
        <Text
          style={[
            styles.stockSummaryLabel,
            { fontWeight: "800", color: accentColor },
          ]}
        >
          {isOver ? "Exceeds by" : "Remaining"}
        </Text>
        <Text
          style={[
            styles.stockSummaryValue,
            { fontWeight: "800", color: accentColor },
          ]}
        >
          {isOver
            ? fmtKg(parseFloat(using) - parseFloat(available))
            : fmtKg(left)}
        </Text>
      </View>
    </View>
  );
}

function UsageDetailModal({
  record,
  visible,
  onClose,
  onEdit,
  onDelete,
  canEdit,
  isOwnRecord,
  isMaster,
  isHighlighted,
}) {
  if (!record) return null;
  const fmtDate = (d) => {
    try {
      return new Date(d + "T00:00:00").toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "long",
        year: "numeric",
      });
    } catch {
      return d;
    }
  };
  const rows = [
    { label: "Date", value: fmtDate(record.date) },
    {
      label:
        isAllocatedUsage(record) && record.allocations.length > 1
          ? "Batches (FIFO)"
          : "Batch Number",
      value: getUsageBatchNumbers(record).join(", ") || "—",
    },
    // Batch-level breakdown for FIFO records (audit trail)
    ...(isAllocatedUsage(record)
      ? record.allocations.map((a, i) => ({
          label: `FIFO ${i + 1} · Batch# ${a.batchNumber}`,
          value: fmtKg(a.quantity),
        }))
      : []),
    { label: "Oil Name", value: record.oilName.toUpperCase() },
    { label: "Supplier", value: record.supplier.toUpperCase() },
    ...(record.fragranceCode
      ? [{ label: "Fragrance Code", value: record.fragranceCode.toUpperCase() }]
      : []),
    { label: "Client", value: record.client.toUpperCase() || "—" },
    { label: "Category", value: record.category.toUpperCase() },
    { label: "Variant Name", value: record.variantName.toUpperCase() },
    { label: "Size", value: record.size ? `${record.size} ML` : "—" },
    {
      label: "EDP / EDT (Grams)",
      value: record.qtyPerBottle ? `${record.qtyPerBottle} g` : "—",
    },
    {
      label: "No. of Bottles",
      value: record.noOfBottles ? `${record.noOfBottles}` : "—",
    },
    ...(record.remarks
      ? [{ label: "Remarks", value: record.remarks.toUpperCase() }]
      : []),
    { label: "Added By", value: record.createdByName ?? "—" },
  ];
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={det.overlay}>
        <View style={[det.sheet, isHighlighted && det.sheetHighlighted]}>
          <View style={det.handle} />
          <View style={det.header}>
            <View style={{ flex: 1 }}>
              <Text style={det.title}>{record.oilName.toUpperCase()}</Text>
              <Text style={det.sub}>
                {describeUsageBatches(record)} · {record.supplier.toUpperCase()}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
              <Ionicons name="close" size={18} color={T.textSub} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: 16 }}>
            {rows.map((row, i) => (
              <View
                key={row.label}
                style={[det.row, i % 2 === 0 && det.rowAlt]}
              >
                <Text style={det.rowLabel}>{row.label}</Text>
                <Text style={det.rowValue}>{row.value}</Text>
              </View>
            ))}
            <View style={det.highlight}>
              <Text style={det.highlightLabel}>Total Oil Used</Text>
              <Text style={det.highlightValue}>
                {fmtKg(record.totalOilUsed)}
              </Text>
            </View>
          </ScrollView>
          {canEdit ? (
            <View style={det.actions}>
              <Btn onPress={onDelete} variant="ghost" style={{ flex: 1 }}>
                Delete
              </Btn>
              <Btn onPress={onEdit} variant="gold" style={{ flex: 2 }}>
                Edit
              </Btn>
            </View>
          ) : (
            <View style={det.actions}>
              {isOwnRecord && !isMaster && (
                <Text style={det.expiredNote}>
                  Edit window closed (only last 2 days)
                </Text>
              )}
              <Btn onPress={onClose} variant="secondary" style={{ flex: 1 }}>
                Close
              </Btn>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}
const det = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(26,25,22,0.55)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: T.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "82%",
  },
  sheetHighlighted: { borderTopWidth: 3, borderTopColor: T.gold },
  handle: {
    width: 36,
    height: 4,
    backgroundColor: T.border,
    borderRadius: 2,
    alignSelf: "center",
    marginTop: 12,
    marginBottom: 4,
  },
  highlightBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: T.goldLight,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: T.gold + "40",
  },
  highlightBannerTxt: { fontSize: 12, color: T.gold, fontWeight: "600" },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    padding: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  title: {
    fontSize: 17,
    fontWeight: "800",
    color: T.text,
    letterSpacing: -0.3,
  },
  sub: { fontSize: 12, color: T.textSub, marginTop: 2 },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  rowAlt: { backgroundColor: T.accentLight },
  rowLabel: {
    fontSize: 12,
    color: T.textSub,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    flex: 1,
  },
  rowValue: {
    fontSize: 14,
    color: T.text,
    fontWeight: "500",
    flex: 1,
    textAlign: "right",
  },
  highlight: {
    margin: 16,
    backgroundColor: T.redLight,
    borderRadius: S.radiusLg,
    padding: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderWidth: 1,
    borderColor: T.red + "40",
  },
  highlightLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: T.red,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  highlightValue: { fontSize: 22, fontWeight: "800", color: T.red },
  actions: {
    flexDirection: "row",
    gap: 10,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: T.border,
    alignItems: "center",
  },
  expiredNote: {
    fontSize: 11,
    color: T.textMuted,
    fontStyle: "italic",
    flex: 1,
  },
});

// ── Main Screen ───────────────────────────────────────────────────────────────
export default function UsageScreen({ highlightedId }) {
  const { user, initials, displayName, isMaster } = useAuth();
  const { data: purchases } = useCollection("purchases", "createdAt");
  // `add` is no longer used here: new usage is written by the FIFO
  // transaction in services/inventory/inventoryService.
  const {
    data: usage,
    loading,
    update,
    remove,
  } = useCollection("usage", "createdAt");
  const [clients, addClient, editClient] = usePersistedList(
    "clients",
    DEFAULT_CLIENTS,
  );
  const [categories, addCategory, editCategory] = usePersistedList(
    "categories",
    DEFAULT_CATEGORIES,
  );
  const [variantNames, addVariantName, editVariantName] = usePersistedList(
    "variantNames",
    DEFAULT_VARIANTS,
  );
  const [showForm, setShowForm] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState({
    visible: false,
    message: "",
    type: "ok",
  });
  const [showCal, setShowCal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [detailRec, setDetailRec] = useState(null);
  const [showExport, setShowExport] = useState(false);
  const [activePicker, setActivePicker] = useState(null);
  const [activeStockPicker, setActiveStockPicker] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const listSearchRef = useRef(null);

  // ── Auto-open detail modal when navigated from notification ──────────────
  useEffect(() => {
    if (!highlightedId || usage.length === 0) return;
    const record = usage.find((u) => u.id === highlightedId);
    if (record) setDetailRec(record);
  }, [highlightedId, usage]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const canEditRecord = (record) => {
    if (!user || !record) return false;
    if (isMaster) return true;
    return record.createdByUid === user.uid && isWithinEditWindow(record);
  };
  const showToast = (message, type = "ok") => {
    setToast({ visible: true, message, type });
    setTimeout(() => setToast((t) => ({ ...t, visible: false })), 3000);
  };

  const openAdd = () => {
    if (!user) {
      setShowAuth(true);
      return;
    }
    setEditingId(null);
    setForm(EMPTY);
    setShowCal(false);
    setShowForm(true);
  };
  const openEdit = (record) => {
    if (!canEditRecord(record)) {
      showToast(
        "Only editable within 2 days of record date, or not your record",
        "error",
      );
      return;
    }
    setDetailRec(null);
    setEditingId(record.id);
    setForm({
      date: record.date ?? "",
      batchNumber: record.batchNumber ?? "",
      // FIFO records re-select their virtual parent; legacy records stay
      // bound to their single batch (groupKey empty).
      groupKey: isAllocatedUsage(record)
        ? (inventoryGroups.find((g) =>
            g.batches.some((b) =>
              record.allocations.some((a) => a.purchaseId === b.id),
            ),
          )?.key ?? getGroupKey(record))
        : "",
      oilName: record.oilName ?? "",
      supplier: record.supplier ?? "",
      client: record.client ?? "",
      category: record.category ?? "",
      variantName: record.variantName ?? "",
      size: String(record.size ?? ""),
      qtyPerBottle: String(record.qtyPerBottle ?? ""),
      noOfBottles: String(record.noOfBottles ?? ""),
      fragranceCode: record.fragranceCode ?? "",
      remarks: record.remarks ?? "",
    });
    setShowCal(false);
    setShowForm(true);
  };
  const confirmDelete = (record) => {
    if (!canEditRecord(record)) {
      showToast(
        "Only deletable within 2 days of record date, or not your record",
        "error",
      );
      return;
    }
    setDetailRec(null);
    Alert.alert(
      "Delete Usage Record",
      `Delete "${record.variantName}"? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              if (isAllocatedUsage(record)) {
                // Releases the FIFO allocations back to their batches atomically.
                await deleteFifoUsage({ usageId: record.id });
              } else {
                await remove(record.id);
              }
              showToast("Record deleted");
            } catch {
              showToast("Failed to delete", "error");
            }
          },
        },
      ],
    );
  };

  // Selecting an oil + supplier (virtual parent). Which batch(es) get consumed
  // is decided by FIFO when saving — never picked manually.
  const handleGroupSelect = (groupKey, group) => {
    setForm((f) => {
      const isDifferentGroup = f.groupKey !== groupKey;
      let newDate = f.date;
      if (isDifferentGroup && f.date) {
        newDate = "";
        showToast("Date reset due to oil change", "error");
      }
      const oldest = group?.oldestPurchaseDate;
      if (oldest && newDate && newDate < oldest) {
        newDate = "";
        showToast(
          `Date reset. Cannot be before first purchase date (${fmtDisplay(oldest)})`,
          "error",
        );
      }
      return {
        ...f,
        groupKey,
        batchNumber: "", // filled by the FIFO service on save
        oilName: group?.oilName || "",
        supplier: group?.supplier || "",
        fragranceCode: group?.fragranceCode || f.fragranceCode,
        date: newDate,
      };
    });
  };

  // Exact kg (grams × bottles ÷ 1000, rounded to 1 mg) so whole-bottle FIFO
  // allocation lines up with the bottle size. Display still uses fmtKg.
  const totalOilUsed = useMemo(() => {
    const qty = parseFloat(form.qtyPerBottle);
    const bottles = parseFloat(form.noOfBottles);
    return !isNaN(qty) && !isNaN(bottles) && qty > 0 && bottles > 0
      ? String(roundKg((qty * bottles) / 1000))
      : null;
  }, [form.qtyPerBottle, form.noOfBottles]);

  // Whole-bottle FIFO options: a batch only supplies complete bottles of this
  // size; what is left in it goes to a later usage. Only valid for a whole
  // number of bottles.
  const fifoOptions = useMemo(() => {
    const qty = parseFloat(form.qtyPerBottle);
    const bottles = parseFloat(form.noOfBottles);
    if (!(qty > 0) || !Number.isInteger(bottles) || bottles <= 0) return null;
    return { bottleKg: roundKg(qty / 1000), bottles };
  }, [form.qtyPerBottle, form.noOfBottles]);

  // ── Stock context ─────────────────────────────────────────────────────────
  // Virtual parents (oil + supplier) with FIFO-ordered batches, computed from
  // the live purchases/usage snapshots. Read-only — nothing is written here.
  const inventoryGroups = useMemo(
    () => buildInventoryGroups(purchases, usage),
    [purchases, usage],
  );
  const editingRecord = useMemo(
    () => (editingId ? (usage.find((u) => u.id === editingId) ?? null) : null),
    [usage, editingId],
  );
  // Historical records were bound to one batch and keep that behaviour.
  const isLegacyEdit = !!editingRecord && !isAllocatedUsage(editingRecord);
  const selectedGroup = useMemo(
    () => inventoryGroups.find((g) => g.key === form.groupKey) ?? null,
    [inventoryGroups, form.groupKey],
  );

  // Batches FIFO may draw from for the current form: same group, purchased on
  // or before the usage date. When editing a FIFO record its own allocation is
  // credited back so that stock counts as available again.
  const fifoBatches = useMemo(() => {
    if (!selectedGroup) return [];
    let batches = selectedGroup.batches;
    if (editingRecord && isAllocatedUsage(editingRecord)) {
      const credit = new Map();
      editingRecord.allocations.forEach((a) =>
        credit.set(
          a.purchaseId,
          (credit.get(a.purchaseId) ?? 0) + Number(a.quantity ?? 0),
        ),
      );
      batches = batches.map((b) =>
        credit.has(b.id)
          ? { ...b, remaining: b.remaining + credit.get(b.id) }
          : b,
      );
    }
    return eligibleBatchesForDate(batches, form.date || null);
  }, [selectedGroup, editingRecord, form.date]);

  const remainingStock = useMemo(() => {
    if (isLegacyEdit) {
      // Legacy path: single batch, this record's own usage excluded.
      const purchase = purchases.find(
        (p) => p.batchNumber === form.batchNumber,
      );
      if (!purchase) return null;
      const legacyUsed = computeLegacyUsedByBatchNumber(usage, {
        excludeUsageId: editingId,
      });
      return getPurchaseStock(purchase, legacyUsed).remaining.toFixed(2);
    }
    if (!selectedGroup) return null;
    return fifoBatches
      .reduce((s, b) => s + Math.max(0, b.remaining), 0)
      .toFixed(2);
  }, [
    isLegacyEdit,
    purchases,
    usage,
    editingId,
    form.batchNumber,
    selectedGroup,
    fifoBatches,
  ]);

  // Live FIFO preview — the same pure algorithm the transaction runs on commit.
  const fifoPreview = useMemo(() => {
    if (isLegacyEdit || !selectedGroup || !totalOilUsed) return null;
    return allocateFifo(
      fifoBatches,
      parseFloat(totalOilUsed),
      fifoOptions ?? {},
    );
  }, [isLegacyEdit, selectedGroup, fifoBatches, totalOilUsed, fifoOptions]);

  const sortedUsage = useMemo(
    () =>
      [...usage].sort((a, b) => {
        if (!a.date) return 1;
        if (!b.date) return -1;
        return new Date(b.date) - new Date(a.date);
      }),
    [usage],
  );
  const filteredUsage = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sortedUsage;
    return sortedUsage.filter(
      (u) =>
        (u.oilName || "").toLowerCase().includes(q) ||
        (u.supplier || "").toLowerCase().includes(q) ||
        getUsageBatchNumbers(u).some((b) => b.toLowerCase().includes(q)) ||
        (u.client || "").toLowerCase().includes(q) ||
        (u.variantName || "").toLowerCase().includes(q) ||
        (u.category || "").toLowerCase().includes(q) ||
        (u.fragranceCode || "").toLowerCase().includes(q) ||
        (u.remarks || "").toLowerCase().includes(q),
    );
  }, [sortedUsage, searchQuery]);

  const overStock = isLegacyEdit
    ? !!(
        totalOilUsed &&
        remainingStock !== null &&
        parseFloat(totalOilUsed) > parseFloat(remainingStock)
      )
    : !!(
        fifoPreview &&
        !fifoPreview.ok &&
        fifoPreview.reason === "INSUFFICIENT_STOCK"
      );

  const submit = async () => {
    const {
      date,
      client,
      category,
      variantName,
      size,
      qtyPerBottle,
      noOfBottles,
    } = form;
    const hasSource = isLegacyEdit ? !!form.batchNumber : !!form.groupKey;
    if (
      !date ||
      !hasSource ||
      !client ||
      !category ||
      !variantName ||
      !size ||
      !qtyPerBottle ||
      !noOfBottles
    ) {
      showToast("All required fields must be filled", "error");
      return;
    }
    const requiredKg = parseFloat(totalOilUsed);
    if (!Number.isFinite(requiredKg) || requiredKg <= 0) {
      showToast("Total oil used must be greater than zero", "error");
      return;
    }
    if (!isLegacyEdit && !fifoOptions) {
      showToast("Number of bottles must be a whole number", "error");
      return;
    }
    if (isLegacyEdit) {
      const selectedPurchase = purchases.find(
        (p) => p.batchNumber === form.batchNumber,
      );
      if (selectedPurchase?.date && date < selectedPurchase.date) {
        showToast(
          `Date cannot be before the purchase date (${fmtDisplay(selectedPurchase.date)})`,
          "error",
        );
        return;
      }
    } else if (!selectedGroup) {
      showToast("Selected oil is no longer available", "error");
      return;
    } else if (
      selectedGroup.oldestPurchaseDate &&
      date < selectedGroup.oldestPurchaseDate
    ) {
      showToast(
        `Date cannot be before the first purchase date (${fmtDisplay(selectedGroup.oldestPurchaseDate)})`,
        "error",
      );
      return;
    }
    if (overStock) {
      const msg =
        !isLegacyEdit && fifoPreview?.wholeBottles
          ? `You need ${fifoPreview.totalRequiredBottles} bottles (${fmtKg(totalOilUsed)}) but only ${fifoPreview.totalAvailableBottles} complete bottle${fifoPreview.totalAvailableBottles === 1 ? "" : "s"} (${fmtKg(fifoPreview.totalAvailable)}) can be filled from ${form.oilName} (${form.supplier}). Leftover oil that cannot fill a full bottle is not used.`
          : `You need ${fmtKg(totalOilUsed)} but only ${fmtKg(remainingStock)} is available for ${form.oilName} (${isLegacyEdit ? form.batchNumber : form.supplier}).`;
      Alert.alert("Insufficient Stock", msg, [{ text: "OK" }]);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        date,
        oilName: form.oilName,
        supplier: form.supplier,
        client: client.trim(),
        category: category.trim(),
        variantName: variantName.trim(),
        size: parseFloat(size),
        qtyPerBottle: parseFloat(qtyPerBottle),
        noOfBottles: parseFloat(noOfBottles),
        totalOilUsed: requiredKg,
        fragranceCode: form.fragranceCode.trim(),
        remarks: form.remarks ?? "",
      };
      if (isLegacyEdit) {
        // Historical single-batch record: unchanged behaviour.
        await update(editingId, {
          ...payload,
          batchNumber: form.batchNumber,
          updatedByInitials: initials,
          updatedByName: displayName,
        });
        showToast("Record updated ✓");
      } else if (editingId) {
        // FIFO record: release old allocations and re-validate atomically.
        await updateFifoUsage({
          usageId: editingId,
          groupKey: selectedGroup.key,
          candidatePurchaseIds: selectedGroup.batches.map((b) => b.id),
          usage,
          usageDate: date,
          requiredKg,
          ...fifoOptions,
          usagePayload: {
            ...payload,
            updatedByInitials: initials,
            updatedByName: displayName,
          },
        });
        showToast("Record updated ✓");
      } else {
        // New usage: FIFO allocation, purchase counters and the usage doc are
        // committed in ONE Firestore transaction (all or nothing).
        const result = await recordFifoUsage({
          groupKey: selectedGroup.key,
          candidatePurchaseIds: selectedGroup.batches.map((b) => b.id),
          usage,
          usageDate: date,
          requiredKg,
          ...fifoOptions,
          usagePayload: {
            ...payload,
            createdByInitials: initials,
            createdByName: displayName,
            createdByUid: user.uid,
          },
        });
        const n = result.allocations.length;
        showToast(
          n > 1
            ? `Usage recorded ✓ (FIFO across ${n} batches)`
            : "Usage recorded ✓",
        );
      }
      setShowForm(false);
      setForm(EMPTY);
      setEditingId(null);
    } catch (e) {
      if (isInsufficientStockError(e)) {
        // Re-validated inside the transaction: someone else may have consumed
        // this stock a moment ago. Nothing was written.
        Alert.alert(
          "Insufficient Stock",
          e.wholeBottles
            ? `You need ${e.totalRequiredBottles} bottles (${fmtKg(e.totalRequired)}) but only ${e.totalAvailableBottles} complete bottle${e.totalAvailableBottles === 1 ? "" : "s"} (${fmtKg(e.totalAvailable)}) can be filled from ${form.oilName} (${form.supplier}). Nothing was saved.`
            : `You need ${fmtKg(e.totalRequired)} but only ${fmtKg(e.totalAvailable)} is available for ${form.oilName} (${form.supplier}). Nothing was saved.`,
          [{ text: "OK" }],
        );
      } else if (
        e?.code === "NO_BATCHES" ||
        e?.code === "NOT_FOUND" ||
        e?.code === "NOT_ALLOCATED" ||
        e?.code === "INVALID_QUANTITY"
      ) {
        showToast(e.message, "error");
      } else {
        showToast("Failed to save. Check connection.", "error");
      }
    } finally {
      setSaving(false);
    }
  };

  // Oils (virtual parents) that still have stock — the picker's options.
  const stockPickerGroups = useMemo(
    () => inventoryGroups.filter((g) => g.totalRemaining > 0),
    [inventoryGroups],
  );

  const fmtDisplay = (d) => {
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
  const selectedPurchase = useMemo(
    () => purchases.find((p) => p.batchNumber === form.batchNumber) ?? null,
    [purchases, form.batchNumber],
  );
  const isSearchActive = searchQuery.trim().length > 0;

  return (
    <View style={{ flex: 1, backgroundColor: T.bg }}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {!user && (
          <InfoBanner onAction={() => setShowAuth(true)} actionLabel="Sign In">
            View-only mode —
          </InfoBanner>
        )}
        <View style={styles.topRow}>
          <Text style={styles.count}>
            {isSearchActive
              ? `${filteredUsage.length} of ${sortedUsage.length} record${sortedUsage.length !== 1 ? "s" : ""}`
              : `${sortedUsage.length} usage record${sortedUsage.length !== 1 ? "s" : ""}`}
          </Text>
          <View style={styles.topRowRight}>
            {sortedUsage.length > 0 && (
              <TouchableOpacity
                onPress={() => setShowExport(true)}
                style={styles.exportBtn}
                activeOpacity={0.7}
              >
                <Ionicons name="download-outline" size={15} color={T.green} />
                <Text style={styles.exportTxt}>Export</Text>
              </TouchableOpacity>
            )}
            <Btn onPress={openAdd} variant="gold" small>
              + Record Usage
            </Btn>
          </View>
        </View>

        {sortedUsage.length > 0 && (
          <View style={styles.listSearchRow}>
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => listSearchRef.current?.focus()}
              style={[
                styles.listSearchWrap,
                searchFocused && styles.searchBarWrapFocused,
              ]}
            >
              <Ionicons name="search" size={15} color={T.textMuted} />
              <TextInput
                ref={listSearchRef}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search oil, batch, client, variant…"
                placeholderTextColor={T.textMuted}
                autoCorrect={false}
                autoCapitalize="none"
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
                style={styles.searchInput}
                returnKeyType="search"
                onSubmitEditing={() => Keyboard.dismiss()}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity
                  onPress={() => {
                    setSearchQuery("");
                    listSearchRef.current?.focus();
                  }}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  style={styles.searchClearBtn}
                >
                  <View style={styles.searchClearCircle}>
                    <Ionicons name="close" size={9} color={T.textSub} />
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
        )}

        {isSearchActive && filteredUsage.length === 0 && (
          <View style={styles.noResultsWrap}>
            <Ionicons
              name="search"
              size={28}
              color={T.textMuted}
              style={{ marginBottom: 8 }}
            />
            <Text style={styles.noResultsTitle}>
              No records match "{searchQuery}"
            </Text>
            <Text style={styles.noResultsHint}>
              Try oil name, batch#, client, or variant
            </Text>
          </View>
        )}

        {sortedUsage.length === 0 && !loading ? (
          <EmptyState
            icon="🧴"
            title="No usage records"
            subtitle="Record usage once purchases are added"
          />
        ) : (
          filteredUsage.map((u) => (
            <TouchableOpacity
              key={u.id}
              onPress={() => setDetailRec(u)}
              activeOpacity={0.75}
            >
              <Card
                style={[
                  { marginBottom: 10 },
                  u.id === highlightedId && styles.highlightedCard,
                ]}
              >
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                        flexWrap: "wrap",
                      }}
                    >
                      <Text style={styles.variantName}>
                        {u.oilName.toUpperCase()}
                      </Text>
                      {u.id === highlightedId && (
                        <View style={styles.notifPill}>
                          <Ionicons
                            name="notifications"
                            size={9}
                            color={T.gold}
                          />
                          <Text style={styles.notifPillTxt}>New</Text>
                        </View>
                      )}
                      {u.client === "Sample" && (
                        <View style={styles.samplePill}>
                          <Text style={styles.samplePillTxt}>Sample</Text>
                        </View>
                      )}
                    </View>
                    {u.fragranceCode ? (
                      <View style={styles.codePill}>
                        <Text style={styles.codePillTxt}>
                          Frag Code: {u.fragranceCode}
                        </Text>
                      </View>
                    ) : null}
                    <Text style={styles.meta}>{u.supplier.toUpperCase()}</Text>
                    <Text style={styles.meta}>{describeUsageBatches(u)}</Text>
                    <Text style={styles.dateText}>{fmtDisplay(u.date)}</Text>
                  </View>
                  <View style={styles.rightCol}>
                    <View style={styles.usedBox}>
                      <Text style={styles.usedValue}>
                        {fmtKg(u.totalOilUsed)}
                      </Text>
                      <Text style={styles.usedLabel}>oil used</Text>
                    </View>
                    {u.createdByInitials && (
                      <View style={styles.avatarRow}>
                        <InitialsBadge initials={u.createdByInitials} />
                        <Text style={styles.avatarName}>{u.createdByName}</Text>
                      </View>
                    )}
                  </View>
                </View>
                <View style={styles.tagsRow}>
                  {u.client !== "Sample" && (
                    <View style={styles.tag}>
                      <Text style={styles.tagText}>
                        {u.client.toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={styles.tag}>
                    <Text style={styles.tagText}>
                      {u.variantName.toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.tag}>
                    <Text style={styles.tagText}>
                      {u.category.toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.tag}>
                    <Text style={styles.tagText}>{u.size} ML</Text>
                  </View>
                  <View style={styles.tag}>
                    <Text style={styles.tagText}>{u.qtyPerBottle} GRAMS</Text>
                  </View>
                  <View style={styles.tag}>
                    <Text style={styles.tagText}>
                      {u.noOfBottles}{" "}
                      {u.noOfBottles === 1 ? "BOTTLE" : "BOTTLES"}
                    </Text>
                  </View>
                  {u.remarks ? (
                    <View style={styles.tag}>
                      <Text style={styles.tagText}>
                        {u.remarks.toUpperCase()}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </Card>
            </TouchableOpacity>
          ))
        )}
      </ScrollView>

      <Modal
        visible={showForm}
        animationType="slide"
        transparent
        onRequestClose={() => {
          if (activePicker || activeStockPicker) {
            setActivePicker(null);
            setActiveStockPicker(null);
          } else {
            setShowForm(false);
          }
        }}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.sheet,
              (activePicker || activeStockPicker) && { padding: 0 },
            ]}
          >
            {activePicker ? (
              <PickerScreen
                config={activePicker}
                onClose={() => setActivePicker(null)}
              />
            ) : activeStockPicker ? (
              <StockPickerScreen
                config={activeStockPicker}
                onClose={() => setActiveStockPicker(null)}
              />
            ) : (
              <>
                <Toast
                  visible={toast.visible}
                  message={toast.message}
                  type={toast.type}
                />
                <View style={styles.sheetHandle} />
                <View style={styles.sheetHeader}>
                  <Text style={styles.sheetTitle}>
                    {editingId ? "Edit Usage" : "Record Usage"}
                  </Text>
                  <TouchableOpacity onPress={() => setShowForm(false)}>
                    <Ionicons name="close" size={22} color={T.textSub} />
                  </TouchableOpacity>
                </View>
                <KeyboardAwareScrollView
                  contentContainerStyle={{ paddingBottom: 20 }}
                  keyboardShouldPersistTaps="handled"
                  enableOnAndroid
                  extraScrollHeight={20}
                >
                  <Field label="Date" required>
                    <TouchableOpacity
                      onPress={() => {
                        if (!form.groupKey && !form.batchNumber) {
                          showToast("Select an oil first", "error");
                          return;
                        }
                        setShowCal((v) => !v);
                      }}
                      style={styles.dateTrigger}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.dateTriggerText,
                          !form.date && { color: T.textMuted },
                        ]}
                      >
                        {form.date
                          ? fmtDisplay(form.date)
                          : "Tap to select date…"}
                      </Text>
                      <Ionicons
                        name={showCal ? "chevron-up" : "calendar-outline"}
                        size={18}
                        color={T.textSub}
                      />
                    </TouchableOpacity>
                    {showCal && (
                      <MiniCalendar
                        value={form.date}
                        onChange={(d) => {
                          set("date", d);
                          setShowCal(false);
                        }}
                        minDate={
                          isLegacyEdit
                            ? (selectedPurchase?.date ?? undefined)
                            : (selectedGroup?.oldestPurchaseDate ?? undefined)
                        }
                      />
                    )}
                  </Field>

                  <Field
                    label={isLegacyEdit ? "Batch Number" : "Oil / Supplier"}
                    required
                  >
                    <TouchableOpacity
                      onPress={() => {
                        if (isLegacyEdit) {
                          showToast(
                            "Historical record — its batch cannot be changed",
                            "error",
                          );
                          return;
                        }
                        setActiveStockPicker({
                          value: form.groupKey,
                          onChange: handleGroupSelect,
                          groups: stockPickerGroups,
                          placeholder: "Select an oil",
                        });
                      }}
                      style={styles.pickerTrigger}
                      activeOpacity={0.7}
                    >
                      {isLegacyEdit ? (
                        <View style={{ flex: 1 }}>
                          <Text
                            style={styles.batchTriggerOil}
                            numberOfLines={1}
                          >
                            {(selectedPurchase?.oilName ?? form.oilName).toUpperCase()}
                          </Text>
                          <Text
                            style={styles.batchTriggerMeta}
                            numberOfLines={1}
                          >
                            {(selectedPurchase?.supplier ?? form.supplier).toUpperCase()} · Batch#{" "}
                            {form.batchNumber}
                          </Text>
                          {selectedPurchase?.fragranceCode ? (
                            <Text
                              style={styles.batchTriggerCode}
                              numberOfLines={1}
                            >
                              Frag. Code#{" "}
                              {selectedPurchase.fragranceCode.toUpperCase()}
                            </Text>
                          ) : null}
                        </View>
                      ) : selectedGroup ? (
                        <View style={{ flex: 1 }}>
                          <Text
                            style={styles.batchTriggerOil}
                            numberOfLines={1}
                          >
                            {selectedGroup.oilName.toUpperCase()}
                          </Text>
                          <Text
                            style={styles.batchTriggerMeta}
                            numberOfLines={1}
                          >
                            {selectedGroup.supplier.toUpperCase()} ·{" "}
                            {selectedGroup.batchCount} batch
                            {selectedGroup.batchCount !== 1 ? "es" : ""} · FIFO
                          </Text>
                          {selectedGroup.fragranceCode ? (
                            <Text
                              style={styles.batchTriggerCode}
                              numberOfLines={1}
                            >
                              Frag. Code#{" "}
                              {selectedGroup.fragranceCode.toUpperCase()}
                            </Text>
                          ) : null}
                        </View>
                      ) : (
                        <Text
                          style={[
                            styles.pickerTriggerText,
                            { color: T.textMuted },
                          ]}
                        >
                          Select an oil
                        </Text>
                      )}
                      <Ionicons
                        name="chevron-down"
                        size={14}
                        color={T.textSub}
                      />
                    </TouchableOpacity>
                  </Field>

                  {remainingStock !== null && (
                    <View
                      style={[
                        styles.stockBadge,
                        parseFloat(remainingStock) <= 0
                          ? styles.stockOut
                          : parseFloat(remainingStock) < 0.5
                            ? styles.stockLow
                            : styles.stockOk,
                      ]}
                    >
                      <Text
                        style={[
                          styles.stockBadgeText,
                          {
                            color:
                              parseFloat(remainingStock) <= 0
                                ? T.red
                                : parseFloat(remainingStock) < 0.5
                                  ? T.amber
                                  : T.green,
                          },
                        ]}
                      >
                        {parseFloat(remainingStock) <= 0
                          ? `No stock left for ${form.oilName}${
                              !isLegacyEdit &&
                              form.date &&
                              (selectedGroup?.totalRemaining ?? 0) > 0
                                ? " on the selected date"
                                : ""
                            }`
                          : `${fmtKg(remainingStock)} available — ${form.oilName}${
                              !isLegacyEdit
                                ? ` · ${fifoBatches.filter((b) => b.remaining > 0).length} batch${fifoBatches.filter((b) => b.remaining > 0).length !== 1 ? "es" : ""} (FIFO)`
                                : ""
                            }`}
                      </Text>
                    </View>
                  )}

                  <View style={styles.twoCol}>
                    <Field label="Oil Name" style={{ flex: 1, marginRight: 8 }}>
                      <Input
                        value={form.oilName}
                        editable={false}
                        placeholder="Auto-filled"
                      />
                    </Field>
                    <Field label="Supplier" style={{ flex: 1 }}>
                      <Input
                        value={form.supplier}
                        editable={false}
                        placeholder="Auto-filled"
                      />
                    </Field>
                  </View>

                  <Field label="Fragrance Code (optional)">
                    <Input
                      value={form.fragranceCode}
                      onChangeText={(v) => set("fragranceCode", v)}
                      placeholder="Auto-filled or enter manually"
                      autoCapitalize="characters"
                      editable={
                        !form.fragranceCode ||
                        !(isLegacyEdit
                          ? selectedPurchase?.fragranceCode
                          : selectedGroup?.fragranceCode)
                      }
                    />
                  </Field>

                  <Field label="Client" required>
                    <TouchableOpacity
                      onPress={() =>
                        setActivePicker({
                          value: form.client,
                          onChange: (v) => set("client", v),
                          options: clients,
                          addItem: addClient,
                          editItem: editClient,
                          placeholder: "Select a client",
                        })
                      }
                      style={styles.pickerTrigger}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.pickerTriggerText,
                          !form.client && { color: T.textMuted },
                        ]}
                      >
                        {form.client
                          ? form.client.toUpperCase()
                          : "Select a client"}
                      </Text>
                      <Ionicons
                        name="chevron-down"
                        size={14}
                        color={T.textSub}
                      />
                    </TouchableOpacity>
                  </Field>

                  <View style={styles.twoCol}>
                    <Field
                      label="Category"
                      required
                      style={{ flex: 1, marginRight: 8 }}
                    >
                      <TouchableOpacity
                        onPress={() =>
                          setActivePicker({
                            value: form.category,
                            onChange: (v) => set("category", v),
                            options: categories,
                            addItem: addCategory,
                            editItem: editCategory,
                            placeholder: "Select a category",
                          })
                        }
                        style={styles.pickerTrigger}
                        activeOpacity={0.7}
                      >
                        <Text
                          style={[
                            styles.pickerTriggerText,
                            !form.category && { color: T.textMuted },
                          ]}
                        >
                          {form.category
                            ? form.category.toUpperCase()
                            : "Select"}
                        </Text>
                        <Ionicons
                          name="chevron-down"
                          size={14}
                          color={T.textSub}
                        />
                      </TouchableOpacity>
                    </Field>
                    <Field label="Size (ml)" required style={{ flex: 1 }}>
                      <Input
                        value={form.size}
                        onChangeText={(v) => set("size", v)}
                        placeholder="50"
                        keyboardType="decimal-pad"
                      />
                    </Field>
                  </View>

                  <Field label="Variant Name" required>
                    <TouchableOpacity
                      onPress={() =>
                        setActivePicker({
                          value: form.variantName,
                          onChange: (v) => set("variantName", v),
                          options: variantNames,
                          addItem: addVariantName,
                          editItem: editVariantName,
                          placeholder: "Select a variant name",
                        })
                      }
                      style={styles.pickerTrigger}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.pickerTriggerText,
                          !form.variantName && { color: T.textMuted },
                        ]}
                      >
                        {form.variantName
                          ? form.variantName.toUpperCase()
                          : "Select a variant name"}
                      </Text>
                      <Ionicons
                        name="chevron-down"
                        size={14}
                        color={T.textSub}
                      />
                    </TouchableOpacity>
                  </Field>

                  <View style={styles.twoCol}>
                    <Field
                      label="EDP / EDT (Grams)"
                      required
                      style={{ flex: 1, marginRight: 8 }}
                    >
                      <Input
                        value={form.qtyPerBottle}
                        onChangeText={(v) => set("qtyPerBottle", v)}
                        placeholder="15"
                        keyboardType="decimal-pad"
                      />
                    </Field>
                    <Field label="No. Bottles" required style={{ flex: 1 }}>
                      <Input
                        value={form.noOfBottles}
                        onChangeText={(v) => set("noOfBottles", v)}
                        placeholder="10"
                        keyboardType="decimal-pad"
                      />
                    </Field>
                  </View>

                  <Field label="Remarks (optional)">
                    <Input
                      value={form.remarks}
                      onChangeText={(v) => set("remarks", v)}
                      placeholder="Any notes…"
                      multiline
                      style={{ minHeight: 60, textAlignVertical: "top" }}
                    />
                  </Field>

                  <Field label="Total Oil Used">
                    <View
                      style={[styles.calcBox, overStock && styles.calcBoxError]}
                    >
                      <Text
                        style={[
                          styles.calcValue,
                          overStock && { color: T.red },
                        ]}
                      >
                        {totalOilUsed
                          ? fmtKg(totalOilUsed)
                          : "Fill in EDP/EDT and bottles above"}
                      </Text>
                    </View>
                  </Field>

                  {totalOilUsed && !overStock && (
                    <View style={styles.formulaBox}>
                      <Text style={styles.formulaText}>
                        ({form.qtyPerBottle} g × {form.noOfBottles}{" "}
                        {parseFloat(form.noOfBottles) === 1
                          ? "bottle"
                          : "bottles"}
                        ) ÷ 1000 = {fmtKg(totalOilUsed)}
                      </Text>
                    </View>
                  )}
                  {fifoPreview && (
                    <FifoAllocationPreview
                      result={fifoPreview}
                      batches={fifoBatches}
                    />
                  )}
                  {totalOilUsed && remainingStock !== null && (
                    <StockSummaryBanner
                      available={remainingStock}
                      using={totalOilUsed}
                      overStock={overStock}
                    />
                  )}
                </KeyboardAwareScrollView>
                <View style={styles.formActions}>
                  <Btn
                    onPress={() => setShowForm(false)}
                    variant="secondary"
                    style={{ flex: 1 }}
                  >
                    Cancel
                  </Btn>
                  <Btn
                    onPress={submit}
                    variant="gold"
                    style={{ flex: 2 }}
                    loading={saving}
                  >
                    {editingId ? "Update Record" : "Save Usage"}
                  </Btn>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      <UsageDetailModal
        record={detailRec}
        visible={!!detailRec}
        onClose={() => setDetailRec(null)}
        onEdit={() => openEdit(detailRec)}
        onDelete={() => confirmDelete(detailRec)}
        canEdit={canEditRecord(detailRec)}
        isOwnRecord={!!user && detailRec?.createdByUid === user?.uid}
        isMaster={isMaster}
        isHighlighted={detailRec?.id === highlightedId}
      />
      <ExportModal
        visible={showExport}
        onClose={() => setShowExport(false)}
        usage={sortedUsage}
      />
      <AuthModal visible={showAuth} onClose={() => setShowAuth(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40 },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  topRowRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  count: { fontSize: 13, color: T.textSub },
  exportBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: T.greenLight,
    borderWidth: 1,
    borderColor: T.greenBorder ?? T.border,
  },
  exportTxt: { fontSize: 12, fontWeight: "600", color: T.green },
  cardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 10,
  },
  variantName: {
    fontSize: 17,
    fontWeight: "700",
    color: T.text,
    textTransform: "uppercase",
    letterSpacing: 0.3,
  },
  meta: { fontSize: 13, color: T.textSub, marginTop: 2 },
  dateText: { fontSize: 12, color: T.textMuted, marginTop: 1 },
  rightCol: { alignItems: "flex-end", gap: 6 },
  usedBox: { alignItems: "flex-end" },
  usedValue: { fontSize: 17, fontWeight: "700", color: T.red },
  usedLabel: { fontSize: 11, color: T.textMuted, marginTop: 2 },
  avatarRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  avatarName: { fontSize: 10, color: T.textMuted },
  tagsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tag: {
    backgroundColor: T.accentLight,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  tagText: { fontSize: 11, color: T.textSub, fontWeight: "600" },
  samplePill: {
    backgroundColor: T.greenLight,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  samplePillTxt: { fontSize: 10, color: T.green, fontWeight: "700" },
  highlightedCard: {
    borderWidth: 2,
    borderColor: T.gold,
    backgroundColor: T.goldLight + "33",
  },
  notifPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: T.goldLight,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: T.gold + "50",
  },
  notifPillTxt: { fontSize: 9, color: T.gold, fontWeight: "800" },
  modalOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(26,25,22,0.5)",
  },
  sheet: {
    flex: 1,
    backgroundColor: T.surface,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    padding: 20,
    paddingTop: 12,
    maxHeight: "92%",
  },
  sheetHandle: {
    width: 36,
    height: 4,
    backgroundColor: T.border,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 12,
  },
  sheetHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  sheetTitle: { fontSize: 17, fontWeight: "700", color: T.text },
  twoCol: { flexDirection: "row" },
  dateTrigger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1.5,
    borderColor: T.borderDark,
    borderRadius: S.radius,
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: T.surface,
  },
  dateTriggerText: { fontSize: 14, color: T.text },
  stockBadge: {
    borderRadius: S.radius,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 14,
    borderWidth: 1,
  },
  stockOk: { backgroundColor: T.greenLight, borderColor: T.greenBorder },
  stockLow: { backgroundColor: T.amberLight, borderColor: T.amberBorder },
  stockOut: { backgroundColor: T.redLight, borderColor: T.red },
  stockBadgeText: { fontSize: 12, fontWeight: "600" },
  calcBox: {
    backgroundColor: T.goldLight,
    borderWidth: 1.5,
    borderColor: T.gold,
    borderRadius: S.radius,
    padding: 12,
  },
  calcBoxError: { backgroundColor: T.redLight, borderColor: T.red },
  calcValue: { fontSize: 15, fontWeight: "700", color: T.gold },
  formulaBox: {
    backgroundColor: T.accentLight,
    borderRadius: S.radius,
    padding: 10,
    marginTop: -8,
    marginBottom: 8,
  },
  formulaText: { fontSize: 11, color: T.textSub, fontStyle: "italic" },
  stockSummaryBanner: {
    borderRadius: S.radius,
    marginTop: 8,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
  },
  stockBannerOk: { backgroundColor: T.greenLight, borderColor: T.green + "50" },
  stockBannerWarn: {
    backgroundColor: T.amberLight,
    borderColor: T.amber + "50",
  },
  stockBannerError: { backgroundColor: T.redLight, borderColor: T.red + "50" },
  stockSummaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 3,
  },
  stockSummaryLabel: { fontSize: 12, color: T.textSub, fontWeight: "600" },
  stockSummaryValue: { fontSize: 12, fontWeight: "700" },
  stockSummaryDivider: {
    height: 1,
    backgroundColor: T.border,
    marginVertical: 6,
  },
  listSearchRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
    gap: 8,
  },
  listSearchWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: T.border,
    borderRadius: S.radius,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === "ios" ? 10 : 7,
    backgroundColor: T.surface,
    gap: 8,
  },
  searchBarWrapFocused: {
    borderColor: T.gold,
    backgroundColor: T.goldLight + "aa",
  },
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
  kbDismissBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: S.radius,
    backgroundColor: T.accentLight,
    borderWidth: 1,
    borderColor: T.border,
  },
  kbDismissTxt: { fontSize: 13, fontWeight: "700", color: T.gold },
  noResultsWrap: {
    alignItems: "center",
    paddingVertical: 28,
    paddingHorizontal: 24,
  },
  noResultsTitle: {
    fontSize: 14,
    color: T.text,
    fontWeight: "600",
    textAlign: "center",
    marginBottom: 4,
  },
  noResultsHint: {
    fontSize: 12,
    color: T.textMuted,
    textAlign: "center",
    lineHeight: 17,
  },
  formActions: { flexDirection: "row", gap: 10, marginTop: 8 },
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
  pickerTrigger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1.5,
    borderColor: T.borderDark,
    borderRadius: S.radius,
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: T.surface,
  },
  pickerTriggerText: { fontSize: 14, color: T.text, flex: 1 },
  pickerOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(26,25,22,0.5)",
  },
  pickerSheet: {
    backgroundColor: T.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    height: "65%",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 20,
  },
  pickerHandle: {
    width: 40,
    height: 4,
    backgroundColor: T.border,
    borderRadius: 2,
    alignSelf: "center",
    marginTop: 12,
    marginBottom: 2,
  },
  pickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  pickerTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: T.text,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  pickerSubtitle: {
    fontSize: 11,
    color: T.textMuted,
    marginTop: 1,
    fontWeight: "500",
  },
  pickerCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: T.accentLight,
    alignItems: "center",
    justifyContent: "center",
  },
  pickerOption: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pickerOptionSel: { backgroundColor: T.goldLight },
  pickerOptionText: { fontSize: 14, color: T.text, fontWeight: "500" },
  pickerOptionTextSel: { color: T.gold, fontWeight: "700" },
  checkBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: T.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  addNewBtn: { paddingHorizontal: 18, paddingVertical: 15 },
  addNewBtnInner: { flexDirection: "row", alignItems: "center", gap: 10 },
  addNewIconWrap: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: T.goldLight,
    borderWidth: 1.5,
    borderColor: T.gold + "50",
    alignItems: "center",
    justifyContent: "center",
  },
  addNewBtnText: { fontSize: 14, color: T.gold, fontWeight: "700" },
  addNewRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  addConfirmBtn: {
    backgroundColor: T.gold,
    borderRadius: S.radius,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  addConfirmText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  editIconBtn: { padding: 4 },
  batchTriggerOil: { fontSize: 14, fontWeight: "700", color: T.text },
  batchTriggerMeta: { fontSize: 12, color: T.textSub, marginTop: 1 },
  batchTriggerCode: {
    fontSize: 11,
    color: T.gold,
    fontWeight: "700",
    marginTop: 2,
    letterSpacing: 0.4,
  },
  batchCard: {
    backgroundColor: T.surface,
    borderWidth: 1.5,
    borderColor: T.border,
    borderRadius: S.radius,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  batchCardSel: { borderColor: T.gold, backgroundColor: T.goldLight },
  batchCardEmpty: { opacity: 0.5 },
  batchCardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 2,
  },
  batchCardOil: {
    fontSize: 15,
    fontWeight: "800",
    color: T.text,
    letterSpacing: 0.2,
    flex: 1,
  },
  batchCardSupplier: { fontSize: 12, color: T.textSub, marginBottom: 8 },
  batchCardDate: {
    fontSize: 12,
    color: T.text,
    marginTop: -8,
    marginBottom: 8,
  },
  batchCardMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    alignItems: "center",
  },
  batchCardBadge: {
    backgroundColor: T.accentLight,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  batchCardCodeBadge: {
    backgroundColor: T.goldLight,
    borderWidth: 1,
    borderColor: T.gold + "40",
  },
  batchCardBadgeTxt: {
    fontSize: 11,
    color: T.textSub,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  batchCardStockPill: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  batchStockOk: { backgroundColor: T.greenLight },
  batchStockLow: { backgroundColor: T.amberLight },
  batchStockEmpty: { backgroundColor: T.redLight },
  batchCardStockTxt: { fontSize: 11, fontWeight: "700" },
  searchBarRow: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 14,
    marginTop: 10,
    marginBottom: 6,
    gap: 8,
  },
  searchBarWrap: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === "ios" ? 9 : 6,
    borderWidth: 1.5,
    borderColor: T.border,
    borderRadius: S.radius,
    backgroundColor: T.bg,
    gap: 8,
  },
});

const ps = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: Platform.OS === "ios" ? 16 : 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
    backgroundColor: T.surface,
  },
  backBtn: { width: 60 },
  backTxt: { fontSize: 15, color: T.gold, fontWeight: "600" },
  title: {
    fontSize: 15,
    fontWeight: "800",
    color: T.text,
    flex: 1,
    textAlign: "center",
  },
  searchRow: { flexDirection: "row", alignItems: "center", margin: 12, gap: 8 },
  searchWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: T.border,
    borderRadius: S.radius,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === "ios" ? 10 : 7,
    backgroundColor: T.surface,
    gap: 8,
  },
  searchWrapFocused: {
    borderColor: T.gold,
    backgroundColor: T.goldLight + "aa",
  },
  searchIcon: { fontSize: 15 },
  searchInput: { flex: 1, fontSize: 14, color: T.text, padding: 0, margin: 0 },
  clearCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: T.border,
    alignItems: "center",
    justifyContent: "center",
  },
  doneBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: S.radius,
    backgroundColor: T.accentLight,
    borderWidth: 1,
    borderColor: T.border,
  },
  doneTxt: { fontSize: 13, fontWeight: "700", color: T.gold },
  resultCount: {
    fontSize: 11,
    color: T.textMuted,
    paddingHorizontal: 16,
    marginBottom: 4,
  },
  option: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  optionSel: { backgroundColor: T.goldLight },
  optionTxt: { fontSize: 15, color: T.text, fontWeight: "500" },
  optionTxtSel: { color: T.gold, fontWeight: "700" },
  addNewRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  addIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: T.goldLight,
    borderWidth: 1.5,
    borderColor: T.gold + "50",
    alignItems: "center",
    justifyContent: "center",
  },
  addNewTxt: { fontSize: 15, color: T.gold, fontWeight: "700" },
  addRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  addBtn: {
    backgroundColor: T.gold,
    borderRadius: S.radius,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  addBtnTxt: { color: "#fff", fontWeight: "700", fontSize: 13 },
});
