// src/components/UI.js
import React from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { T, S, shadow } from '../config/theme';

// ── Label ─────────────────────────────────────────────────────────────────────
export function Label({ children, required }) {
  return (
    <View style={{ flexDirection: 'row', marginBottom: 6 }}>
      <Text style={styles.label}>{children}</Text>
      {required && <Text style={{ color: T.gold, fontSize: 11, fontWeight: '700' }}> *</Text>}
    </View>
  );
}

// ── Field wrapper ─────────────────────────────────────────────────────────────
export function Field({ label, required, children, style }) {
  return (
    <View style={[{ marginBottom: 14 }, style]}>
      {label && <Label required={required}>{label}</Label>}
      {children}
    </View>
  );
}

// ── Input ─────────────────────────────────────────────────────────────────────
export function Input({ value, onChangeText, placeholder, keyboardType, secureTextEntry, editable = true, multiline }) {
  const [focused, setFocused] = React.useState(false);
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={T.textMuted}
      keyboardType={keyboardType}
      secureTextEntry={secureTextEntry}
      editable={editable}
      multiline={multiline}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[
        styles.input,
        !editable && styles.inputDisabled,
        focused && styles.inputFocused,
      ]}
    />
  );
}

// ── Button ────────────────────────────────────────────────────────────────────
export function Btn({ children, onPress, variant = 'primary', disabled, loading, small, style }) {
  const variantStyles = {
    primary: { bg: T.accent, text: '#fff', border: T.accent },
    secondary: { bg: T.surface, text: T.text, border: T.borderDark },
    gold: { bg: T.gold, text: '#fff', border: T.gold },
    danger: { bg: T.red, text: '#fff', border: T.red },
    ghost: { bg: 'transparent', text: T.gold, border: T.gold },
  };
  const v = variantStyles[variant];
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.75}
      style={[
        styles.btn,
        small && styles.btnSmall,
        { backgroundColor: disabled ? T.accentLight : v.bg, borderColor: disabled ? T.border : v.border },
        style,
      ]}
    >
      {loading
        ? <ActivityIndicator size="small" color={v.text} />
        : <Text style={[styles.btnText, small && { fontSize: 12 }, { color: disabled ? T.textMuted : v.text }]}>{children}</Text>
      }
    </TouchableOpacity>
  );
}

// ── Card ──────────────────────────────────────────────────────────────────────
export function Card({ children, style }) {
  return (
    <View style={[styles.card, style]}>
      {children}
    </View>
  );
}

// ── Badge ─────────────────────────────────────────────────────────────────────
export function Badge({ label, color, bg }) {
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeText, { color }]}>{label}</Text>
    </View>
  );
}

// ── Section Title ─────────────────────────────────────────────────────────────
export function SectionTitle({ children }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

// ── Empty State ───────────────────────────────────────────────────────────────
export function EmptyState({ icon, title, subtitle }) {
  return (
    <Card style={{ alignItems: 'center', paddingVertical: 40 }}>
      <Text style={{ fontSize: 36, marginBottom: 12 }}>{icon}</Text>
      <Text style={{ fontSize: 15, fontWeight: '700', color: T.text }}>{title}</Text>
      {subtitle && <Text style={{ fontSize: 13, color: T.textMuted, marginTop: 4, textAlign: 'center' }}>{subtitle}</Text>}
    </Card>
  );
}

// ── Toast ─────────────────────────────────────────────────────────────────────
export function Toast({ visible, message, type = 'ok' }) {
  if (!visible) return null;
  return (
    <View style={[styles.toast, { backgroundColor: type === 'error' ? T.red : T.accent }]}>
      <Text style={styles.toastText}>{message}</Text>
    </View>
  );
}

// ── Info Banner ───────────────────────────────────────────────────────────────
export function InfoBanner({ children, type = 'amber', onAction, actionLabel }) {
  const colors = {
    amber: { bg: T.amberLight, border: T.amberBorder, text: T.amber },
    green: { bg: T.greenLight, border: T.greenBorder, text: T.green },
  };
  const c = colors[type];
  return (
    <View style={[styles.banner, { backgroundColor: c.bg, borderColor: c.border }]}>
      <Text style={[styles.bannerText, { color: c.text }]}>{children}</Text>
      {onAction && (
        <TouchableOpacity onPress={onAction}>
          <Text style={[styles.bannerAction, { color: T.gold }]}>{actionLabel}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// ── Stat Card ─────────────────────────────────────────────────────────────────
export function StatCard({ icon, value, label }) {
  return (
    <Card style={{ flex: 1, alignItems: 'center', paddingVertical: 14, paddingHorizontal: 8 }}>
      <Text style={{ fontSize: 22, marginBottom: 4 }}>{icon}</Text>
      <Text style={{ fontSize: 17, fontWeight: '700', color: T.text, letterSpacing: -0.5 }}>{value}</Text>
      <Text style={{ fontSize: 10, color: T.textSub, textTransform: 'uppercase', letterSpacing: 0.8, marginTop: 2, textAlign: 'center' }}>{label}</Text>
    </Card>
  );
}

// ── Divider ───────────────────────────────────────────────────────────────────
export function Divider() {
  return <View style={{ height: 1, backgroundColor: T.border, marginVertical: 12 }} />;
}

const styles = StyleSheet.create({
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: T.textSub,
    textTransform: 'uppercase',
  },
  input: {
    borderWidth: 1.5,
    borderColor: T.borderDark,
    borderRadius: S.radius,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: T.text,
    backgroundColor: T.surface,
  },
  inputDisabled: {
    borderColor: T.border,
    backgroundColor: T.accentLight,
    color: T.textMuted,
  },
  inputFocused: {
    borderColor: T.gold,
  },
  btn: {
    borderWidth: 1.5,
    borderRadius: S.radius,
    paddingVertical: 11,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  btnSmall: {
    paddingVertical: 7,
    paddingHorizontal: 14,
  },
  btnText: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  card: {
    backgroundColor: T.surface,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: S.radiusLg,
    padding: 16,
    ...shadow,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 20,
  },
  badgeText: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: T.text,
    letterSpacing: -0.3,
    marginBottom: 4,
  },
  toast: {
    position: 'absolute',
    bottom: 90,
    alignSelf: 'center',
    paddingHorizontal: 24,
    paddingVertical: 11,
    borderRadius: S.radiusLg,
    zIndex: 999,
    ...shadow,
  },
  toastText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
  banner: {
    borderWidth: 1,
    borderRadius: S.radius,
    paddingHorizontal: 14,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  bannerText: {
    fontSize: 12,
    fontWeight: '500',
    flex: 1,
  },
  bannerAction: {
    fontSize: 12,
    fontWeight: '700',
    marginLeft: 8,
    textDecorationLine: 'underline',
  },
});
