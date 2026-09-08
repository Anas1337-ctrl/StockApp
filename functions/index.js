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
// Fires on every usage write, then re-checks remaining stock for every batch
// the usage drew from.
//
// Stock arithmetic mirrors src/services/inventory/inventoryStock.js:
//   remaining = quantityPurchased
//             − Σ totalOilUsed of LEGACY usage docs (no `allocations`) with the same batchNumber
//             − purchase.quantityAllocated (FIFO consumption, kept in sync by the app's transaction)
function isAllocatedUsage(u) {
  return Array.isArray(u?.allocations) && u.allocations.length > 0;
}

async function computeRemainingForPurchase(purchaseDoc) {
  const purchase = purchaseDoc.data();
  const quantityPurchased = parseFloat(purchase.quantityPurchased ?? 0);

  const legacySnap = await db
    .collection("usage")
    .where("batchNumber", "==", purchase.batchNumber)
    .get();
  const legacyUsed = legacySnap.docs
    .filter((d) => !isAllocatedUsage(d.data()))
    .reduce((sum, d) => sum + parseFloat(d.data().totalOilUsed ?? 0), 0);

  const allocatedUsed = parseFloat(purchase.quantityAllocated ?? 0);
  return quantityPurchased - legacyUsed - allocatedUsed;
}

exports.onUsageStockCheck = onDocumentCreated(
  "usage/{usageId}",
  async (event) => {
    const usageData = event.data?.data();
    if (!usageData) return;

    // Which purchase docs did this usage draw from?
    let purchaseDocs = [];
    if (isAllocatedUsage(usageData)) {
      const ids = [
        ...new Set(
          usageData.allocations.map((a) => a.purchaseId).filter(Boolean),
        ),
      ];
      const snaps = await Promise.all(
        ids.map((id) => db.collection("purchases").doc(id).get()),
      );
      purchaseDocs = snaps.filter((s) => s.exists);
    } else if (usageData.batchNumber) {
      const snap = await db
        .collection("purchases")
        .where("batchNumber", "==", usageData.batchNumber)
        .limit(1)
        .get();
      purchaseDocs = snap.docs;
    }
    if (purchaseDocs.length === 0) return;

    let tokens = null;
    for (const purchaseDoc of purchaseDocs) {
      const purchase = purchaseDoc.data();
      const remaining = await computeRemainingForPurchase(purchaseDoc);

      let title = null;
      let body = null;

      if (remaining <= 0) {
        title = "❌ Out of Stock";
        body = `${purchase.oilName?.toUpperCase()} (Batch# ${purchase.batchNumber}) is now out of stock`;
      } else if (remaining <= 2) {
        title = "⚠️ Low Stock Alert";
        const fmtRem =
          remaining < 1
            ? `${(remaining * 1000).toFixed(0)} g`
            : `${remaining.toFixed(2)} kg`;
        body = `${purchase.oilName?.toUpperCase()} (Batch# ${purchase.batchNumber}) — only ${fmtRem} left`;
      }

      if (title && body) {
        tokens = tokens ?? (await getAllTokens());
        await sendPush(tokens, title, body, {
          tab: "stock",
          recordId: purchaseDoc.id,
        });
      }
    }
  },
);
