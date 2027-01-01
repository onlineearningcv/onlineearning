import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { parseFamEvent } from './parser.mjs';
import {
  collectSpinRewards,
  getOrCreateSpinProfile,
  hashPrivacySignal,
  playSpinTurn,
  recordStreakCheckIn,
  resolveSpinAppeal,
  submitSpinAppeal,
} from './spinEngine.mjs';
import { parseWithAI } from './aiParser.mjs';
import {
  applyFailedForTransaction,
  applyReversalForTransaction,
  buildPaymentReceipt,
  claimUtrForOrder,
  createUniqueGatewayOrder,
  expireOldOrders,
  getDataDir,
  isUtrAlreadyUsed,
  matchOrderForTransaction,
  normalizeUtr,
  readDb,
  recheckOrderAgainstTransactions,
  reverseOrderById,
  writeDb,
} from './store.mjs';
import {
  getEmailPollerStatus,
  pollGmailOnce,
  startEmailPoller,
  testGmailImapLogin,
} from './emailPoller.mjs';
import {
  maskSecretValue,
  resolveEmailVerifyConfig,
  verifyEmailExistsViaApi,
} from './emailVerifier.mjs';
import {
  getExpectedWebhookSecret,
  getTelegramStatusSnapshot,
  handleTelegramUpdate,
  pollTelegramOnce,
  syncTelegramBotTransport,
  verifyUserJoinedBoth,
} from './telegramBot.mjs';
import {
  cancelTelegramEmailTaskSession,
  createBindCodeForUser,
  creditPaidTelegramOrder,
  getActiveBindCodeForUid,
  getBindingByTelegramId,
  getBindingByUid,
  getTelegramBotWalletSummary,
  getTelegramMiniAppBank,
  getTelegramMiniAppWithdrawals,
  markTelegramBindBonusCredited,
  performTelegramDailyCheckIn,
  purgeCompletedEmailDetails,
  requestTelegramMiniAppWithdrawal,
  resolveTelegramMiniAppWithdrawal,
  restoreAllBindingsFromFirestore,
  restoreTelegramBindingForUser,
  sanitizeBotSubmissionForClient,
  saveTelegramMiniAppBank,
  startTelegramEmailTaskSession,
  unbindTelegramAccount,
  validateAndSubmitTelegramEmailTask,
  verifyCreatedEmailWithGuard,
  verifyFirebaseIdToken,
  verifyMiniAppAccessToken,
  verifyTelegramWebAppInitData,
} from './telegramSecurity.mjs';

const app = express();
const PORT = Number(process.env.PORT) || 3100;
const API_KEY = process.env.API_KEY || 'oe-famapp-test-2026';
const HMAC_SECRET = process.env.PAYMENT_HMAC_SECRET || `${API_KEY}:oe-hmac-v2`;
const UPI_ID = process.env.UPI_ID || '8544253547@fam';
const MERCHANT_NAME = process.env.MERCHANT_NAME || 'Sunny121521';
// Enforce 2-minute strict active gateway window so pending payments don't hang too long
const ORDER_EXPIRY_MINUTES = Math.min(2, Math.max(1, Number(process.env.ORDER_EXPIRY_MINUTES) || 2));
const SPIN_SALT = process.env.SPIN_SALT || `${API_KEY}:oe-spin-privacy-v1`;

const rateBuckets = new Map();
function checkRateLimit(bucketKey, maxHits = 20, windowMs = 60_000) {
  const now = Date.now();
  const arr = (rateBuckets.get(bucketKey) || []).filter((ts) => now - ts < windowMs);
  if (arr.length >= maxHits) {
    rateBuckets.set(bucketKey, arr);
    return false;
  }
  arr.push(now);
  rateBuckets.set(bucketKey, arr);
  return true;
}

function getClientIp(req) {
  const xf = req.headers['x-forwarded-for'];
  if (typeof xf === 'string' && xf.trim()) return xf.split(',')[0].trim();
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function signPaymentReceipt(order, matchedTx = null) {
  if (!order || (order.status !== 'PAID' && order.status !== 'REVERSED')) return null;
  const utr = String(order.claimedUtr || matchedTx?.utr || '');
  const payload = `${order.orderId}|${Number(order.amount || 0).toFixed(2)}|${order.transactionId || ''}|${utr}`;
  return crypto.createHmac('sha256', HMAC_SECRET).update(payload).digest('hex');
}

export function verifyPaymentReceiptSignature({ orderId, amount, transactionId = '', utr = '', signature = '' }) {
  if (!orderId || !signature) return false;
  const payload = `${orderId}|${Number(amount || 0).toFixed(2)}|${transactionId || ''}|${String(utr || '')}`;
  const expected = crypto.createHmac('sha256', HMAC_SECRET).update(payload).digest('hex');
  try {
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(String(signature).trim(), 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

if (!process.env.GMAIL_USER) {
  process.env.GMAIL_USER = 'sunnykumar121521@gmail.com';
}

app.use(cors());
app.use(express.json());

function getLanIpHint() {
  try {
    const nets = os.networkInterfaces();
    for (const ifaces of Object.values(nets)) {
      for (const info of ifaces || []) {
        if (info.family === 'IPv4' && !info.internal && !info.address.startsWith('169.254.')) {
          return info.address;
        }
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function tryPersistEnv(updates) {
  try {
    const envPath = path.resolve('.env');
    let lines = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8').split(/\r?\n/) : [];
    for (const [k, v] of Object.entries(updates)) {
      const idx = lines.findIndex((l) => l.startsWith(`${k}=`));
      const line = `${k}=${v}`;
      if (idx >= 0) lines[idx] = line;
      else lines.push(line);
    }
    fs.writeFileSync(envPath, lines.filter((l, i, arr) => i < arr.length - 1 || l !== '').join('\n') + '\n');
  } catch {
    // On Render ephemeral filesystem or locked host, in-memory process.env remains active
  }
}

function requireApiKey(req, res, next) {
  if (!API_KEY) return next();
  const provided = req.headers['x-api-key'] || req.query.apiKey;
  if (provided !== API_KEY) {
    return res.status(401).json({ ok: false, error: 'Invalid or missing x-api-key' });
  }
  return next();
}

app.get('/health', (_req, res) => {
  const lanIp = getLanIpHint();
  res.json({
    ok: true,
    service: 'famapp-gateway',
    unifiedWeb: true,
    dataDir: getDataDir(),
    time: new Date().toISOString(),
    upiId: UPI_ID,
    merchantName: MERCHANT_NAME,
    apiKeyRequired: Boolean(API_KEY),
    lanWebhookUrl: lanIp ? `http://${lanIp}:${PORT}/api/webhook/notification` : null,
    emailPoller: getEmailPollerStatus(),
  });
});

app.post('/api/config/email', requireApiKey, async (req, res) => {
  const gmailUser = String(req.body?.gmailUser || process.env.GMAIL_USER || '').trim();
  const rawPass = String(req.body?.gmailAppPassword || '').replace(/\s+/g, '').trim();
  const pollSeconds = Math.max(4, Math.min(120, Number(req.body?.pollSeconds || process.env.EMAIL_POLL_SECONDS || 10)));

  if (!gmailUser || !gmailUser.includes('@')) {
    return res.status(400).json({ ok: false, error: 'Valid Gmail ID required.' });
  }
  if (rawPass.length < 4) {
    return res.status(400).json({ ok: false, error: 'App Password daalein.' });
  }

  try {
    await testGmailImapLogin({ user: gmailUser, pass: rawPass });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: `Gmail IMAP rejected (${err.message}). 2FA account par 16-letter App Password banakar daalein.`,
    });
  }

  process.env.GMAIL_USER = gmailUser;
  process.env.GMAIL_APP_PASSWORD = rawPass;
  process.env.EMAIL_POLL_SECONDS = String(pollSeconds);
  tryPersistEnv({
    GMAIL_USER: gmailUser,
    GMAIL_APP_PASSWORD: rawPass,
    EMAIL_POLL_SECONDS: String(pollSeconds),
  });

  startEmailPoller({ expiryMinutes: ORDER_EXPIRY_MINUTES });

  let immediateResult = { matchedCount: 0, scannedCount: 0 };
  try {
    immediateResult = await pollGmailOnce({
      user: gmailUser,
      pass: rawPass,
      expiryMinutes: ORDER_EXPIRY_MINUTES,
      forceRescan: true,
    });
  } catch {
    // ignore transient error
  }

  return res.json({
    ok: true,
    message: `Gmail IMAP connected for ${gmailUser}!`,
    ...immediateResult,
    emailPoller: getEmailPollerStatus(),
  });
});

app.post('/api/verify/poll-now', requireApiKey, async (req, res) => {
  const user = (process.env.GMAIL_USER || '').trim();
  const pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim();
  if (!user || !pass) {
    return res.status(400).json({
      ok: false,
      error: 'GMAIL_APP_PASSWORD set nahi hai. Render Environment Variables me ya yahan setup karein.',
      emailPoller: getEmailPollerStatus(),
    });
  }

  try {
    const forceRescan = req.body?.forceRescan !== false;
    const result = await pollGmailOnce({
      user,
      pass,
      expiryMinutes: ORDER_EXPIRY_MINUTES,
      forceRescan,
    });
    return res.json({ ok: true, ...result, emailPoller: getEmailPollerStatus() });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: `Gmail scan error: ${err.message}`,
      emailPoller: getEmailPollerStatus(),
    });
  }
});

function createGatewayOrderSession({
  amount,
  note = '',
  metadata = {},
  uniquePaise = true,
  deviceId = null,
  forceNew = false,
}) {
  const db = readDb();
  const res = createUniqueGatewayOrder(db, {
    amount,
    note,
    metadata,
    uniquePaise,
    deviceId,
    forceNew,
    upiId: UPI_ID,
    merchantName: MERCHANT_NAME,
    expiryMinutes: ORDER_EXPIRY_MINUTES,
  });
  if (res.error) return res;
  if (res.changed) writeDb(db);
  return { order: res.order, reused: Boolean(res.reused) };
}

app.post('/api/orders', requireApiKey, (req, res) => {
  const { amount, note = '', metadata = {}, uniquePaise = true, deviceId = null } = req.body || {};
  const result = createGatewayOrderSession({ amount, note, metadata, uniquePaise, deviceId });
  if (result.error) return res.status(result.status || 400).json({ ok: false, error: result.error });
  return res.status(201).json({ ok: true, order: result.order });
});

app.post('/api/checkout/orders', (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`checkout:${ip}`, 20, 60_000)) {
    return res.status(429).json({ ok: false, error: 'Too many checkout requests. Please wait a few seconds.' });
  }
  const { amount, note = '', metadata = {}, uniquePaise = true, deviceId = null, forceNew = false } = req.body || {};
  const result = createGatewayOrderSession({
    amount,
    note,
    metadata: { ...metadata, channel: 'buyer_checkout', clientIp: ip },
    uniquePaise,
    deviceId,
    forceNew: Boolean(forceNew),
  });
  if (result.error) return res.status(result.status || 400).json({ ok: false, error: result.error });
  return res.status(result.reused ? 200 : 201).json({
    ok: true,
    reused: Boolean(result.reused),
    expiryMinutes: ORDER_EXPIRY_MINUTES,
    order: result.order,
  });
});

app.get('/api/orders/:orderId', (req, res) => {
  const db = readDb();
  let changed = expireOldOrders(db, ORDER_EXPIRY_MINUTES);

  // Check if any already-scanned unmatched bank credit in cache belongs to this order (even if recently expired/cut!)
  const recheckFast = recheckOrderAgainstTransactions(db, {
    orderId: req.params.orderId,
    allowCreateFallback: false,
  });
  if (recheckFast.ok && recheckFast.paid && !recheckFast.alreadyPaid) {
    changed = true;
  }
  const fastOrd = db.orders.find((o) => o.orderId === req.params.orderId);
  if (fastOrd && fastOrd.status === 'PAID' && !fastOrd.creditedToWallet) {
    if (creditPaidTelegramOrder(db, fastOrd).credited) changed = true;
  }
  if (changed) {
    writeDb(db);
  }

  const order = db.orders.find((o) => o.orderId === req.params.orderId);
  if (!order) {
    return res.status(404).json({ ok: false, error: 'Order not found' });
  }
  const matchedTx = order.transactionId
    ? (db.transactions || []).find((t) => t.txId === order.transactionId)
    : null;

  return res.json({
    ok: true,
    orderId: order.orderId,
    sessionId: order.sessionId || order.orderId,
    status: order.status,
    paid: order.status === 'PAID',
    reversed: order.status === 'REVERSED',
    latePayment: Boolean(order.latePayment),
    baseAmount: order.baseAmount ?? order.amount,
    amount: order.amount,
    expiresAt: order.expiresAt || null,
    paidAt: order.paidAt,
    reversedAt: order.reversedAt || null,
    reversalReason: order.reversalReason || null,
    failureReason: order.failureReason || null,
    transactionId: order.transactionId,
    utr: order.claimedUtr || matchedTx?.utr || null,
    sender: matchedTx?.sender || null,
    paymentSignature: signPaymentReceipt(order, matchedTx),
  });
});

// Structured FamPay Payment Receipt Endpoint (also recovers cryptographically signed receipts after restarts)
app.get('/api/orders/:orderId/receipt', (req, res) => {
  const db = readDb();
  expireOldOrders(db, ORDER_EXPIRY_MINUTES);
  const order = db.orders.find((o) => o.orderId === req.params.orderId);

  if (order) {
    const matchedTx = order.transactionId
      ? (db.transactions || []).find((t) => t.txId === order.transactionId)
      : null;
    const sig = signPaymentReceipt(order, matchedTx);
    return res.json({
      ok: true,
      receipt: buildPaymentReceipt({
        order,
        transaction: matchedTx,
        upiId: UPI_ID,
        merchantName: MERCHANT_NAME,
        paymentSignature: sig,
      }),
    });
  }

  // Cryptographic HMAC recovery if ephemeral Render storage rotated after receipt issuance
  const qSig = String(req.query.sig || '').trim();
  const qAmt = Number(req.query.amount || 0);
  const qTxId = String(req.query.txId || '').trim();
  const qUtr = String(req.query.utr || '').trim();
  if (
    qSig &&
    qAmt > 0 &&
    verifyPaymentReceiptSignature({
      orderId: req.params.orderId,
      amount: qAmt,
      transactionId: qTxId,
      utr: qUtr,
      signature: qSig,
    })
  ) {
    const syntheticOrder = {
      orderId: req.params.orderId,
      sessionId: req.params.orderId,
      baseAmount: qAmt,
      amount: qAmt,
      status: String(req.query.status || '').toUpperCase() === 'REVERSED' ? 'REVERSED' : 'PAID',
      transactionId: qTxId || null,
      claimedUtr: qUtr || null,
      paidAt: req.query.paidAt ? String(req.query.paidAt) : null,
      note: 'Cryptographically Verified Signed Receipt',
      metadata: { purpose: String(req.query.purpose || 'payment') },
    };
    return res.json({
      ok: true,
      receipt: buildPaymentReceipt({
        order: syntheticOrder,
        upiId: UPI_ID,
        merchantName: MERCHANT_NAME,
        paymentSignature: qSig,
        recoveredFromSignedRecord: true,
      }),
    });
  }

  return res.status(404).json({ ok: false, error: 'Payment receipt not found on gateway.' });
});

app.post('/api/orders/:orderId/reverse', requireApiKey, (req, res) => {
  const reason = String(req.body?.reason || 'Reversed / Refunded by Admin').trim();
  const utr = String(req.body?.utr || '').trim();
  const db = readDb();
  const rev = reverseOrderById(db, req.params.orderId, reason, utr);
  if (!rev.ok) {
    return res.status(rev.code || 400).json({ ok: false, error: rev.error });
  }
  const revTx = {
    txId: `REV_${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    eventType: 'REVERSAL',
    amount: rev.order.amount,
    utr: utr || rev.order.claimedUtr || null,
    source: 'admin_reversal',
    raw: `Reversal ₹${rev.order.amount} for ${rev.order.orderId}: ${reason}`,
    receivedAt: new Date().toISOString(),
    matchedOrderId: rev.order.orderId,
  };
  db.transactions.unshift(revTx);
  writeDb(db);
  return res.json({
    ok: true,
    status: rev.order.status,
    order: rev.order,
    receipt: buildPaymentReceipt({
      order: rev.order,
      transaction: revTx,
      upiId: UPI_ID,
      merchantName: MERCHANT_NAME,
      paymentSignature: signPaymentReceipt(rev.order),
    }),
  });
});

// Live Secure Re-Check Endpoint (Used by Background Grace Poller & Admin Re-Check Button!)
app.post('/api/orders/:orderId/recheck', async (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`recheck:${ip}`, 18, 60_000)) {
    return res.status(429).json({ ok: false, error: 'Rate limit exceeded for re-check. Wait a few seconds.' });
  }

  const providedKey = req.headers['x-api-key'] || req.query.apiKey;
  const isAdminAuth = !API_KEY || providedKey === API_KEY;
  const { expectedAmount, createdAtMs, utrHint, metadata } = req.body || {};

  // Trigger a live IMAP INBOX + Spam scan before re-matching
  let scanInfo = { matchedCount: 0, scannedCount: 0 };
  const gmailUser = (process.env.GMAIL_USER || '').trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim();
  if (gmailUser && gmailPass) {
    try {
      scanInfo = await pollGmailOnce({
        user: gmailUser,
        pass: gmailPass,
        expiryMinutes: ORDER_EXPIRY_MINUTES,
        forceRescan: Boolean(isAdminAuth),
      });
    } catch {
      // continue with local cached transactions if IMAP temporarily hiccups
    }
  }

  const db = readDb();
  expireOldOrders(db, ORDER_EXPIRY_MINUTES);

  const recheckRes = recheckOrderAgainstTransactions(db, {
    orderId: req.params.orderId,
    expectedAmount: Number(expectedAmount || 0),
    createdAtMs: Number(createdAtMs || 0),
    utrHint: utrHint ? String(utrHint) : '',
    metadata: metadata || {},
    allowCreateFallback: Boolean(isAdminAuth),
  });

  if (!recheckRes.ok) {
    return res.status(recheckRes.fraud ? 409 : recheckRes.notFoundOrder ? 404 : 400).json({
      ok: false,
      fraud: Boolean(recheckRes.fraud),
      error: recheckRes.error,
      ...scanInfo,
    });
  }

  const { order, transaction } = recheckRes;
  if (order.status === 'PAID') {
    creditPaidTelegramOrder(db, order);
  }
  writeDb(db);
  return res.json({
    ok: true,
    paid: order.status === 'PAID',
    status: order.status,
    latePayment: Boolean(order.latePayment),
    orderId: order.orderId,
    amount: order.amount,
    transactionId: order.transactionId,
    utr: order.claimedUtr || transaction?.utr || null,
    sender: transaction?.sender || null,
    paidAt: order.paidAt,
    paymentSignature: signPaymentReceipt(order, transaction),
    ...scanInfo,
    emailPoller: getEmailPollerStatus(),
  });
});

app.post('/api/orders/:orderId/verify-manual', requireApiKey, (req, res) => {
  const utr = String(req.body?.utr || '').trim();
  const sender = String(req.body?.sender || 'ManualVerify').trim();
  if (utr.length < 6) {
    return res.status(400).json({ ok: false, error: 'Valid UTR (min 6 chars) required.' });
  }

  const db = readDb();
  const order = db.orders.find((o) => o.orderId === req.params.orderId);
  if (!order) {
    return res.status(404).json({ ok: false, error: 'Order not found' });
  }
  if (order.status === 'PAID') {
    return res.json({ ok: true, order, message: 'Order already PAID.' });
  }

  const txId = `TX_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const nowIso = new Date().toISOString();
  const tx = {
    txId,
    amount: order.amount,
    sender,
    utr,
    source: 'manual_admin_verify',
    raw: `Manual verify ₹${order.amount} for ${order.orderId} UTR ${utr}`,
    receivedAt: nowIso,
    matchedOrderId: order.orderId,
  };

  order.latePayment = order.status === 'EXPIRED';
  order.status = 'PAID';
  order.paidAt = nowIso;
  order.transactionId = txId;

  db.transactions.unshift(tx);
  creditPaidTelegramOrder(db, order);
  writeDb(db);

  return res.json({ ok: true, order, transaction: tx });
});

// Public Buyer/Upgrade UTR fallback verification endpoint:
// Scans Gmail INBOX+Spam immediately if needed, checks global usedUtrs anti-fraud lock,
// and ONLY marks order PAID if a real unused incoming credit of the same ₹ amount matches!
app.post('/api/orders/:orderId/claim-utr', async (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`utr:${ip}`, 12, 60_000)) {
    return res.status(429).json({
      ok: false,
      error: 'Too many UTR attempts. Please wait 30 seconds before retrying.',
    });
  }
  const rawUtr = String(req.body?.utr || '').trim();
  const utr = normalizeUtr(rawUtr);
  if (utr.length < 6 || !/^[A-Z0-9]+$/.test(utr)) {
    return res.status(400).json({ ok: false, error: 'Valid UTR No. daalein (min 6 chars).' });
  }

  let db = readDb();
  const prevUsed = isUtrAlreadyUsed(db, utr);
  if (prevUsed && prevUsed.orderId !== req.params.orderId) {
    return res.status(409).json({
      ok: false,
      fraud: true,
      error: `🚫 FRAUD BLOCKED: Ye UTR (${utr}) pehle hi Order ${prevUsed.orderId} me use ho chuka hai!`,
    });
  }

  let result = claimUtrForOrder(db, req.params.orderId, utr);
  // If not yet in local tx cache, trigger live Gmail IMAP scan and retry immediately!
  if (result.notFound) {
    const user = (process.env.GMAIL_USER || '').trim();
    const pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim();
    if (user && pass) {
      try {
        await pollGmailOnce({ user, pass, expiryMinutes: ORDER_EXPIRY_MINUTES, forceRescan: true });
      } catch {
        // ignore transient IMAP hiccup
      }
      db = readDb();
      result = claimUtrForOrder(db, req.params.orderId, utr);
    }
  }

  if (!result.ok) {
    return res.status(result.code || 400).json({
      ok: false,
      fraud: Boolean(result.fraud),
      error: result.error,
    });
  }

  if (result.order?.status === 'PAID') {
    creditPaidTelegramOrder(db, result.order);
  }
  writeDb(db);
  return res.json({
    ok: true,
    paid: true,
    status: 'PAID',
    orderId: result.order.orderId,
    amount: result.order.amount,
    transactionId: result.order.transactionId,
    utr: result.order.claimedUtr || result.transaction?.utr || utr,
    paymentSignature: signPaymentReceipt(result.order, result.transaction),
  });
});

app.get('/api/used-utrs', requireApiKey, (_req, res) => {
  const db = readDb();
  return res.json({ ok: true, usedUtrs: (db.usedUtrs || []).slice(-100) });
});

app.post('/api/orders/:orderId/cancel', (req, res) => {
  const db = readDb();
  const order = db.orders.find((o) => o.orderId === req.params.orderId);
  if (!order) {
    return res.status(404).json({ ok: false, error: 'Order not found' });
  }
  if (order.status === 'PAID') {
    return res.status(400).json({ ok: false, error: 'Order is already paid' });
  }

  order.status = 'CANCELLED';
  order.cancelledAt = new Date().toISOString();
  writeDb(db);

  return res.json({
    ok: true,
    orderId: order.orderId,
    sessionId: order.sessionId || order.orderId,
    status: 'CANCELLED',
  });
});

app.get('/api/orders', requireApiKey, (_req, res) => {
  const db = readDb();
  if (expireOldOrders(db, ORDER_EXPIRY_MINUTES)) {
    writeDb(db);
  }
  res.json({ ok: true, orders: db.orders.slice(0, 50) });
});

app.post('/api/webhook/notification', requireApiKey, async (req, res) => {
  const { title = '', text = '', packageName = '' } = req.body || {};

  let parsed = parseFamEvent({ title, text });
  if (!parsed) {
    parsed = await parseWithAI({ title, text });
  }
  if (!parsed) {
    return res.status(200).json({
      ok: true,
      matched: false,
      reason: 'Notification ignored (not an incoming credit, reversal, or order failure)',
    });
  }

  const db = readDb();
  expireOldOrders(db, ORDER_EXPIRY_MINUTES);

  if (parsed.eventType === 'REVERSAL') {
    const revOrder = applyReversalForTransaction(db, parsed);
    const revTx = {
      txId: `REV_${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      eventType: 'REVERSAL',
      amount: parsed.amount,
      sender: parsed.sender,
      utr: parsed.utr,
      altUtrs: parsed.altUtrs || [],
      packageName,
      source: 'webhook:android',
      raw: parsed.raw,
      receivedAt: new Date().toISOString(),
      matchedOrderId: revOrder ? revOrder.orderId : null,
    };
    db.transactions.unshift(revTx);
    writeDb(db);
    return res.json({
      ok: true,
      eventType: 'REVERSAL',
      matched: Boolean(revOrder),
      orderId: revOrder ? revOrder.orderId : null,
      status: revOrder ? revOrder.status : 'REVERSAL_LOGGED',
      transaction: revTx,
    });
  }

  if (parsed.eventType === 'FAILED') {
    const failedOrder = applyFailedForTransaction(db, parsed);
    writeDb(db);
    return res.json({
      ok: true,
      eventType: 'FAILED',
      matched: Boolean(failedOrder),
      orderId: failedOrder ? failedOrder.orderId : null,
      status: failedOrder ? failedOrder.status : 'FAILED_LOGGED',
    });
  }

  const txId = `TX_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const transaction = {
    txId,
    eventType: 'CREDIT',
    amount: parsed.amount,
    sender: parsed.sender,
    utr: parsed.utr,
    altUtrs: Array.isArray(parsed.altUtrs) ? parsed.altUtrs : parsed.utr ? [parsed.utr] : [],
    packageName,
    source: 'webhook:android',
    raw: parsed.raw,
    receivedAt: new Date().toISOString(),
    matchedOrderId: null,
  };

  const matchedOrder = matchOrderForTransaction(db, transaction);
  if (matchedOrder) {
    creditPaidTelegramOrder(db, matchedOrder);
  }

  db.transactions.unshift(transaction);
  writeDb(db);

  return res.json({
    ok: true,
    eventType: 'CREDIT',
    matched: Boolean(matchedOrder),
    latePayment: Boolean(matchedOrder?.latePayment),
    orderId: matchedOrder ? matchedOrder.orderId : null,
    transaction,
    paymentSignature: matchedOrder ? signPaymentReceipt(matchedOrder, transaction) : null,
  });
});

app.get('/api/transactions', requireApiKey, (_req, res) => {
  const db = readDb();
  res.json({ ok: true, transactions: db.transactions.slice(0, 50) });
});

/* ── Spin & Win, 30-Day Streak, & Anti-Abuse Fairness Endpoints ── */
function extractSpinSignals(req, body = {}) {
  const clientIp = getClientIp(req);
  const ipHash = clientIp && clientIp !== 'unknown' ? hashPrivacySignal('ip', clientIp, SPIN_SALT) : null;
  const rawDev = String(body.deviceId || '').trim();
  const deviceHash = rawDev ? hashPrivacySignal('dev', rawDev, SPIN_SALT) : null;
  const consentAccepted = Boolean(body.biometricConsentAccepted);
  const rawFace = Array.isArray(body.faceSignature) && body.faceSignature.length > 0
    ? body.faceSignature.slice(0, 32).map((n) => Math.round(Number(n || 0) * 100)).join(',')
    : String(body.faceHash || '').trim();
  const faceHash = consentAccepted && rawFace ? hashPrivacySignal('face', rawFace, SPIN_SALT) : null;
  return { ipHash, deviceHash, faceHash, consentAccepted };
}

app.post('/api/spin/status', (req, res) => {
  const uid = String(req.body?.uid || '').trim();
  if (!uid) return res.status(400).json({ ok: false, error: 'uid is required' });
  const validReferrals = Number(req.body?.validReferrals || 0);
  const signals = extractSpinSignals(req, req.body);
  const db = readDb();
  const { summary } = getOrCreateSpinProfile(db, { uid, validReferrals, ...signals });
  writeDb(db);
  return res.json({ ok: true, summary });
});

app.post('/api/spin/play', (req, res) => {
  const uid = String(req.body?.uid || '').trim();
  if (!uid) return res.status(400).json({ ok: false, error: 'uid is required' });
  const ip = getClientIp(req);
  if (!checkRateLimit(`spin:${ip}:${uid}`, 30, 60_000)) {
    return res.status(429).json({ ok: false, error: 'Slow down a moment before spinning again.' });
  }
  const validReferrals = Number(req.body?.validReferrals || 0);
  const signals = extractSpinSignals(req, req.body);
  const db = readDb();
  const result = playSpinTurn(db, { uid, validReferrals, ...signals });
  writeDb(db);
  if (!result.ok) {
    return res.status(result.code || 400).json(result);
  }
  return res.json(result);
});

app.post('/api/spin/collect', (req, res) => {
  const uid = String(req.body?.uid || '').trim();
  if (!uid) return res.status(400).json({ ok: false, error: 'uid is required' });
  const validReferrals = Number(req.body?.validReferrals || 0);
  const signals = extractSpinSignals(req, req.body);
  const db = readDb();
  const result = collectSpinRewards(db, { uid, validReferrals, ...signals });
  writeDb(db);
  if (!result.ok) {
    return res.status(result.code || 400).json(result);
  }
  return res.json(result);
});

app.post('/api/spin/appeal', (req, res) => {
  const uid = String(req.body?.uid || '').trim();
  if (!uid) return res.status(400).json({ ok: false, error: 'uid is required' });
  const { ipHash, deviceHash } = extractSpinSignals(req, req.body);
  const db = readDb();
  const result = submitSpinAppeal(db, {
    uid,
    reason: req.body?.reason,
    contactHint: req.body?.contactHint,
    ipHash,
    deviceHash,
  });
  if (!result.ok) {
    return res.status(result.code || 400).json(result);
  }
  writeDb(db);
  return res.status(201).json(result);
});

app.get('/api/admin/spin/appeals', requireApiKey, (_req, res) => {
  const db = readDb();
  return res.json({
    ok: true,
    appeals: (db.spinAppeals || []).slice(0, 100),
    flaggedProfiles: (db.spinProfiles || []).filter((p) => p.reviewState && p.reviewState !== 'CLEAN'),
  });
});

app.post('/api/admin/spin/appeals/:appealId/resolve', requireApiKey, (req, res) => {
  const decision = String(req.body?.decision || '').toUpperCase() === 'APPROVE' ? 'APPROVE' : 'REJECT';
  const adminNote = String(req.body?.adminNote || '').trim();
  const db = readDb();
  const resAppeal = resolveSpinAppeal(db, {
    appealId: req.params.appealId,
    decision,
    adminNote,
  });
  if (!resAppeal.ok) {
    return res.status(resAppeal.code || 400).json(resAppeal);
  }
  writeDb(db);
  return res.json(resAppeal);
});

app.post('/api/streak/checkin', (req, res) => {
  const uid = String(req.body?.uid || '').trim();
  if (!uid) return res.status(400).json({ ok: false, error: 'uid is required' });
  const db = readDb();
  const result = recordStreakCheckIn(db, { uid, dateKey: req.body?.dateKey });
  writeDb(db);
  return res.json(result);
});

/* ── Telegram Channel + Group Join Verification Bot (Admin Testing) ── */
app.get('/api/telegram/status', requireApiKey, async (req, res) => {
  const refreshChats = req.query?.refresh !== '0';
  const snapshot = await getTelegramStatusSnapshot({ refreshChats });
  return res.json(snapshot);
});

app.post('/api/telegram/config', requireApiKey, async (req, res) => {
  const db = readDb();
  if (!db.telegramConfig || typeof db.telegramConfig !== 'object') db.telegramConfig = {};

  const incomingToken = String(req.body?.botToken || '').trim();
  if (incomingToken && !incomingToken.includes('...')) {
    db.telegramConfig.botToken = incomingToken;
    process.env.TELEGRAM_BOT_TOKEN = incomingToken;
    tryPersistEnv({ TELEGRAM_BOT_TOKEN: incomingToken });
  }
  if (req.body?.channelUrl !== undefined) {
    const ch = String(req.body.channelUrl || '').trim();
    if (ch) db.telegramConfig.channelUrl = ch;
  }
  if (req.body?.groupUrl !== undefined) {
    const gp = String(req.body.groupUrl || '').trim();
    if (gp) db.telegramConfig.groupUrl = gp;
  }
  if (req.body?.mode !== undefined) {
    const mode = String(req.body.mode || 'auto').trim().toLowerCase();
    if (mode === 'auto' || mode === 'webhook' || mode === 'polling') {
      db.telegramConfig.mode = mode;
    }
  }
  if (req.body?.publicUrl !== undefined) {
    db.telegramConfig.publicUrl = String(req.body.publicUrl || '').trim().replace(/\/+$/, '');
  } else if (!db.telegramConfig.publicUrl) {
    const inferredHost = req.get('host');
    const inferredProto = req.get('x-forwarded-proto') || req.protocol;
    if (inferredHost && inferredProto === 'https' && !inferredHost.includes('localhost')) {
      db.telegramConfig.publicUrl = `https://${inferredHost}`;
    }
  }

  writeDb(db);
  const syncRes = await syncTelegramBotTransport();
  const snapshot = await getTelegramStatusSnapshot({ refreshChats: false });
  return res.status(syncRes.ok ? 200 : 400).json({
    ...snapshot,
    syncOk: syncRes.ok,
    error: syncRes.error || null,
    diagnostics: syncRes.diagnostics || snapshot.diagnostics,
  });
});

app.post('/api/telegram/verify-join', requireApiKey, async (req, res) => {
  const telegramUserId = String(req.body?.telegramUserId || '').trim();
  const db = readDb();
  const token = String(
    req.body?.botToken || process.env.TELEGRAM_BOT_TOKEN || db.telegramConfig?.botToken || ''
  ).trim();
  const result = await verifyUserJoinedBoth({
    db,
    token,
    telegramUserId,
    channelInput: req.body?.channelUrl,
    groupInput: req.body?.groupUrl,
  });
  writeDb(db);
  if (!result.ok) {
    return res.status(result.code || 400).json(result);
  }
  return res.json(result);
});

app.post('/api/telegram/poll-now', requireApiKey, async (_req, res) => {
  const pollRes = await pollTelegramOnce();
  const snapshot = await getTelegramStatusSnapshot({ refreshChats: false });
  return res.status(pollRes.ok ? 200 : 400).json({ ...pollRes, status: snapshot });
});

/* ── Authenticated Website User Telegram 1-Time Bind & Bot Task Sync Endpoints ── */
app.post('/api/telegram/bind/status', async (req, res) => {
  const authRes = await verifyFirebaseIdToken(req.body?.idToken);
  if (!authRes.ok) {
    return res.status(authRes.code || 401).json({ ok: false, error: authRes.error });
  }
  const db = readDb();
  const binding = getBindingByUid(db, authRes.uid);
  const activeCode = binding ? null : getActiveBindCodeForUid(db, authRes.uid);
  const streak = (db.streakProfiles || []).find((s) => s.uid === authRes.uid) || null;
  const botSubmissions = (db.telegramEmailSubmissions || [])
    .filter((s) => String(s.uid) === authRes.uid)
    .slice(0, 30)
    .map((s) => sanitizeBotSubmissionForClient(s, { includeDecryptedPassword: !s.syncedToFirestore }));
  const botWallet = getTelegramBotWalletSummary(db, {
    uid: authRes.uid,
    telegramUserId: binding?.telegramUserId || '',
  });
  writeDb(db);
  const snap = await getTelegramStatusSnapshot({ refreshChats: false });

  return res.json({
    ok: true,
    uid: authRes.uid,
    bound: Boolean(binding),
    binding,
    activeCode,
    botUsername: snap.bot?.username || 'onlineearning_cv_bot',
    channelUrl: snap.channelUrl,
    groupUrl: snap.groupUrl,
    streak,
    botSubmissions,
    botWallet,
  });
});

app.post('/api/telegram/bind/request', async (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`tgbind:${ip}`, 10, 60_000)) {
    return res.status(429).json({ ok: false, error: 'Too many bind code requests. Please wait a minute.' });
  }
  const authRes = await verifyFirebaseIdToken(req.body?.idToken);
  if (!authRes.ok) {
    return res.status(authRes.code || 401).json({ ok: false, error: authRes.error });
  }

  const db = readDb();
  const created = createBindCodeForUser(db, {
    uid: authRes.uid,
    email: authRes.email || req.body?.email || '',
    name: req.body?.name || authRes.displayName || '',
    appId: req.body?.appId || '',
  });
  writeDb(db);
  if (!created.ok) {
    return res.status(created.code || 409).json(created);
  }
  const snap = await getTelegramStatusSnapshot({ refreshChats: false });
  return res.status(201).json({
    ...created,
    botUsername: snap.bot?.username || 'onlineearning_cv_bot',
  });
});

app.post('/api/telegram/bind/ack-sync', async (req, res) => {
  const authRes = await verifyFirebaseIdToken(req.body?.idToken);
  if (!authRes.ok) {
    return res.status(authRes.code || 401).json({ ok: false, error: authRes.error });
  }
  const ids = Array.isArray(req.body?.submissionIds) ? req.body.submissionIds.map(String) : [];
  if (ids.length === 0) return res.json({ ok: true, updated: 0 });
  const db = readDb();
  let updated = 0;
  for (const sub of db.telegramEmailSubmissions || []) {
    if (String(sub.uid) === authRes.uid && ids.includes(sub.id) && !sub.syncedToFirestore) {
      sub.syncedToFirestore = true;
      sub.syncedAt = new Date().toISOString();
      updated += 1;
    }
  }
  // Automatically purge sensitive encrypted passwords from Gateway storage after sync completes
  const purged = purgeCompletedEmailDetails(db, ids);
  if (updated > 0 || purged.purgedCount > 0) writeDb(db);
  return res.json({ ok: true, updated, purgedCount: purged.purgedCount });
});

app.post('/api/telegram/admin/purge-email-details', requireApiKey, (req, res) => {
  const ids = Array.isArray(req.body?.submissionIds) ? req.body.submissionIds.map(String) : [];
  const db = readDb();
  const purged = purgeCompletedEmailDetails(db, ids);
  if (purged.purgedCount > 0) writeDb(db);
  return res.json(purged);
});

app.get('/api/telegram/admin/wallet-credits', requireApiKey, (_req, res) => {
  const db = readDb();
  let updated = false;
  for (const ord of db.orders || []) {
    if (ord.status === 'PAID' && !ord.creditedToWallet) {
      if (creditPaidTelegramOrder(db, ord).credited) updated = true;
    }
  }
  if (updated) writeDb(db);
  const credits = (db.telegramWalletCredits || []).slice(0, 150);
  return res.json({
    ok: true,
    credits,
    unsyncedCount: credits.filter((c) => !c.walletSyncedToFirestore && c.uid).length,
  });
});

app.post('/api/telegram/admin/ack-wallet-sync', requireApiKey, (req, res) => {
  const orderIds = Array.isArray(req.body?.orderIds) ? req.body.orderIds.map((x) => String(x).toUpperCase()) : [];
  if (orderIds.length === 0) return res.json({ ok: true, syncedCount: 0 });
  const db = readDb();
  let syncedCount = 0;
  for (const c of db.telegramWalletCredits || []) {
    if (orderIds.includes(String(c.orderId || '').toUpperCase()) && !c.walletSyncedToFirestore) {
      c.walletSyncedToFirestore = true;
      c.syncedAt = new Date().toISOString();
      syncedCount += 1;
    }
  }
  if (syncedCount > 0) writeDb(db);
  return res.json({ ok: true, syncedCount });
});

/* ── External Email-Existence Verification API Config & Admin Test Endpoints ── */
app.get('/api/email-verify/config', requireApiKey, (_req, res) => {
  const db = readDb();
  const cfg = resolveEmailVerifyConfig(db);
  return res.json({
    ok: true,
    configured: cfg.configured,
    strictRequired: cfg.strictRequired,
    apiUrl: cfg.apiUrl || null,
    method: cfg.method,
    emailParam: cfg.emailParam,
    keyHeader: cfg.keyHeader,
    keyQueryParam: cfg.keyQueryParam || null,
    rapidApiHost: cfg.rapidApiHost || null,
    existsField: cfg.existsField || null,
    apiKeyHint: maskSecretValue(cfg.apiKey),
  });
});

app.post('/api/email-verify/config', requireApiKey, (req, res) => {
  const db = readDb();
  if (!db.emailVerifyConfig || typeof db.emailVerifyConfig !== 'object') {
    db.emailVerifyConfig = {};
  }
  const fields = [
    'apiUrl',
    'apiKey',
    'method',
    'emailParam',
    'keyHeader',
    'keyQueryParam',
    'rapidApiHost',
    'existsField',
  ];
  for (const f of fields) {
    if (req.body?.[f] !== undefined) {
      const val = String(req.body[f] || '').trim();
      if (f === 'apiKey' && val.includes('...')) continue;
      db.emailVerifyConfig[f] = val;
    }
  }
  if (req.body?.strictRequired !== undefined) {
    db.emailVerifyConfig.strictRequired = Boolean(req.body.strictRequired);
  }
  writeDb(db);
  const cfg = resolveEmailVerifyConfig(db);
  return res.json({
    ok: true,
    configured: cfg.configured,
    strictRequired: cfg.strictRequired,
    apiUrl: cfg.apiUrl || null,
    method: cfg.method,
    emailParam: cfg.emailParam,
    keyHeader: cfg.keyHeader,
    existsField: cfg.existsField || null,
    apiKeyHint: maskSecretValue(cfg.apiKey),
  });
});

app.post('/api/email-verify/test', requireApiKey, async (req, res) => {
  const testEmail = String(req.body?.email || '').trim().toLowerCase();
  if (!testEmail || !testEmail.includes('@')) {
    return res.status(400).json({ ok: false, error: 'Valid email address required for API test.' });
  }
  const db = readDb();
  const result = await verifyEmailExistsViaApi(testEmail, { db });
  return res.status(result.ok ? 200 : result.status || 400).json(result);
});

/**
 * Authenticated Website & Android APK Pre-Submission Gmail Verification Endpoint.
 * Enforces dotless format, canonical duplicate check, strict 4-attempt limit + 15-min pause,
 * and external emailvalidation.io lookup without ever exposing the API key to clients.
 */
app.post('/api/email-verify/check', async (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`evcheck:${ip}`, 15, 60_000)) {
    return res.status(429).json({ ok: false, error: 'Too many verification checks. Wait a minute.' });
  }
  const authRes = await verifyFirebaseIdToken(req.body?.idToken);
  if (!authRes.ok) {
    return res.status(authRes.code || 401).json({ ok: false, error: authRes.error });
  }
  const db = readDb();
  const result = await verifyCreatedEmailWithGuard(db, {
    uid: authRes.uid,
    email: req.body?.email,
  });
  writeDb(db);
  return res.status(result.ok ? 200 : result.code || 400).json(result);
});

app.post('/api/telegram/admin/mark-synced', requireApiKey, (req, res) => {
  const ids = Array.isArray(req.body?.submissionIds) ? req.body.submissionIds.map(String) : [];
  const db = readDb();
  let updated = 0;
  for (const sub of db.telegramEmailSubmissions || []) {
    if (ids.includes(sub.id) && !sub.syncedToFirestore) {
      sub.syncedToFirestore = true;
      sub.syncedAt = new Date().toISOString();
      updated += 1;
    }
  }
  if (updated > 0) writeDb(db);
  return res.json({ ok: true, updated });
});

app.post('/api/telegram/bind/ack-bonus', async (req, res) => {
  const authRes = await verifyFirebaseIdToken(req.body?.idToken);
  if (!authRes.ok) {
    return res.status(authRes.code || 401).json({ ok: false, error: authRes.error });
  }
  const db = readDb();
  const binding = markTelegramBindBonusCredited(db, authRes.uid);
  if (binding) writeDb(db);
  return res.json({ ok: true, binding });
});

app.post('/api/telegram/bind/restore', async (req, res) => {
  const authRes = await verifyFirebaseIdToken(req.body?.idToken);
  if (!authRes.ok) {
    return res.status(authRes.code || 401).json({ ok: false, error: authRes.error });
  }
  const db = readDb();
  const resRestore = restoreTelegramBindingForUser(db, {
    uid: authRes.uid,
    email: authRes.email || req.body?.email || '',
    name: req.body?.name || authRes.displayName || '',
    appId: req.body?.appId || '',
    telegramUserId: req.body?.telegramUserId || '',
    telegramUsername: req.body?.telegramUsername || '',
    boundAt: req.body?.boundAt || '',
    bonusCredited: Boolean(req.body?.bonusCredited),
    lockSignature: req.body?.lockSignature || '',
  });
  if (resRestore.restored) writeDb(db);
  return res.status(resRestore.ok ? 200 : resRestore.code || 400).json(resRestore);
});

app.post('/api/telegram/admin/unbind', requireApiKey, (req, res) => {
  const db = readDb();
  const resUnbind = unbindTelegramAccount(db, {
    uid: req.body?.uid,
    telegramUserId: req.body?.telegramUserId,
    unbindAll: Boolean(req.body?.unbindAll),
  });
  writeDb(db);
  return res.json(resUnbind);
});

app.post('/api/telegram/admin/mark-bonus-credited', requireApiKey, (req, res) => {
  const db = readDb();
  const binding = markTelegramBindBonusCredited(db, req.body?.uid);
  if (!binding) return res.status(404).json({ ok: false, error: 'Binding not found' });
  writeDb(db);
  return res.json({ ok: true, binding });
});

app.post('/api/telegram/admin/restore-bindings', requireApiKey, (req, res) => {
  const list = Array.isArray(req.body?.bindings) ? req.body.bindings : [];
  const db = readDb();
  const resBulk = restoreAllBindingsFromFirestore(db, list);
  if (resBulk.restoredCount > 0) writeDb(db);
  return res.json({
    ok: true,
    restoredCount: resBulk.restoredCount,
    totalBindings: (db.telegramBindings || []).length,
  });
});

app.post('/api/telegram/admin/withdrawals/:id/resolve', requireApiKey, (req, res) => {
  const db = readDb();
  const status = String(req.body?.status || '').trim();
  const adminNote = String(req.body?.adminNote || '').trim();
  const resWd = resolveTelegramMiniAppWithdrawal(db, {
    id: req.params.id,
    status,
    adminNote,
  });
  if (!resWd.ok) return res.status(resWd.code || 400).json(resWd);
  writeDb(db);
  return res.json(resWd);
});

/* ── Telegram Mini App (`/tg-app`) Verified Bootstrap & Standalone Withdraw Endpoints ── */
async function authenticateMiniAppCaller(req) {
  const db = readDb();
  const idToken = String(req.body?.idToken || '').trim();
  const initData = String(req.body?.initData || '').trim();
  const tgToken = req.body?.tgToken && typeof req.body.tgToken === 'object' ? req.body.tgToken : null;
  const botToken = String(process.env.TELEGRAM_BOT_TOKEN || db.telegramConfig?.botToken || '').trim();

  if (initData && botToken) {
    const tgAuth = verifyTelegramWebAppInitData(initData, botToken);
    if (tgAuth.ok) {
      const binding = getBindingByTelegramId(db, tgAuth.tgUser.id);
      return {
        ok: true,
        authSource: 'telegram_webapp',
        tgUser: tgAuth.tgUser,
        uid: binding?.uid || null,
        binding,
        db,
      };
    }
    if (!tgToken && !idToken) return tgAuth;
  }
  if (tgToken && botToken) {
    const tokAuth = verifyMiniAppAccessToken(tgToken, botToken);
    if (tokAuth.ok) {
      const binding = getBindingByTelegramId(db, tokAuth.tgUser.id);
      return {
        ok: true,
        authSource: 'telegram_signed_url',
        tgUser: tokAuth.tgUser,
        uid: binding?.uid || null,
        binding,
        db,
      };
    }
    if (!idToken) return tokAuth;
  }
  if (idToken) {
    const fb = await verifyFirebaseIdToken(idToken);
    if (fb.ok) {
      return { ok: true, authSource: 'firebase', uid: fb.uid, email: fb.email, binding: getBindingByUid(db, fb.uid), db };
    }
  }
  return { ok: false, code: 401, error: 'Open directly from @onlineearning_cv_bot → Balance → Withdraw.' };
}

app.post('/api/tg-app/bootstrap', async (req, res) => {
  const caller = await authenticateMiniAppCaller(req);
  if (!caller.ok) {
    return res.status(caller.code || 401).json({ ok: false, error: caller.error });
  }
  const { db, uid, binding, tgUser } = caller;
  const tgId = String(tgUser?.id || binding?.telegramUserId || '');
  const streak = uid ? (db.streakProfiles || []).find((s) => s.uid === uid) || null : null;
  const botSubmissions = uid || tgId
    ? (db.telegramEmailSubmissions || [])
        .filter((s) => (uid ? String(s.uid) === String(uid) : String(s.telegramUserId) === tgId))
        .slice(0, 30)
        .map((s) => sanitizeBotSubmissionForClient(s, { includeDecryptedPassword: !s.syncedToFirestore }))
    : [];
  const activeEmailSession = uid || tgId
    ? (db.telegramEmailSessions || []).find(
        (s) =>
          (uid ? String(s.uid) === String(uid) : String(s.telegramUserId) === tgId) &&
          !s.submitted &&
          Number(s.expiresAtMs || 0) > Date.now()
      ) || null
    : null;
  const recentOrders = uid || tgId
    ? (db.orders || [])
        .filter((o) =>
          uid
            ? String(o.metadata?.userId || o.metadata?.buyerUid || '') === String(uid)
            : String(o.metadata?.telegramUserId || '') === tgId
        )
        .slice(0, 12)
    : [];
  const botWallet = getTelegramBotWalletSummary(db, {
    uid: uid || '',
    telegramUserId: tgId,
  });
  const bankAccount = getTelegramMiniAppBank(db, { telegramUserId: tgId, uid: uid || '' });
  const withdrawals = getTelegramMiniAppWithdrawals(db, { telegramUserId: tgId, uid: uid || '' });
  const snap = await getTelegramStatusSnapshot({ refreshChats: false });

  return res.json({
    ok: true,
    authSource: caller.authSource,
    uid,
    tgUser: tgUser || null,
    bound: Boolean(binding),
    binding,
    botUsername: snap.bot?.username || 'onlineearning_cv_bot',
    channelUrl: snap.channelUrl,
    groupUrl: snap.groupUrl,
    streak,
    botSubmissions,
    botWallet,
    bankAccount,
    withdrawals,
    activeEmailSession,
    recentOrders,
  });
});

app.post('/api/tg-app/bank', async (req, res) => {
  const caller = await authenticateMiniAppCaller(req);
  if (!caller.ok) return res.status(caller.code || 401).json({ ok: false, error: caller.error });
  const tgId = String(caller.tgUser?.id || caller.binding?.telegramUserId || '');
  const saved = saveTelegramMiniAppBank(caller.db, {
    telegramUserId: tgId,
    uid: caller.uid || '',
    bankName: req.body?.bankName,
    bankHolder: req.body?.bankHolder,
    bankAccount: req.body?.bankAccount,
    bankIfsc: req.body?.bankIfsc,
  });
  if (!saved.ok) return res.status(saved.code || 400).json(saved);
  writeDb(caller.db);
  return res.json(saved);
});

app.post('/api/tg-app/withdraw', async (req, res) => {
  const caller = await authenticateMiniAppCaller(req);
  if (!caller.ok) return res.status(caller.code || 401).json({ ok: false, error: caller.error });
  const tgId = String(caller.tgUser?.id || caller.binding?.telegramUserId || '');
  const wdRes = requestTelegramMiniAppWithdrawal(caller.db, {
    telegramUserId: tgId,
    uid: caller.uid || '',
    tgUsername: caller.tgUser?.username || caller.binding?.telegramUsername || '',
    tgFirstName: caller.tgUser?.first_name || caller.binding?.name || '',
    bankName: req.body?.bankName,
    bankHolder: req.body?.bankHolder,
    bankAccount: req.body?.bankAccount,
    bankIfsc: req.body?.bankIfsc,
    amount: req.body?.amount,
  });
  if (!wdRes.ok) return res.status(wdRes.code || 400).json(wdRes);
  writeDb(caller.db);
  return res.json(wdRes);
});

app.post('/api/tg-app/checkin', async (req, res) => {
  const caller = await authenticateMiniAppCaller(req);
  if (!caller.ok) return res.status(caller.code || 401).json({ ok: false, error: caller.error });
  if (!caller.binding?.uid) {
    return res.status(403).json({ ok: false, error: 'Account binding required first.' });
  }
  const chk = performTelegramDailyCheckIn(caller.db, {
    telegramUserId: caller.binding.telegramUserId,
    binding: caller.binding,
    dateKey: req.body?.dateKey,
  });
  writeDb(caller.db);
  return res.json(chk);
});

app.post('/api/tg-app/gmail/start', async (req, res) => {
  const caller = await authenticateMiniAppCaller(req);
  if (!caller.ok) return res.status(caller.code || 401).json({ ok: false, error: caller.error });
  if (!caller.binding?.uid) {
    return res.status(403).json({ ok: false, error: 'Bind Telegram Bot first to start Gmail task.' });
  }
  const ses = startTelegramEmailTaskSession(caller.db, {
    telegramUserId: caller.binding.telegramUserId,
    binding: caller.binding,
    forceNew: Boolean(req.body?.forceNew),
  });
  writeDb(caller.db);
  return res.status(ses.ok ? 200 : ses.code || 400).json(ses);
});

app.post('/api/tg-app/gmail/cancel', async (req, res) => {
  const caller = await authenticateMiniAppCaller(req);
  if (!caller.ok) return res.status(caller.code || 401).json({ ok: false, error: caller.error });
  if (!caller.binding?.uid) return res.json({ ok: true, cancelledCount: 0 });
  const r = cancelTelegramEmailTaskSession(caller.db, {
    telegramUserId: caller.binding.telegramUserId,
    uid: caller.binding.uid,
  });
  writeDb(caller.db);
  return res.json(r);
});

app.post('/api/tg-app/gmail/submit', async (req, res) => {
  const caller = await authenticateMiniAppCaller(req);
  if (!caller.ok) return res.status(caller.code || 401).json({ ok: false, error: caller.error });
  if (!caller.binding?.uid) {
    return res.status(403).json({ ok: false, error: 'Bind Telegram Bot first to submit Gmail task.' });
  }
  const subRes = await validateAndSubmitTelegramEmailTask(caller.db, {
    telegramUserId: caller.binding.telegramUserId,
    binding: caller.binding,
    customEmail: req.body?.customEmail,
  });
  writeDb(caller.db);
  return res.status(subRes.ok ? 200 : subRes.code || 400).json(subRes);
});

app.post('/api/telegram/webhook', async (req, res) => {
  const { resolveTelegramRuntimeConfig } = await import('./telegramBot.mjs');
  const runtimeCfg = resolveTelegramRuntimeConfig();
  if (!runtimeCfg.botToken) {
    console.warn('[telegram] Webhook received while TELEGRAM_BOT_TOKEN is unset — returning 503 so Telegram retries after config sync.');
    return res.status(503).json({ ok: false, error: 'Bot token not initialized on server yet' });
  }
  const expectedSecret = getExpectedWebhookSecret();
  if (expectedSecret) {
    const providedSecret = String(req.headers['x-telegram-bot-api-secret-token'] || '');
    const a = Buffer.from(expectedSecret);
    const b = Buffer.from(providedSecret);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).json({ ok: false, error: 'Forbidden webhook signature' });
    }
  }
  try {
    await handleTelegramUpdate(req.body);
  } catch (err) {
    console.error('Telegram webhook handler error:', err?.message || err);
  }
  return res.json({ ok: true });
});

// Serve built Vite React frontend (`dist/`) on Render
const distDir = path.resolve('dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/') || req.path === '/health') return next();
    const indexPath = path.join(distDir, 'index.html');
    if (fs.existsSync(indexPath)) {
      return res.sendFile(indexPath);
    }
    return res.status(404).send('Frontend build not found');
  });
}

export { app as gatewayApp };

if (process.env.OE_NO_LISTEN !== '1') {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Online Earning + FamApp Gateway running on http://0.0.0.0:${PORT}`);
    startEmailPoller({ expiryMinutes: ORDER_EXPIRY_MINUTES });
    void syncTelegramBotTransport().catch((err) => {
      console.warn('Telegram bot init warning:', err?.message || err);
    });
  });
}
