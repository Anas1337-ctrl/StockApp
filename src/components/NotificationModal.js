import { Ionicons } from "@expo/vector-icons";
import React from "react";
import {
    Modal,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { S, T } from "../config/theme";

function timeAgo(seconds) {
  if (!seconds) return "";
  const diff = Math.floor(Date.now() / 1000) - seconds;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function NotificationModal({
  visible,
  onClose,
  notifications,
  isRead,
  markRead,
  markAllRead,
  onNavigate,
}) {
  const unreadCount = notifications.filter((n) => !isRead(n.id)).length;

  const handleTap = (notif) => {
    markRead(notif.id);
    onClose();
    setTimeout(() => {
      onNavigate(
        notif.type === "purchase" ? "purchases" : "usage",
        notif.recordId,
      );
    }, 260);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={s.overlay}>
        <View style={s.sheet}>
          <View style={s.handle} />

          {/* Header */}
          <View style={s.header}>
            <Ionicons name="time-outline" size={18} color={T.gold} />
            <View style={{ flex: 1, marginLeft: 8 }}>
              <Text style={s.title}>Notifications</Text>
              <Text style={s.sub}>
                {unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}
              </Text>
            </View>
            <View style={s.headerActions}>
              {unreadCount > 0 && (
                <TouchableOpacity
                  onPress={markAllRead}
                  style={s.markAllBtn}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name="checkmark-done-outline"
                    size={14}
                    color={T.textSub}
                  />
                  <Text style={s.markAllTxt}>Mark all read</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={onClose} style={s.closeBtn}>
                <Ionicons name="close" size={16} color={T.textSub} />
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView
            contentContainerStyle={s.content}
            showsVerticalScrollIndicator={false}
          >
            {notifications.length === 0 ? (
              <View style={s.empty}>
                <Ionicons name="time-outline" size={44} color={T.border} />
                <Text style={s.emptyTitle}>No activity yet</Text>
                <Text style={s.emptyHint}>
                  Purchases and usage records will appear here as they're added
                </Text>
              </View>
            ) : (
              notifications.map((notif) => {
                const isPurchase = notif.type === "purchase";
                const read = isRead(notif.id);
                return (
                  <TouchableOpacity
                    key={notif.id}
                    onPress={() => handleTap(notif)}
                    activeOpacity={0.75}
                    style={[s.card, read && s.cardRead]}
                  >
                    {/* Left unread bar */}
                    {!read && <View style={s.unreadBar} />}

                    {/* Icon */}
                    <View
                      style={[
                        s.iconWrap,
                        {
                          backgroundColor: isPurchase
                            ? T.goldLight
                            : T.greenLight,
                        },
                      ]}
                    >
                      <Ionicons
                        name={isPurchase ? "archive" : "flask"}
                        size={18}
                        color={isPurchase ? T.gold : T.green}
                      />
                    </View>

                    {/* Text content */}
                    <View style={{ flex: 1 }}>
                      <View style={s.cardTopRow}>
                        <Text
                          style={[s.cardTitle, read && s.cardTitleRead]}
                          numberOfLines={1}
                        >
                          {notif.title}
                        </Text>
                        <Text style={s.timeAgo}>
                          {timeAgo(notif.createdAt)}
                        </Text>
                      </View>
                      <Text style={s.cardSub} numberOfLines={1}>
                        {notif.subtitle}
                      </Text>
                      <Text style={s.cardMeta} numberOfLines={1}>
                        {notif.meta}
                      </Text>
                      <View
                        style={[
                          s.typePill,
                          {
                            backgroundColor: isPurchase
                              ? T.goldLight
                              : T.greenLight,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            s.typePillTxt,
                            { color: isPurchase ? T.gold : T.green },
                          ]}
                        >
                          {isPurchase ? "Purchase" : "Usage"}
                        </Text>
                      </View>
                    </View>

                    <Ionicons
                      name="chevron-forward"
                      size={16}
                      color={read ? T.border : isPurchase ? T.gold : T.green}
                    />
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(26,25,22,0.55)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: T.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "88%",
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
    alignItems: "center",
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  title: {
    fontSize: 16,
    fontWeight: "800",
    color: T.text,
    letterSpacing: -0.3,
  },
  sub: { fontSize: 11, color: T.textSub, marginTop: 1 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  markAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: T.accentLight,
    borderWidth: 1,
    borderColor: T.border,
  },
  markAllTxt: { fontSize: 11, fontWeight: "600", color: T.textSub },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: T.accentLight,
    alignItems: "center",
    justifyContent: "center",
  },

  content: { padding: 14, paddingBottom: 36, gap: 8 },

  empty: { alignItems: "center", paddingTop: 56, paddingBottom: 32 },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: T.text,
    marginTop: 12,
    marginBottom: 6,
  },
  emptyHint: {
    fontSize: 13,
    color: T.textMuted,
    textAlign: "center",
    lineHeight: 19,
  },

  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: T.bg,
    borderRadius: S.radius,
    padding: 12,
    borderWidth: 1.5,
    borderColor: T.border,
    overflow: "hidden",
  },
  cardRead: { opacity: 0.5 },
  unreadBar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: T.gold,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  cardTitle: { fontSize: 13, fontWeight: "700", color: T.text, flex: 1 },
  cardTitleRead: { fontWeight: "500", color: T.textSub },
  timeAgo: { fontSize: 10, color: T.textMuted, flexShrink: 0 },
  cardSub: { fontSize: 12, color: T.textSub, marginTop: 2 },
  cardMeta: { fontSize: 11, color: T.textMuted, marginTop: 1 },
  typePill: {
    alignSelf: "flex-start",
    marginTop: 5,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  typePillTxt: { fontSize: 10, fontWeight: "700" },
});
