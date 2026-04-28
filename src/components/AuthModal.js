// src/components/AuthModal.js
import React, { useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useAuth } from "../config/AuthContext";
import { S, shadowMd, T } from "../config/theme";
import PasswordInput from "./PasswordInput.js";
import { Btn, Field, Input } from "./UI";

export function AuthModal({ visible, onClose }) {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    if (!email || !password) {
      setError("Please fill in all fields.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      await login(email, password);
      setEmail("");
      setPassword("");
      onClose();
    } catch (e) {
      setError("Invalid email or password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.overlay}
      >
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
        />
        <View style={styles.container}>
          <View style={{ alignItems: "center", marginBottom: 24 }}>
            <Image
              source={require("../../assets/images/logo2.png")}
              style={styles.logo}
              resizeMode="contain"
            />
            <Text style={styles.title}>Sign In</Text>
            <Text style={styles.subtitle}>
              Authentication required to enter data
            </Text>
          </View>

          <Field label="Email" required>
            <Input
              value={email}
              onChangeText={setEmail}
              placeholder="your@email.com"
              keyboardType="email-address"
            />
          </Field>

          <Field label="Password" required>
            <PasswordInput value={password} onChangeText={setPassword} />
          </Field>

          {!!error && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          <View style={{ flexDirection: "row", gap: 10, marginTop: 8 }}>
            <Btn onPress={onClose} variant="secondary" style={{ flex: 1 }}>
              Cancel
            </Btn>
            <Btn
              onPress={handleLogin}
              variant="gold"
              style={{ flex: 2 }}
              loading={loading}
            >
              Sign In
            </Btn>
          </View>

          <Text style={styles.hint}>
            Create your user in Firebase Console → Authentication → Users
          </Text>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(26,25,22,0.55)",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  container: {
    backgroundColor: T.surface,
    borderRadius: S.radiusXl,
    padding: 28,
    ...shadowMd,
  },
  title: {
    fontSize: 20,
    fontWeight: "700",
    color: T.text,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 13,
    color: T.textSub,
    marginTop: 4,
    textAlign: "center",
  },
  errorBox: {
    backgroundColor: T.redLight,
    borderRadius: S.radius,
    padding: 10,
    marginBottom: 10,
  },
  errorText: {
    fontSize: 12,
    color: T.red,
  },
  hint: {
    fontSize: 11,
    color: T.textMuted,
    textAlign: "center",
    marginTop: 16,
    lineHeight: 16,
  },
  logo: {
    width: 100,
    height: 100,
    marginRight: 10,
  },
});
