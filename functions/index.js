// functions/index.js
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");

initializeApp();
const db = getFirestore();

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

// ── Helper: fetch all stored push tokens ─────────────────────────────────────
async function getAllTokens() {
  const snap = await db.collection("pushTokens").get();
  return snap.docs.map((d) => d.data().token).filter(Boolean);
}

// ── Helper: send to Expo Push API ────────────────────────────────────────────
async function sendPush(tokens, title, body, data = {}) {
  if (!tokens.length) return;

  const messages = tokens.map((to) => ({
    to,
    title,
    body,
    data,
    sound: "default",
    priority: "high",
  }));

  // Expo recommends batches of max 100
  const chunks = [];
  for (let i = 0; i < messages.length; i += 100) {
    chunks.push(messages.slice(i, i + 100));
  }

  for (const chunk of chunks) {
    await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(chunk),
    });
  }
}

// ── Trigger 1: New Purchase ───────────────────────────────────────────────────
exports.onNewPurchase = onDocumentCreated(
  "purchases/{purchaseId}",
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    const tokens = await getAllTokens();
    const qty =
      parseFloat(data.quantityPurchased) < 1
        ? `${(parseFloat(data.quantityPurchased) * 1000).toFixed(0)} g`
        : `${parseFloat(data.quantityPurchased).toFixed(2)} kg`;

    await sendPush(
      tokens,
      "📦 New Purchase Added",
      `${data.oilName?.toUpperCase()} — ${qty} · Batch# ${data.batchNumber}`,
      {
        tab: "purchases",
        recordId: event.params.purchaseId,
      },
    );
  },
);

// ── Trigger 2: New Usage Record ───────────────────────────────────────────────
exports.onNewUsage = onDocumentCreated("usage/{usageId}", async (event) => {
  const data = event.data?.data();
  if (!data) return;

  const tokens = await getAllTokens();
  const oilUsed =
    parseFloat(data.totalOilUsed) < 1
      ? `${(parseFloat(data.totalOilUsed) * 1000).toFixed(0)} g`
      : `${parseFloat(data.totalOilUsed).toFixed(2)} kg`;

  await sendPush(
    tokens,
    "🧴 Usage Recorded",
    `${data.oilName?.toUpperCase()} — ${oilUsed} used by ${data.client?.toUpperCase()}`,
    {
      tab: "usage",
      recordId: event.params.usageId,
    },
  );
});

// ── Trigger 3: Stock goes Low or Out ─────────────────────────────────────────
// Fires on every usage write, then re-checks remaining stock
exports.onUsageStockCheck = onDocumentCreated(
  "usage/{usageId}",
  async (event) => {
    const usageData = event.data?.data();
    if (!usageData?.batchNumber) return;

    // Fetch the purchase for this batch
    const purchaseSnap = await db
      .collection("purchases")
      .where("batchNumber", "==", usageData.batchNumber)
      .limit(1)
      .get();

    if (purchaseSnap.empty) return;

    const purchase = purchaseSnap.docs[0].data();
    const quantityPurchased = parseFloat(purchase.quantityPurchased ?? 0);

    // Sum all usage for this batch
    const allUsageSnap = await db
      .collection("usage")
      .where("batchNumber", "==", usageData.batchNumber)
      .get();

    const totalUsed = allUsageSnap.docs.reduce(
      (sum, d) => sum + parseFloat(d.data().totalOilUsed ?? 0),
      0,
    );

    const remaining = quantityPurchased - totalUsed;

    let title = null;
    let body = null;

    if (remaining <= 0) {
      title = "❌ Out of Stock";
      body = `${purchase.oilName?.toUpperCase()} (Batch# ${usageData.batchNumber}) is now out of stock`;
    } else if (remaining <= 2) {
      title = "⚠️ Low Stock Alert";
      const fmtRem =
        remaining < 1
          ? `${(remaining * 1000).toFixed(0)} g`
          : `${remaining.toFixed(2)} kg`;
      body = `${purchase.oilName?.toUpperCase()} (Batch# ${usageData.batchNumber}) — only ${fmtRem} left`;
    }

    if (title && body) {
      const tokens = await getAllTokens();
      await sendPush(tokens, title, body, {
        tab: "stock",
        recordId: purchaseSnap.docs[0].id,
      });
    }
  },
);
