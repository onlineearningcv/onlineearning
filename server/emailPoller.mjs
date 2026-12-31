import crypto from 'node:crypto';
import { ImapFlow } from 'imapflow';
import { parseFamEvent } from './parser.mjs';
import { parseWithAI } from './aiParser.mjs';
import {
  applyFailedForTransaction,
  applyReversalForTransaction,
  expireOldOrders,
  matchOrderForTransaction,
  readDb,
  writeDb,
} from './store.mjs';
import { creditPaidTelegramOrder } from './telegramSecurity.mjs';

let pollerHooks = {
  onOrderPaid: null,
  onOrderExpired: null,
};

export function setEmailPollerHooks({ onOrderPaid = null, onOrderExpired = null } = {}) {
  if (typeof onOrderPaid === 'function') pollerHooks.onOrderPaid = onOrderPaid;
  if (typeof onOrderExpired === 'function') pollerHooks.onOrderExpired = onOrderExpired;
}

const FOLDERS_TO_CHECK = ['[Gmail]/Spam', 'INBOX'];

const pollerState = {
  enabled: false,
  user: process.env.GMAIL_USER || '',
  hasPassword: Boolean(process.env.GMAIL_APP_PASSWORD),
  intervalSec: Number(process.env.EMAIL_POLL_SECONDS) || 6,
  running: false,
  lastPollAt: null,
  lastError: null,
  lastMatchedCount: 0,
  lastEmailsScanned: 0,
  lastTimings: null,
};

let activeTimer = null;

function decodeQuotedPrintable(input) {
  const unfolded = input.replace(/=\r?\n/g, '');
  const bytes = [];
  for (let i = 0; i < unfolded.length; i++) {
    if (unfolded[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const chBuf = Buffer.from(unfolded[i], 'utf8');
      for (const b of chBuf) bytes.push(b);
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function stripHtml(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#8377;|&#x20b9;|&rupee;/gi, '₹')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractReadableEmailText(rawSource) {
  if (!rawSource) return '';
  const headerSplit = rawSource.search(/\r?\n\r?\n/);
  const fullBody = headerSplit >= 0 ? rawSource.slice(headerSplit + (rawSource[headerSplit] === '\r' ? 4 : 2)) : rawSource;

  const chunks = [];
  const boundaryMatch = rawSource.match(/boundary=["']?([^"';\r\n]+)["']?/i);

  if (boundaryMatch) {
    const boundary = boundaryMatch[1];
    const parts = fullBody.split(`--${boundary}`);
    for (const part of parts) {
      const partSplit = part.search(/\r?\n\r?\n/);
      if (partSplit < 0) continue;
      const partHeaders = part.slice(0, partSplit).toLowerCase();
      let partBody = part.slice(partSplit).trim();
      if (!partHeaders.includes('text/plain') && !partHeaders.includes('text/html')) continue;

      if (partHeaders.includes('content-transfer-encoding: base64')) {
        try {
          partBody = Buffer.from(partBody.replace(/\s+/g, ''), 'base64').toString('utf8');
        } catch {
          // keep raw
        }
      } else if (partHeaders.includes('content-transfer-encoding: quoted-printable')) {
        partBody = decodeQuotedPrintable(partBody);
      }
      chunks.push(stripHtml(partBody));
    }
  }

  if (chunks.length === 0) {
    const topHeaders = headerSplit >= 0 ? rawSource.slice(0, headerSplit).toLowerCase() : '';
    let bodyText = fullBody;
    if (topHeaders.includes('content-transfer-encoding: base64')) {
      try {
        bodyText = Buffer.from(bodyText.replace(/\s+/g, ''), 'base64').toString('utf8');
      } catch {
        // ignore
      }
    } else if (topHeaders.includes('content-transfer-encoding: quoted-printable')) {
      bodyText = decodeQuotedPrintable(bodyText);
    }
    chunks.push(stripHtml(bodyText));
  }

  return chunks.join(' ').replace(/\s+/g, ' ').trim().slice(0, 12000);
}

let inFlightPollPromise = null;
let sharedImapClient = null;
let sharedImapCredKey = '';

function createImapClient({ user, pass }) {
  return new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    family: 4,
    disableAutoIdle: true,
    connectionTimeout: 15000,
    greetingTimeout: 12000,
    socketTimeout: 25000,
    auth: { user, pass },
    logger: false,
  });
}

async function closeClientSafe(client) {
  if (!client) return;
  await Promise.race([client.logout(), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
  try {
    client.close();
  } catch {
    // ignore
  }
}

async function getPersistentImapClient({ user, pass }) {
  const credKey = `${user}:${pass.length}`;
  if (sharedImapClient && sharedImapCredKey === credKey && sharedImapClient.usable) {
    return { client: sharedImapClient, reused: true };
  }
  if (sharedImapClient) {
    await closeClientSafe(sharedImapClient);
    sharedImapClient = null;
  }
  const client = createImapClient({ user, pass });
  client.on('error', () => {
    if (sharedImapClient === client) sharedImapClient = null;
  });
  client.on('close', () => {
    if (sharedImapClient === client) sharedImapClient = null;
  });
  await client.connect();
  sharedImapClient = client;
  sharedImapCredKey = credKey;
  return { client, reused: false };
}

export async function testGmailImapLogin({ user, pass }) {
  const client = createImapClient({ user, pass });
  await client.connect();
  await closeClientSafe(client);
  return true;
}

export async function pollGmailOnce({ user, pass, expiryMinutes = 2, forceRescan = false }) {
  // Serialize concurrent IMAP calls cleanly so two sockets never fight over Gmail rate limits
  if (inFlightPollPromise) {
    if (!forceRescan) {
      return await inFlightPollPromise;
    }
    await inFlightPollPromise.catch(() => {});
  }

  const runTask = (async () => {
    const tStart = Date.now();
    const timings = { connectMs: 0, reusedSession: false, logoutMs: 0, totalMs: 0, folders: [] };
    let client;
    let reused = false;
    try {
      const conn = await getPersistentImapClient({ user, pass });
      client = conn.client;
      reused = conn.reused;
      timings.reusedSession = reused;
    } catch {
      if (sharedImapClient) {
        await closeClientSafe(sharedImapClient);
        sharedImapClient = null;
      }
      client = createImapClient({ user, pass });
      client.on('error', () => {
        if (sharedImapClient === client) sharedImapClient = null;
      });
      client.on('close', () => {
        if (sharedImapClient === client) sharedImapClient = null;
      });
      await client.connect();
      sharedImapClient = client;
      sharedImapCredKey = `${user}:${pass.length}`;
    }
    timings.connectMs = Date.now() - tStart;
    let matchedCount = 0;
    let scannedCount = 0;

    const paidForBotNotify = [];
    const expiredForBotCleanup = [];

    try {
      const lookbackHours = forceRescan ? 48 : 36;
      const since = new Date(Date.now() - lookbackHours * 60 * 60 * 1000);
      const db = readDb();
      const prevStatuses = new Map((db.orders || []).map((o) => [o.orderId, o.status]));
      let dbChanged = expireOldOrders(db, expiryMinutes);
      for (const o of db.orders || []) {
        const isTg = o.metadata?.channel === 'telegram_bot' || String(o.deviceId || '').startsWith('TG_');
        if (isTg && o.status === 'EXPIRED' && o.telegramQrMessageId && !o.telegramQrDeleted) {
          expiredForBotCleanup.push({ order: o, justExpired: prevStatuses.get(o.orderId) === 'PENDING' });
        }
      }

      const existingEmailTxIds = new Set(
        (db.transactions || []).map((t) => t.emailMsgId).filter(Boolean)
      );

      const scanBoxes = forceRescan ? [...FOLDERS_TO_CHECK, '[Gmail]/All Mail'] : FOLDERS_TO_CHECK;

      for (const folder of scanBoxes) {
        if (folder === '[Gmail]/All Mail' && matchedCount > 0) continue;
        const fStart = Date.now();
        const fStat = { folder, uidsFound: 0, recentCount: 0, candidateCount: 0, ms: 0, error: null };
        let lock;
        try {
          lock = await client.getMailboxLock(folder);
        } catch (lockErr) {
          fStat.error = lockErr?.message || 'Mailbox lock unavailable';
          fStat.ms = Date.now() - fStart;
          timings.folders.push(fStat);
          continue;
        }

        try {
          const seqsRaw = await client.search({ since });
          const seqs = Array.isArray(seqsRaw) ? seqsRaw : [];
          fStat.uidsFound = seqs.length;
          const recentSeqs = seqs.slice(forceRescan ? -80 : -35);
          fStat.recentCount = recentSeqs.length;
          if (recentSeqs.length > 0) {
            // Pass 1 (fast header-only): inspect envelopes first before fetching raw MIME attachments
            const candidateSeqs = [];
            for await (const hdr of client.fetch(recentSeqs, { envelope: true, uid: true })) {
              const msgId = hdr.envelope?.messageId || `${folder}:${hdr.uid || hdr.seq}`;
              if (!forceRescan && db.processedEmailIds.includes(msgId)) continue;
              if (existingEmailTxIds.has(msgId)) continue;

              const subject = String(hdr.envelope?.subject || '');
              const fromText = (hdr.envelope?.from || []).map((f) => `${f.name || ''} ${f.address || ''}`).join(' ');
              const looksLikePaymentAlert =
                /fam|upi|pay|receiv|credit|money|rs\.?|₹|inr|refund|revers|declin|fail|bank|txn|alert/i.test(
                  `${subject} ${fromText}`
                );

              if (!looksLikePaymentAlert) {
                if (!db.processedEmailIds.includes(msgId)) {
                  db.processedEmailIds.push(msgId);
                  if (db.processedEmailIds.length > 500) {
                    db.processedEmailIds = db.processedEmailIds.slice(-300);
                  }
                  dbChanged = true;
                }
                continue;
              }
              candidateSeqs.push(hdr.seq);
            }

            fStat.candidateCount = candidateSeqs.length;
            if (candidateSeqs.length > 0) {
              // Pass 2: fetch full MIME source ONLY for matched payment/bank alert candidates
              for await (const msg of client.fetch(candidateSeqs, { envelope: true, source: true })) {
          const msgId = msg.envelope?.messageId || `${folder}:${msg.uid}`;
          if (!forceRescan && db.processedEmailIds.includes(msgId)) continue;
          if (existingEmailTxIds.has(msgId)) continue;

          scannedCount++;
          const subject = msg.envelope?.subject || '';
          const rawSource = msg.source ? msg.source.toString('utf8') : '';
          const cleanText = extractReadableEmailText(rawSource);
          const envDate = msg.envelope?.date ? new Date(msg.envelope.date) : new Date();
          const emailIso = Number.isFinite(envDate.getTime()) ? envDate.toISOString() : new Date().toISOString();
          const emailDateMs = Number.isFinite(envDate.getTime()) ? envDate.getTime() : Date.now();

          if (!db.processedEmailIds.includes(msgId)) {
            db.processedEmailIds.push(msgId);
            if (db.processedEmailIds.length > 500) {
              db.processedEmailIds = db.processedEmailIds.slice(-300);
            }
            dbChanged = true;
          }

          let parsed = parseFamEvent({ title: subject, text: cleanText });
          if (!parsed) {
            parsed = await parseWithAI({ title: subject, text: cleanText });
          }
          if (!parsed) continue;

          if (parsed.eventType === 'REVERSAL') {
            const revOrder = applyReversalForTransaction(db, parsed);
            const revTx = {
              txId: `REV_${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
              emailMsgId: msgId,
              eventType: 'REVERSAL',
              amount: parsed.amount,
              sender: parsed.sender,
              utr: parsed.utr,
              altUtrs: parsed.altUtrs || [],
              source: `email:${folder}`,
              raw: `${subject} | ${parsed.raw.slice(0, 600)}`,
              receivedAt: emailIso,
              emailDateMs,
              matchedOrderId: revOrder ? revOrder.orderId : null,
            };
            existingEmailTxIds.add(msgId);
            db.transactions.unshift(revTx);
            dbChanged = true;
            continue;
          }

          if (parsed.eventType === 'FAILED') {
            const failOrder = applyFailedForTransaction(db, parsed);
            if (failOrder) dbChanged = true;
            continue;
          }

          const txId = `TX_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
          const transaction = {
            txId,
            emailMsgId: msgId,
            amount: parsed.amount,
            sender: parsed.sender,
            utr: parsed.utr,
            altUtrs: Array.isArray(parsed.altUtrs) ? parsed.altUtrs : parsed.utr ? [parsed.utr] : [],
            source: `email:${folder}`,
            raw: `${subject} | ${parsed.raw.slice(0, 600)}`,
            receivedAt: emailIso,
            emailDateMs,
            matchedOrderId: null,
          };

          const matchedOrder = matchOrderForTransaction(db, transaction, {
            allowExtendedLate: forceRescan,
          });
          if (matchedOrder) {
            matchedCount++;
            creditPaidTelegramOrder(db, matchedOrder);
            if (matchedOrder.metadata?.channel === 'telegram_bot' || String(matchedOrder.deviceId || '').startsWith('TG_')) {
              paidForBotNotify.push({ order: matchedOrder, transaction });
            }
          }

              existingEmailTxIds.add(msgId);
              db.transactions.unshift(transaction);
              dbChanged = true;
            }
          }
        }
        } catch (folderErr) {
          fStat.error = folderErr?.message || 'Folder fetch failed';
          if (sharedImapClient === client) {
            sharedImapClient = null;
          }
        } finally {
          fStat.ms = Date.now() - fStart;
          timings.folders.push(fStat);
          lock.release();
        }
      }

      // Always try re-matching any previously scanned but still un-matched transactions against PENDING/EXPIRED orders
      for (const tx of db.transactions || []) {
        if (tx.matchedOrderId || tx.eventType === 'REVERSAL' || tx.eventType === 'FAILED') continue;
        const m = matchOrderForTransaction(db, tx, { allowExtendedLate: forceRescan });
        if (m) {
          matchedCount++;
          dbChanged = true;
          creditPaidTelegramOrder(db, m);
          if (m.metadata?.channel === 'telegram_bot' || String(m.deviceId || '').startsWith('TG_')) {
            paidForBotNotify.push({ order: m, transaction: tx });
          }
        }
      }

      if (dbChanged) {
        writeDb(db);
      }

      if (pollerHooks.onOrderPaid) {
        for (const item of paidForBotNotify) {
          await Promise.resolve(pollerHooks.onOrderPaid(item.order, item.transaction)).catch(() => {});
        }
      }
      if (pollerHooks.onOrderExpired) {
        for (const item of expiredForBotCleanup) {
          await Promise.resolve(pollerHooks.onOrderExpired(item.order, { justExpired: item.justExpired })).catch(() => {});
        }
      }
    } catch (pollErr) {
      if (sharedImapClient === client) {
        await closeClientSafe(client);
        sharedImapClient = null;
      }
      throw pollErr;
    } finally {
      timings.totalMs = Date.now() - tStart;
    }

    pollerState.lastPollAt = new Date().toISOString();
    pollerState.lastError = null;
    pollerState.lastMatchedCount = matchedCount;
    pollerState.lastEmailsScanned = scannedCount;
    pollerState.lastTimings = timings;

    return { matchedCount, scannedCount, timings };
  })();

  inFlightPollPromise = runTask;
  try {
    return await runTask;
  } finally {
    if (inFlightPollPromise === runTask) {
      inFlightPollPromise = null;
    }
  }
}

export function getEmailPollerStatus() {
  return { ...pollerState };
}

export function startEmailPoller({ expiryMinutes = 2 } = {}) {
  if (activeTimer) {
    clearInterval(activeTimer);
    activeTimer = null;
  }

  const user = (process.env.GMAIL_USER || '').trim();
  const pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  const intervalSec = Math.max(15, Number(process.env.EMAIL_POLL_SECONDS) || 20);

  pollerState.user = user;
  pollerState.hasPassword = Boolean(pass);
  pollerState.intervalSec = intervalSec;

  if (!user || !pass) {
    pollerState.enabled = false;
    pollerState.lastError = 'GMAIL_APP_PASSWORD not set in Render Environment Variables';
    console.log('Email poller disabled (GMAIL_USER / GMAIL_APP_PASSWORD not set)');
    return;
  }

  pollerState.enabled = true;
  pollerState.lastError = null;
  console.log(`Email poller enabled for ${user} (checking Spam & INBOX every ${intervalSec}s)`);

  const run = async () => {
    if (pollerState.running) return;
    pollerState.running = true;
    try {
      await pollGmailOnce({ user, pass, expiryMinutes });
    } catch (err) {
      pollerState.lastPollAt = new Date().toISOString();
      pollerState.lastError = err.message || 'IMAP poll error';
      console.error('Email poller error:', err.message);
    } finally {
      pollerState.running = false;
    }
  };

  void run();
  activeTimer = setInterval(run, intervalSec * 1000);
}
