import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  canonicalizeGmailAddress,
  generateUniqueDotlessGmailIdentity,
  isValidGmailFormat,
} from '../shared/gmailIdentity.mjs';
import { verifyEmailExistsViaApi } from './emailVerifier.mjs';
import { recordStreakCheckIn } from './spinEngine.mjs';

const BIND_CODE_TTL_MS = 30 * 60 * 1000;
const BIND_FAIL_WINDOW_MS = 15 * 60 * 1000;
const BIND_MAX_FAILURES = 5;
export const TG_BIND_RESET_CUTOFF_ISO = '2026-12-31T19:55:00.000Z';
export const BOT_GMAIL_MIN_WAIT_SEC = 60;
export const BOT_GMAIL_COOLDOWN_SEC = 60;
export const BOT_GMAIL_BURST_LIMIT = 8;
export const BOT_GMAIL_DEFAULT_REWARD = 14;
export const BOT_BIND_BONUS_INR = 5;
export const BOT_EMAIL_VERIFY_MAX_TRIES = 4;
export const BOT_EMAIL_VERIFY_PAUSE_MS = 15 * 60 * 1000;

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

let cachedFirebaseConfig = null;
function getFirebaseProjectConfig() {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;
  try {
    const raw = fs.readFileSync(path.resolve('firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw);
    cachedFirebaseConfig = {
      apiKey: String(process.env.FIREBASE_WEB_API_KEY || parsed?.apiKey || '').trim(),
      projectId: String(parsed?.projectId || 'onlineearning-cv').trim(),
      databaseId: String(parsed?.firestoreDatabaseId || '(default)').trim(),
    };
    return cachedFirebaseConfig;
  } catch {
    return {
      apiKey: String(process.env.FIREBASE_WEB_API_KEY || '').trim(),
      projectId: 'onlineearning-cv',
      databaseId: '(default)',
    };
  }
}

function getFirebaseWebApiKey() {
  if (process.env.FIREBASE_WEB_API_KEY) return process.env.FIREBASE_WEB_API_KEY.trim();
  return getFirebaseProjectConfig().apiKey;
}

async function persistTelegramBindingWithUserToken({ idToken, uid, binding, fetchImpl = globalThis.fetch }) {
  if (!idToken || !uid || !binding?.telegramUserId) return false;
  const cfg = getFirebaseProjectConfig();
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.databaseId)}/documents`;
  const headers = {
    Authorization: `Bearer ${idToken}`,
    'Content-Type': 'application/json',
  };

  try {
    // 1. Always persist owner-private telegram binding snapshot (allowed cleanly by users/{uid}/private/{docId})
    await fetchImpl(`${baseUrl}/users/${encodeURIComponent(uid)}/private/telegramBinding`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        fields: {
          uid: { stringValue: String(uid) },
          telegramUserId: { stringValue: String(binding.telegramUserId) },
          telegramUsername: { stringValue: String(binding.telegramUsername || '') },
          boundAt: { stringValue: String(binding.boundAt || '') },
          lockSignature: { stringValue: String(binding.lockSignature || '') },
          permanentAccess: { booleanValue: true },
        },
      }),
    }).catch(() => {});

    // 2. Check users/{uid} before setting telegramBound so we honor tgBindLockedOk immutable rule cleanly
    const getRes = await fetchImpl(`${baseUrl}/users/${encodeURIComponent(uid)}`, { headers }).catch(() => null);
    if (!getRes || !getRes.ok) return false;
    const uDoc = await getRes.json().catch(() => null);
    const alreadyBoundInFs = Boolean(uDoc?.fields?.telegramBound?.booleanValue);
    if (alreadyBoundInFs) {
      return true;
    }

    const mask = [
      'isTelegramVerified',
      'telegramBound',
      'telegramUserId',
      'telegramUsername',
      'telegramBoundAt',
      'telegramBindSignature',
    ]
      .map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`)
      .join('&');

    const patchRes = await fetchImpl(`${baseUrl}/users/${encodeURIComponent(uid)}?${mask}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        fields: {
          isTelegramVerified: { booleanValue: true },
          telegramBound: { booleanValue: true },
          telegramUserId: { stringValue: String(binding.telegramUserId) },
          telegramUsername: { stringValue: String(binding.telegramUsername || '') },
          telegramBoundAt: { stringValue: String(binding.boundAt || '') },
          telegramBindSignature: { stringValue: String(binding.lockSignature || '') },
        },
      }),
    }).catch(() => null);
    return Boolean(patchRes && patchRes.ok);
  } catch {
    return false;
  }
}

export function ensureSecurityCollections(db) {
  if (!Array.isArray(db.telegramTesters)) db.telegramTesters = [];
  if (!Array.isArray(db.telegramVerifyLogs)) db.telegramVerifyLogs = [];
  if (!Array.isArray(db.telegramBindCodes)) db.telegramBindCodes = [];
  if (!Array.isArray(db.telegramBindings)) db.telegramBindings = [];
  if (!Array.isArray(db.telegramBindFailures)) db.telegramBindFailures = [];
  if (!Array.isArray(db.telegramEmailSessions)) db.telegramEmailSessions = [];
  if (!Array.isArray(db.telegramEmailSubmissions)) db.telegramEmailSubmissions = [];
  if (!Array.isArray(db.telegramEmailVerifyGuards)) db.telegramEmailVerifyGuards = [];
  if (!Array.isArray(db.telegramBotDailyLogs)) db.telegramBotDailyLogs = [];
  if (!Array.isArray(db.telegramWalletCredits)) db.telegramWalletCredits = [];
  if (!Array.isArray(db.telegramBankAccounts)) db.telegramBankAccounts = [];
  if (!Array.isArray(db.telegramWithdrawals)) db.telegramWithdrawals = [];
}

function deriveEncryptionKey() {
  return crypto.createHash('sha256').update(`oe-cred-aes-v1:${getHmacSecret()}`).digest();
}

export function encryptCredentialSecret(plainText) {
  const raw = String(plainText || '');
  if (!raw) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}.${tag.toString('hex')}.${enc.toString('hex')}`;
}

export function decryptCredentialSecret(cipherBlob) {
  const parts = String(cipherBlob || '').split('.');
  if (parts.length !== 3) return '';
  try {
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const enc = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function sanitizeBotSubmissionForClient(sub, { includeDecryptedPassword = false } = {}) {
  if (!sub || typeof sub !== 'object') return sub;
  const out = {
    id: sub.id,
    uid: sub.uid,
    userName: sub.userName,
    userEmail: sub.userEmail,
    telegramUserId: sub.telegramUserId,
    telegramUsername: sub.telegramUsername,
    taskCode: sub.taskCode,
    taskTitle: sub.taskTitle,
    proofSummary: sub.proofSummary,
    submittedEmail: sub.submittedEmail,
    canonicalEmail: sub.canonicalEmail || canonicalizeGmailAddress(sub.submittedEmail),
    canonicalEmailHash: sub.canonicalEmailHash || '',
    amount: sub.amount,
    status: sub.status,
    syncedToFirestore: Boolean(sub.syncedToFirestore),
    syncedAt: sub.syncedAt || null,
    credentialsPurged: Boolean(sub.credentialsPurged),
    createdAtMs: sub.createdAtMs,
    createdAt: sub.createdAt,
    signature: sub.signature,
  };
  if (includeDecryptedPassword && sub.encryptedPassword) {
    out.submittedPassword = decryptCredentialSecret(sub.encryptedPassword);
  }
  return out;
}

export function purgeCompletedEmailDetails(db, submissionIds = []) {
  ensureSecurityCollections(db);
  const idSet = new Set((submissionIds || []).map(String));
  let purgedCount = 0;
  for (const sub of db.telegramEmailSubmissions) {
    if (idSet.size > 0 && !idSet.has(String(sub.id))) continue;
    const hadSensitive = Boolean(sub.encryptedPassword || sub.submittedPassword || sub.fullName || sub.dob);
    delete sub.encryptedPassword;
    delete sub.submittedPassword;
    delete sub.fullName;
    delete sub.dob;
    if (hadSensitive) {
      sub.credentialsPurged = true;
      sub.credentialsPurgedAt = new Date().toISOString();
      purgedCount += 1;
    }
  }
  return { ok: true, purgedCount };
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
export function normalizeBindCodeInput(rawCode) {
  const clean = String(rawCode || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  if (!clean) return '';
  if (/^[A-F0-9]{4}-[A-F0-9]{4}$/.test(clean)) {
    return `OEBIND-${clean}`;
  }
  if (/^[A-F0-9]{8}$/.test(clean)) {
    return `OEBIND-${clean.slice(0, 4)}-${clean.slice(4, 8)}`;
  }
  return clean;
}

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

  const normalized = normalizeBindCodeInput(rawCode);
  if (!normalized || normalized.length < 8) {
    return {
      ok: false,
      code: 400,
      error: 'Valid Bind Code daalein. Format: /bind OEBIND-XXXX-XXXX (ya Bot me /login email password bhejein).',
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
    lockVersion: 2,
    permanentAccess: true,
    boundVia: 'bind_code',
    lockSignature: signTelegramRecord([matchEntry.uid, tgId, boundAt, 'PERMANENT_LOCK']),
  };

  db.telegramBindings.unshift(binding);
  // Clear failure counter on success
  db.telegramBindFailures = db.telegramBindFailures.filter((f) => String(f.telegramUserId) !== tgId);

  return { ok: true, binding };
}

/**
 * Direct Firebase Website Email+Password login inside Telegram Bot.
 * First-time login automatically & permanently locks Telegram ID <-> Website UID (never logs out).
 */
export async function loginAndBindTelegramUser(
  db,
  { email, password, fromUser, bothJoined, fetchImpl = globalThis.fetch },
  nowMs = Date.now()
) {
  ensureSecurityCollections(db);
  const tgId = String(fromUser?.id || '').trim();
  if (!tgId) return { ok: false, code: 400, error: 'Invalid Telegram user identity.' };

  const failRec = db.telegramBindFailures.find((f) => String(f.telegramUserId) === tgId);
  if (failRec && Number(failRec.lockedUntilMs || 0) > nowMs) {
    const mins = Math.ceil((failRec.lockedUntilMs - nowMs) / 60000);
    return {
      ok: false,
      code: 429,
      error: `🚫 Too many failed login attempts. Wait ${mins} minutes before retrying.`,
    };
  }

  if (!bothJoined) {
    return {
      ok: false,
      code: 403,
      needsVerify: true,
      error: 'Pehle Channel aur Group DONO join & verify karein, uske baad Bot Login karein.',
    };
  }

  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPass = String(password || '');

  // If this Telegram ID is already permanently bound, NEVER log out or switch accounts
  const existingTgBind = getBindingByTelegramId(db, tgId);
  if (existingTgBind) {
    if (!cleanEmail || String(existingTgBind.email || '').toLowerCase() === cleanEmail) {
      return { ok: true, alreadyBound: true, binding: existingTgBind };
    }
    return {
      ok: false,
      code: 409,
      alreadyBound: true,
      binding: existingTgBind,
      error: `🔒 Yeh Telegram ID pehle se ${existingTgBind.email || existingTgBind.uid} se permanently linked hai! Ek baar bind hone par kabhi logout/change nahi hota.`,
    };
  }

  if (!cleanEmail.includes('@') || cleanPass.length < 4) {
    return {
      ok: false,
      code: 400,
      error: 'Format: <code>/login email@gmail.com password</code>',
    };
  }

  const webApiKey = getFirebaseWebApiKey();
  if (!webApiKey) {
    return { ok: false, code: 500, error: 'Firebase authentication key missing on server.' };
  }

  try {
    const res = await fetchImpl(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(webApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          password: cleanPass,
          returnSecureToken: true,
        }),
      }
    );
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.localId) {
      const errCode = String(data?.error?.message || 'INVALID_LOGIN_CREDENTIALS');
      const rec = recordBindFailure(db, tgId, nowMs);
      const rem = Math.max(0, BIND_MAX_FAILURES - rec.timestamps.length);
      return {
        ok: false,
        code: 401,
        error:
          rem > 0
            ? `❌ Website Email ya Password galat hai (${errCode}). ${rem} tries bache hain.`
            : '🚫 5 galat login attempts ke baad 15-min lock activate ho gaya.',
      };
    }

    const uid = String(data.localId);
    const existingUidBind = getBindingByUid(db, uid);
    if (existingUidBind && String(existingUidBind.telegramUserId) !== tgId) {
      return {
        ok: false,
        code: 409,
        alreadyBound: true,
        error: `🔒 Yeh Website account (${cleanEmail}) pehle se kisi aur Telegram ID se permanently bind hai.`,
      };
    }

    const boundAt = new Date(nowMs).toISOString();
    const binding = {
      uid,
      appId: `OE-${uid.slice(0, 6).toUpperCase()}`,
      email: String(data.email || cleanEmail),
      name: String(data.displayName || fromUser?.first_name || 'Member'),
      telegramUserId: tgId,
      telegramUsername: fromUser?.username ? String(fromUser.username) : '',
      telegramFirstName: fromUser?.first_name ? String(fromUser.first_name) : '',
      boundAt,
      bonusAmount: BOT_BIND_BONUS_INR,
      bonusStatus: 'PendingSync',
      bonusCreditedAt: null,
      lockVersion: 2,
      permanentAccess: true,
      boundVia: 'tg_login',
      lockSignature: signTelegramRecord([uid, tgId, boundAt, 'PERMANENT_LOCK']),
    };

    db.telegramBindings.unshift(binding);
    db.telegramBindFailures = db.telegramBindFailures.filter((f) => String(f.telegramUserId) !== tgId);
    if (data.idToken) {
      const persisted = await persistTelegramBindingWithUserToken({
        idToken: String(data.idToken),
        uid,
        binding,
        fetchImpl,
      });
      if (persisted) binding.persistedToFirestore = true;
    }
    return { ok: true, binding };
  } catch (err) {
    return { ok: false, code: 503, error: err?.message || 'Unable to verify Website login right now.' };
  }
}

/**
 * Restores a permanent post-reset binding on Render after server restart using authenticated Website Firestore data.
 */
export function restoreTelegramBindingForUser(
  db,
  {
    uid,
    email = '',
    name = '',
    appId = '',
    telegramUserId = '',
    telegramUsername = '',
    boundAt = '',
    bonusCredited = false,
    lockSignature = '',
  }
) {
  ensureSecurityCollections(db);
  const cleanUid = String(uid || '').trim();
  const cleanTg = String(telegramUserId || '').trim();
  if (!cleanUid || !cleanTg || cleanTg.length < 4) {
    return { ok: false, code: 400, error: 'Valid UID and Telegram User ID required.' };
  }
  const cutoffMs = Date.parse(TG_BIND_RESET_CUTOFF_ISO);
  const boundMs = Date.parse(String(boundAt || ''));
  const hasSig = String(lockSignature || '').trim().length >= 32;
  if (!boundAt || (Number.isFinite(boundMs) ? boundMs < cutoffMs : !hasSig)) {
    return { ok: false, ignoredStale: true, error: 'Stale pre-reset binding not restored.' };
  }

  const byUid = getBindingByUid(db, cleanUid);
  if (byUid) {
    return { ok: true, alreadyPresent: true, binding: byUid };
  }
  const byTg = getBindingByTelegramId(db, cleanTg);
  if (byTg && String(byTg.uid) !== cleanUid) {
    return { ok: false, code: 409, error: 'Telegram ID belongs to another account.' };
  }

  const binding = {
    uid: cleanUid,
    appId: String(appId || ''),
    email: String(email || ''),
    name: String(name || 'Member'),
    telegramUserId: cleanTg,
    telegramUsername: String(telegramUsername || ''),
    telegramFirstName: '',
    boundAt: String(boundAt),
    bonusAmount: BOT_BIND_BONUS_INR,
    bonusStatus: bonusCredited ? 'Credited' : 'PendingSync',
    bonusCreditedAt: bonusCredited ? String(boundAt) : null,
    lockVersion: 2,
    permanentAccess: true,
    boundVia: 'firestore_restore',
    lockSignature:
      String(lockSignature || '') ||
      signTelegramRecord([cleanUid, cleanTg, String(boundAt), 'PERMANENT_LOCK']),
  };
  db.telegramBindings.unshift(binding);
  return { ok: true, restored: true, binding };
}

export function restoreAllBindingsFromFirestore(db, bindingsList = []) {
  ensureSecurityCollections(db);
  let restoredCount = 0;
  for (const item of bindingsList || []) {
    const r = restoreTelegramBindingForUser(db, item || {});
    if (r.restored) restoredCount += 1;
  }
  return { ok: true, restoredCount, totalBindings: db.telegramBindings.length };
}

/**
 * Admin-only removal of existing Telegram <-> Website 1:1 bindings (supports full unbindAll clean slate).
 */
export function unbindTelegramAccount(db, { uid = '', telegramUserId = '', unbindAll = false } = {}) {
  ensureSecurityCollections(db);
  if (unbindAll) {
    const removed = [...db.telegramBindings];
    db.telegramBindings = [];
    db.telegramBindCodes = [];
    db.telegramBindFailures = [];
    db.telegramEmailVerifyGuards = [];
    for (const tester of db.telegramTesters) {
      tester.verifiedBoth = false;
      tester.pendingBindCode = null;
      tester.pendingBindSetAtMs = null;
      tester.awaitingLogin = false;
    }
    return { ok: true, unbindAll: true, removedCount: removed.length, removed };
  }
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
      tester.awaitingLogin = false;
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
  const generated = generateUniqueDotlessGmailIdentity({
    excludeEmails,
    firstNames: FIRST_NAMES,
    lastNames: LAST_NAMES,
    year: 2000,
  });
  return {
    fullName: generated.fullName,
    dob: generated.dob,
    suggestedEmail: generated.suggestedEmail,
    canonicalEmail: generated.canonicalEmail,
    password: generated.password,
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
        Number(s.expiresAtMs || 0) > nowMs &&
        s.suggestedEmail &&
        s.password &&
        isValidGmailFormat(s.suggestedEmail, { forbidDots: true })
    );
    if (active) {
      return { ok: true, session: active, reused: true };
    }
  }

  // Close & scrub older unsubmitted sessions for this TG user
  for (const s of db.telegramEmailSessions) {
    if (String(s.telegramUserId) === String(telegramUserId) && !s.submitted) {
      s.submitted = true;
      s.replaced = true;
      delete s.password;
      delete s.fullName;
      delete s.dob;
    }
  }

  const usedEmails = new Set();
  for (const s of db.telegramEmailSubmissions) {
    if (s.status !== 'Rejected') {
      if (s.submittedEmail) usedEmails.add(canonicalizeGmailAddress(s.submittedEmail));
      if (s.canonicalEmail) usedEmails.add(canonicalizeGmailAddress(s.canonicalEmail));
    }
  }
  for (const ses of db.telegramEmailSessions) {
    if (ses.canonicalEmail) usedEmails.add(canonicalizeGmailAddress(ses.canonicalEmail));
    if (ses.suggestedEmail) usedEmails.add(canonicalizeGmailAddress(ses.suggestedEmail));
  }

  const id = generateTelegramGmailIdentity(usedEmails);
  const session = {
    sessionId: `TGEM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    telegramUserId: String(telegramUserId),
    uid: binding.uid,
    fullName: id.fullName,
    dob: id.dob,
    suggestedEmail: id.suggestedEmail,
    canonicalEmail: id.canonicalEmail,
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

function getOrResetEmailVerifyGuard(db, key, nowMs = Date.now()) {
  ensureSecurityCollections(db);
  const cleanKey = String(key || '').trim();
  let guard = db.telegramEmailVerifyGuards.find((g) => String(g.key) === cleanKey);
  if (!guard) {
    guard = { key: cleanKey, attemptsUsed: 0, pauseUntilMs: 0, updatedAtMs: nowMs };
    db.telegramEmailVerifyGuards.unshift(guard);
    if (db.telegramEmailVerifyGuards.length > 300) {
      db.telegramEmailVerifyGuards = db.telegramEmailVerifyGuards.slice(0, 300);
    }
  }
  if (guard.pauseUntilMs > 0 && nowMs >= guard.pauseUntilMs) {
    guard.attemptsUsed = 0;
    guard.pauseUntilMs = 0;
    guard.updatedAtMs = nowMs;
  }
  return guard;
}

export function getEmailVerifyGuardStatus(db, uidOrTgKey, nowMs = Date.now()) {
  const guard = getOrResetEmailVerifyGuard(db, uidOrTgKey, nowMs);
  const attemptsLeft = Math.max(0, BOT_EMAIL_VERIFY_MAX_TRIES - Number(guard.attemptsUsed || 0));
  const pauseRemainingSec =
    guard.pauseUntilMs > nowMs ? Math.ceil((guard.pauseUntilMs - nowMs) / 1000) : 0;
  return {
    attemptsUsed: Number(guard.attemptsUsed || 0),
    attemptsLeft,
    maxTries: BOT_EMAIL_VERIFY_MAX_TRIES,
    paused: pauseRemainingSec > 0,
    pauseRemainingSec,
    pauseUntilMs: guard.pauseUntilMs || 0,
  };
}

function recordFailedEmailVerifyAttempt(db, key, nowMs = Date.now()) {
  const guard = getOrResetEmailVerifyGuard(db, key, nowMs);
  guard.attemptsUsed = Math.min(BOT_EMAIL_VERIFY_MAX_TRIES, Number(guard.attemptsUsed || 0) + 1);
  guard.updatedAtMs = nowMs;
  if (guard.attemptsUsed >= BOT_EMAIL_VERIFY_MAX_TRIES) {
    guard.pauseUntilMs = nowMs + BOT_EMAIL_VERIFY_PAUSE_MS;
  }
  return getEmailVerifyGuardStatus(db, key, nowMs);
}

function resetEmailVerifyGuard(db, key, nowMs = Date.now()) {
  const guard = getOrResetEmailVerifyGuard(db, key, nowMs);
  guard.attemptsUsed = 0;
  guard.pauseUntilMs = 0;
  guard.updatedAtMs = nowMs;
}

function precheckTelegramEmailSubmission(db, { telegramUserId, binding, customEmail = '' }, nowMs = Date.now()) {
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
      error: 'Koi active Email Task session nahi mila. Niche "📧 Register an Account" button dabakar naya identity generate karein.',
    };
  }

  const elapsedCreateSec = Math.floor((nowMs - Number(session.startedAtMs || 0)) / 1000);
  if (elapsedCreateSec < BOT_GMAIL_MIN_WAIT_SEC) {
    const rem = BOT_GMAIL_MIN_WAIT_SEC - elapsedCreateSec;
    return {
      ok: false,
      code: 429,
      waitSec: rem,
      error: `⏳ Security Creation Timer: ${rem}s wait karein. Pehle Gmail account create karein phir Done dabayein.`,
    };
  }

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
  if (!isValidGmailFormat(finalEmail, { forbidDots: true })) {
    return {
      ok: false,
      code: 400,
      error: 'Valid dotless @gmail.com address daalein (dots allowed nahi hain, e.g. kovenari482917@gmail.com).',
    };
  }

  const canonical = canonicalizeGmailAddress(finalEmail);
  const canonicalHash = hashValue(canonical);
  const dup = db.telegramEmailSubmissions.find((s) => {
    if (s.status === 'Rejected') return false;
    const sCanon = canonicalizeGmailAddress(s.canonicalEmail || s.submittedEmail);
    return sCanon === canonical || (s.canonicalEmailHash && s.canonicalEmailHash === canonicalHash);
  });
  if (dup) {
    return {
      ok: false,
      code: 409,
      error: `🚫 Duplicate Gmail blocked: ${finalEmail} (ya dot-alias) pehle hi submit ho chuka hai.`,
    };
  }

  return { ok: true, session, finalEmail, canonical, canonicalHash };
}

export function submitTelegramEmailTask(
  db,
  { telegramUserId, binding, customEmail = '' },
  nowMs = Date.now()
) {
  const chk = precheckTelegramEmailSubmission(db, { telegramUserId, binding, customEmail }, nowMs);
  if (!chk.ok) return chk;

  const { session, finalEmail, canonical, canonicalHash } = chk;
  const plainPass = String(session.password || '');
  const promptMessageId = session.promptMessageId || null;

  // Mark session complete and immediately scrub unneeded temporary secrets/PII
  session.submitted = true;
  session.submittedAt = new Date(nowMs).toISOString();
  session.canonicalEmail = canonical;
  session.canonicalEmailHash = canonicalHash;
  delete session.password;
  delete session.fullName;
  delete session.dob;
  delete session.suggestedEmail;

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
    canonicalEmail: canonical,
    canonicalEmailHash: canonicalHash,
    encryptedPassword: encryptCredentialSecret(plainPass),
    amount: Number(session.rewardAmount || BOT_GMAIL_DEFAULT_REWARD),
    status: 'Pending',
    syncedToFirestore: false,
    createdAtMs: nowMs,
    createdAt: new Date(nowMs).toISOString(),
    signature: signTelegramRecord([subId, binding.uid, canonical, String(nowMs)]),
  };

  db.telegramEmailSubmissions.unshift(submission);
  if (db.telegramEmailSubmissions.length > 500) {
    db.telegramEmailSubmissions = db.telegramEmailSubmissions.slice(0, 500);
  }

  return {
    ok: true,
    promptMessageId,
    submission: sanitizeBotSubmissionForClient(submission, { includeDecryptedPassword: false }),
  };
}

export async function verifyCreatedEmailWithGuard(
  db,
  { uid, email, fetchImpl = globalThis.fetch },
  nowMs = Date.now()
) {
  ensureSecurityCollections(db);
  const finalEmail = String(email || '').trim().toLowerCase();
  if (!isValidGmailFormat(finalEmail, { forbidDots: true })) {
    return {
      ok: false,
      code: 400,
      error: 'Valid dotless @gmail.com address daalein (dots allowed nahi hain, e.g. kovenari482917@gmail.com).',
    };
  }

  const canonical = canonicalizeGmailAddress(finalEmail);
  const canonicalHash = hashValue(canonical);
  const dup = db.telegramEmailSubmissions.find((s) => {
    if (s.status === 'Rejected') return false;
    const sCanon = canonicalizeGmailAddress(s.canonicalEmail || s.submittedEmail);
    return sCanon === canonical || (s.canonicalEmailHash && s.canonicalEmailHash === canonicalHash);
  });
  if (dup) {
    return {
      ok: false,
      code: 409,
      duplicate: true,
      error: `🚫 Duplicate Gmail blocked: ${finalEmail} (ya dot-alias) pehle hi submit ho chuka hai.`,
    };
  }

  const guardKey = String(uid || '').trim();
  const guardBefore = getEmailVerifyGuardStatus(db, guardKey, nowMs);
  if (guardBefore.paused) {
    const mins = Math.floor(guardBefore.pauseRemainingSec / 60);
    const secs = guardBefore.pauseRemainingSec % 60;
    return {
      ok: false,
      code: 429,
      paused: true,
      attemptsLeft: 0,
      pauseRemainingSec: guardBefore.pauseRemainingSec,
      error: `⏸️ Account verification paused after 4 failed attempts. Wait ${mins}m ${secs}s before trying again.`,
    };
  }

  const apiCheck = await verifyEmailExistsViaApi(finalEmail, { db, fetchImpl });
  if (!apiCheck.configured && apiCheck.notConfigured) {
    return {
      ok: false,
      code: 503,
      notConfigured: true,
      error: apiCheck.error || 'Email verification API is not configured yet by Admin.',
    };
  }

  if (!apiCheck.ok) {
    return {
      ok: false,
      code: apiCheck.status || 502,
      retryable: true,
      error: `⚠️ Verification service busy: ${apiCheck.error || 'Please try again in a few seconds.'}`,
    };
  }

  if (apiCheck.configured && !apiCheck.exists) {
    const after = recordFailedEmailVerifyAttempt(db, guardKey, nowMs);
    const tryText =
      after.attemptsLeft > 0
        ? `${after.attemptsLeft} ${after.attemptsLeft === 1 ? 'try' : 'tries'} left before a 15-min pause.`
        : '0 tries left — 15-min pause activated to protect API quota.';
    return {
      ok: false,
      code: 422,
      accountNotCreated: true,
      attemptsLeft: after.attemptsLeft,
      paused: after.paused,
      error: `🚫 This account isn't created yet. Finish registering it, then tap Done/Submit.\n\n${tryText}`,
    };
  }

  resetEmailVerifyGuard(db, guardKey, nowMs);
  return {
    ok: true,
    exists: true,
    configured: apiCheck.configured,
    finalEmail,
    canonicalEmail: canonical,
    canonicalHash,
  };
}

/**
 * Full Telegram & Mini App pre-submit pipeline:
 * 1. Cheap local/rate/canonical-duplicate validation (preserves API quota)
 * 2. Strict 4-attempt limit + 15-minute cooldown lock + external API check
 * 3. Post-creation temporary secret cleanup & encrypted retention
 */
export async function validateAndSubmitTelegramEmailTask(
  db,
  { telegramUserId, binding, customEmail = '', fetchImpl = globalThis.fetch },
  nowMs = Date.now()
) {
  const pre = precheckTelegramEmailSubmission(db, { telegramUserId, binding, customEmail }, nowMs);
  if (!pre.ok) return pre;

  const verifyCheck = await verifyCreatedEmailWithGuard(
    db,
    { uid: String(binding?.uid || telegramUserId), email: pre.finalEmail, fetchImpl },
    nowMs
  );
  if (!verifyCheck.ok) return verifyCheck;

  return submitTelegramEmailTask(db, { telegramUserId, binding, customEmail }, nowMs);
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
  const deletedPromptIds = [];
  for (const s of db.telegramEmailSessions) {
    if (String(s.telegramUserId) === String(telegramUserId) && String(s.uid) === String(uid) && !s.submitted) {
      s.submitted = true;
      s.cancelled = true;
      if (s.promptMessageId) deletedPromptIds.push(s.promptMessageId);
      delete s.password;
      delete s.fullName;
      delete s.dob;
      delete s.suggestedEmail;
      cancelledCount += 1;
    }
  }
  return { ok: true, cancelledCount, deletedPromptIds };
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

/**
 * Idempotently credits a confirmed PAID Telegram payment order into the gateway wallet ledger
 * so both Telegram Bot Balance and Admin -> Firestore User Wallet sync stay accurate without double-crediting.
 */
export function creditPaidTelegramOrder(db, order, nowMs = Date.now()) {
  ensureSecurityCollections(db);
  if (!order || order.status !== 'PAID') {
    return { ok: false, credited: false, amount: 0 };
  }
  const meta = order.metadata || {};
  const isTelegramOrder =
    meta.purpose === 'payment_receive' ||
    meta.channel === 'telegram_bot' ||
    String(order.deviceId || '').startsWith('TG_');
  if (!isTelegramOrder) {
    return { ok: false, credited: false, amount: 0 };
  }

  let tgId = String(meta.telegramUserId || '').trim();
  if (!tgId && String(order.deviceId || '').startsWith('TG_')) {
    tgId = String(order.deviceId).replace(/^TG_/, '').trim();
  }
  let uid = String(meta.userId || '').trim();
  if (!uid && tgId) {
    uid = String(getBindingByTelegramId(db, tgId)?.uid || '').trim();
  }
  if (!tgId && uid) {
    tgId = String(getBindingByUid(db, uid)?.telegramUserId || '').trim();
  }

  const existing = db.telegramWalletCredits.find((c) => c.orderId === order.orderId);
  if (existing) {
    if (!existing.uid && uid) existing.uid = uid;
    if (!existing.telegramUserId && tgId) existing.telegramUserId = tgId;
    if (order.claimedUtr && !existing.utr) existing.utr = order.claimedUtr;
    order.creditedToWallet = true;
    order.creditedAt = order.creditedAt || existing.createdAt;
    return {
      ok: true,
      alreadyCredited: true,
      credited: false,
      credit: existing,
      amount: Number(existing.amount || 0),
    };
  }

  const rawAmt = Number(order.baseAmount ?? order.amount ?? 0);
  const creditAmt = Math.round((Number.isFinite(rawAmt) && rawAmt > 0 ? rawAmt : Number(order.amount || 0)) * 100) / 100;
  if (creditAmt <= 0) {
    return { ok: false, credited: false, amount: 0 };
  }

  const nowIso = new Date(nowMs).toISOString();
  const credit = {
    id: `TGPAY_${order.orderId}`,
    orderId: order.orderId,
    uid,
    telegramUserId: tgId,
    amount: creditAmt,
    paidAmount: Math.round(Number(order.amount || creditAmt) * 100) / 100,
    utr: String(order.claimedUtr || ''),
    transactionId: String(order.transactionId || ''),
    status: 'Credited',
    walletSyncedToFirestore: false,
    syncedAt: null,
    createdAtMs: nowMs,
    createdAt: order.paidAt || nowIso,
    signature: signTelegramRecord(['TGPAY', order.orderId, uid || tgId, String(creditAmt)]),
  };

  db.telegramWalletCredits.unshift(credit);
  if (db.telegramWalletCredits.length > 500) {
    db.telegramWalletCredits = db.telegramWalletCredits.slice(0, 500);
  }
  order.creditedToWallet = true;
  order.creditedAt = nowIso;

  return { ok: true, alreadyCredited: false, credited: true, credit, amount: creditAmt };
}

/**
 * Signs a short-lived (24h) Telegram Mini App URL session token tied strictly to tgUser.id
 * so clicking `Withdraw` inside any Telegram client syncs purely by Telegram ID without email/password login.
 */
export function createMiniAppAccessToken({ tgUser, botToken, nowSec = Math.floor(Date.now() / 1000) }) {
  const tgUid = String(tgUser?.id || '').trim();
  const cleanToken = String(botToken || '').trim();
  if (!tgUid || !cleanToken) return null;
  const key = crypto.createHmac('sha256', 'oe-tg-mini-app-v1').update(cleanToken).digest();
  const sig = crypto.createHmac('sha256', key).update(`${tgUid}:${nowSec}`).digest('hex').slice(0, 32);
  return {
    tgUid,
    tgTs: String(nowSec),
    tgSig: sig,
    tgName: String(tgUser?.first_name || '').trim().slice(0, 48),
    tgUsername: String(tgUser?.username || '').trim().slice(0, 48),
  };
}

export function verifyMiniAppAccessToken(
  tokenPayload,
  botToken,
  nowSec = Math.floor(Date.now() / 1000)
) {
  const tgUid = String(tokenPayload?.tgUid || '').trim();
  const tgTs = Number(tokenPayload?.tgTs || 0);
  const tgSig = String(tokenPayload?.tgSig || '').trim().toLowerCase();
  const cleanToken = String(botToken || '').trim();
  if (!tgUid || !tgTs || !tgSig || !cleanToken) {
    return { ok: false, code: 401, error: 'Missing Telegram Mini App session token.' };
  }
  if (nowSec - tgTs > 86400 || tgTs - nowSec > 300) {
    return { ok: false, code: 401, error: 'Expired Telegram Mini App session. Reopen from Telegram Bot.' };
  }
  const key = crypto.createHmac('sha256', 'oe-tg-mini-app-v1').update(cleanToken).digest();
  const expected = crypto.createHmac('sha256', key).update(`${tgUid}:${tgTs}`).digest('hex').slice(0, 32);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(tgSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, code: 403, error: 'Invalid Telegram Mini App session token.' };
  }
  return {
    ok: true,
    tgUser: {
      id: Number(tgUid) || tgUid,
      first_name: String(tokenPayload?.tgName || '').trim(),
      username: String(tokenPayload?.tgUsername || '').trim(),
    },
    authDate: tgTs,
  };
}

/**
 * Computes live Telegram Bot wallet breakdown (Bind Bonus, UPI Added Balance, Gmail Earnings, and Withdrawals).
 */
export function getTelegramBotWalletSummary(db, { uid = '', telegramUserId = '' } = {}) {
  ensureSecurityCollections(db);
  const strUid = String(uid || '').trim();
  const strTgId = String(telegramUserId || '').trim();

  // Backfill any PAID telegram orders missing a credit record
  for (const ord of db.orders || []) {
    if (ord.status === 'PAID' && !ord.creditedToWallet) {
      creditPaidTelegramOrder(db, ord);
    }
  }

  const myCredits = db.telegramWalletCredits.filter((c) => {
    if (c.status === 'Reversed') return false;
    if (strUid && String(c.uid || '') === strUid) return true;
    if (strTgId && String(c.telegramUserId || '') === strTgId) return true;
    return false;
  });

  const addedBalance = Math.round(myCredits.reduce((s, c) => s + Number(c.amount || 0), 0) * 100) / 100;
  const unsyncedCredits = myCredits.filter((c) => !c.walletSyncedToFirestore && c.uid);

  const mySubs = db.telegramEmailSubmissions.filter((s) =>
    strUid ? String(s.uid) === strUid : strTgId ? String(s.telegramUserId) === strTgId : false
  );
  const approvedTaskAmt =
    Math.round(mySubs.filter((s) => s.status === 'Approved').reduce((a, b) => a + Number(b.amount || 0), 0) * 100) / 100;
  const pendingTaskAmt =
    Math.round(mySubs.filter((s) => s.status === 'Pending').reduce((a, b) => a + Number(b.amount || 0), 0) * 100) / 100;

  const binding =
    (strTgId ? db.telegramBindings.find((b) => String(b.telegramUserId) === strTgId) : null) ||
    (strUid ? db.telegramBindings.find((b) => String(b.uid) === strUid) : null);
  const bindBonusAmt = binding?.bonusStatus === 'Credited' ? BOT_BIND_BONUS_INR : 0;

  const myWds = (db.telegramWithdrawals || []).filter((w) =>
    (strTgId && String(w.telegramUserId || '') === strTgId) || (strUid && String(w.uid || '') === strUid)
  );
  const activeWds = myWds.filter((w) => w.status !== 'Rejected');
  const settledWdTotal =
    Math.round(activeWds.reduce((sum, w) => sum + Number(w.totalDeducted ?? w.amount ?? 0), 0) * 100) / 100;
  const pendingWdHold =
    Math.round(
      myWds
        .filter((w) => w.status === 'Pending')
        .reduce((sum, w) => sum + Number(w.totalDeducted ?? w.amount ?? 0), 0) * 100
    ) / 100;

  const grossAvailable = addedBalance + approvedTaskAmt + bindBonusAmt;
  const availableBalance = Math.max(0, Math.round((grossAvailable - settledWdTotal) * 100) / 100);
  const pendingAmt = Math.round((pendingTaskAmt + pendingWdHold) * 100) / 100;

  return {
    addedBalance,
    approvedTaskAmt,
    bindBonusAmt,
    withdrawnTotal: settledWdTotal,
    pendingWdHold,
    availableBalance,
    pendingAmt,
    paidDepositsCount: myCredits.length,
    credits: myCredits.slice(0, 20),
    unsyncedCredits,
  };
}

export function getTelegramMiniAppWithdrawals(db, { telegramUserId = '', uid = '' } = {}) {
  ensureSecurityCollections(db);
  const strTgId = String(telegramUserId || '').trim();
  const strUid = String(uid || '').trim();
  return (db.telegramWithdrawals || [])
    .filter(
      (w) =>
        (strTgId && String(w.telegramUserId || '') === strTgId) ||
        (strUid && String(w.uid || '') === strUid)
    )
    .slice(0, 30);
}

export function getTelegramMiniAppBank(db, { telegramUserId = '', uid = '' } = {}) {
  ensureSecurityCollections(db);
  const strTgId = String(telegramUserId || '').trim();
  const strUid = String(uid || '').trim();
  return (
    (db.telegramBankAccounts || []).find(
      (b) =>
        (strTgId && String(b.telegramUserId || '') === strTgId) ||
        (strUid && String(b.uid || '') === strUid)
    ) || null
  );
}

export function saveTelegramMiniAppBank(
  db,
  { telegramUserId = '', uid = '', bankName = '', bankHolder = '', bankAccount = '', bankIfsc = '' }
) {
  ensureSecurityCollections(db);
  const strTgId = String(telegramUserId || '').trim();
  const strUid = String(uid || '').trim();
  if (!strTgId && !strUid) {
    return { ok: false, code: 400, error: 'Telegram ID missing.' };
  }
  const cleanName = String(bankName || '').trim().slice(0, 80);
  const cleanHolder = String(bankHolder || '').trim().slice(0, 80);
  const cleanAccount = String(bankAccount || '').replace(/\s+/g, '').slice(0, 32);
  const cleanIfsc = String(bankIfsc || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11);

  if (!cleanHolder || cleanAccount.length < 6 || cleanIfsc.length !== 11) {
    return {
      ok: false,
      code: 400,
      error: 'Valid Bank Holder Name, Account No, aur 11-character IFSC code daalein.',
    };
  }

  const nowIso = new Date().toISOString();
  const next = {
    telegramUserId: strTgId,
    uid: strUid,
    bankName: cleanName || 'Indian Bank Transfer',
    bankHolder: cleanHolder,
    bankAccount: cleanAccount,
    bankIfsc: cleanIfsc,
    updatedAt: nowIso,
  };
  const idx = db.telegramBankAccounts.findIndex(
    (b) =>
      (strTgId && String(b.telegramUserId || '') === strTgId) ||
      (strUid && String(b.uid || '') === strUid)
  );
  if (idx >= 0) db.telegramBankAccounts[idx] = next;
  else db.telegramBankAccounts.unshift(next);
  return { ok: true, bankAccount: next };
}

export function requestTelegramMiniAppWithdrawal(
  db,
  {
    telegramUserId = '',
    uid = '',
    tgUsername = '',
    tgFirstName = '',
    bankName = '',
    bankHolder = '',
    bankAccount = '',
    bankIfsc = '',
    amount,
  }
) {
  ensureSecurityCollections(db);
  const strTgId = String(telegramUserId || '').trim();
  const strUid = String(uid || '').trim();
  if (!strTgId && !strUid) {
    return { ok: false, code: 401, error: 'Telegram ID not detected. Reopen from Bot.' };
  }

  const bankRes = saveTelegramMiniAppBank(db, {
    telegramUserId: strTgId,
    uid: strUid,
    bankName,
    bankHolder,
    bankAccount,
    bankIfsc,
  });
  if (!bankRes.ok) return bankRes;
  const savedBank = bankRes.bankAccount;

  const numAmt = Math.round(Number(amount || 0) * 100) / 100;
  if (!Number.isFinite(numAmt) || numAmt < 25) {
    return { ok: false, code: 400, error: 'Minimum Bank withdrawal ₹25 hai.' };
  }
  if (![25, 50, 75, 100].includes(numAmt) && numAmt <= 100) {
    return { ok: false, code: 400, error: '₹25 / ₹50 / ₹75 / ₹100 chunein ya ₹100 se zyada custom amount daalein.' };
  }

  const taxAmount = Math.round(numAmt * 25) / 100;
  const totalDeducted = Math.round((numAmt + taxAmount) * 100) / 100;
  const walletBefore = getTelegramBotWalletSummary(db, { uid: strUid, telegramUserId: strTgId });
  if (walletBefore.availableBalance + 0.001 < totalDeducted) {
    return {
      ok: false,
      code: 400,
      error: `Insufficient Telegram Balance! ₹${totalDeducted.toFixed(2)} chahiye (Payout ₹${numAmt} + ₹${taxAmount.toFixed(2)} tax). Available: ₹${walletBefore.availableBalance.toFixed(2)}`,
    };
  }

  const nowMs = Date.now();
  const id = `TGWD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const requestedAt = new Date(nowMs).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const record = {
    id,
    telegramUserId: strTgId,
    uid: strUid,
    tgUsername: String(tgUsername || '').trim(),
    userName: String(tgFirstName || savedBank.bankHolder || `TG ${strTgId}`),
    method: 'Bank',
    destination: `${savedBank.bankName} | ${savedBank.bankHolder} | A/C ${savedBank.bankAccount} | IFSC ${savedBank.bankIfsc}`,
    bankName: savedBank.bankName,
    bankHolder: savedBank.bankHolder,
    bankAccount: savedBank.bankAccount,
    bankIfsc: savedBank.bankIfsc,
    amount: numAmt,
    taxAmount,
    totalDeducted,
    status: 'Pending',
    requestedAt,
    requestedAtMs: nowMs,
  };

  db.telegramWithdrawals.unshift(record);
  if (db.telegramWithdrawals.length > 500) {
    db.telegramWithdrawals = db.telegramWithdrawals.slice(0, 500);
  }

  const botWallet = getTelegramBotWalletSummary(db, { uid: strUid, telegramUserId: strTgId });
  const withdrawals = getTelegramMiniAppWithdrawals(db, { telegramUserId: strTgId, uid: strUid });
  return {
    ok: true,
    withdrawal: record,
    bankAccount: savedBank,
    botWallet,
    withdrawals,
  };
}

export function resolveTelegramMiniAppWithdrawal(db, { id, status, adminNote = '' }) {
  ensureSecurityCollections(db);
  const wd = (db.telegramWithdrawals || []).find((w) => String(w.id) === String(id));
  if (!wd) return { ok: false, code: 404, error: 'Telegram withdrawal not found.' };
  if (status !== 'Paid' && status !== 'Rejected') {
    return { ok: false, code: 400, error: 'Status must be Paid or Rejected.' };
  }
  wd.status = status;
  wd.reviewedAt = new Date().toISOString();
  if (adminNote) wd.adminNote = String(adminNote).slice(0, 200);
  return { ok: true, withdrawal: wd };
}
