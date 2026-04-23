import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useMemo, useState } from "react";
import { useCollection } from "./useFirestore";

const MAX_NOTIFS = 50;
const READ_KEY = "mci_read_notif_ids";

async function loadReadIds() {
  try {
    const raw = await AsyncStorage.getItem(READ_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

async function saveReadIds(set) {
  try {
    await AsyncStorage.setItem(READ_KEY, JSON.stringify([...set]));
  } catch {}
}

export function useNotifications() {
  const { data: purchases } = useCollection("purchases", "createdAt");
  const { data: usage } = useCollection("usage", "createdAt");
  const [readIds, setReadIds] = useState(new Set());
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    loadReadIds().then((ids) => {
      setReadIds(ids);
      setLoaded(true);
    });
  }, []);

  const notifications = useMemo(() => {
    if (!loaded) return [];
    return [
      ...purchases.map((p) => ({
        id: `purchase_${p.id}`,
        recordId: p.id,
        type: "purchase",
        title: p.oilName?.toUpperCase() ?? "New Purchase",
        subtitle: `Batch# ${p.batchNumber} · ${p.supplier?.toUpperCase()}`,
        meta: `${p.quantityPurchased} kg · Added by ${p.createdByName ?? "?"}`,
        createdAt: p.createdAt?.seconds ?? 0,
        date: p.date,
      })),
      ...usage.map((u) => ({
        id: `usage_${u.id}`,
        recordId: u.id,
        type: "usage",
        title: u.oilName?.toUpperCase() ?? "Usage Recorded",
        subtitle: `${u.client?.toUpperCase()} · ${u.variantName?.toUpperCase()}`,
        meta: `${Number(u.totalOilUsed ?? 0).toFixed(3)} kg used · Added by ${u.createdByName ?? "?"}`,
        createdAt: u.createdAt?.seconds ?? 0,
        date: u.date,
      })),
    ]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, MAX_NOTIFS);
  }, [purchases, usage, loaded]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !readIds.has(n.id)).length,
    [notifications, readIds],
  );

  const markRead = async (id) => {
    const next = new Set(readIds);
    next.add(id);
    setReadIds(next);
    await saveReadIds(next);
  };

  const markAllRead = async () => {
    const next = new Set(notifications.map((n) => n.id));
    setReadIds(next);
    await saveReadIds(next);
  };

  const isRead = (id) => readIds.has(id);

  return { notifications, unreadCount, markRead, markAllRead, isRead };
}
