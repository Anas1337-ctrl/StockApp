// src/components/PickerField.js
// Drop-in replacement for the batch-selection picker.
// options: Array<{ value: string, label: string }>
import React, { useState, useMemo, useRef } from 'react';
import {
  View, Text, Modal, TouchableOpacity, FlatList,
  KeyboardAvoidingView, Platform, StyleSheet, TextInput,
} from 'react-native';
import { T, S } from '../config/theme';

export function PickerField({ value, onChange, options = [], placeholder = 'Select…' }) {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchRef = useRef(null);

  // Filter by label (case-insensitive, matches anywhere)
  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return options;
    return options.filter(o => o.label.toLowerCase().includes(q));
  }, [options, searchQuery]);

  const selectedOption = options.find(o => o.value === value);
  const isFiltered = searchQuery.trim() !== '';
  const showNoResults = isFiltered && filtered.length === 0;

  const handleOpen = () => {
    setOpen(true);
    setSearchQuery('');
  };

  const handleClose = () => {
    setOpen(false);
    setSearchQuery('');
  };

  const handlePick = (opt) => {
    onChange(opt.value);
    handleClose();
  };

  return (
    <>
      {/* ── Trigger ──────────────────────────────────────────────────────── */}
      <TouchableOpacity
        onPress={handleOpen}
        style={styles.trigger}
        activeOpacity={0.7}
      >
        <Text
          style={[styles.triggerText, !selectedOption && { color: T.textMuted }]}
          numberOfLines={1}
        >
          {selectedOption
            ? (() => {
              const p = selectedOption.label.split('|');
              const batchPart = p[0] ?? '';
              const parenIdx = batchPart.indexOf(')');
              const batchNum = parenIdx > -1 ? batchPart.slice(parenIdx + 1).trim() : batchPart;
              const oilName = p[2] ?? '';
              const supplier = p[3] ?? '';
              return `${batchNum} – ${oilName} · ${supplier}`;
            })()
            : placeholder}
        </Text>
        <Text style={styles.arrow}>▾</Text>
      </TouchableOpacity>

      {/* ── Sheet Modal ───────────────────────────────────────────────────── */}
      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={handleClose}
      >
        <TouchableOpacity
          style={styles.overlay}
          activeOpacity={1}
          onPress={handleClose}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.sheet}
          >
            <View style={{ flex: 1 }}>
              {/* handle */}
              <View style={styles.handle} />

              {/* header */}
              <View style={styles.header}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>{placeholder}</Text>
                  {isFiltered && filtered.length > 0 && (
                    <Text style={styles.subtitle}>
                      {filtered.length} of {options.length} result{filtered.length !== 1 ? 's' : ''}
                    </Text>
                  )}
                  {isFiltered && filtered.length === 0 && (
                    <Text style={styles.subtitle}>No matches</Text>
                  )}
                </View>
                <TouchableOpacity onPress={handleClose} style={styles.closeBtn}>
                  <Text style={styles.closeTxt}>✕</Text>
                </TouchableOpacity>
              </View>

              {/* search bar */}
              <TouchableOpacity
                activeOpacity={1}
                onPress={() => searchRef.current?.focus()}
                style={[styles.searchWrap, searchFocused && styles.searchWrapFocused]}
              >
                <Text style={styles.searchIcon}>🔍</Text>
                <TextInput
                  ref={searchRef}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Search batches…"
                  placeholderTextColor={T.textMuted}
                  autoCorrect={false}
                  autoCapitalize="none"
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setSearchFocused(false)}
                  style={styles.searchInput}
                  returnKeyType="search"
                />
                {searchQuery.length > 0 && (
                  <TouchableOpacity
                    onPress={() => { setSearchQuery(''); searchRef.current?.focus(); }}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <View style={styles.clearCircle}>
                      <Text style={styles.clearTxt}>✕</Text>
                    </View>
                  </TouchableOpacity>
                )}
              </TouchableOpacity>

              {/* no results */}
              {showNoResults && (
                <View style={styles.noResultsWrap}>
                  <Text style={styles.noResultsEmoji}>🔍</Text>
                  <Text style={styles.noResultsTitle}>No matches for "{searchQuery}"</Text>
                  <Text style={styles.noResultsHint}>Try oil name, batch number, or supplier</Text>
                </View>
              )}

              {/* list */}
              <FlatList
                data={filtered}
                keyExtractor={item => item.value}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="none"
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingBottom: 8 }}
                renderItem={({ item }) => {
                  const isSelected = item.value === value;
                  const parts = item.label.split('|');
                  const firstLine = parts[0] ?? '';   // "1) Batch# XXX"
                  const fragCode = parts[1] ?? '';   // fragrance code or ''
                  const oilName = parts[2] ?? '';   // oil name
                  const supplier = parts[3] ?? '';   // supplier

                  const parenIdx = firstLine.indexOf(')');
                  const numPart = parenIdx > -1 ? firstLine.slice(0, parenIdx + 1).trim() : '';
                  const batchPart = parenIdx > -1 ? firstLine.slice(parenIdx + 1).trim() : firstLine;

                  return (
                    <TouchableOpacity
                      style={[styles.option, isSelected && styles.optionSel]}
                      onPress={() => handlePick(item)}
                      activeOpacity={0.65}
                    >
                      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                        {numPart ? (
                          <Text style={[styles.optionNum, isSelected && styles.optionNumSel]}>
                            {numPart}
                          </Text>
                        ) : null}
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.optionBatch, isSelected && styles.optionBatchSel]}>
                            {batchPart}
                          </Text>
                          {fragCode ? (
                            <Text style={[styles.optionCode, isSelected && styles.optionCodeSel]}>
                              🏷 Frag. Code# {fragCode}
                            </Text>
                          ) : null}
                          {oilName ? (
                            <Text style={[styles.optionDetail, isSelected && styles.optionDetailSel]}>
                              {oilName}
                            </Text>
                          ) : null}
                          {supplier ? (
                            <Text style={[styles.optionDetail, isSelected && styles.optionDetailSel]}>
                              {supplier}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                      {isSelected && (
                        <View style={styles.checkBadge}>
                          <Text style={styles.checkTxt}>✓</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                }}
                ItemSeparatorComponent={() => (
                  <View style={{ height: 1, backgroundColor: T.border, opacity: 0.6 }} />
                )}
              />
            </View>
          </KeyboardAvoidingView>
        </TouchableOpacity>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  // ── Trigger ────────────────────────────────────────────────────────────────
  trigger: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderWidth: 1.5, borderColor: T.borderDark, borderRadius: S.radius,
    paddingHorizontal: 12, paddingVertical: 11, backgroundColor: T.surface,
  },
  triggerText: { fontSize: 14, color: T.text, flex: 1 },
  arrow: { fontSize: 13, color: T.textSub },

  // ── Modal ──────────────────────────────────────────────────────────────────
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(26,25,22,0.5)' },
  sheet: {
    backgroundColor: T.surface,
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    height: '65%',
    shadowColor: '#000', shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12, shadowRadius: 16, elevation: 20,
  },
  handle: { width: 40, height: 4, backgroundColor: T.border, borderRadius: 2, alignSelf: 'center', marginTop: 12, marginBottom: 2 },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 18, paddingTop: 10, paddingBottom: 12,
    borderBottomWidth: 1, borderBottomColor: T.border,
  },
  title: { fontSize: 14, fontWeight: '800', color: T.text, letterSpacing: 0.6, textTransform: 'uppercase' },
  subtitle: { fontSize: 11, color: T.textMuted, marginTop: 1, fontWeight: '500' },
  closeBtn: { width: 28, height: 28, borderRadius: 14, backgroundColor: T.accentLight, alignItems: 'center', justifyContent: 'center' },
  closeTxt: { fontSize: 12, color: T.textSub, fontWeight: '700' },

  // ── Search ─────────────────────────────────────────────────────────────────
  searchWrap: {
    flexDirection: 'row', alignItems: 'center',
    marginHorizontal: 14, marginTop: 10, marginBottom: 6,
    paddingHorizontal: 12, paddingVertical: Platform.OS === 'ios' ? 9 : 6,
    borderWidth: 1.5, borderColor: T.border,
    borderRadius: S.radius, backgroundColor: T.bg, gap: 8,
  },
  searchWrapFocused: { borderColor: T.gold, backgroundColor: T.goldLight + 'aa' },
  searchIcon: { fontSize: 15 },
  searchInput: { flex: 1, fontSize: 14, color: T.text, padding: 0, margin: 0 },
  clearCircle: { width: 18, height: 18, borderRadius: 9, backgroundColor: T.border, alignItems: 'center', justifyContent: 'center' },
  clearTxt: { fontSize: 9, color: T.textSub, fontWeight: '800' },

  // ── No results ─────────────────────────────────────────────────────────────
  noResultsWrap: { alignItems: 'center', paddingVertical: 28, paddingHorizontal: 24 },
  noResultsEmoji: { fontSize: 28, marginBottom: 8 },
  noResultsTitle: { fontSize: 14, color: T.text, fontWeight: '600', textAlign: 'center', marginBottom: 4 },
  noResultsHint: { fontSize: 12, color: T.textMuted, textAlign: 'center', lineHeight: 17 },

  // ── Options ────────────────────────────────────────────────────────────────
  option: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 18, paddingVertical: 13,
  },
  optionCode: { fontSize: 11, color: T.gold, marginTop: 2, fontWeight: '600' },
  optionCodeSel: { color: T.gold },
  optionSel: { backgroundColor: T.goldLight },
  optionBatch: { fontSize: 13, fontWeight: '700', color: T.text },
  optionBatchSel: { color: T.gold },
  optionDetail: { fontSize: 12, color: T.textSub, marginTop: 2 },
  optionNum: { fontSize: 12, fontWeight: '800', color: T.gold, minWidth: 5 },
  optionNumSel: { color: T.gold },
  optionDetailSel: { color: T.gold + 'cc' },
  checkBadge: { width: 20, height: 20, borderRadius: 10, backgroundColor: T.gold, alignItems: 'center', justifyContent: 'center', marginLeft: 10 },
  checkTxt: { fontSize: 10, color: '#fff', fontWeight: '800' },
});