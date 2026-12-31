import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function resolveDataDir() {
  if (process.env.GATEWAY_DATA_DIR) {
    return path.resolve(process.env.GATEWAY_DATA_DIR);
  }
  const renderMount = '/var/data/oe-famapp-data';
  try {
    if (fs.existsSync('/var/data')) {
      return renderMount;
    }
  } catch {
    // ignore
  }
  const projectDataDir = path.resolve('.oe-gateway-data');
  try {
    if (!fs.existsSync(projectDataDir)) {
      fs.mkdirSync(projectDataDir, { recursive: true });
    }
    fs.accessSync(projectDataDir, fs.constants.W_OK);
    return projectDataDir;
  } catch {
    return path.join(os.tmpdir(), 'oe-famapp-data');
  }
}

export function getDataDir() {
  return resolveDataDir();
}

function getDbPath() {
  return path.join(getDataDir(), 'db.json');
}

const DEFAULT_DB = {
  orders: [],
  transactions: [],
  processedEmailIds: [],
  usedUtrs: [],
  spinProfiles: [],
  spinAppeals: [],
  streakProfiles: [],
  telegramConfig: {},
  telegramTesters: [],
  telegramVerifyLogs: [],
  telegramBindCodes: [],
  telegramBindings: [],
  telegramBindFailures: [],
  telegramEmailSessions: [],
  telegramEmailSubmissions: [],
  telegramEmailVerifyGuards: [],
  telegramBotDailyLogs: [],
  telegramWalletCredits: [],
  emailVerifyConfig: {},
};

export function normalizeUtr(raw) {
  return String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
}

function ensureDb() {
  const dir = getDataDir();
  const dbPath = getDbPath();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(dbPath)) {
    fs.writeFileSync(dbPath, JSON.stringify(DEFAULT_DB, null, 2));
  }
}

export function readDb() {
  ensureDb();
  try {
    const raw = fs.readFileSync(getDbPath(), 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.orders)) parsed.orders = [];
    if (!Array.isArray(parsed.transactions)) parsed.transactions = [];
    if (!Array.isArray(parsed.processedEmailIds)) parsed.processedEmailIds = [];
    if (!Array.isArray(parsed.usedUtrs)) parsed.usedUtrs = [];
    if (!Array.isArray(parsed.spinProfiles)) parsed.spinProfiles = [];
    if (!Array.isArray(parsed.spinAppeals)) parsed.spinAppeals = [];
    if (!Array.isArray(parsed.streakProfiles)) parsed.streakProfiles = [];
    if (!parsed.telegramConfig || typeof parsed.telegramConfig !== 'object') parsed.telegramConfig = {};
    if (!Array.isArray(parsed.telegramTesters)) parsed.telegramTesters = [];
    if (!Array.isArray(parsed.telegramVerifyLogs)) parsed.telegramVerifyLogs = [];
    if (!Array.isArray(parsed.telegramBindCodes)) parsed.telegramBindCodes = [];
    if (!Array.isArray(parsed.telegramBindings)) parsed.telegramBindings = [];
    if (!Array.isArray(parsed.telegramBindFailures)) parsed.telegramBindFailures = [];
    if (!Array.isArray(parsed.telegramEmailSessions)) parsed.telegramEmailSessions = [];
    if (!Array.isArray(parsed.telegramEmailSubmissions)) parsed.telegramEmailSubmissions = [];
    if (!Array.isArray(parsed.telegramEmailVerifyGuards)) parsed.telegramEmailVerifyGuards = [];
    if (!Array.isArray(parsed.telegramBotDailyLogs)) parsed.telegramBotDailyLogs = [];
    if (!Array.isArray(parsed.telegramWalletCredits)) parsed.telegramWalletCredits = [];
    if (!parsed.emailVerifyConfig || typeof parsed.emailVerifyConfig !== 'object') parsed.emailVerifyConfig = {};
    return parsed;
  } catch {
    return {
      orders: [],
      transactions: [],
      processedEmailIds: [],
      usedUtrs: [],
      spinProfiles: [],
      spinAppeals: [],
      streakProfiles: [],
      telegramConfig: {},
      telegramTesters: [],
      telegramVerifyLogs: [],
      telegramBindCodes: [],
      telegramBindings: [],
      telegramBindFailures: [],
      telegramEmailSessions: [],
      telegramEmailSubmissions: [],
      telegramEmailVerifyGuards: [],
      telegramBotDailyLogs: [],
      telegramWalletCredits: [],
      emailVerifyConfig: {},
    };
  }
}

export function writeDb(db) {
  ensureDb();
  fs.writeFileSync(getDbPath(), JSON.stringify(db, null, 2));
}

export function expireOldOrders(db, expiryMinutes = 2) {
  const now = Date.now();
  const cutoff = expiryMinutes * 60 * 1000;
  let changed = false;

  for (const order of db.orders) {
    if (order.status === 'PENDING' && now - new Date(order.createdAt).getTime() > cutoff) {
      order.status = 'EXPIRED';
      order.expiredAt = new Date(now).toISOString();
      changed = true;
    }
  }
  return changed;
}

export function findReusablePendingOrder(db, { deviceId, userId, baseAmount, purpose }) {
  const targetBase = Math.round(Number(baseAmount || 0) * 100) / 100;
  const normPurpose = String(purpose || '').trim();
  const now = Date.now();
  return (db.orders || []).find((o) => {
    if (o.status !== 'PENDING') return false;
    if (o.expiresAt && new Date(o.expiresAt).getTime() <= now + 3000) return false;
    const oBase = Math.round(Number(o.baseAmount ?? o.amount ?? 0) * 100) / 100;
    if (Math.abs(oBase - targetBase) >= 0.01) return false;
    const oPurpose = String(o.metadata?.purpose || '').trim();
    if (normPurpose && oPurpose && oPurpose !== normPurpose) return false;
    const sameUid = userId && String(o.metadata?.userId || o.metadata?.buyerUid || '') === String(userId);
    const sameDev = deviceId && o.deviceId === deviceId;
    return Boolean(sameUid || sameDev);
  }) || null;
}

/**
 * Create (or reuse an active) UPI gateway order with unique paise suffix so incoming payments auto-match deterministically.
 */
export function createUniqueGatewayOrder(
  db,
  {
    amount,
    note = '',
    metadata = {},
    uniquePaise = true,
    deviceId = null,
    forceNew = false,
    upiId = process.env.UPI_ID || '8544253547@fam',
    merchantName = process.env.MERCHANT_NAME || 'Sunny121521',
    expiryMinutes = Math.min(2, Math.max(1, Number(process.env.ORDER_EXPIRY_MINUTES) || 2)),
  }
) {
  const parsedAmount = Number(amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 50000) {
    return { error: 'Valid positive amount (₹1–₹50,000) is required', status: 400 };
  }

  if (!Array.isArray(db.orders)) db.orders = [];
  const expiredAny = expireOldOrders(db, expiryMinutes);
  const baseAmount = Math.round(parsedAmount * 100) / 100;
  const userId = metadata?.userId || metadata?.buyerUid || metadata?.telegramUserId || null;
  const purpose = metadata?.purpose || '';

  if (!forceNew && (deviceId || userId)) {
    const existingPending = findReusablePendingOrder(db, {
      deviceId,
      userId,
      baseAmount,
      purpose,
    });
    if (existingPending) {
      return { order: existingPending, reused: true, changed: expiredAny };
    }
  }

  let finalAmount = baseAmount;
  if (uniquePaise) {
    const collisionCutoff = Date.now() - 15 * 60 * 1000;
    const activeAmounts = new Set(
      db.orders
        .filter((o) => {
          if (o.status === 'PENDING') return true;
          const t = new Date(o.createdAt || 0).getTime();
          return (o.status === 'EXPIRED' || o.status === 'CANCELLED') && t >= collisionCutoff;
        })
        .map((o) => Number(o.amount || 0).toFixed(2))
    );
    for (let p = 0; p <= 99; p++) {
      const candidate = Math.round((baseAmount + p / 100) * 100) / 100;
      if (!activeAmounts.has(candidate.toFixed(2))) {
        finalAmount = candidate;
        break;
      }
    }
  }

  const orderId = `FAM_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const createdAtMs = Date.now();
  const expiresAt = new Date(createdAtMs + expiryMinutes * 60 * 1000).toISOString();
  const cleanNote = String(note || '').trim();
  const tnValue = cleanNote.includes(orderId)
    ? cleanNote
    : cleanNote
      ? `${cleanNote} ${orderId}`
      : orderId;

  const upiParams = new URLSearchParams({
    pa: upiId,
    pn: merchantName,
    am: finalAmount.toFixed(2),
    cu: 'INR',
    tn: tnValue,
  });

  const order = {
    orderId,
    sessionId: orderId,
    deviceId,
    baseAmount,
    amount: finalAmount,
    note: tnValue,
    metadata,
    status: 'PENDING',
    latePayment: false,
    upiLink: `upi://pay?${upiParams.toString()}`,
    createdAt: new Date(createdAtMs).toISOString(),
    expiresAt,
    paidAt: null,
    transactionId: null,
  };

  db.orders.unshift(order);
  return { order, reused: false, changed: true };
}

function getTxTimeMs(transaction) {
  if (Number.isFinite(Number(transaction?.emailDateMs))) return Number(transaction.emailDateMs);
  const t = new Date(transaction?.receivedAt || 0).getTime();
  return Number.isFinite(t) ? t : Date.now();
}

function isTxTimeCompatible(order, transaction, maxAfterMs = 6 * 60 * 60 * 1000) {
  const orderMs = new Date(order.createdAt || 0).getTime();
  if (!Number.isFinite(orderMs) || orderMs <= 0) return true;
  const txMs = getTxTimeMs(transaction);
  return txMs >= orderMs - 120 * 1000 && txMs <= orderMs + maxAfterMs;
}

export function matchOrderForTransaction(db, transaction, options = {}) {
  const amt = Number(transaction.amount || 0);
  const rawUpper = (transaction.raw || '').toUpperCase();
  const utrNorm = normalizeUtr(transaction.utr);
  if (utrNorm && isUtrAlreadyUsed(db, utrNorm)) {
    return null;
  }

  // Priority 1: Direct session/orderId match if UPI note (tn) appeared in notification/email
  const idMatch = rawUpper.match(/FAM_[A-F0-9]{8}/);
  if (idMatch) {
    const directOrder = db.orders.find(
      (o) =>
        o.orderId === idMatch[0] &&
        (o.status === 'PENDING' || o.status === 'EXPIRED' || o.status === 'CANCELLED') &&
        Math.abs(o.amount - amt) < 0.01 &&
        isTxTimeCompatible(o, transaction, 24 * 60 * 60 * 1000)
    );
    if (directOrder) {
      directOrder.latePayment = directOrder.status !== 'PENDING';
      directOrder.status = 'PAID';
      directOrder.paidAt = transaction.receivedAt;
      directOrder.transactionId = transaction.txId;
      directOrder.claimedUtr = utrNorm || directOrder.claimedUtr || '';
      transaction.matchedOrderId = directOrder.orderId;
      recordUsedUtrs(db, directOrder, transaction);
      return directOrder;
    }
  }

  // Priority 2: Match oldest PENDING order with exact unique amount
  const pendingOrder = [...db.orders]
    .reverse()
    .find(
      (o) =>
        o.status === 'PENDING' &&
        Math.abs(o.amount - amt) < 0.01 &&
        isTxTimeCompatible(o, transaction, 30 * 60 * 1000)
    );

  if (pendingOrder) {
    pendingOrder.status = 'PAID';
    pendingOrder.paidAt = transaction.receivedAt;
    pendingOrder.transactionId = transaction.txId;
    pendingOrder.claimedUtr = utrNorm || pendingOrder.claimedUtr || '';
    pendingOrder.latePayment = false;
    transaction.matchedOrderId = pendingOrder.orderId;
    recordUsedUtrs(db, pendingOrder, transaction);
    return pendingOrder;
  }

  // Priority 3: Recently EXPIRED or user-cut CANCELLED order (bank/email delay catch-up)
  const lateHours = options.allowExtendedLate ? 24 : 2;
  const lateCutoff = Date.now() - lateHours * 60 * 60 * 1000;
  const expiredOrder = db.orders.find((o) => {
    if (o.status !== 'EXPIRED' && o.status !== 'CANCELLED') return false;
    if (Math.abs(o.amount - amt) >= 0.01) return false;
    const oMs = new Date(o.createdAt).getTime();
    if (oMs < lateCutoff) return false;
    if (!isTxTimeCompatible(o, transaction, lateHours * 60 * 60 * 1000)) return false;
    // If same integer baseAmount (without unique paise), only auto-claim within 15m of order creation unless explicit recheck
    const hasUniquePaise = Math.abs(o.amount - (o.baseAmount ?? o.amount)) >= 0.005;
    if (!hasUniquePaise && !options.targetOrderId) {
      return Date.now() - oMs <= 15 * 60 * 1000;
    }
    if (options.targetOrderId && o.orderId !== options.targetOrderId) return false;
    return true;
  });

  if (expiredOrder) {
    expiredOrder.status = 'PAID';
    expiredOrder.paidAt = transaction.receivedAt;
    expiredOrder.transactionId = transaction.txId;
    expiredOrder.claimedUtr = utrNorm || expiredOrder.claimedUtr || '';
    expiredOrder.latePayment = true;
    transaction.matchedOrderId = expiredOrder.orderId;
    recordUsedUtrs(db, expiredOrder, transaction);
    return expiredOrder;
  }

  return null;
}

export function recheckOrderAgainstTransactions(
  db,
  { orderId, expectedAmount = 0, createdAtMs = 0, utrHint = '', metadata = {}, allowCreateFallback = false }
) {
  let order = (db.orders || []).find((o) => o.orderId === orderId);
  if (!order && allowCreateFallback && Number(expectedAmount) > 0) {
    const safeCreatedIso =
      Number.isFinite(Number(createdAtMs)) && Number(createdAtMs) > 0
        ? new Date(Number(createdAtMs)).toISOString()
        : new Date(Date.now() - 10 * 60 * 1000).toISOString();
    order = {
      orderId,
      sessionId: orderId,
      deviceId: metadata?.userId ? `REC_${String(metadata.userId).slice(0, 12)}` : null,
      baseAmount: Math.round(Number(expectedAmount) * 100) / 100,
      amount: Math.round(Number(expectedAmount) * 100) / 100,
      note: `Rechecked ${orderId}`,
      metadata: { ...metadata, recoveredAfterRestart: true },
      status: 'EXPIRED',
      latePayment: true,
      createdAt: safeCreatedIso,
      expiresAt: safeCreatedIso,
      paidAt: null,
      transactionId: null,
    };
    db.orders.unshift(order);
  }
  if (!order) {
    return { ok: false, notFoundOrder: true, error: 'Order session not found on gateway.' };
  }
  if (order.status === 'PAID') {
    const matchedTx = (db.transactions || []).find((t) => t.txId === order.transactionId) || null;
    return { ok: true, paid: true, alreadyPaid: true, order, transaction: matchedTx };
  }

  const cleanUtr = normalizeUtr(utrHint);
  if (cleanUtr.length >= 6) {
    const claimed = claimUtrForOrder(db, order.orderId, cleanUtr);
    if (claimed.ok) {
      order.recheckedAt = new Date().toISOString();
      return { ok: true, paid: true, order: claimed.order, transaction: claimed.transaction };
    }
    if (claimed.fraud) {
      return claimed;
    }
  }

  // First try matching any un-matched incoming transaction already in db.transactions
  for (const tx of db.transactions || []) {
    if (tx.matchedOrderId) continue;
    if (tx.utr && isUtrAlreadyUsed(db, tx.utr)) continue;
    const rawUp = String(tx.raw || '').toUpperCase();
    const hasDirectId = rawUp.includes(order.orderId.toUpperCase());
    const exactPaise = Math.abs(Number(tx.amount) - Number(order.amount)) < 0.01;
    const baseAmtMatch =
      Math.abs(Number(tx.amount) - Number(order.baseAmount ?? order.amount)) < 0.01;
    if (!(hasDirectId || exactPaise || (order.recoveredAfterRestart && baseAmtMatch))) continue;
    if (!isTxTimeCompatible(order, tx, 48 * 60 * 60 * 1000)) continue;

    order.latePayment = order.status !== 'PENDING';
    order.status = 'PAID';
    order.paidAt = tx.receivedAt || new Date().toISOString();
    order.transactionId = tx.txId;
    order.claimedUtr = normalizeUtr(tx.utr) || order.claimedUtr || '';
    order.recheckedAt = new Date().toISOString();
    tx.matchedOrderId = order.orderId;
    recordUsedUtrs(db, order, tx);
    return { ok: true, paid: true, matchedByRecheck: true, order, transaction: tx };
  }

  order.recheckedAt = new Date().toISOString();
  return { ok: true, paid: false, order, transaction: null };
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

export function applyReversalForTransaction(db, event) {
  const utrNorm = normalizeUtr(event?.utr);
  const altSet = new Set([utrNorm, ...((event?.altUtrs || []).map(normalizeUtr))].filter(Boolean));
  const hintOrder = event?.orderIdHint ? String(event.orderIdHint).toUpperCase() : null;
  const amt = Number(event?.amount || 0);

  const targetOrder = (db.orders || []).find((o) => {
    if (o.status === 'REVERSED') return false;
    if (hintOrder && o.orderId.toUpperCase() === hintOrder) return true;
    const orderUtr = normalizeUtr(o.claimedUtr);
    if (orderUtr && altSet.has(orderUtr)) return true;
    if (o.status === 'PAID' && amt > 0 && Math.abs(Number(o.amount) - amt) < 0.01) return true;
    return false;
  });

  if (!targetOrder) return null;

  targetOrder.previousStatus = targetOrder.status;
  targetOrder.status = 'REVERSED';
  targetOrder.reversedAt = new Date().toISOString();
  targetOrder.reversalReason = String(event?.reason || 'Payment reversed by bank/FamApp').slice(0, 220);
  targetOrder.reversalUtr = utrNorm || targetOrder.claimedUtr || null;
  for (const credit of db.telegramWalletCredits || []) {
    if (credit.orderId === targetOrder.orderId) {
      credit.status = 'Reversed';
      credit.reversedAt = targetOrder.reversedAt;
    }
  }
  return targetOrder;
}

export function reverseOrderById(db, orderId, reason = 'Reversed / Refunded via Admin Gateway', utr = '') {
  const order = (db.orders || []).find((o) => o.orderId === orderId);
  if (!order) {
    return { ok: false, code: 404, error: 'Order not found' };
  }
  order.previousStatus = order.status;
  order.status = 'REVERSED';
  order.reversedAt = new Date().toISOString();
  order.reversalReason = String(reason || 'Reversed by Admin').slice(0, 220);
  if (utr) order.reversalUtr = normalizeUtr(utr);
  for (const credit of db.telegramWalletCredits || []) {
    if (credit.orderId === order.orderId) {
      credit.status = 'Reversed';
      credit.reversedAt = order.reversedAt;
    }
  }
  return { ok: true, order };
}

export function applyFailedForTransaction(db, event) {
  const hintOrder = event?.orderIdHint ? String(event.orderIdHint).toUpperCase() : null;
  const amt = Number(event?.amount || 0);
  const targetOrder = (db.orders || []).find((o) => {
    if (o.status !== 'PENDING') return false;
    if (hintOrder && o.orderId.toUpperCase() === hintOrder) return true;
    if (!hintOrder && amt > 0 && Math.abs(Number(o.amount) - amt) < 0.01) return true;
    return false;
  });
  if (!targetOrder) return null;
  targetOrder.status = 'FAILED';
  targetOrder.failedAt = new Date().toISOString();
  targetOrder.failureReason = String(event?.reason || 'Payment failed / declined').slice(0, 220);
  return targetOrder;
}

export function buildPaymentReceipt({ order, transaction = null, upiId = '', merchantName = '', paymentSignature = null, recoveredFromSignedRecord = false }) {
  if (!order) return null;
  const baseAmt = Number(order.baseAmount ?? order.amount ?? 0);
  const paidAmt = Number(order.amount ?? baseAmt);
  const uniquePaiseAdjustment = Math.round((paidAmt - baseAmt) * 100) / 100;
  return {
    receiptId: `RCPT-${order.orderId}`,
    orderId: order.orderId,
    sessionId: order.sessionId || order.orderId,
    transactionId: order.transactionId || transaction?.txId || null,
    utr: order.claimedUtr || transaction?.utr || null,
    status: order.status,
    paid: order.status === 'PAID',
    reversed: order.status === 'REVERSED',
    failed: order.status === 'FAILED' || order.status === 'EXPIRED' || order.status === 'CANCELLED',
    baseAmount: baseAmt,
    uniquePaiseAdjustment,
    amount: paidAmt,
    currency: 'INR',
    merchantName: merchantName || 'Sunny121521',
    upiId: upiId || '8544253547@fam',
    purpose: order.metadata?.purpose || 'payment',
    note: order.note || '',
    sender: transaction?.sender || null,
    latePayment: Boolean(order.latePayment),
    createdAt: order.createdAt || null,
    expiresAt: order.expiresAt || null,
    paidAt: order.paidAt || null,
    reversedAt: order.reversedAt || null,
    reversalReason: order.reversalReason || null,
    failedAt: order.failedAt || null,
    failureReason: order.failureReason || null,
    paymentSignature: paymentSignature || null,
    signatureVerified: Boolean(paymentSignature),
    recoveredFromSignedRecord: Boolean(recoveredFromSignedRecord),
  };
}
