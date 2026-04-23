// src/components/ChangePasswordModal.js
import { Ionicons } from "@expo/vector-icons";
import {
  EmailAuthProvider,
  getAuth,
  reauthenticateWithCredential,
  updatePassword,
} from "firebase/auth";
import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useAuth } from "../config/AuthContext";
import { S, shadow, T } from "../config/theme";
/**
 * Props
 *  visible   – boolean
 *  onClose   – called after success or voluntary dismiss
 *  isForced  – boolean: true = first-login forced flow (no ✕, blocks back-press)
 */
export function ChangePasswordModal({ visible, onClose, isForced = false }) {
  const { clearMustChangePassword } = useAuth();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const reset = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setError("");
    setSuccess(false);
    setLoading(false);
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
  };

  // When forced, only allow closing after a successful password change
  const handleClose = () => {
    if (isForced && !success) return;
    reset();
    onClose();
  };

  const handleSubmit = async () => {
    setError("");

    // ── Validation ────────────────────────────────────────────────────────────
    if (!currentPassword || !newPassword || !confirmPassword) {
      setError("Please fill in all fields.");
      return;
    }
    if (newPassword.length < 6) {
      setError("New password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setError("New password must differ from your current password.");
      return;
    }

    setLoading(true);
    try {
      const auth = getAuth();
      const user = auth.currentUser;

      if (!user) {
        setError("No signed-in user found. Please sign out and sign in again.");
        setLoading(false);
        return;
      }

      // ── Step 1: Re-authenticate ───────────────────────────────────────────
      const credential = EmailAuthProvider.credential(
        user.email,
        currentPassword,
      );
      await reauthenticateWithCredential(user, credential);

      // ── Step 2: Update password ───────────────────────────────────────────
      await updatePassword(user, newPassword);

      // ── Step 3: Clear the forced flag in Firestore ────────────────────────
      if (isForced && typeof clearMustChangePassword === "function") {
        await clearMustChangePassword();
      }

      setSuccess(true);
      setTimeout(() => {
        reset();
        onClose();
      }, 2000);
    } catch (err) {
      console.log(
        "ChangePassword error — code:",
        err.code,
        "| message:",
        err.message,
      );
      setError(getFriendlyError(err.code));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.overlay}
      >
        <View style={styles.card}>
          {/* ── Header ── */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>
                {isForced ? "🔐 Set Your Password" : "🔑 Change Password"}
              </Text>
              <Text style={styles.subtitle}>
                {isForced
                  ? "You're using a temporary password.\nPlease set a private one to continue."
                  : "Enter your current password, then choose a new one."}
              </Text>
            </View>

            {/* ✕ hidden when forced — user must complete the flow */}
            {!isForced && (
              <TouchableOpacity
                onPress={handleClose}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={{ marginLeft: 12, alignSelf: "flex-start" }}
              >
                <Text style={styles.closeBtn}>✕</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* ── Amber warning banner (forced only) ── */}
          {isForced && !success && (
            <View style={styles.forcedBanner}>
              <Text style={styles.forcedBannerTxt}>
                ⚠️ This step is required before you can use the app.
              </Text>
            </View>
          )}

          {/* ── Success state ── */}
          {success ? (
            <View style={styles.successBox}>
              <Text style={styles.successIcon}>✓</Text>
              <Text style={styles.successText}>
                Password updated successfully!
              </Text>
            </View>
          ) : (
            <>
              {/* Current password */}
              <Text style={styles.label}>
                {isForced ? "Temporary (Current) Password" : "Current Password"}
              </Text>
              <View style={styles.inputRow}>
                <TextInput
                  style={styles.input}
                  value={currentPassword}
                  onChangeText={setCurrentPassword}
                  secureTextEntry={!showCurrent}
                  placeholder="Enter current password"
                  placeholderTextColor={T.textMuted}
                  autoCapitalize="none"
                />
                <TouchableOpacity
                  onPress={() => setShowCurrent((v) => !v)}
                  style={styles.eyeBtn}
                >
                  <Ionicons
                    name={showCurrent ? "eye-off-outline" : "eye-outline"}
                    size={18}
                    color={T.textSub}
                  />
                </TouchableOpacity>
              </View>

              {/* New password */}
              <Text style={styles.label}>New Password</Text>
              <View style={styles.inputRow}>
                <TextInput
                  style={styles.input}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  secureTextEntry={!showNew}
                  placeholder="At least 6 characters"
                  placeholderTextColor={T.textMuted}
                  autoCapitalize="none"
                />
                <TouchableOpacity
                  onPress={() => setShowNew((v) => !v)}
                  style={styles.eyeBtn}
                >
                  <Ionicons
                    name={showNew ? "eye-off-outline" : "eye-outline"}
                    size={18}
                    color={T.textSub}
                  />
                </TouchableOpacity>
              </View>

              {/* Confirm */}
              <Text style={styles.label}>Confirm New Password</Text>
              <View style={styles.inputRow}>
                <TextInput
                  style={styles.input}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry={!showConfirm}
                  placeholder="Repeat new password"
                  placeholderTextColor={T.textMuted}
                  autoCapitalize="none"
                />
                <TouchableOpacity
                  onPress={() => setShowConfirm((v) => !v)}
                  style={styles.eyeBtn}
                >
                  <Ionicons
                    name={showConfirm ? "eye-off-outline" : "eye-outline"}
                    size={18}
                    color={T.textSub}
                  />
                </TouchableOpacity>
              </View>

              {/* Strength bar */}
              {newPassword.length > 0 && (
                <PasswordStrength password={newPassword} />
              )}

              {/* Error */}
              {error ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>⚠ {error}</Text>
                </View>
              ) : null}

              {/* Submit */}
              <TouchableOpacity
                style={[styles.submitBtn, loading && styles.submitBtnDisabled]}
                onPress={handleSubmit}
                disabled={loading}
                activeOpacity={0.8}
              >
                {loading ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.submitText}>
                    {isForced ? "Set Password & Continue" : "Update Password"}
                  </Text>
                )}
              </TouchableOpacity>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ── Friendly error messages covering all modern Firebase auth codes ───────────
function getFriendlyError(code) {
  switch (code) {
    case "auth/wrong-password":
    case "auth/invalid-credential":
    case "auth/invalid-password":
      return "Current password is incorrect.";
    case "auth/weak-password":
      return "Password is too weak. Use at least 6 characters.";
    case "auth/too-many-requests":
      return "Too many attempts. Please try again later.";
    case "auth/requires-recent-login":
      return "Session expired. Please sign out and sign in again.";
    case "auth/network-request-failed":
      return "Network error. Check your connection and try again.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    case "auth/user-not-found":
      return "No account found. Please sign in again.";
    case "auth/operation-not-allowed":
      return "Password sign-in is not enabled. Contact support.";
    default:
      return `Something went wrong (${code ?? "unknown"}). Please try again.`;
  }
}

// ── Password strength bar ─────────────────────────────────────────────────────
function PasswordStrength({ password }) {
  const getStrength = (p) => {
    let score = 0;
    if (p.length >= 6) score++;
    if (p.length >= 10) score++;
    if (/[A-Z]/.test(p)) score++;
    if (/[0-9]/.test(p)) score++;
    if (/[^A-Za-z0-9]/.test(p)) score++;
    return score;
  };
  const score = getStrength(password);
  const labels = ["", "Weak", "Fair", "Good", "Strong", "Very Strong"];
  const colors = ["", "#e74c3c", "#e67e22", "#f1c40f", "#2ecc71", "#27ae60"];
  return (
    <View style={styles.strengthRow}>
      {[1, 2, 3, 4, 5].map((i) => (
        <View
          key={i}
          style={[
            styles.strengthSegment,
            { backgroundColor: i <= score ? colors[score] : "#e0e0e0" },
          ]}
        />
      ))}
      <Text style={[styles.strengthLabel, { color: colors[score] }]}>
        {labels[score]}
      </Text>
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  card: {
    backgroundColor: T.surface,
    borderRadius: S.radius * 1.5,
    padding: 24,
    width: "100%",
    maxWidth: 400,
    ...shadow,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 6,
  },
  title: {
    fontSize: 17,
    fontWeight: "800",
    color: T.text,
    letterSpacing: -0.3,
  },
  closeBtn: {
    fontSize: 16,
    color: T.textMuted,
    fontWeight: "700",
  },
  subtitle: {
    fontSize: 12,
    color: T.textSub,
    marginTop: 4,
    marginBottom: 4,
    lineHeight: 17,
  },
  label: {
    fontSize: 11,
    fontWeight: "700",
    color: T.textSub,
    textTransform: "uppercase",
    letterSpacing: 0.8,
    marginBottom: 6,
    marginTop: 14,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: T.border,
    borderRadius: S.radius,
    backgroundColor: T.bg,
    paddingHorizontal: 12,
  },
  input: {
    flex: 1,
    fontSize: 14,
    color: T.text,
    paddingVertical: 11,
  },
  eyeBtn: { paddingLeft: 8 },
  eyeIcon: { fontSize: 16 },
  strengthRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
    gap: 4,
  },
  strengthSegment: {
    flex: 1,
    height: 4,
    borderRadius: 2,
  },
  strengthLabel: {
    fontSize: 10,
    fontWeight: "700",
    marginLeft: 6,
    width: 60,
  },
  errorBox: {
    backgroundColor: "#fff0f0",
    borderWidth: 1,
    borderColor: "#fcc",
    borderRadius: S.radius,
    padding: 10,
    marginTop: 14,
  },
  errorText: {
    fontSize: 12,
    color: "#c0392b",
    fontWeight: "600",
  },
  submitBtn: {
    backgroundColor: T.gold,
    borderRadius: S.radius,
    paddingVertical: 13,
    alignItems: "center",
    marginTop: 20,
  },
  submitBtnDisabled: { opacity: 0.6 },
  submitText: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 14,
    letterSpacing: 0.3,
  },
  successBox: {
    alignItems: "center",
    paddingVertical: 28,
  },
  successIcon: {
    fontSize: 48,
    marginBottom: 10,
  },
  successText: {
    fontSize: 15,
    fontWeight: "700",
    color: T.green,
  },
  // ── forced-flow banner ──
  forcedBanner: {
    backgroundColor: T.goldLight,
    borderWidth: 1,
    borderColor: T.gold + "50",
    borderRadius: S.radius,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 6,
  },
  forcedBannerTxt: {
    fontSize: 12,
    color: T.gold,
    fontWeight: "600",
    lineHeight: 17,
  },
});
