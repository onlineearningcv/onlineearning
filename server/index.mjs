import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { parseFamNotification } from './parser.mjs';
import { parseWithAI } from './aiParser.mjs';
import {
  claimUtrForOrder,
  expireOldOrders,
  isUtrAlreadyUsed,
  matchOrderForTransaction,
  normalizeUtr,
  readDb,
  writeDb,
} from './store.mjs';
import {
  getEmailPollerStatus,
  pollGmailOnce,
  startEmailPoller,
  testGmailImapLogin,
} from './emailPoller.mjs';

const app = express();
const PORT = Number(process.env.PORT) || 3100;
const API_KEY = process.env.API_KEY || 'oe-famapp-test-2026';
const UPI_ID = process.env.UPI_ID || '8544253547@fam';
const MERCHANT_NAME = process.env.MERCHANT_NAME || 'Sunny121521';
const ORDER_EXPIRY_MINUTES = Number(process.env.ORDER_EXPIRY_MINUTES) || 5;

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

function createGatewayOrderSession({ amount, note = '', metadata = {}, uniquePaise = true, deviceId = null }) {
  const parsedAmount = Number(amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return { error: 'Valid positive amount is required', status: 400 };
  }

  const db = readDb();
  expireOldOrders(db, ORDER_EXPIRY_MINUTES);

  if (deviceId) {
    for (const o of db.orders) {
      if (o.status === 'PENDING' && o.deviceId === deviceId) {
        o.status = 'EXPIRED';
      }
    }
  }

  const baseAmount = Math.round(parsedAmount * 100) / 100;
  let finalAmount = baseAmount;

  if (uniquePaise) {
    const activeAmounts = new Set(
      db.orders.filter((o) => o.status === 'PENDING').map((o) => o.amount.toFixed(2))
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
  const expiresAt = new Date(createdAtMs + ORDER_EXPIRY_MINUTES * 60 * 1000).toISOString();
  const cleanNote = String(note || '').trim();
  const tnValue = cleanNote.includes(orderId)
    ? cleanNote
    : cleanNote
      ? `${cleanNote} ${orderId}`
      : orderId;

  const upiParams = new URLSearchParams({
    pa: UPI_ID,
    pn: MERCHANT_NAME,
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
  writeDb(db);
  return { order };
}

app.post('/api/orders', requireApiKey, (req, res) => {
  const { amount, note = '', metadata = {}, uniquePaise = true, deviceId = null } = req.body || {};
  const result = createGatewayOrderSession({ amount, note, metadata, uniquePaise, deviceId });
  if (result.error) return res.status(result.status || 400).json({ ok: false, error: result.error });
  return res.status(201).json({ ok: true, order: result.order });
});

app.post('/api/checkout/orders', (req, res) => {
  const { amount, note = '', metadata = {}, uniquePaise = true, deviceId = null } = req.body || {};
  const result = createGatewayOrderSession({
    amount,
    note,
    metadata: { ...metadata, channel: 'buyer_checkout' },
    uniquePaise,
    deviceId,
  });
  if (result.error) return res.status(result.status || 400).json({ ok: false, error: result.error });
  return res.status(201).json({ ok: true, order: result.order });
});

app.get('/api/orders/:orderId', (req, res) => {
  const db = readDb();
  if (expireOldOrders(db, ORDER_EXPIRY_MINUTES)) {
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
    latePayment: Boolean(order.latePayment),
    baseAmount: order.baseAmount ?? order.amount,
    amount: order.amount,
    expiresAt: order.expiresAt || null,
    paidAt: order.paidAt,
    transactionId: order.transactionId,
    utr: matchedTx?.utr || null,
    sender: matchedTx?.sender || null,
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
  writeDb(db);

  return res.json({ ok: true, order, transaction: tx });
});

// Public Buyer/Upgrade UTR fallback verification endpoint:
// Scans Gmail INBOX+Spam immediately if needed, checks global usedUtrs anti-fraud lock,
// and ONLY marks order PAID if a real unused incoming credit of the same ₹ amount matches!
app.post('/api/orders/:orderId/claim-utr', async (req, res) => {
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

  writeDb(db);
  return res.json({
    ok: true,
    paid: true,
    status: 'PAID',
    orderId: result.order.orderId,
    amount: result.order.amount,
    transactionId: result.order.transactionId,
    utr: result.order.claimedUtr || result.transaction?.utr || utr,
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

  let parsed = parseFamNotification({ title, text });
  if (!parsed) {
    parsed = await parseWithAI({ title, text });
  }
  if (!parsed) {
    return res.status(200).json({
      ok: true,
      matched: false,
      reason: 'Notification ignored (not an incoming credit)',
    });
  }

  const db = readDb();
  expireOldOrders(db, ORDER_EXPIRY_MINUTES);

  const txId = `TX_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const transaction = {
    txId,
    amount: parsed.amount,
    sender: parsed.sender,
    utr: parsed.utr,
    packageName,
    source: 'webhook:android',
    raw: parsed.raw,
    receivedAt: new Date().toISOString(),
    matchedOrderId: null,
  };

  const matchedOrder = matchOrderForTransaction(db, transaction);

  db.transactions.unshift(transaction);
  writeDb(db);

  return res.json({
    ok: true,
    matched: Boolean(matchedOrder),
    latePayment: Boolean(matchedOrder?.latePayment),
    orderId: matchedOrder ? matchedOrder.orderId : null,
    transaction,
  });
});

app.get('/api/transactions', requireApiKey, (_req, res) => {
  const db = readDb();
  res.json({ ok: true, transactions: db.transactions.slice(0, 50) });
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

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Online Earning + FamApp Gateway running on http://0.0.0.0:${PORT}`);
  startEmailPoller({ expiryMinutes: ORDER_EXPIRY_MINUTES });
});
