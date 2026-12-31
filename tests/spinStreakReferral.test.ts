import assert from 'node:assert/strict';
import test from 'node:test';
import type { ReferralEntry } from '../src/types';
import {
  applyLocalStreakCheckIn,
  computeSpinSummary,
  countValidReferrals,
} from '../src/utils/spinAndStreak';
import {
  collectSpinRewards,
  evaluateSpinAbuseRisk,
  getOrCreateSpinProfile,
  hashPrivacySignal,
  playSpinTurn,
  recordStreakCheckIn,
  resolveSpinAppeal,
  submitSpinAppeal,
} from '../server/spinEngine.mjs';

function makeRef(i: number, status: ReferralEntry['bonusStatus']): ReferralEntry {
  return {
    id: `REF-${i}`,
    name: `Friend ${i}`,
    joinedAt: '31 Dec 2026',
    tasksCompleted: status === 'Credited' ? 2 : 0,
    bonusStatus: status,
    bonusAmount: 2,
  };
}

test('Referral qualification counts only Credited referrals and unlocks +1 spin each', () => {
  const refs: ReferralEntry[] = [
    ...Array.from({ length: 5 }, (_, i) => makeRef(i + 1, 'Credited')),
    ...Array.from({ length: 3 }, (_, i) => makeRef(i + 10, 'Pending')),
    makeRef(20, 'Rejected'),
  ];
  const valid = countValidReferrals(refs);
  assert.equal(valid, 5);

  const summary = computeSpinSummary({
    validReferrals: valid,
    spinsUsed: 2,
    pendingSpinBalance: 45,
    totalSpinWon: 45,
    totalSpinCollected: 0,
  });
  assert.equal(summary.freeSpinsGranted, 3);
  assert.equal(summary.referralSpinsGranted, 5);
  assert.equal(summary.totalSpinsGranted, 8);
  assert.equal(summary.spinsRemaining, 6);
  assert.equal(summary.canCollect, false);
});

test('Spin rewards remain pending until >= ₹100 AND >= 20 valid referrals', () => {
  const db: Record<string, unknown[]> = {};
  const uid = 'USER_SPIN_1';

  // User starts with 3 free spins
  for (let s = 0; s < 3; s++) {
    const res = playSpinTurn(db, { uid, validReferrals: 0 });
    assert.equal(res.ok, true);
  }
  // 4th spin without referral fails cleanly
  const blocked4 = playSpinTurn(db, { uid, validReferrals: 0 });
  assert.equal(blocked4.ok, false);
  assert.equal(blocked4.summary.spinsRemaining, 0);

  // Even if pending balance hits ₹120 via 19 referrals, collection stays locked until 20 referrals
  const profile = (db.spinProfiles as { uid: string; pendingSpinBalance: number }[])[0];
  profile.pendingSpinBalance = 120;
  const earlyCollect = collectSpinRewards(db, { uid, validReferrals: 19 });
  assert.equal(earlyCollect.ok, false);
  assert.match(earlyCollect.error || '', /20 valid referrals/i);

  // With 19 referrals + ₹95 -> still blocked; at 20 referrals + ₹95 -> still blocked
  profile.pendingSpinBalance = 95;
  const lowPoolCollect = collectSpinRewards(db, { uid, validReferrals: 20 });
  assert.equal(lowPoolCollect.ok, false);
  assert.match(lowPoolCollect.error || '', /₹100/);

  // Reaching ₹100 AND 20 valid referrals unlocks ₹100 collection
  profile.pendingSpinBalance = 115;
  const okCollect = collectSpinRewards(db, { uid, validReferrals: 20 });
  assert.equal(okCollect.ok, true);
  assert.equal(okCollect.claim?.amount, 100);
  assert.equal(okCollect.summary.pendingSpinBalance, 15);
  assert.equal(okCollect.summary.totalSpinCollected, 100);
});

test('Anti-abuse checks avoid hard-blocking IP/device alone and provide Appeal resolution', () => {
  const db: Record<string, unknown[]> = {};
  const sharedIpHash = hashPrivacySignal('ip', '203.0.113.10', 'test-salt');
  const dev1 = hashPrivacySignal('dev', 'DEV-PHONE-A', 'test-salt');
  const dev2 = hashPrivacySignal('dev', 'DEV-PHONE-B', 'test-salt');
  const dev3 = hashPrivacySignal('dev', 'DEV-PHONE-C', 'test-salt');

  // Account 1 registers clean
  const s1 = getOrCreateSpinProfile(db, { uid: 'U1', validReferrals: 20, ipHash: sharedIpHash, deviceHash: dev1 });
  assert.equal(s1.summary.reviewState, 'CLEAN');

  // Account 2 shares hostel Wi-Fi IP ONLY (different device) -> REVIEW_REQUIRED, not permanent block
  const s2 = getOrCreateSpinProfile(db, { uid: 'U2', validReferrals: 20, ipHash: sharedIpHash, deviceHash: dev2 });
  assert.equal(s2.summary.reviewState, 'REVIEW_REQUIRED');
  const riskOnlyIp = evaluateSpinAbuseRisk(db, { uid: 'U2', ipHash: sharedIpHash, deviceHash: dev2 });
  assert.equal(riskOnlyIp.canCollect, true);

  // Account 3 collides on same biometric face signature with consent -> HOLD_PENDING_APPEAL
  const faceHash = hashPrivacySignal('face', 'FACE-SIG-XYZ', 'test-salt');
  getOrCreateSpinProfile(db, {
    uid: 'U4',
    validReferrals: 20,
    ipHash: sharedIpHash,
    deviceHash: dev3,
    faceHash,
    consentAccepted: true,
  });
  const s5 = getOrCreateSpinProfile(db, {
    uid: 'U5',
    validReferrals: 20,
    ipHash: sharedIpHash,
    deviceHash: dev1,
    faceHash,
    consentAccepted: true,
  });
  assert.equal(s5.summary.reviewState, 'HOLD_PENDING_APPEAL');
  const profileU5 = (db.spinProfiles as { uid: string; pendingSpinBalance: number }[]).find((p) => p.uid === 'U5')!;
  profileU5.pendingSpinBalance = 110;

  const heldCollect = collectSpinRewards(db, { uid: 'U5', validReferrals: 20 });
  assert.equal(heldCollect.ok, false);

  // User submits Appeal -> Admin approves -> Cleared and eligible to collect!
  const appRes = submitSpinAppeal(db, { uid: 'U5', reason: 'Verified twin sibling tested same phone briefly' });
  assert.equal(appRes.ok, true);
  const resolved = resolveSpinAppeal(db, {
    appealId: appRes.appeal!.appealId,
    decision: 'APPROVE',
    adminNote: 'KYC verified manually',
  });
  assert.equal(resolved.ok, true);
  assert.equal(resolved.profile?.reviewState, 'CLEARED_BY_ADMIN');

  const afterClearCollect = collectSpinRewards(db, { uid: 'U5', validReferrals: 20 });
  assert.equal(afterClearCollect.ok, true);
  assert.equal(afterClearCollect.claim?.amount, 100);
});

test('30-day streak increments sequentially, skips duplicate today, and resets after gap', () => {
  let state = { currentStreak: 0, longestStreak: 0, lastCheckInDate: '', checkedDates: [] as string[] };
  const d1 = applyLocalStreakCheckIn(state, '2026-12-01');
  assert.equal(d1.alreadyCheckedToday, false);
  assert.equal(d1.next.currentStreak, 1);

  const dup = applyLocalStreakCheckIn(d1.next, '2026-12-01');
  assert.equal(dup.alreadyCheckedToday, true);

  const d2 = applyLocalStreakCheckIn(d1.next, '2026-12-02');
  assert.equal(d2.next.currentStreak, 2);
  assert.equal(d2.next.longestStreak, 2);

  // Gap (skipped Dec 3, checked in Dec 4) -> resets current streak cleanly to 1 while retaining longestStreak=2
  const d4 = applyLocalStreakCheckIn(d2.next, '2026-12-04');
  assert.equal(d4.next.currentStreak, 1);
  assert.equal(d4.next.longestStreak, 2);

  const srvDb: Record<string, unknown[]> = {};
  const sCheck = recordStreakCheckIn(srvDb, { uid: 'U1', dateKey: '2026-12-31' });
  assert.equal(sCheck.ok, true);
  assert.equal(sCheck.streak.currentStreak, 1);
});
