import crypto from 'node:crypto';

export const FREE_SPINS_COUNT = 3;
export const SPIN_COLLECT_THRESHOLD_INR = 100;
export const MIN_VALID_REFERRALS_FOR_COLLECT = 20;

export const SPIN_SEGMENTS = [
  { id: 'seg_5', label: '₹5', amount: 5, weight: 28, color: '#0ea5e9' },
  { id: 'seg_10', label: '₹10', amount: 10, weight: 24, color: '#8b5cf6' },
  { id: 'seg_8', label: '₹8', amount: 8, weight: 18, color: '#10b981' },
  { id: 'seg_15', label: '₹15', amount: 15, weight: 12, color: '#f59e0b' },
  { id: 'seg_12', label: '₹12', amount: 12, weight: 10, color: '#ec4899' },
  { id: 'seg_20', label: '₹20', amount: 20, weight: 5, color: '#ef4444' },
  { id: 'seg_7', label: '₹7', amount: 7, weight: 2, color: '#14b8a6' },
  { id: 'seg_25', label: '₹25', amount: 25, weight: 1, color: '#6366f1' },
];

/**
 * @param {string} kind
 * @param {string} rawValue
 * @param {string} [secret]
 * @returns {string | null}
 */
export function hashPrivacySignal(kind, rawValue, secret = 'oe-antiabuse-salt-v1') {
  const clean = String(rawValue || '').trim().toLowerCase();
  if (!clean) return null;
  return crypto
    .createHmac('sha256', String(secret || 'oe-antiabuse-salt-v1'))
    .update(`${kind}:${clean}`)
    .digest('hex')
    .slice(0, 32);
}

export function ensureSpinCollections(db) {
  if (!Array.isArray(db.spinProfiles)) db.spinProfiles = [];
  if (!Array.isArray(db.spinAppeals)) db.spinAppeals = [];
  if (!Array.isArray(db.streakProfiles)) db.streakProfiles = [];
  return db;
}

/**
 * Fairness-first server anti-abuse evaluation:
 * - Hashes IP/device/optional biometric signatures before association checks.
 * - NEVER blocks legitimate users on a single IP or single device identifier alone
 *   (shared Wi-Fi/carrier NAT / family devices are marked REVIEW_REQUIRED with Appeal path).
 * - Escalates to HOLD_PENDING_APPEAL only on repeated multi-signal collisions or biometric face collision.
 */
/**
 * @param {any} db
 * @param {{ uid: string; ipHash?: string | null; deviceHash?: string | null; faceHash?: string | null }} params
 */
export function evaluateSpinAbuseRisk(db, { uid, ipHash = null, deviceHash = null, faceHash = null }) {
  ensureSpinCollections(db);
  const existingProfile = db.spinProfiles.find((p) => p.uid === uid);
  if (existingProfile?.reviewState === 'CLEARED_BY_ADMIN') {
    return {
      reviewState: 'CLEARED_BY_ADMIN',
      reasons: [],
      ipSharedAccounts: 0,
      deviceSharedAccounts: 0,
      faceSharedAccounts: 0,
      canCollect: true,
    };
  }

  const allIps = new Set([...(existingProfile?.ipHashes || []), ...(ipHash ? [ipHash] : [])]);
  const allDevs = new Set([...(existingProfile?.deviceHashes || []), ...(deviceHash ? [deviceHash] : [])]);
  const allFaces = new Set([...(existingProfile?.faceHashes || []), ...(faceHash ? [faceHash] : [])]);

  const otherProfiles = db.spinProfiles.filter((p) => p.uid !== uid && p.reviewState !== 'CLEARED_BY_ADMIN');
  const ipMatches = allIps.size > 0 ? otherProfiles.filter((p) => (p.ipHashes || []).some((x) => allIps.has(x))) : [];
  const deviceMatches = allDevs.size > 0 ? otherProfiles.filter((p) => (p.deviceHashes || []).some((x) => allDevs.has(x))) : [];
  const faceMatches = allFaces.size > 0 ? otherProfiles.filter((p) => (p.faceHashes || []).some((x) => allFaces.has(x))) : [];

  const reasons = [];
  if (ipMatches.length > 0) {
    reasons.push(`Same network IP observed on ${ipMatches.length + 1} accounts`);
  }
  if (deviceMatches.length > 0) {
    reasons.push(`Same device identifier observed on ${deviceMatches.length + 1} accounts`);
  }
  if (faceMatches.length > 0) {
    reasons.push(`Biometric face signature closely matched another account`);
  }

  // Confirmed abuse hold only when biometric face collides OR >=2 independent signals collide across multiple accounts
  const hasCombinedDeviceAndIpCollision = ipMatches.length >= 2 && deviceMatches.length >= 1;
  const hasRepeatedDeviceCluster = deviceMatches.length >= 2;

  let reviewState = 'CLEAN';
  let canCollect = true;

  if (faceMatches.length > 0 || hasCombinedDeviceAndIpCollision || hasRepeatedDeviceCluster) {
    reviewState = 'HOLD_PENDING_APPEAL';
    canCollect = false;
  } else if (ipMatches.length > 0 || deviceMatches.length > 0) {
    // Non-blocking warning/review state when only IP or single shared device appears!
    reviewState = 'REVIEW_REQUIRED';
    canCollect = true;
  }

  return {
    reviewState,
    reasons,
    ipSharedAccounts: ipMatches.length,
    deviceSharedAccounts: deviceMatches.length,
    faceSharedAccounts: faceMatches.length,
    canCollect,
  };
}

/**
 * @param {any} db
 * @param {{ uid: string; validReferrals?: number; ipHash?: string | null; deviceHash?: string | null; faceHash?: string | null; consentAccepted?: boolean }} opts
 */
export function getOrCreateSpinProfile(db, { uid, validReferrals = 0, ipHash = null, deviceHash = null, faceHash = null, consentAccepted = false }) {
  ensureSpinCollections(db);
  let profile = db.spinProfiles.find((p) => p.uid === uid);
  const nowIso = new Date().toISOString();
  if (!profile) {
    profile = {
      uid,
      freeSpins: FREE_SPINS_COUNT,
      validReferrals: Math.max(0, Math.floor(Number(validReferrals) || 0)),
      spinsUsed: 0,
      pendingSpinBalance: 0,
      totalSpinWon: 0,
      totalSpinCollected: 0,
      history: [],
      collectClaims: [],
      ipHashes: ipHash ? [ipHash] : [],
      deviceHashes: deviceHash ? [deviceHash] : [],
      faceHashes: faceHash && consentAccepted ? [faceHash] : [],
      biometricConsentAccepted: Boolean(consentAccepted),
      reviewState: 'CLEAN',
      flagReasons: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.spinProfiles.push(profile);
  } else {
    profile.validReferrals = Math.max(
      profile.validReferrals || 0,
      Math.max(0, Math.floor(Number(validReferrals) || 0))
    );
    if (ipHash && !profile.ipHashes.includes(ipHash)) profile.ipHashes.push(ipHash);
    if (deviceHash && !profile.deviceHashes.includes(deviceHash)) profile.deviceHashes.push(deviceHash);
    if (consentAccepted) profile.biometricConsentAccepted = true;
    if (faceHash && profile.biometricConsentAccepted && !profile.faceHashes.includes(faceHash)) {
      profile.faceHashes.push(faceHash);
    }
    profile.updatedAt = nowIso;
  }

  const risk = evaluateSpinAbuseRisk(db, { uid, ipHash, deviceHash, faceHash: consentAccepted ? faceHash : null });
  if (profile.reviewState !== 'CLEARED_BY_ADMIN') {
    if (profile.reviewState !== 'HOLD_PENDING_APPEAL' || risk.reviewState === 'HOLD_PENDING_APPEAL') {
      profile.reviewState = risk.reviewState;
      profile.flagReasons = Array.from(new Set([...(profile.flagReasons || []), ...risk.reasons]));
    }
  }

  const totalSpinsGranted = FREE_SPINS_COUNT + profile.validReferrals;
  const spinsRemaining = Math.max(0, totalSpinsGranted - (profile.spinsUsed || 0));
  const thresholdMet = (profile.pendingSpinBalance || 0) >= SPIN_COLLECT_THRESHOLD_INR;
  const referralsMet = profile.validReferrals >= MIN_VALID_REFERRALS_FOR_COLLECT;
  const blockedByAbuseHold = profile.reviewState === 'HOLD_PENDING_APPEAL';

  return {
    profile,
    summary: {
      uid: profile.uid,
      freeSpinsGranted: FREE_SPINS_COUNT,
      validReferrals: profile.validReferrals,
      referralSpinsGranted: profile.validReferrals,
      totalSpinsGranted,
      spinsUsed: profile.spinsUsed || 0,
      spinsRemaining,
      pendingSpinBalance: Number((profile.pendingSpinBalance || 0).toFixed(2)),
      totalSpinWon: Number((profile.totalSpinWon || 0).toFixed(2)),
      totalSpinCollected: Number((profile.totalSpinCollected || 0).toFixed(2)),
      collectThresholdInr: SPIN_COLLECT_THRESHOLD_INR,
      minValidReferrals: MIN_VALID_REFERRALS_FOR_COLLECT,
      thresholdMet,
      referralsMet,
      reviewState: profile.reviewState,
      flagReasons: profile.flagReasons || [],
      canCollect: thresholdMet && referralsMet && !blockedByAbuseHold,
      history: (profile.history || []).slice(0, 20),
      collectClaims: (profile.collectClaims || []).slice(0, 10),
    },
  };
}

function pickWeightedSpinSegment() {
  const totalWeight = SPIN_SEGMENTS.reduce((sum, s) => sum + s.weight, 0);
  let target = crypto.randomInt(0, totalWeight);
  for (let i = 0; i < SPIN_SEGMENTS.length; i++) {
    const seg = SPIN_SEGMENTS[i];
    if (target < seg.weight) {
      return { segment: seg, segmentIndex: i };
    }
    target -= seg.weight;
  }
  return { segment: SPIN_SEGMENTS[0], segmentIndex: 0 };
}

export function playSpinTurn(db, opts) {
  const { profile, summary } = getOrCreateSpinProfile(db, opts);
  if (summary.spinsRemaining <= 0) {
    return {
      ok: false,
      code: 400,
      error: 'No spins remaining! Refer a friend who verifies their account to earn +1 Spin.',
      summary,
    };
  }

  const { segment, segmentIndex } = pickWeightedSpinSegment();
  profile.spinsUsed = (profile.spinsUsed || 0) + 1;
  profile.pendingSpinBalance = Number(((profile.pendingSpinBalance || 0) + segment.amount).toFixed(2));
  profile.totalSpinWon = Number(((profile.totalSpinWon || 0) + segment.amount).toFixed(2));
  const spinEntry = {
    spinId: `SPIN_${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    segmentId: segment.id,
    segmentIndex,
    label: segment.label,
    amount: segment.amount,
    status: 'PENDING_THRESHOLD',
    spunAt: new Date().toISOString(),
  };
  profile.history = [spinEntry, ...(profile.history || [])].slice(0, 50);
  profile.updatedAt = new Date().toISOString();

  const updated = getOrCreateSpinProfile(db, opts);
  return {
    ok: true,
    spinResult: spinEntry,
    summary: updated.summary,
  };
}

export function collectSpinRewards(db, opts) {
  const { profile, summary } = getOrCreateSpinProfile(db, opts);
  if (profile.reviewState === 'HOLD_PENDING_APPEAL') {
    return {
      ok: false,
      code: 403,
      error: 'Collection paused due to multi-account verification hold. Submit a Review Appeal so Admin can inspect & unlock your rewards.',
      summary,
    };
  }
  if (profile.validReferrals < MIN_VALID_REFERRALS_FOR_COLLECT) {
    return {
      ok: false,
      code: 400,
      error: `Require ${MIN_VALID_REFERRALS_FOR_COLLECT} valid referrals before collecting ₹${SPIN_COLLECT_THRESHOLD_INR} (currently ${profile.validReferrals}/${MIN_VALID_REFERRALS_FOR_COLLECT}).`,
      summary,
    };
  }
  if ((profile.pendingSpinBalance || 0) < SPIN_COLLECT_THRESHOLD_INR) {
    return {
      ok: false,
      code: 400,
      error: `Spin rewards remain pending until reaching ₹${SPIN_COLLECT_THRESHOLD_INR} (currently ₹${profile.pendingSpinBalance || 0}).`,
      summary,
    };
  }

  profile.pendingSpinBalance = Number((profile.pendingSpinBalance - SPIN_COLLECT_THRESHOLD_INR).toFixed(2));
  profile.totalSpinCollected = Number(((profile.totalSpinCollected || 0) + SPIN_COLLECT_THRESHOLD_INR).toFixed(2));
  const claim = {
    claimId: `SPINCLM_${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    amount: SPIN_COLLECT_THRESHOLD_INR,
    validReferralsAtCollect: profile.validReferrals,
    claimedAt: new Date().toISOString(),
  };
  profile.collectClaims = [claim, ...(profile.collectClaims || [])].slice(0, 20);
  profile.updatedAt = new Date().toISOString();

  const updated = getOrCreateSpinProfile(db, opts);
  return {
    ok: true,
    claim,
    summary: updated.summary,
  };
}

export function submitSpinAppeal(db, { uid, reason, contactHint = '', ipHash = null, deviceHash = null }) {
  ensureSpinCollections(db);
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 8) {
    return { ok: false, code: 400, error: 'Please explain why this is a legitimate account (min 8 characters).' };
  }
  const appeal = {
    appealId: `APL_${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    uid,
    reason: cleanReason.slice(0, 600),
    contactHint: String(contactHint || '').slice(0, 120),
    ipHash,
    deviceHash,
    status: 'PENDING',
    adminNote: '',
    createdAt: new Date().toISOString(),
    resolvedAt: null,
  };
  db.spinAppeals.unshift(appeal);
  return { ok: true, appeal };
}

export function resolveSpinAppeal(db, { appealId, decision, adminNote = '' }) {
  ensureSpinCollections(db);
  const appeal = db.spinAppeals.find((a) => a.appealId === appealId);
  if (!appeal) {
    return { ok: false, code: 404, error: 'Appeal not found.' };
  }
  const approve = decision === 'APPROVE';
  appeal.status = approve ? 'APPROVED' : 'REJECTED';
  appeal.adminNote = String(adminNote || '').slice(0, 300);
  appeal.resolvedAt = new Date().toISOString();

  const profile = db.spinProfiles.find((p) => p.uid === appeal.uid);
  if (profile) {
    profile.reviewState = approve ? 'CLEARED_BY_ADMIN' : 'HOLD_PENDING_APPEAL';
    if (approve) {
      profile.flagReasons = [];
    }
    profile.updatedAt = new Date().toISOString();
  }
  return { ok: true, appeal, profile };
}

export function recordStreakCheckIn(db, { uid, dateKey }) {
  ensureSpinCollections(db);
  const today = String(dateKey || new Date().toISOString().slice(0, 10));
  let streak = db.streakProfiles.find((s) => s.uid === uid);
  if (!streak) {
    streak = {
      uid,
      currentStreak: 0,
      longestStreak: 0,
      lastCheckInDate: '',
      checkedDates: [],
    };
    db.streakProfiles.push(streak);
  }

  if (streak.checkedDates.includes(today)) {
    return { ok: true, alreadyCheckedToday: true, streak };
  }

  // Determine whether yesterday was checked
  const [y, m, d] = today.split('-').map(Number);
  const yesterdayDate = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) - 1));
  const yesterdayKey = yesterdayDate.toISOString().slice(0, 10);

  if (streak.lastCheckInDate === yesterdayKey) {
    streak.currentStreak = Math.min(30, (streak.currentStreak || 0) + 1);
  } else {
    streak.currentStreak = 1;
  }
  streak.longestStreak = Math.max(streak.longestStreak || 0, streak.currentStreak);
  streak.lastCheckInDate = today;
  streak.checkedDates = [...streak.checkedDates, today].slice(-60);

  return { ok: true, alreadyCheckedToday: false, streak };
}
