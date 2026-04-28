import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  Image,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AuthModal } from "./components/AuthModal";
import { ChangePasswordModal } from "./components/ChangePasswordModal";
import { NotificationModal } from "./components/NotificationModal";
import { useAuth } from "./config/AuthContext";
import { S, shadow, T } from "./config/theme";
import { useNotifications } from "./hooks/useNotification";

import * as Notifications from "expo-notifications";
import { usePushToken } from "./hooks/usePushToken";
import PurchasesScreen from "./screens/PurchasesScreen";
import StockMasterScreen from "./screens/StockMasterScreen";
import UsageScreen from "./screens/UsageScreen";

const TABS = [
  {
    key: "stock",
    label: "Stock",
    icon: "bar-chart-outline",
    iconActive: "bar-chart",
  },
  {
    key: "purchases",
    label: "Inventory",
    icon: "archive-outline",
    iconActive: "archive",
  },
  { key: "usage", label: "Usage", icon: "flask-outline", iconActive: "flask" },
];

export default function Main() {
  const { user, logout, mustChangePassword } = useAuth();
  usePushToken();

  // Deep-link from push notification tap
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const { tab, recordId } =
          response.notification.request.content.data ?? {};
        if (tab && recordId) {
          handleNotifNavigate(tab, recordId);
        }
      },
    );
    return () => sub.remove();
  }, []);
  const [activeTab, setActiveTab] = useState("stock");
  const [showAuth, setShowAuth] = useState(false);
  const [showChangePw, setShowChangePw] = useState(false);
  const [showNotifs, setShowNotifs] = useState(false);

  const [highlightedRecord, setHighlightedRecord] = useState(null);

  const { notifications, unreadCount, markRead, markAllRead, isRead } =
    useNotifications();

  // Bell shake on new unread
  const bellAnim = useRef(new Animated.Value(0)).current;
  const prevUnread = useRef(0);
  useEffect(() => {
    if (unreadCount > prevUnread.current) {
      Animated.sequence([
        Animated.timing(bellAnim, {
          toValue: 6,
          duration: 55,
          useNativeDriver: true,
        }),
        Animated.timing(bellAnim, {
          toValue: -6,
          duration: 55,
          useNativeDriver: true,
        }),
        Animated.timing(bellAnim, {
          toValue: 4,
          duration: 50,
          useNativeDriver: true,
        }),
        Animated.timing(bellAnim, {
          toValue: 0,
          duration: 50,
          useNativeDriver: true,
        }),
      ]).start();
    }
    prevUnread.current = unreadCount;
  }, [unreadCount]);

  useEffect(() => {
    if (mustChangePassword) setShowChangePw(true);
  }, [mustChangePassword]);

  const handleNotifNavigate = useCallback((tab, recordId) => {
    setHighlightedRecord({ tab, id: recordId });
    setActiveTab(tab);
    setTimeout(() => setHighlightedRecord(null), 3000);
  }, []);

  const handleTabChange = (key) => {
    if (key !== activeTab) setHighlightedRecord(null);
    setActiveTab(key);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <StatusBar barStyle="dark-content" backgroundColor={T.surface} />

      {/* ── Header ── */}
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Image
            source={require("../assets/images/logo2.png")}
            style={styles.logo}
            resizeMode="contain"
          />
          <View>
            <Text style={styles.appName}>Stock Master</Text>
            <Text style={styles.appSub}>Parfum Oil Inventory</Text>
          </View>
        </View>

        <View style={styles.headerRight}>
          {/* Activity / notifications — clock icon */}
          <TouchableOpacity
            onPress={() => setShowNotifs(true)}
            style={styles.headerIconBtn}
            activeOpacity={0.7}
          >
            <Animated.View style={{ transform: [{ translateX: bellAnim }] }}>
              <Ionicons
                name={unreadCount > 0 ? "time" : "time-outline"}
                size={22}
                color={unreadCount > 0 ? T.gold : T.textSub}
              />
            </Animated.View>
            {unreadCount > 0 && (
              <View style={styles.headerBadge}>
                <Text style={styles.headerBadgeTxt}>
                  {unreadCount > 99 ? "99+" : unreadCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>

          {user ? (
            <View style={styles.authActions}>
              <TouchableOpacity
                onPress={() => setShowChangePw(true)}
                style={styles.headerIconBtn}
              >
                <Ionicons name="key-outline" size={20} color={T.textSub} />
              </TouchableOpacity>
              <TouchableOpacity onPress={logout} style={styles.authBtn}>
                <Text style={styles.authBtnText}>Sign Out</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              onPress={() => setShowAuth(true)}
              style={[styles.authBtn, styles.authBtnGold]}
            >
              <Ionicons name="lock-closed-outline" size={12} color={T.gold} />
              <Text style={[styles.authBtnText, { color: T.gold }]}>
                Sign In
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* ── Auth banner ── */}
      {user && (
        <View style={styles.greenBanner}>
          <Ionicons name="checkmark-circle" size={13} color={T.green} />
          <Text style={styles.greenBannerText}>
            Authenticated — you can add and edit data
          </Text>
        </View>
      )}

      {/* ── Screens ── */}
      <View style={{ flex: 1 }}>
        {activeTab === "stock" && <StockMasterScreen />}
        {activeTab === "purchases" && (
          <PurchasesScreen
            highlightedId={
              highlightedRecord?.tab === "purchases"
                ? highlightedRecord.id
                : null
            }
          />
        )}
        {activeTab === "usage" && (
          <UsageScreen
            highlightedId={
              highlightedRecord?.tab === "usage" ? highlightedRecord.id : null
            }
          />
        )}
      </View>

      {/* ── Tab bar ── */}
      <SafeAreaView edges={["bottom"]} style={styles.tabBarWrapper}>
        <View style={styles.tabBar}>
          {TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={styles.tab}
                onPress={() => handleTabChange(tab.key)}
                activeOpacity={0.7}
              >
                {active && <View style={styles.tabIndicator} />}
                <Ionicons
                  name={active ? tab.iconActive : tab.icon}
                  size={24}
                  color={active ? T.gold : T.textMuted}
                  style={{ marginBottom: 2 }}
                />
                <Text
                  style={[styles.tabLabel, active && styles.tabLabelActive]}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </SafeAreaView>

      {/* ── Modals ── */}
      <NotificationModal
        visible={showNotifs}
        onClose={() => setShowNotifs(false)}
        notifications={notifications}
        isRead={isRead}
        markRead={markRead}
        markAllRead={markAllRead}
        onNavigate={handleNotifNavigate}
      />
      <AuthModal visible={showAuth} onClose={() => setShowAuth(false)} />
      <ChangePasswordModal
        visible={showChangePw}
        isForced={mustChangePassword}
        onClose={() => setShowChangePw(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: T.bg },
  header: {
    backgroundColor: T.surface,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  titleRow: { flexDirection: "row", alignItems: "center" },
  logo: { width: 52, height: 52, marginRight: 10 },
  appName: {
    fontSize: 17,
    fontWeight: "800",
    color: T.text,
    letterSpacing: -0.4,
  },
  appSub: {
    fontSize: 10,
    color: T.gold,
    textTransform: "uppercase",
    letterSpacing: 1.2,
    marginTop: 1,
  },

  headerRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  headerIconBtn: {
    position: "relative",
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: T.accentLight,
    alignItems: "center",
    justifyContent: "center",
  },
  headerBadge: {
    position: "absolute",
    top: 2,
    right: 2,
    minWidth: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: T.red,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
    borderWidth: 1.5,
    borderColor: T.surface,
  },
  headerBadgeTxt: { fontSize: 8, color: "#fff", fontWeight: "800" },

  authActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  authBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: S.radius,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  authBtnGold: { borderColor: T.gold, backgroundColor: T.goldLight },
  authBtnText: { fontSize: 12, fontWeight: "600", color: T.textSub },

  greenBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: T.greenLight,
    borderBottomWidth: 1,
    borderBottomColor: T.greenBorder,
    paddingVertical: 6,
    paddingHorizontal: 14,
  },
  greenBannerText: { fontSize: 12, fontWeight: "600", color: T.green },

  tabBarWrapper: {
    backgroundColor: T.surface,
    borderTopWidth: 1,
    borderTopColor: T.border,
    ...shadow,
  },
  tabBar: { flexDirection: "row" },
  tab: {
    flex: 1,
    alignItems: "center",
    paddingTop: 8,
    paddingBottom: 6,
    position: "relative",
  },
  tabIndicator: {
    position: "absolute",
    top: 0,
    width: 24,
    height: 2.5,
    backgroundColor: T.gold,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  tabLabel: {
    fontSize: 13,
    color: T.textMuted,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  tabLabelActive: { color: T.gold },
});
