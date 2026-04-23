// src/screens/PurchasesScreen.js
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

const EMPTY = {
  date: "",
  batchNumber: "",
  oilName: "",
  supplier: "",
  fragranceCode: "",
  quantityPurchased: "",
  remarks: "",
};

// ── Smart kg/g formatter ──────────────────────────────────────────────────────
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

// ── CSV Export helpers ────────────────────────────────────────────────────────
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

async function exportPurchasesToCSV(data, filename) {
  try {
    const rows = [
      ["=== PURCHASES EXPORT ==="],
      [
        "Date",
        "Batch Number",
        "Oil Name",
        "Supplier",
        "Fragrance Code",
        "Quantity Purchased (kg)",
        "Remarks",
        "Added By",
      ],
      ...data.map((p) => [
        p.date,
        p.batchNumber,
        p.oilName.toUpperCase(),
        p.supplier.toUpperCase(),
        p.fragranceCode ?? "",
        Number(p.quantityPurchased ?? 0).toFixed(4),
        p.remarks ?? "",
        p.createdByName ?? "",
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

// ── User Avatar Badge ─────────────────────────────────────────────────────────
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

// ── Inline Picker ─────────────────────────────────────────────────────────────
function InlinePicker({
  value,
  onChange,
  options,
  addItem,
  editItem,
  placeholder,
  onSelect,
}) {
  const [open, setOpen] = useState(false);
  const [addingNew, setAddingNew] = useState(false);
  const [newVal, setNewVal] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const searchRef = useRef(null);

  const filteredOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? options.filter((o) => o.toLowerCase().includes(q))
      : [...options];
    return filtered.sort((a, b) => a.localeCompare(b));
  }, [options, searchQuery]);

  const confirmNew = async () => {
    const trimmed = newVal.trim();
    if (!trimmed) return;
    setSaving(true);
    await addItem(trimmed);
    onChange(trimmed);
    if (onSelect) onSelect(trimmed);
    setNewVal("");
    setAddingNew(false);
    setOpen(false);
    setSaving(false);
    setSearchQuery("");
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
    if (value === editingItem.original) {
      onChange(trimmed);
      if (onSelect) onSelect(trimmed);
    }
    setEditingItem(null);
    setSaving(false);
  };

  const handlePick = (item) => {
    onChange(item);
    if (onSelect) onSelect(item);
    setOpen(false);
    setAddingNew(false);
    setEditingItem(null);
    setSearchQuery("");
  };

  const handleOpen = () => {
    setOpen(true);
    setAddingNew(false);
    setEditingItem(null);
    setSearchQuery("");
  };
  const handleClose = () => {
    setOpen(false);
    setSearchQuery("");
  };

  const isFiltered = searchQuery.trim() !== "";
  const showNoResults = isFiltered && filteredOptions.length === 0;

  return (
    <>
      <TouchableOpacity
        onPress={handleOpen}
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

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={handleClose}
      >
        <TouchableOpacity
          style={styles.pickerOverlay}
          activeOpacity={1}
          onPress={() => {
            if (!addingNew && !editingItem) handleClose();
          }}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            style={styles.pickerSheet}
          >
            <View style={{ flex: 1 }}>
              <View style={styles.pickerHandle} />
              <View style={styles.pickerHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.pickerTitle}>{placeholder}</Text>
                  {isFiltered && filteredOptions.length > 0 && (
                    <Text style={styles.pickerSubtitle}>
                      {filteredOptions.length} of {options.length} result
                      {filteredOptions.length !== 1 ? "s" : ""}
                    </Text>
                  )}
                  {isFiltered && filteredOptions.length === 0 && (
                    <Text style={styles.pickerSubtitle}>No matches</Text>
                  )}
                </View>
                <TouchableOpacity
                  onPress={handleClose}
                  style={styles.pickerCloseBtn}
                >
                  <Ionicons name="close" size={14} color={T.textSub} />
                </TouchableOpacity>
              </View>

              <View style={styles.searchBarRow}>
                <TouchableOpacity
                  activeOpacity={1}
                  onPress={() => searchRef.current?.focus()}
                  style={[
                    styles.searchBarWrap,
                    { flex: 1 },
                    searchFocused && styles.searchBarWrapFocused,
                  ]}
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
                    style={styles.searchInput}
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
                keyboardDismissMode="none"
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingBottom: 8 }}
                renderItem={({ item }) => {
                  if (item === "__add__") {
                    return addingNew ? (
                      <View
                        style={[
                          styles.addNewRow,
                          { borderBottomWidth: 1, borderBottomColor: T.border },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Input
                            value={newVal}
                            onChangeText={setNewVal}
                            placeholder={`New ${placeholder.replace("Select a ", "").replace("Select ", "").replace("…", "")}…`}
                            autoFocus
                          />
                        </View>
                        <TouchableOpacity
                          onPress={confirmNew}
                          style={[
                            styles.addConfirmBtn,
                            saving && { opacity: 0.6 },
                          ]}
                          disabled={saving}
                        >
                          <Text style={styles.addConfirmText}>
                            {saving ? "…" : "Add"}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={[
                          styles.addNewBtn,
                          { borderBottomWidth: 1, borderBottomColor: T.border },
                        ]}
                        onPress={() => {
                          setAddingNew(true);
                          setEditingItem(null);
                          Keyboard.dismiss();
                        }}
                        activeOpacity={0.7}
                      >
                        <View style={styles.addNewBtnInner}>
                          <View style={styles.addNewIconWrap}>
                            <Ionicons name="add" size={16} color={T.gold} />
                          </View>
                          <Text style={styles.addNewBtnText}>Add New</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  }

                  if (editingItem !== null && editingItem.original === item) {
                    return (
                      <View style={styles.addNewRow}>
                        <View style={{ flex: 1 }}>
                          <Input
                            value={editingItem?.draft ?? ""}
                            onChangeText={(v) =>
                              setEditingItem((e) =>
                                e ? { ...e, draft: v } : null,
                              )
                            }
                            autoFocus
                          />
                        </View>
                        <TouchableOpacity
                          onPress={confirmEdit}
                          style={[
                            styles.addConfirmBtn,
                            saving && { opacity: 0.6 },
                          ]}
                          disabled={saving}
                        >
                          <Text style={styles.addConfirmText}>
                            {saving ? "…" : "Save"}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => setEditingItem(null)}
                          style={[
                            styles.addConfirmBtn,
                            { backgroundColor: T.border, marginLeft: 4 },
                          ]}
                        >
                          <Text
                            style={[
                              styles.addConfirmText,
                              { color: T.textSub },
                            ]}
                          >
                            ✕
                          </Text>
                        </TouchableOpacity>
                      </View>
                    );
                  }

                  const isSelected = item === value;
                  return (
                    <TouchableOpacity
                      style={[
                        styles.pickerOption,
                        isSelected && styles.pickerOptionSel,
                      ]}
                      onPress={() => handlePick(item)}
                      activeOpacity={0.65}
                    >
                      <Text
                        style={[
                          styles.pickerOptionText,
                          isSelected && styles.pickerOptionTextSel,
                        ]}
                      >
                        {item.toUpperCase()}
                      </Text>
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 12,
                        }}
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
                            style={styles.editIconBtn}
                          >
                            <Ionicons
                              name="pencil"
                              size={13}
                              color={T.textSub}
                            />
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
                      opacity: 0.6,
                    }}
                  />
                )}
              />
            </View>
          </KeyboardAvoidingView>
        </TouchableOpacity>
      </Modal>
    </>
  );
}

// ── Purchase Detail Modal ─────────────────────────────────────────────────────
function PurchaseDetailModal({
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
    { label: "Batch Number", value: record.batchNumber?.toUpperCase() },
    { label: "Oil Name", value: record.oilName?.toUpperCase() },
    { label: "Supplier", value: record.supplier?.toUpperCase() },
    ...(record.fragranceCode
      ? [
          {
            label: "Fragrance Code",
            value: record.fragranceCode?.toUpperCase(),
          },
        ]
      : []),
    { label: "Quantity Purchased", value: fmtKg(record.quantityPurchased) },
    ...(record.remarks ? [{ label: "Remarks", value: record.remarks }] : []),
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
              <Text style={det.title}>{record.oilName?.toUpperCase()}</Text>
              <Text style={det.sub}>
                Batch# {record.batchNumber?.toUpperCase()} ·{" "}
                {record.supplier?.toUpperCase()}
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
              <Text style={det.highlightLabel}>Quantity Purchased</Text>
              <Text style={det.highlightValue}>
                {fmtKg(record.quantityPurchased)}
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
  const parseLocalDate = (dateStr) => {
    const [y, m, d] = dateStr.split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const today = maxDate ? parseLocalDate(maxDate) : new Date();
  const init = value ? new Date(value + "T00:00:00") : today;
  const [viewYear, setViewYear] = useState(init.getFullYear());
  const [viewMonth, setViewMonth] = useState(init.getMonth());
  const [mode, setMode] = useState("day");
  const selected = value ? parseLocalDate(value) : null;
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
    const c = new Date(viewYear, viewMonth, d);
    c.setHours(0, 0, 0, 0);
    const limit = maxDate ? new Date(maxDate + "T00:00:00") : new Date();
    limit.setHours(0, 0, 0, 0);
    return c > limit;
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
                        dis && cal.cellFuture,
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
                          dis && cal.cellTxtFuture,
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
  cellFuture: { opacity: 0.25 },
  cellTxtFuture: { color: T.textMuted },
});

// ── Export Modal ──────────────────────────────────────────────────────────────
function ExportModal({ visible, onClose, purchases }) {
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

  const filteredForExport = useMemo(() => {
    return purchases.filter((p) => {
      if (dateFrom && p.date < dateFrom) return false;
      if (dateTo && p.date > dateTo) return false;
      return true;
    });
  }, [purchases, dateFrom, dateTo]);

  const hasDateFilter = !!(dateFrom || dateTo);

  const handleExport = async () => {
    if (filteredForExport.length === 0) {
      Alert.alert(
        "Nothing to export",
        "No purchases match the selected date range.",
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
      const path = await exportPurchasesToCSV(
        filteredForExport,
        `Purchases${tag}_${ts}`,
      );
      await Sharing.shareAsync(path, {
        mimeType: "text/csv",
        dialogTitle: "Export Purchases",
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
              <Text style={exp.title}>Export Purchases</Text>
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
              <Ionicons name="cube-outline" size={18} color={T.gold} />
              <Text style={exp.summaryTxt}>
                {filteredForExport.length} of {purchases.length} purchase
                {purchases.length !== 1 ? "s" : ""} will be exported
              </Text>
            </View>
            <Text style={exp.sectionLabel}>DATE RANGE (OPTIONAL)</Text>
            <Text style={exp.sectionHint}>
              Leave blank to export all purchases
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
                "Quantity (kg)",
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

// ── Main Screen ───────────────────────────────────────────────────────────────
export default function PurchasesScreen({ highlightedId }) {
  const { user, initials, displayName, isMaster } = useAuth();
  const {
    data: purchases,
    loading,
    add,
    update,
    remove,
  } = useCollection("purchases", "createdAt");
  const { data: usage, update: updateUsage } = useCollection(
    "usage",
    "createdAt",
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
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const listSearchRef = useRef(null);
  const [activePicker, setActivePicker] = useState(null);

  // ── Auto-open detail modal when navigated from notification ──────────────
  useEffect(() => {
    if (!highlightedId || purchases.length === 0) return;
    const record = purchases.find((p) => p.id === highlightedId);
    if (record) setDetailRec(record);
  }, [highlightedId, purchases]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const oilNameOptions = useMemo(() => {
    const seen = new Set();
    return purchases
      .map((p) => p.oilName?.trim())
      .filter((v) => v && !seen.has(v) && seen.add(v))
      .sort();
  }, [purchases]);

  const supplierOptions = useMemo(() => {
    const seen = new Set();
    return purchases
      .map((p) => p.supplier?.trim())
      .filter((v) => v && !seen.has(v) && seen.add(v))
      .sort();
  }, [purchases]);

  const oilSupplierMeta = useMemo(() => {
    const map = new Map();
    purchases.forEach((p) => {
      if (p.oilName && p.supplier && p.fragranceCode) {
        const key = `${p.oilName.trim()}|||${p.supplier.trim()}`;
        map.set(key, p.fragranceCode);
      }
    });
    return map;
  }, [purchases]);

  const sortedPurchases = useMemo(() => {
    return [...purchases].sort((a, b) => {
      if (!a.date) return 1;
      if (!b.date) return -1;
      return new Date(b.date) - new Date(a.date);
    });
  }, [purchases]);

  const filteredPurchases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sortedPurchases;
    return sortedPurchases.filter(
      (p) =>
        (p.oilName || "").toLowerCase().includes(q) ||
        (p.supplier || "").toLowerCase().includes(q) ||
        (p.batchNumber || "").toLowerCase().includes(q) ||
        (p.fragranceCode || "").toLowerCase().includes(q) ||
        (p.remarks || "").toLowerCase().includes(q),
    );
  }, [sortedPurchases, searchQuery]);

  const isSearchActive = searchQuery.trim().length > 0;

  const tryAutoFillCode = (oilName, supplier) => {
    if (!oilName || !supplier) return;
    const key = `${oilName.trim()}|||${supplier.trim()}`;
    const code = oilSupplierMeta.get(key);
    if (code) set("fragranceCode", code);
  };

  const handleOilSelect = (name) => {
    set("fragranceCode", "");
    tryAutoFillCode(name, form.supplier);
  };
  const handleSupplierSelect = (supplier) => {
    set("fragranceCode", "");
    tryAutoFillCode(form.oilName, supplier);
  };

  const editOilName = async (oldVal, newVal) => {
    const affectedBatchNumbers = new Set(
      purchases
        .filter(
          (p) =>
            p.oilName?.trim().toLowerCase() === oldVal.trim().toLowerCase(),
        )
        .map((p) => p.batchNumber),
    );
    const purchasesToUpdate = purchases.filter((p) =>
      affectedBatchNumbers.has(p.batchNumber),
    );
    await Promise.all(
      purchasesToUpdate.map((p) => update(p.id, { oilName: newVal })),
    );
    const usageToUpdate = usage.filter((u) =>
      affectedBatchNumbers.has(u.batchNumber),
    );
    await Promise.all(
      usageToUpdate.map((u) => updateUsage(u.id, { oilName: newVal })),
    );
    if (form.oilName?.trim().toLowerCase() === oldVal.trim().toLowerCase())
      set("oilName", newVal);
  };

  const editSupplier = async (oldVal, newVal) => {
    const affectedBatchNumbers = new Set(
      purchases
        .filter(
          (p) =>
            p.supplier?.trim().toLowerCase() === oldVal.trim().toLowerCase(),
        )
        .map((p) => p.batchNumber),
    );
    const purchasesToUpdate = purchases.filter((p) =>
      affectedBatchNumbers.has(p.batchNumber),
    );
    await Promise.all(
      purchasesToUpdate.map((p) => update(p.id, { supplier: newVal })),
    );
    const usageToUpdate = usage.filter((u) =>
      affectedBatchNumbers.has(u.batchNumber),
    );
    await Promise.all(
      usageToUpdate.map((u) => updateUsage(u.id, { supplier: newVal })),
    );
    if (form.supplier?.trim().toLowerCase() === oldVal.trim().toLowerCase())
      set("supplier", newVal);
  };

  const canEditRecord = (record) => {
    if (!user || !record) return false;
    if (isMaster) return true;
    return record.createdByUid === user.uid && isWithinEditWindow(record);
  };

  const showToast = (message, type = "ok") => {
    setToast({ visible: true, message, type });
    setTimeout(() => setToast((t) => ({ ...t, visible: false })), 2500);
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
      oilName: record.oilName ?? "",
      supplier: record.supplier ?? "",
      fragranceCode: record.fragranceCode ?? "",
      quantityPurchased: String(record.quantityPurchased ?? ""),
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
      "Delete Purchase",
      `Delete "${record.oilName}" (${record.batchNumber})? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await remove(record.id);
              showToast("Purchase deleted");
            } catch {
              showToast("Failed to delete", "error");
            }
          },
        },
      ],
    );
  };

  const submit = async () => {
    const { date, batchNumber, oilName, supplier, quantityPurchased } = form;
    if (!date || !batchNumber || !oilName || !supplier || !quantityPurchased) {
      showToast("All fields are required", "error");
      return;
    }
    const duplicate = purchases.some(
      (p) =>
        p.batchNumber.toLowerCase() === batchNumber.trim().toLowerCase() &&
        p.id !== editingId,
    );
    if (duplicate) {
      Alert.alert(
        "Batch Already Exists",
        "This batch number is already used. Please choose another.",
      );
      return;
    }
    setSaving(true);
    try {
      const payload = {
        date,
        batchNumber: batchNumber.trim(),
        oilName: oilName.trim(),
        supplier: supplier.trim(),
        fragranceCode: form.fragranceCode.trim(),
        quantityPurchased: parseFloat(quantityPurchased),
        remarks: form.remarks.trim(),
      };
      if (editingId) {
        await update(editingId, {
          ...payload,
          updatedByInitials: initials,
          updatedByName: displayName,
        });
        showToast("Purchase updated ✓");
      } else {
        await add({
          ...payload,
          createdByInitials: initials,
          createdByName: displayName,
          createdByUid: user.uid,
        });
        showToast("Purchase added ✓");
      }
      setShowForm(false);
      setForm(EMPTY);
      setEditingId(null);
    } catch {
      showToast("Failed to save. Check connection.", "error");
    } finally {
      setSaving(false);
    }
  };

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
              ? `${filteredPurchases.length} of ${sortedPurchases.length} purchase${sortedPurchases.length !== 1 ? "s" : ""}`
              : `${sortedPurchases.length} purchase${sortedPurchases.length !== 1 ? "s" : ""}`}
          </Text>
          <View style={styles.topRowRight}>
            {sortedPurchases.length > 0 && (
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
              + New Purchase
            </Btn>
          </View>
        </View>

        {sortedPurchases.length > 0 && (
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
                placeholder="Search oil, batch, supplier, code…"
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

        {isSearchActive && filteredPurchases.length === 0 && (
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
              Try oil name, batch#, supplier or fragrance code
            </Text>
          </View>
        )}

        {sortedPurchases.length === 0 && !loading ? (
          <EmptyState
            icon="🛒"
            title="No purchases yet"
            subtitle='Tap "+ New Purchase" to add your first batch'
          />
        ) : (
          filteredPurchases.map((p) => (
            <TouchableOpacity
              key={p.id}
              onPress={() => setDetailRec(p)}
              activeOpacity={0.75}
            >
              <Card
                style={[
                  { marginBottom: 10 },
                  p.id === highlightedId && styles.highlightedCard,
                ]}
              >
                <View style={styles.cardRow}>
                  <View style={{ flex: 1 }}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                        flexWrap: "wrap",
                      }}
                    >
                      <Text style={styles.oilName}>
                        {p.oilName.toUpperCase()}
                      </Text>
                      {p.id === highlightedId && (
                        <View style={styles.notifPill}>
                          <Ionicons
                            name="notifications"
                            size={9}
                            color={T.gold}
                          />
                          <Text style={styles.notifPillTxt}>New</Text>
                        </View>
                      )}
                    </View>
                    {p.fragranceCode ? (
                      <View style={styles.codePill}>
                        <Text style={styles.codePillTxt}>
                          Frag Code: {p.fragranceCode}
                        </Text>
                      </View>
                    ) : null}
                    <Text style={styles.meta}>{p.supplier.toUpperCase()}</Text>
                    <Text style={styles.meta}>
                      Batch# {p.batchNumber.toUpperCase()}
                    </Text>
                    {p.remarks ? (
                      <View style={styles.codePill}>
                        <Text style={styles.codePillTxt}>
                          {p.remarks.toUpperCase()}
                        </Text>
                      </View>
                    ) : null}
                    <Text style={styles.date}>{fmtDate(p.date)}</Text>
                  </View>
                  <View style={styles.rightCol}>
                    <View style={styles.qtyBox}>
                      <Text style={styles.qty}>
                        {fmtKg(p.quantityPurchased)}
                      </Text>
                      <Text style={styles.qtyLabel}>purchased</Text>
                    </View>
                    {p.createdByInitials && (
                      <View style={styles.avatarRow}>
                        <InitialsBadge initials={p.createdByInitials} />
                        <Text style={styles.avatarName}>{p.createdByName}</Text>
                      </View>
                    )}
                  </View>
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
          if (activePicker) {
            setActivePicker(null);
          } else {
            setShowForm(false);
          }
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.sheet, activePicker && { padding: 0 }]}>
            {activePicker ? (
              <PickerScreen
                config={activePicker}
                onClose={() => setActivePicker(null)}
              />
            ) : (
              <>
                <View style={styles.sheetHandle} />
                <View style={styles.sheetHeader}>
                  <Text style={styles.sheetTitle}>
                    {editingId ? "Edit Purchase" : "New Purchase"}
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
                      onPress={() => setShowCal((v) => !v)}
                      style={styles.dateTrigger}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.dateTriggerText,
                          !form.date && { color: T.textMuted },
                        ]}
                      >
                        {form.date ? fmtDate(form.date) : "Tap to select date…"}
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
                      />
                    )}
                  </Field>

                  <Field label="Batch Number" required>
                    <Input
                      value={form.batchNumber}
                      onChangeText={(v) => set("batchNumber", v)}
                      placeholder="e.g. BATCH-001"
                      editable={!editingId}
                    />
                  </Field>

                  <Field label="Oil Name" required>
                    <TouchableOpacity
                      onPress={() =>
                        setActivePicker({
                          value: form.oilName,
                          onChange: (v) => {
                            set("oilName", v);
                            handleOilSelect(v);
                          },
                          options: oilNameOptions,
                          addItem: async () => {},
                          editItem: editOilName,
                          placeholder: "Select an oil",
                        })
                      }
                      style={styles.pickerTrigger}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.pickerTriggerText,
                          !form.oilName && { color: T.textMuted },
                        ]}
                      >
                        {form.oilName
                          ? form.oilName.toUpperCase()
                          : "Select an oil"}
                      </Text>
                      <Ionicons
                        name="chevron-down"
                        size={14}
                        color={T.textSub}
                      />
                    </TouchableOpacity>
                  </Field>

                  <Field label="Supplier" required>
                    <TouchableOpacity
                      onPress={() =>
                        setActivePicker({
                          value: form.supplier,
                          onChange: (v) => {
                            set("supplier", v);
                            handleSupplierSelect(v);
                          },
                          options: supplierOptions,
                          addItem: async () => {},
                          editItem: editSupplier,
                          placeholder: "Select a supplier",
                        })
                      }
                      style={styles.pickerTrigger}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.pickerTriggerText,
                          !form.supplier && { color: T.textMuted },
                        ]}
                      >
                        {form.supplier
                          ? form.supplier.toUpperCase()
                          : "Select a supplier"}
                      </Text>
                      <Ionicons
                        name="chevron-down"
                        size={14}
                        color={T.textSub}
                      />
                    </TouchableOpacity>
                  </Field>

                  <Field label="Fragrance Code (optional)">
                    <Input
                      value={form.fragranceCode}
                      onChangeText={(v) => set("fragranceCode", v)}
                      placeholder="Auto-filled or enter manually"
                      autoCapitalize="characters"
                    />
                  </Field>

                  <Field label="Quantity Purchased (kg)" required>
                    <Input
                      value={form.quantityPurchased}
                      onChangeText={(v) => set("quantityPurchased", v)}
                      placeholder="e.g. 5"
                      keyboardType="decimal-pad"
                    />
                  </Field>

                  <Field label="Remarks (optional)">
                    <Input
                      value={form.remarks}
                      onChangeText={(v) => set("remarks", v)}
                      placeholder="e.g. any notes"
                      multiline
                      style={{ minHeight: 60, textAlignVertical: "top" }}
                    />
                  </Field>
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
                    {editingId ? "Update Purchase" : "Save Purchase"}
                  </Btn>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      <PurchaseDetailModal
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
        purchases={sortedPurchases}
      />
      <AuthModal visible={showAuth} onClose={() => setShowAuth(false)} />
      <Toast
        visible={toast.visible}
        message={toast.message}
        type={toast.type}
      />
    </View>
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
    maxHeight: "80%",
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
    backgroundColor: T.goldLight,
    borderRadius: S.radiusLg,
    padding: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderWidth: 1,
    borderColor: T.gold + "60",
  },
  highlightLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: T.gold,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  highlightValue: { fontSize: 22, fontWeight: "800", color: T.gold },
  actions: {
    flexDirection: "row",
    gap: 10,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: T.border,
    alignItems: "center",
  },
  expiredNote: { fontSize: 11, color: T.textMuted, fontStyle: "italic" },
});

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
  cardRow: { flexDirection: "row", alignItems: "flex-start" },
  oilName: {
    fontSize: 17,
    fontWeight: "700",
    color: T.text,
    textTransform: "uppercase",
  },
  meta: { fontSize: 13, color: T.textSub, marginTop: 2 },
  date: { fontSize: 12, color: T.textMuted, marginTop: 1 },
  rightCol: { alignItems: "flex-end", gap: 6 },
  qtyBox: { alignItems: "flex-end" },
  qty: { fontSize: 17, fontWeight: "700", color: T.gold },
  qtyLabel: { fontSize: 11, color: T.textMuted, marginTop: 2 },
  avatarRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  avatarName: { fontSize: 10, color: T.textMuted },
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
    maxHeight: "90%",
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
    marginBottom: 20,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: T.text,
    letterSpacing: -0.3,
  },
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
  formActions: { flexDirection: "row", gap: 10, marginTop: 8 },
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
  kbDismissBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: S.radius,
    backgroundColor: T.accentLight,
    borderWidth: 1,
    borderColor: T.border,
  },
  kbDismissTxt: { fontSize: 13, fontWeight: "700", color: T.gold },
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
