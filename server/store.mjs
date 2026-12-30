import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DATA_DIR = path.resolve(process.env.GATEWAY_DATA_DIR || path.join(os.tmpdir(), 'oe-famapp-data'));
const DB_PATH = path.join(DATA_DIR, 'db.json');

const DEFAULT_DB = {
  orders: [],
  transactions: [],
  processedEmailIds: [],
  usedUtrs: [],
};

export function normalizeUtr(raw) {
  return String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
}

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify(DEFAULT_DB, null, 2));
  }
}

export function readDb() {
  ensureDb();
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.orders)) parsed.orders = [];
    if (!Array.isArray(parsed.transactions)) parsed.transactions = [];
    if (!Array.isArray(parsed.processedEmailIds)) parsed.processedEmailIds = [];
    if (!Array.isArray(parsed.usedUtrs)) parsed.usedUtrs = [];
    return parsed;
  } catch {
    return { orders: [], transactions: [], processedEmailIds: [], usedUtrs: [] };
  }
}

export function writeDb(db) {
  ensureDb();
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

export function expireOldOrders(db, expiryMinutes = 5) {
  const now = Date.now();
  const cutoff = expiryMinutes * 60 * 1000;
  let changed = false;

  for (const order of db.orders) {
    if (order.status === 'PENDING' && now - new Date(order.createdAt).getTime() > cutoff) {
      order.status = 'EXPIRED';
      changed = true;
    }
  }
  return changed;
}

export function matchOrderForTransaction(db, transaction) {
  const amt = transaction.amount;
  const rawUpper = (transaction.raw || '').toUpperCase();

  // Priority 1: Direct session/orderId match if UPI note (tn) appeared in notification/email
  const idMatch = rawUpper.match(/FAM_[A-F0-9]{8}/);
  if (idMatch) {
    const directOrder = db.orders.find(
      (o) =>
        o.orderId === idMatch[0] &&
        (o.status === 'PENDING' || o.status === 'EXPIRED') &&
        Math.abs(o.amount - amt) < 0.01
    );
    if (directOrder) {
      directOrder.latePayment = directOrder.status === 'EXPIRED';
      directOrder.status = 'PAID';
      directOrder.paidAt = transaction.receivedAt;
      directOrder.transactionId = transaction.txId;
      directOrder.claimedUtr = normalizeUtr(transaction.utr);
      transaction.matchedOrderId = directOrder.orderId;
      recordUsedUtrs(db, directOrder, transaction);
      return directOrder;
    }
  }

  // Priority 2: Match oldest PENDING order with exact amount
  const pendingOrder = [...db.orders]
    .reverse()
    .find((o) => o.status === 'PENDING' && Math.abs(o.amount - amt) < 0.01);

  if (pendingOrder) {
    pendingOrder.status = 'PAID';
    pendingOrder.paidAt = transaction.receivedAt;
    pendingOrder.transactionId = transaction.txId;
    pendingOrder.claimedUtr = normalizeUtr(transaction.utr);
    pendingOrder.latePayment = false;
    transaction.matchedOrderId = pendingOrder.orderId;
    recordUsedUtrs(db, pendingOrder, transaction);
    return pendingOrder;
  }

  // Priority 3: Recently expired (last 30 mins)
  const lateCutoff = Date.now() - 30 * 60 * 1000;
  const expiredOrder = db.orders.find(
    (o) =>
      o.status === 'EXPIRED' &&
      Math.abs(o.amount - amt) < 0.01 &&
      new Date(o.createdAt).getTime() >= lateCutoff
  );

  if (expiredOrder) {
    expiredOrder.status = 'PAID';
    expiredOrder.paidAt = transaction.receivedAt;
    expiredOrder.transactionId = transaction.txId;
    expiredOrder.claimedUtr = normalizeUtr(transaction.utr);
    expiredOrder.latePayment = true;
    transaction.matchedOrderId = expiredOrder.orderId;
    recordUsedUtrs(db, expiredOrder, transaction);
    return expiredOrder;
  }

  return null;
}

export function recordUsedUtrs(db, order, transaction, extraUtr = '') {
  if (!Array.isArray(db.usedUtrs)) db.usedUtrs = [];
  const candidates = new Set([
    normalizeUtr(extraUtr),
    normalizeUtr(transaction?.utr),
    normalizeUtr(order?.claimedUtr),
    ...((Array.isArray(transaction?.altUtrs) ? transaction.altUtrs : []).map(normalizeUtr)),
  ]);
  for (const u of candidates) {
    if (!u || u.length < 6) continue;
    if (!db.usedUtrs.some((x) => normalizeUtr(x.utr) === u)) {
      db.usedUtrs.push({
        utr: u,
        orderId: order?.orderId || transaction?.matchedOrderId || '',
        transactionId: transaction?.txId || order?.transactionId || '',
        amount: order?.amount ?? transaction?.amount ?? 0,
        usedAt: new Date().toISOString(),
      });
    }
  }
}

export function isUtrAlreadyUsed(db, rawUtr) {
  const utr = normalizeUtr(rawUtr);
  if (!utr) return null;
  const recorded = (db.usedUtrs || []).find((x) => normalizeUtr(x.utr) === utr);
  if (recorded) return recorded;
  const matchedTx = (db.transactions || []).find((t) => {
    if (!t.matchedOrderId) return false;
    const all = [normalizeUtr(t.utr), ...((t.altUtrs || []).map(normalizeUtr))];
    return all.includes(utr);
  });
  if (matchedTx) {
    return {
      utr,
      orderId: matchedTx.matchedOrderId,
      transactionId: matchedTx.txId,
      amount: matchedTx.amount,
      usedAt: matchedTx.receivedAt,
    };
  }
  const paidOrder = (db.orders || []).find(
    (o) => o.status === 'PAID' && normalizeUtr(o.claimedUtr) === utr
  );
  if (paidOrder) {
    return {
      utr,
      orderId: paidOrder.orderId,
      transactionId: paidOrder.transactionId,
      amount: paidOrder.amount,
      usedAt: paidOrder.paidAt,
    };
  }
  return null;
}

export function claimUtrForOrder(db, orderId, rawUtr) {
  const utr = normalizeUtr(rawUtr);
  if (utr.length < 6 || !/^[A-Z0-9]+$/.test(utr)) {
    return { ok: false, code: 400, error: 'Valid UTR / Reference No. daalein (min 6 letters/digits).' };
  }

  const order = (db.orders || []).find((o) => o.orderId === orderId);
  if (!order) {
    return { ok: false, code: 404, error: 'Order session not found. Naya QR session start karein.' };
  }
  if (order.status === 'PAID') {
    const matchedTx = (db.transactions || []).find((t) => t.txId === order.transactionId);
    return { ok: true, alreadyPaid: true, order, transaction: matchedTx || null };
  }

  const prevUsed = isUtrAlreadyUsed(db, utr);
  if (prevUsed && prevUsed.orderId !== order.orderId) {
    return {
      ok: false,
      fraud: true,
      code: 409,
      error: `🚫 FRAUD BLOCKED: Ye UTR (${utr}) pehle hi Order ${prevUsed.orderId} me use ho chuka hai! Dobara use nahi kar sakte.`,
    };
  }

  // Search un-matched incoming credit transaction matching this UTR & exact order amount
  const tx = (db.transactions || []).find((t) => {
    if (t.matchedOrderId) return false;
    const minOk = t.amount + 0.01 >= (order.baseAmount ?? order.amount);
    const maxOk = t.amount <= order.amount + 1.0;
    if (!minOk || !maxOk) return false;
    const ids = [normalizeUtr(t.utr), ...((t.altUtrs || []).map(normalizeUtr))];
    if (ids.includes(utr)) return true;
    const rawUp = String(t.raw || '').toUpperCase();
    return rawUp.includes(utr);
  });

  if (!tx) {
    return {
      ok: false,
      notFound: true,
      code: 404,
      error: `❌ Ye UTR (${utr}) ₹${order.amount} ke liye FamApp/Gmail bank statement me abhi nahi mila! Sahi UTR check karein ya 10 sec baad retry karein.`,
    };
  }

  order.latePayment = order.status === 'EXPIRED';
  order.status = 'PAID';
  order.paidAt = tx.receivedAt || new Date().toISOString();
  order.transactionId = tx.txId;
  order.claimedUtr = utr;
  order.verifiedByUtr = true;
  tx.matchedOrderId = order.orderId;
  recordUsedUtrs(db, order, tx, utr);

  return { ok: true, paid: true, order, transaction: tx };
}
