// src/components/inventory/StockPickerScreen.js
// Usage form picker: choose an oil + supplier (virtual parent). The FIFO
// service decides which batches are consumed, so no batch is picked manually.
import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useRef, useState } from "react";
import { FlatList, Keyboard, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { S, T } from "../../config/theme";
import { fmtDateShort, fmtKg, pluralBatches } from "./inventoryFormat";

export function StockPickerScreen({ config, onClose }) {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const searchRef = useRef(null);
  const groups = useMemo(() => config?.groups ?? [], [config]);
  const value = config?.value ?? "";
  const placeholder = config?.placeholder ?? "Select an oil";

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        (g.oilName || "").toLowerCase().includes(q) ||
        (g.supplier || "").toLowerCase().includes(q) ||
        (g.fragranceCode || "").toLowerCase().includes(q) ||
        g.batches.some((b) => (b.batchNumber || "").toLowerCase().includes(q)),
    );
  }, [groups, searchQuery]);

  if (!config) return null;
  const isFiltered = searchQuery.trim() !== "";

  const handleClose = () => {
    Keyboard.dismiss();
    setSearchQuery("");
    onClose();
  };
  const handlePick = (group) => {
    config.onChange?.(group.key, group);
    handleClose();
  };

  return (
    <View style={{ flex: 1, backgroundColor: T.bg }}>
      <View style={styles.header}>
        <TouchableOpacity onPress={handleClose} style={styles.backBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text style={styles.backTxt}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.title} numberOfLines={1}>
          {placeholder}
        </Text>
        <View style={{ width: 60 }} />
      </View>

      <View style={styles.searchRow}>
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => searchRef.current?.focus()}
          style={[styles.searchWrap, searchFocused && styles.searchWrapFocused]}
        >
          <Ionicons name="search" size={15} color={T.textMuted} />
          <TextInput
            ref={searchRef}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search oil, supplier, batch, code…"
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
            >
              <View style={styles.clearCircle}>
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
            style={styles.doneBtn}
          >
            <Text style={styles.doneTxt}>Done</Text>
          </TouchableOpacity>
        )}
      </View>

      {isFiltered && (
        <Text style={styles.resultCount}>
          {filtered.length > 0 ? `${filtered.length} of ${groups.length} oil${filtered.length !== 1 ? "s" : ""}` : "No matches"}
        </Text>
      )}
      {isFiltered && filtered.length === 0 && (
        <View style={styles.noResultsWrap}>
          <Ionicons name="search" size={28} color={T.textMuted} style={{ marginBottom: 8 }} />
          <Text style={styles.noResultsTitle}>No matches for &quot;{searchQuery}&quot;</Text>
          <Text style={styles.noResultsHint}>Try oil name, supplier, batch# or fragrance code</Text>
        </View>
      )}
      {!isFiltered && groups.length === 0 && (
        <View style={styles.noResultsWrap}>
          <Text style={{ fontSize: 30, marginBottom: 8 }}>🫙</Text>
          <Text style={styles.noResultsTitle}>No stock available</Text>
          <Text style={styles.noResultsHint}>Add a purchase before recording usage</Text>
        </View>
      )}

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.key}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ padding: 12, paddingBottom: 40, gap: 8 }}
        renderItem={({ item: g }) => {
          const isSelected = g.key === value;
          const remaining = g.totalRemaining;
          const isLow = remaining < 0.5;
          const isEmpty = remaining <= 0;
          const next = g.nextBatch;
          return (
            <TouchableOpacity
              onPress={() => handlePick(g)}
              activeOpacity={0.7}
              style={[styles.card, isSelected && styles.cardSel, isEmpty && styles.cardEmpty]}
            >
              <View style={styles.cardTopRow}>
                <Text style={[styles.cardOil, isSelected && { color: T.gold }]} numberOfLines={1}>
                  {g.oilName.toUpperCase()}
                </Text>
                {isSelected && (
                  <View style={styles.checkBadge}>
                    <Ionicons name="checkmark" size={10} color="#fff" />
                  </View>
                )}
              </View>
              <Text style={styles.cardSupplier} numberOfLines={1}>
                {g.supplier.toUpperCase()}
              </Text>
              <View style={styles.metaRow}>
                <View style={styles.badge}>
                  <Text style={styles.badgeTxt}>{pluralBatches(g.batchCount)}</Text>
                </View>
                {g.fragranceCode ? (
                  <View style={[styles.badge, styles.codeBadge]}>
                    <Text style={[styles.badgeTxt, { color: T.gold }]}>Frag. Code# {g.fragranceCode.toUpperCase()}</Text>
                  </View>
                ) : null}
                <View style={[styles.stockPill, isEmpty ? styles.stockEmpty : isLow ? styles.stockLow : styles.stockOk]}>
                  <Text style={[styles.stockTxt, { color: isEmpty ? T.red : isLow ? T.amber : T.green }]}>
                    {isEmpty ? "Out of stock" : `${fmtKg(remaining)} available`}
                  </Text>
                </View>
              </View>
              {next ? (
                <Text style={styles.nextTxt} numberOfLines={1}>
                  FIFO next: Batch# {next.batchNumber} · {fmtDateShort(next.date)} · {fmtKg(next.remaining)} left
                </Text>
              ) : null}
            </TouchableOpacity>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
    backgroundColor: T.surface,
  },
  backBtn: { width: 60 },
  backTxt: { fontSize: 15, color: T.gold, fontWeight: "600" },
  title: { flex: 1, textAlign: "center", fontSize: 16, fontWeight: "700", color: T.text },
  searchRow: { flexDirection: "row", alignItems: "center", margin: 12, gap: 8 },
  searchWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: T.surface,
    borderWidth: 1.5,
    borderColor: T.border,
    borderRadius: S.radius,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  searchWrapFocused: { borderColor: T.gold },
  searchInput: { flex: 1, fontSize: 14, color: T.text, padding: 0, margin: 0 },
  clearCircle: { width: 18, height: 18, borderRadius: 9, backgroundColor: T.accentLight, alignItems: "center", justifyContent: "center" },
  doneBtn: { paddingHorizontal: 6, paddingVertical: 8 },
  doneTxt: { fontSize: 13, fontWeight: "700", color: T.gold },
  resultCount: { fontSize: 12, color: T.textSub, paddingHorizontal: 16, marginBottom: 4 },
  noResultsWrap: { alignItems: "center", paddingVertical: 30, paddingHorizontal: 20 },
  noResultsTitle: { fontSize: 14, fontWeight: "700", color: T.text, textAlign: "center" },
  noResultsHint: { fontSize: 12, color: T.textMuted, marginTop: 4, textAlign: "center" },
  card: {
    backgroundColor: T.surface,
    borderWidth: 1.5,
    borderColor: T.border,
    borderRadius: S.radius,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  cardSel: { borderColor: T.gold, backgroundColor: T.goldLight },
  cardEmpty: { opacity: 0.5 },
  cardTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 2 },
  cardOil: { fontSize: 15, fontWeight: "800", color: T.text, letterSpacing: 0.2, flex: 1 },
  cardSupplier: { fontSize: 12, color: T.textSub, marginBottom: 8 },
  checkBadge: { width: 20, height: 20, borderRadius: 10, backgroundColor: T.gold, alignItems: "center", justifyContent: "center" },
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" },
  badge: { backgroundColor: T.accentLight, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  codeBadge: { backgroundColor: T.goldLight, borderWidth: 1, borderColor: T.gold + "40" },
  badgeTxt: { fontSize: 11, color: T.textSub, fontWeight: "700", letterSpacing: 0.3 },
  stockPill: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  stockOk: { backgroundColor: T.greenLight },
  stockLow: { backgroundColor: T.amberLight },
  stockEmpty: { backgroundColor: T.redLight },
  stockTxt: { fontSize: 11, fontWeight: "700" },
  nextTxt: { fontSize: 11, color: T.textSub, marginTop: 8, fontWeight: "600" },
});
