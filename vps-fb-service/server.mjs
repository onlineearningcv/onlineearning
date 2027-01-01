import 'dotenv/config';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import {
  computeProofHashes,
  createJsonStore,
  decodeBase64Image,
  generateGuidedFbSession,
  hammingDistanceHex64,
  normalizeFacebookProfileUrl,
} from './fbEngine.mjs';

let sharpMod = null;
try {
  const m = await import('sharp');
  sharpMod = m.default || m;
} catch {
  sharpMod = null;
}

const PORT = Number(process.env.PORT) || 4100;
const DATA_DIR = process.env.FB_VPS_DATA_DIR || path.resolve('data');
const API_KEY = String(process.env.VPS_API_KEY || '').trim();
const META_ACCESS_TOKEN = String(process.env.META_ACCESS_TOKEN || '').trim();

if (!API_KEY && process.env.OE_NO_LISTEN !== '1') {
  console.warn('[fb-vps] WARNING: VPS_API_KEY is empty in .env — set a strong VPS_API_KEY immediately!');
}

const store = createJsonStore(DATA_DIR);
const app = express();
app.use(cors());
app.use(express.json({ limit: '8mb' }));

function requireVpsKey(req, res, next) {
  const expected = String(process.env.VPS_API_KEY || API_KEY || '').trim();
  if (!expected) {
    return res.status(503).json({ ok: false, error: 'VPS_API_KEY not configured on server.' });
  }
  const provided = String(req.headers['x-api-key'] || '').trim();
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized VPS API Key' });
  }
  return next();
}

const CHECK_MAX_TRIES = 4;
const CHECK_PAUSE_MS = 15 * 60 * 1000;

app.get('/health', (_req, res) => {
  const db = store.read();
  return res.json({
    ok: true,
    service: 'oe-fb-vps-service',
    port: PORT,
    sharpEnabled: Boolean(sharpMod),
    metaGraphEnabled: Boolean(process.env.META_ACCESS_TOKEN || META_ACCESS_TOKEN),
    cpus: os.cpus()?.length || 0,
    memTotalGb: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
    memFreeGb: Math.round((os.freemem() / 1024 ** 3) * 10) / 10,
    payoutTier: '₹5–₹9 per verified Facebook account',
    counts: {
      sessions: db.sessions.length,
      submittedProfiles: db.submittedProfiles.length,
      proofHashes: db.proofHashes.length,
    },
    stats: db.stats,
  });
});

// 1. Issue guided profile credentials + strong password
app.post('/api/fb-task/session', requireVpsKey, (req, res) => {
  const uid = String(req.body?.uid || '').trim();
  if (!uid) return res.status(400).json({ ok: false, error: 'uid is required.' });
  const db = store.read();
  const session = generateGuidedFbSession({
    uid,
    channel: String(req.body?.channel || 'web'),
  });
  db.sessions.unshift(session);
  if (db.sessions.length > 500) db.sessions = db.sessions.slice(0, 500);
  db.stats.sessionsIssued = Number(db.stats.sessionsIssued || 0) + 1;
  store.write(db);
  return res.status(201).json({ ok: true, session });
});

// 2. Canonicalize profile link, block duplicates & rate-limit abuse (4 tries max)
app.post('/api/fb-task/check-profile', requireVpsKey, async (req, res) => {
  const uid = String(req.body?.uid || 'anon').trim();
  const rawUrl = String(req.body?.profileUrl || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();

  const db = store.read();
  const now = Date.now();
  const guard = db.guards[uid] || { failures: 0, pausedUntilMs: 0 };
  if (guard.pausedUntilMs > now) {
    const minsLeft = Math.max(1, Math.ceil((guard.pausedUntilMs - now) / 60000));
    return res.status(429).json({
      ok: false,
      paused: true,
      triesLeft: 0,
      error: `Too many invalid attempts. Wait ${minsLeft} min before checking again.`,
    });
  }
  if (guard.pausedUntilMs && guard.pausedUntilMs <= now) {
    guard.failures = 0;
    guard.pausedUntilMs = 0;
  }

  const norm = normalizeFacebookProfileUrl(rawUrl);
  if (!norm.valid) {
    guard.failures += 1;
    const triesLeft = Math.max(0, CHECK_MAX_TRIES - guard.failures);
    if (guard.failures >= CHECK_MAX_TRIES) {
      guard.pausedUntilMs = now + CHECK_PAUSE_MS;
    }
    db.guards[uid] = guard;
    store.write(db);
    return res.status(400).json({
      ok: false,
      triesLeft,
      paused: triesLeft === 0,
      error: `${norm.error} (${triesLeft} tries left before 15-min pause)`,
    });
  }

  const dupProfile = db.submittedProfiles.find(
    (p) =>
      p.canonicalKey === norm.canonicalKey ||
      (email && p.email && p.email === email)
  );
  if (dupProfile) {
    db.stats.blockedDuplicates = Number(db.stats.blockedDuplicates || 0) + 1;
    store.write(db);
    return res.status(409).json({
      ok: false,
      duplicate: true,
      canonicalUrl: norm.canonicalUrl,
      error: 'Duplicate detected: This Facebook profile or email has already been submitted.',
    });
  }

  // Optional live Graph API verification if Admin set META_ACCESS_TOKEN
  let graphStatus = 'local_format_verified';
  const token = String(process.env.META_ACCESS_TOKEN || META_ACCESS_TOKEN || '').trim();
  if (token && norm.handleOrId) {
    try {
      const gRes = await fetch(
        `https://graph.facebook.com/v20.0/${encodeURIComponent(norm.handleOrId)}?fields=id,name&access_token=${encodeURIComponent(token)}`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (gRes.ok) graphStatus = 'meta_graph_verified';
      else graphStatus = 'meta_graph_unconfirmed';
    } catch {
      graphStatus = 'meta_graph_unreachable';
    }
  }

  // Reset guard on success
  db.guards[uid] = { failures: 0, pausedUntilMs: 0 };
  if (req.body?.commit === true) {
    db.submittedProfiles.unshift({
      uid,
      canonicalKey: norm.canonicalKey,
      canonicalUrl: norm.canonicalUrl,
      handleOrId: norm.handleOrId,
      email: email || null,
      status: 'Pending',
      createdAt: new Date(now).toISOString(),
    });
    if (db.submittedProfiles.length > 5000) {
      db.submittedProfiles = db.submittedProfiles.slice(0, 5000);
    }
  }
  store.write(db);

  return res.json({
    ok: true,
    canonicalUrl: norm.canonicalUrl,
    canonicalKey: norm.canonicalKey,
    profileType: norm.profileType,
    handleOrId: norm.handleOrId,
    graphStatus,
  });
});

// 3. Screenshot Proof Deduplication (SHA-256 + Perceptual dHash) & WebP Optimization
app.post('/api/fb-task/verify-proof', requireVpsKey, async (req, res) => {
  const uid = String(req.body?.uid || 'anon').trim();
  const decoded = decodeBase64Image(req.body?.imageDataUrl);
  if (!decoded.ok) {
    return res.status(400).json({ ok: false, error: decoded.error });
  }

  const hashes = await computeProofHashes(decoded.buffer, sharpMod);
  const db = store.read();

  const matched = db.proofHashes.find((h) => {
    if (h.sha256 === hashes.sha256) return true;
    if (h.dhashHex && hashes.dhashHex) {
      return hammingDistanceHex64(h.dhashHex, hashes.dhashHex) <= 5;
    }
    return false;
  });

  if (matched) {
    db.stats.blockedDuplicates = Number(db.stats.blockedDuplicates || 0) + 1;
    store.write(db);
    return res.status(409).json({
      ok: false,
      duplicateScreenshot: true,
      error: 'Duplicate screenshot detected! Upload a fresh screenshot from this account.',
    });
  }

  db.proofHashes.unshift({
    uid,
    sha256: hashes.sha256,
    dhashHex: hashes.dhashHex,
    createdAt: new Date().toISOString(),
  });
  if (db.proofHashes.length > 5000) db.proofHashes = db.proofHashes.slice(0, 5000);
  store.write(db);

  return res.json({
    ok: true,
    sha256: hashes.sha256,
    dhashHex: hashes.dhashHex,
    width: hashes.width,
    height: hashes.height,
    bytes: hashes.bytes,
    optimizedDataUrl: hashes.optimizedDataUrl,
  });
});

app.get('/api/fb-task/stats', requireVpsKey, (_req, res) => {
  const db = store.read();
  return res.json({
    ok: true,
    stats: db.stats,
    recentProfiles: db.submittedProfiles.slice(0, 30),
  });
});

export { app as fbVpsApp };

if (process.env.OE_NO_LISTEN !== '1') {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[oe-fb-vps] Running on http://0.0.0.0:${PORT} (sharp=${Boolean(sharpMod)})`);
  });
}
