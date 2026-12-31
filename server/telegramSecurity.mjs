import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { recordStreakCheckIn } from './spinEngine.mjs';

const BIND_CODE_TTL_MS = 10 * 60 * 1000;
const BIND_FAIL_WINDOW_MS = 15 * 60 * 1000;
const BIND_MAX_FAILURES = 5;
export const BOT_GMAIL_MIN_WAIT_SEC = 60;
export const BOT_GMAIL_COOLDOWN_SEC = 60;
export const BOT_GMAIL_BURST_LIMIT = 8;
export const BOT_GMAIL_DEFAULT_REWARD = 14;
export const BOT_BIND_BONUS_INR = 5;

const FIRST_NAMES = [
  'Aarav', 'Aakash', 'Aditya', 'Aman', 'Ankit', 'Arjun', 'Ayush', 'Deepak',
  'Gaurav', 'Harsh', 'Karan', 'Manish', 'Mohit', 'Nikhil', 'Pankaj', 'Pranav',
  'Rahul', 'Rishabh', 'Rohan', 'Sahil', 'Saurabh', 'Vikram', 'Ananya', 'Divya',
  'Kavya', 'Neha', 'Pooja', 'Priya', 'Riya', 'Sneha',
];
const LAST_NAMES = [
  'Sharma', 'Verma', 'Gupta', 'Kumar', 'Singh', 'Yadav', 'Patel', 'Joshi',
  'Mishra', 'Tiwari', 'Chauhan', 'Pandey', 'Maurya', 'Rajput', 'Thakur', 'Nair',
];
const STRONG_WORDS = [
  'Bharat', 'Shakti', 'Ganga', 'Surya', 'Kiran', 'Vayu', 'Agni', 'Nanda',
  'Pragati', 'Nirman', 'Vikash', 'Uday', 'Amrit', 'Tejas',
];

function getHmacSecret() {
  const apiKey = process.env.API_KEY || 'oe-famapp-test-2026';
  return process.env.PAYMENT_HMAC_SECRET || `${apiKey}:oe-tg-bind-v1`;
}

let cachedFirebaseApiKey = null;
function getFirebaseWebApiKey() {
  if (process.env.FIREBASE_WEB_API_KEY) return process.env.FIREBASE_WEB_API_KEY.trim();
  if (cachedFirebaseApiKey) return cachedFirebaseApiKey;
  try {
    const raw = fs.readFileSync(path.resolve('firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.apiKey) {
      cachedFirebaseApiKey = String(parsed.apiKey).trim();
      return cachedFirebaseApiKey;
    }
  } catch {
    // ignore missing file in custom environments
  }
  return '';
}

export function ensureSecurityCollections(db) {
  if (!Array.isArray(db.telegramTesters)) db.telegramTesters = [];
  if (!Array.isArray(db.telegramVerifyLogs)) db.telegramVerifyLogs = [];
  if (!Array.isArray(db.telegramBindCodes)) db.telegramBindCodes = [];
  if (!Array.isArray(db.telegramBindings)) db.telegramBindings = [];
  if (!Array.isArray(db.telegramBindFailures)) db.telegramBindFailures = [];
  if (!Array.isArray(db.telegramEmailSessions)) db.telegramEmailSessions = [];
  if (!Array.isArray(db.telegramEmailSubmissions)) db.telegramEmailSubmissions = [];
  if (!Array.isArray(db.telegramBotDailyLogs)) db.telegramBotDailyLogs = [];
}

function hashValue(val) {
  return crypto.createHash('sha256').update(String(val || '')).digest('hex');
}

export function signTelegramRecord(parts) {
  const payload = Array.isArray(parts) ? parts.join('|') : String(parts || '');
  return crypto.createHmac('sha256', getHmacSecret()).update(payload).digest('hex');
}

/**
 * Cryptographically verify Firebase Auth ID token via Google Identity Toolkit REST API.
 */
export async function verifyFirebaseIdToken(idToken, fetchImpl = globalThis.fetch) {
  const cleanToken = String(idToken || '').trim();
  if (!cleanToken) {
    return { ok: false, code: 401, error: 'Missing Firebase idToken.' };
  }
  const webApiKey = getFirebaseWebApiKey();
  if (!webApiKey) {
    return { ok: false, code: 500, error: 'Firebase Web API key not configured on server.' };
  }

  try {
    const res = await fetchImpl(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(webApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: cleanToken }),
      }
    );
    const data = await res.json().catch(() => null);
    const user = data?.users?.[0];
    if (!res.ok || !user?.localId) {
      return {
        ok: false,
        code: 401,
        error: data?.error?.message || 'Invalid or expired login session. Please refresh & sign in again.',
      };
    }
    return {
      ok: true,
      uid: String(user.localId),
      email: String(user.email || ''),
      displayName: String(user.displayName || ''),
      emailVerified: Boolean(user.emailVerified),
    };
  } catch (err) {
    return {
      ok: false,
      code: 503,
      error: err?.message || 'Unable to verify login token right now.',
    };
  }
}

export function getBindingByUid(db, uid) {
  ensureSecurityCollections(db);
  return db.telegramBindings.find((b) => String(b.uid) === String(uid)) || null;
}

export function getBindingByTelegramId(db, telegramUserId) {
  ensureSecurityCollections(db);
  return db.telegramBindings.find((b) => String(b.telegramUserId) === String(telegramUserId)) || null;
}

export function getActiveBindCodeForUid(db, uid, nowMs = Date.now()) {
  ensureSecurityCollections(db);
  const existing = db.telegramBindCodes.find(
    (c) => String(c.uid) === String(uid) && !c.consumedAt && Number(c.expiresAtMs || 0) > nowMs
  );
  if (!existing) return null;
  return {
    code: existing.code,
    expiresAt: existing.expiresAt,
    expiresInSec: Math.max(1, Math.ceil((existing.expiresAtMs - nowMs) / 1000)),
  };
}

/**
 * Generates a single-use 10-minute bind code for a website user (blocked if already bound).
 */
export function createBindCodeForUser(db, { uid, email = '', name = '', appId = '' }, nowMs = Date.now()) {
  ensureSecurityCollections(db);
  const existingBinding = getBindingByUid(db, uid);
  if (existingBinding) {
    return {
      ok: false,
      code: 409,
      alreadyBound: true,
      binding: existingBinding,
      error: `Yeh account pehle hi Telegram ID ${existingBinding.telegramUserId} se permanently bind ho chuka hai. 1 user sirf 1 baar bind kar sakta hai.`,
    };
  }

  // Invalidate any prior unconsumed code for this user
  for (const c of db.telegramBindCodes) {
    if (String(c.uid) === String(uid) && !c.consumedAt) {
      c.consumedAt = new Date(nowMs).toISOString();
      c.revokedReason = 'superseded';
    }
  }

  const rawHex = crypto.randomBytes(4).toString('hex').toUpperCase();
  const bindCode = `OEBIND-${rawHex.slice(0, 4)}-${rawHex.slice(4, 8)}`;
  const expiresAtMs = nowMs + BIND_CODE_TTL_MS;
  const entry = {
    code: bindCode,
    codeHash: hashValue(bindCode),
    uid: String(uid),
    appId: String(appId || ''),
    email: String(email || ''),
    name: String(name || ''),
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(expiresAtMs).toISOString(),
    expiresAtMs,
    consumedAt: null,
    consumedByTgId: null,
    signature: signTelegramRecord([uid, bindCode, String(expiresAtMs)]),
  };

  db.telegramBindCodes.unshift(entry);
  if (db.telegramBindCodes.length > 200) {
    db.telegramBindCodes = db.telegramBindCodes.slice(0, 200);
  }

  return {
    ok: true,
    bindCode,
    expiresAt: entry.expiresAt,
    ttlSeconds: Math.floor(BIND_CODE_TTL_MS / 1000),
  };
}

function recordBindFailure(db, tgId, nowMs) {
  let rec = db.telegramBindFailures.find((f) => String(f.telegramUserId) === String(tgId));
  if (!rec) {
    rec = { telegramUserId: String(tgId), timestamps: [], lockedUntilMs: 0 };
    db.telegramBindFailures.unshift(rec);
  }
  rec.timestamps = (rec.timestamps || []).filter((ts) => nowMs - ts < BIND_FAIL_WINDOW_MS);
  rec.timestamps.push(nowMs);
  if (rec.timestamps.length >= BIND_MAX_FAILURES) {
    rec.lockedUntilMs = nowMs + BIND_FAIL_WINDOW_MS;
  }
  if (db.telegramBindFailures.length > 200) {
    db.telegramBindFailures = db.telegramBindFailures.slice(0, 200);
  }
  return rec;
}

/**
 * Permanently links 1 Telegram user <-> 1 Website account using a verified single-use bind code.
 */
export function redeemBindCodeInBot(
  db,
  { rawCode, fromUser, bothJoined },
  nowMs = Date.now()
) {
  ensureSecurityCollections(db);
  const tgId = String(fromUser?.id || '').trim();
  if (!tgId) {
    return { ok: false, code: 400, error: 'Invalid Telegram user identity.' };
  }

  // 1. Brute-force cooldown check
  const failRec = db.telegramBindFailures.find((f) => String(f.telegramUserId) === tgId);
  if (failRec && Number(failRec.lockedUntilMs || 0) > nowMs) {
    const mins = Math.ceil((failRec.lockedUntilMs - nowMs) / 60000);
    return {
      ok: false,
      code: 429,
      error: `🚫 Too many wrong bind attempts. Security lock active (${mins} min baad try karein).`,
    };
  }

  // 2. Enforce Channel + Group verification BEFORE bind
  if (!bothJoined) {
    return {
      ok: false,
      code: 403,
      needsVerify: true,
      error: 'Pehle Channel aur Group DONO join karke Verify complete karein, uske baad hi Bind hoga.',
    };
  }

  // 3. Enforce 1 Telegram ID -> 1 Website Account
  const existingTgBind = getBindingByTelegramId(db, tgId);
  if (existingTgBind) {
    return {
      ok: false,
      code: 409,
      alreadyBound: true,
      binding: existingTgBind,
      error: `🔒 Already Bound! Yeh Telegram ID pehle se ${existingTgBind.email || existingTgBind.uid} (${existingTgBind.appId || 'OE'}) se permanently linked hai. 1 user sirf 1 baar bind kar sakta hai.`,
    };
  }

  const normalized = String(rawCode || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  if (!normalized || normalized.length < 8) {
    return {
      ok: false,
      code: 400,
      error: 'Valid Bind Code daalein. Format: /bind OEBIND-XXXX-XXXX (Website Dashboard se copy karein).',
    };
  }

  const candidateHash = hashValue(normalized);
  const candidateBuf = Buffer.from(candidateHash, 'hex');

  const matchEntry = db.telegramBindCodes.find((c) => {
    if (c.consumedAt || Number(c.expiresAtMs || 0) <= nowMs) return false;
    try {
      const targetBuf = Buffer.from(String(c.codeHash || ''), 'hex');
      return candidateBuf.length === targetBuf.length && crypto.timingSafeEqual(candidateBuf, targetBuf);
    } catch {
      return false;
    }
  });

  if (!matchEntry) {
    const rec = recordBindFailure(db, tgId, nowMs);
    const remaining = Math.max(0, BIND_MAX_FAILURES - rec.timestamps.length);
    return {
      ok: false,
      code: 404,
      error:
        remaining > 0
          ? `❌ Galat ya Expired Bind Code. Website par naya code generate karein (${remaining} tries bache hain).`
          : '🚫 Security Lock: 5 galat attempts ke baad 15 minute ke liye /bind lock ho gaya hai.',
    };
  }

  // 4. Enforce 1 Website User -> 1 Telegram ID
  const existingUidBind = getBindingByUid(db, matchEntry.uid);
  if (existingUidBind) {
    matchEntry.consumedAt = new Date(nowMs).toISOString();
    matchEntry.consumedByTgId = tgId;
    return {
      ok: false,
      code: 409,
      alreadyBound: true,
      error: '🔒 Yeh Website account pehle hi kisi Telegram account se permanently bind ho chuka hai.',
    };
  }

  // 5. Commit permanent 1-to-1 binding & consume code
  const boundAt = new Date(nowMs).toISOString();
  matchEntry.consumedAt = boundAt;
  matchEntry.consumedByTgId = tgId;

  const binding = {
    uid: matchEntry.uid,
    appId: matchEntry.appId || '',
    email: matchEntry.email || '',
    name: matchEntry.name || '',
    telegramUserId: tgId,
    telegramUsername: fromUser?.username ? String(fromUser.username) : '',
    telegramFirstName: fromUser?.first_name ? String(fromUser.first_name) : '',
    boundAt,
    bonusAmount: BOT_BIND_BONUS_INR,
    bonusStatus: 'PendingSync',
    bonusCreditedAt: null,
    lockVersion: 1,
    lockSignature: signTelegramRecord([matchEntry.uid, tgId, boundAt, 'PERMANENT_LOCK']),
  };

  db.telegramBindings.unshift(binding);
  // Clear failure counter on success
  db.telegramBindFailures = db.telegramBindFailures.filter((f) => String(f.telegramUserId) !== tgId);

  return { ok: true, binding };
}

/**
 * Admin-only removal of an existing Telegram <-> Website 1:1 binding for testing/reset.
 */
export function unbindTelegramAccount(db, { uid = '', telegramUserId = '' } = {}) {
  ensureSecurityCollections(db);
  const targetUid = String(uid || '').trim();
  const targetTg = String(telegramUserId || '').trim();
  const removed = db.telegramBindings.filter(
    (b) => (targetUid && String(b.uid) === targetUid) || (targetTg && String(b.telegramUserId) === targetTg)
  );
  if (removed.length === 0) {
    return { ok: true, removedCount: 0, removed: [] };
  }
  const removedUids = new Set(removed.map((r) => String(r.uid)));
  const removedTgs = new Set(removed.map((r) => String(r.telegramUserId)));

  db.telegramBindings = db.telegramBindings.filter(
    (b) => !removedUids.has(String(b.uid)) && !removedTgs.has(String(b.telegramUserId))
  );
  db.telegramBindCodes = db.telegramBindCodes.filter((c) => !removedUids.has(String(c.uid)));
  db.telegramBindFailures = db.telegramBindFailures.filter((f) => !removedTgs.has(String(f.telegramUserId)));

  for (const tester of db.telegramTesters) {
    if (removedTgs.has(String(tester.userId))) {
      tester.verifiedBoth = false;
      tester.pendingBindCode = null;
      tester.pendingBindSetAtMs = null;
    }
  }

  return { ok: true, removedCount: removed.length, removed };
}

export function markTelegramBindBonusCredited(db, uid) {
  ensureSecurityCollections(db);
  const binding = db.telegramBindings.find((b) => String(b.uid) === String(uid));
  if (!binding) return null;
  binding.bonusAmount = Number(binding.bonusAmount || BOT_BIND_BONUS_INR);
  binding.bonusStatus = 'Credited';
  binding.bonusCreditedAt = binding.bonusCreditedAt || new Date().toISOString();
  return binding;
}

export function generateTelegramGmailIdentity(excludeEmails = new Set()) {
  for (let i = 0; i < 25; i++) {
    const first = FIRST_NAMES[crypto.randomInt(FIRST_NAMES.length)];
    const last = LAST_NAMES[crypto.randomInt(LAST_NAMES.length)];
    const day = String(crypto.randomInt(1, 29)).padStart(2, '0');
    const month = String(crypto.randomInt(1, 13)).padStart(2, '0');
    const sixDigit = crypto.randomInt(100000, 1000000);
    const useDot = crypto.randomInt(0, 2) === 0;
    const email = useDot
      ? `${first.toLowerCase()}.${last.toLowerCase()}${sixDigit}@gmail.com`
      : `${first.toLowerCase()}${last.toLowerCase()}${sixDigit}@gmail.com`;

    if (excludeEmails.has(email.toLowerCase()) && i < 20) continue;

    const passWord = STRONG_WORDS[crypto.randomInt(STRONG_WORDS.length)];
    const rand4 = crypto.randomInt(1000, 10000);
    const symbols = ['@', '#', '!', '$'];
    const sym = symbols[crypto.randomInt(symbols.length)];

    return {
      fullName: `${first} ${last}`,
      dob: `${day}/${month}/2000`,
      suggestedEmail: email,
      password: `${passWord}${sym}${rand4}`,
    };
  }
  const n = crypto.randomInt(100000, 1000000);
  return {
    fullName: 'Rohan Sharma',
    dob: '15/06/2000',
    suggestedEmail: `rohansharma${n}@gmail.com`,
    password: `Bharat@${crypto.randomInt(1000, 10000)}`,
  };
}

export function startTelegramEmailTaskSession(
  db,
  { telegramUserId, binding, forceNew = false, rewardAmount = BOT_GMAIL_DEFAULT_REWARD },
  nowMs = Date.now()
) {
  ensureSecurityCollections(db);
  if (!binding?.uid) {
    return { ok: false, code: 403, error: 'Pehle apna Website Account /bind karein.' };
  }

  if (!forceNew) {
    const active = db.telegramEmailSessions.find(
      (s) =>
        String(s.telegramUserId) === String(telegramUserId) &&
        String(s.uid) === String(binding.uid) &&
        !s.submitted &&
        Number(s.expiresAtMs || 0) > nowMs
    );
    if (active) {
      return { ok: true, session: active, reused: true };
    }
  }

  // Close older unsubmitted sessions for this TG user
  for (const s of db.telegramEmailSessions) {
    if (String(s.telegramUserId) === String(telegramUserId) && !s.submitted) {
      s.submitted = true;
      s.replaced = true;
    }
  }

  const usedEmails = new Set(
    db.telegramEmailSubmissions
      .filter((s) => s.status !== 'Rejected')
      .map((s) => String(s.submittedEmail || '').toLowerCase())
  );

  const id = generateTelegramGmailIdentity(usedEmails);
  const session = {
    sessionId: `TGEM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    telegramUserId: String(telegramUserId),
    uid: binding.uid,
    fullName: id.fullName,
    dob: id.dob,
    suggestedEmail: id.suggestedEmail,
    password: id.password,
    rewardAmount,
    startedAtMs: nowMs,
    expiresAtMs: nowMs + 20 * 60 * 1000,
    submitted: false,
  };

  db.telegramEmailSessions.unshift(session);
  if (db.telegramEmailSessions.length > 200) {
    db.telegramEmailSessions = db.telegramEmailSessions.slice(0, 200);
  }

  return { ok: true, session, reused: false };
}

export function submitTelegramEmailTask(
  db,
  { telegramUserId, binding, customEmail = '' },
  nowMs = Date.now()
) {
  ensureSecurityCollections(db);
  if (!binding?.uid) {
    return { ok: false, code: 403, error: 'Pehle /bind se website account link karein.' };
  }

  const session = db.telegramEmailSessions.find(
    (s) =>
      String(s.telegramUserId) === String(telegramUserId) &&
      String(s.uid) === String(binding.uid) &&
      !s.submitted &&
      Number(s.expiresAtMs || 0) > nowMs
  );

  if (!session) {
    return {
      ok: false,
      code: 400,
      error: 'Koi active Email Task session nahi mila. Niche "📧 Email (Gmail) Task" button dabakar naya identity generate karein.',
    };
  }

  const elapsedCreateSec = Math.floor((nowMs - Number(session.startedAtMs || 0)) / 1000);
  if (elapsedCreateSec < BOT_GMAIL_MIN_WAIT_SEC) {
    const rem = BOT_GMAIL_MIN_WAIT_SEC - elapsedCreateSec;
    return {
      ok: false,
      code: 429,
      waitSec: rem,
      error: `⏳ Security Creation Timer: ${rem}s wait karein. Pehle Gmail account create karein phir submit karein.`,
    };
  }

  // Cooldown & burst checks across previous bot submissions for this UID
  const userSubs = db.telegramEmailSubmissions.filter((s) => String(s.uid) === String(binding.uid));
  const latest = userSubs[0];
  if (latest?.createdAtMs) {
    const sinceLast = Math.floor((nowMs - latest.createdAtMs) / 1000);
    if (sinceLast < BOT_GMAIL_COOLDOWN_SEC) {
      const rem = BOT_GMAIL_COOLDOWN_SEC - sinceLast;
      return {
        ok: false,
        code: 429,
        waitSec: rem,
        error: `⏳ Cooldown active: next Gmail submit karne ke liye ${rem}s wait karein.`,
      };
    }
  }
  const tenMinCount = userSubs.filter((s) => nowMs - Number(s.createdAtMs || 0) < 10 * 60 * 1000).length;
  if (tenMinCount >= BOT_GMAIL_BURST_LIMIT) {
    return {
      ok: false,
      code: 429,
      error: '🚫 Anti-spam burst limit (10 min me max 8 Gmail submissions). Thodi der baad try karein.',
    };
  }

  const finalEmail = String(customEmail || session.suggestedEmail || '').trim().toLowerCase();
  if (!/^[a-z0-9._%+-]{3,64}@gmail\.com$/i.test(finalEmail)) {
    return {
      ok: false,
      code: 400,
      error: 'Valid @gmail.com address daalein (e.g. /submit_gmail rohan123@gmail.com).',
    };
  }

  const dup = db.telegramEmailSubmissions.find(
    (s) => String(s.submittedEmail || '').toLowerCase() === finalEmail && s.status !== 'Rejected'
  );
  if (dup) {
    return {
      ok: false,
      code: 409,
      error: `🚫 Duplicate Gmail blocked: ${finalEmail} pehle hi submit ho chuka hai.`,
    };
  }

  session.submitted = true;
  session.submittedAt = new Date(nowMs).toISOString();

  const subId = `BOTSUB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const submission = {
    id: subId,
    uid: binding.uid,
    userName: binding.name || binding.telegramFirstName || 'Member',
    userEmail: binding.email || '',
    telegramUserId: String(telegramUserId),
    telegramUsername: binding.telegramUsername || '',
    taskCode: 'smart_gmail',
    taskTitle: 'Fresh Gmail Account Creation (Telegram Bot)',
    proofSummary: `${finalEmail} (via Telegram Bot)`,
    submittedEmail: finalEmail,
    submittedPassword: session.password,
    fullName: session.fullName,
    dob: session.dob,
    amount: Number(session.rewardAmount || BOT_GMAIL_DEFAULT_REWARD),
    status: 'Pending',
    syncedToFirestore: false,
    createdAtMs: nowMs,
    createdAt: new Date(nowMs).toISOString(),
    signature: signTelegramRecord([subId, binding.uid, finalEmail, String(nowMs)]),
  };

  db.telegramEmailSubmissions.unshift(submission);
  if (db.telegramEmailSubmissions.length > 500) {
    db.telegramEmailSubmissions = db.telegramEmailSubmissions.slice(0, 500);
  }

  return { ok: true, submission };
}

export function performTelegramDailyCheckIn(
  db,
  { telegramUserId, binding, dateKey = '' },
  nowMs = Date.now()
) {
  ensureSecurityCollections(db);
  if (!binding?.uid) {
    return { ok: false, code: 403, error: 'Pehle /bind se apna Website Account link karein.' };
  }
  const today = String(dateKey || new Date(nowMs).toISOString().slice(0, 10));
  const streakRes = recordStreakCheckIn(db, { uid: binding.uid, dateKey: today });

  if (!streakRes.alreadyCheckedToday) {
    db.telegramBotDailyLogs.unshift({
      id: `TGDLY-${nowMs}-${Math.floor(Math.random() * 900 + 100)}`,
      uid: binding.uid,
      email: binding.email || '',
      telegramUserId: String(telegramUserId),
      dateKey: today,
      currentStreak: streakRes.streak.currentStreak,
      longestStreak: streakRes.streak.longestStreak,
      checkedAt: new Date(nowMs).toISOString(),
    });
    if (db.telegramBotDailyLogs.length > 300) {
      db.telegramBotDailyLogs = db.telegramBotDailyLogs.slice(0, 300);
    }
  }

  return {
    ok: true,
    alreadyCheckedToday: streakRes.alreadyCheckedToday,
    streak: streakRes.streak,
  };
}

export function cancelTelegramEmailTaskSession(db, { telegramUserId, uid }) {
  ensureSecurityCollections(db);
  let cancelledCount = 0;
  for (const s of db.telegramEmailSessions) {
    if (String(s.telegramUserId) === String(telegramUserId) && String(s.uid) === String(uid) && !s.submitted) {
      s.submitted = true;
      s.cancelled = true;
      cancelledCount += 1;
    }
  }
  return { ok: true, cancelledCount };
}

/**
 * Verifies official Telegram Mini App WebApp.initData using HMAC-SHA256("WebAppData", botToken).
 */
export function verifyTelegramWebAppInitData(rawInitData, botToken, nowSec = Math.floor(Date.now() / 1000)) {
  const cleanInit = String(rawInitData || '').trim();
  const cleanToken = String(botToken || '').trim();
  if (!cleanInit || !cleanToken) {
    return { ok: false, code: 401, error: 'Missing Telegram WebApp initData or bot token.' };
  }

  try {
    const params = new URLSearchParams(cleanInit);
    const receivedHash = params.get('hash');
    if (!receivedHash) {
      return { ok: false, code: 401, error: 'Missing Telegram WebApp hash.' };
    }
    const authDate = Number(params.get('auth_date') || 0);
    if (!authDate || nowSec - authDate > 86400) {
      return { ok: false, code: 401, error: 'Expired Telegram Mini App session. Reopen from Telegram Bot.' };
    }

    const pairs = [];
    for (const [k, v] of params.entries()) {
      if (k !== 'hash') pairs.push(`${k}=${v}`);
    }
    pairs.sort();
    const dataCheckString = pairs.join('\n');

    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(cleanToken).digest();
    const computedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    const a = Buffer.from(computedHash, 'hex');
    const b = Buffer.from(String(receivedHash).trim().toLowerCase(), 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, code: 403, error: 'Invalid Telegram Mini App signature.' };
    }

    let tgUser = null;
    try {
      const uJson = params.get('user');
      if (uJson) tgUser = JSON.parse(uJson);
    } catch {
      tgUser = null;
    }
    if (!tgUser?.id) {
      return { ok: false, code: 400, error: 'Telegram WebApp user payload missing.' };
    }
    return { ok: true, tgUser, authDate };
  } catch {
    return { ok: false, code: 400, error: 'Malformed Telegram WebApp initData.' };
  }
}
