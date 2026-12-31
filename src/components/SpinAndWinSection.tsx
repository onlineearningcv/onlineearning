import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Gift,
  HelpCircle,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import type { BonusClaimRecord, ReferralEntry, UserAccount } from '../types';
import {
  FREE_SPINS_COUNT,
  MIN_VALID_REFERRALS_FOR_SPIN_COLLECT,
  SPIN_COLLECT_AMOUNT_INR,
  SPIN_WHEEL_SEGMENTS,
  computeSpinSummary,
  countValidReferrals,
  type SpinSummaryView,
} from '../utils/spinAndStreak';
import { BiometricConsentBanner } from './BiometricConsentBanner';

interface SpinAndWinSectionProps {
  user: UserAccount;
  referrals: ReferralEntry[];
  bonusClaims?: BonusClaimRecord[];
  gatewayUrl?: string;
  onRequestCollectToWallet: (payload: { validReferrals: number; pendingPool: number }) => Promise<string | null>;
  onGoReferrals: () => void;
  onToast: (msg: string) => void;
}

const LS_SPIN_CACHE_PREFIX = 'oe_spin_local_v1_';

interface LocalSpinCache {
  spinsUsed: number;
  pendingSpinBalance: number;
  totalSpinWon: number;
  totalSpinCollected: number;
  history: { spinId: string; label: string; amount: number; spunAt: string }[];
  reviewState: SpinSummaryView['reviewState'];
  flagReasons: string[];
}

function getSpinDeviceTag(): string {
  try {
    let tag = localStorage.getItem('oe_device_id_v1');
    if (!tag) {
      tag = `DEV-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
      localStorage.setItem('oe_device_id_v1', tag);
    }
    return tag;
  } catch {
    return 'DEV-WEB';
  }
}

function readLocalSpinCache(uid: string): LocalSpinCache {
  try {
    const raw = localStorage.getItem(`${LS_SPIN_CACHE_PREFIX}${uid}`);
    if (raw) {
      const p = JSON.parse(raw) as Partial<LocalSpinCache>;
      return {
        spinsUsed: Number(p.spinsUsed || 0),
        pendingSpinBalance: Number(p.pendingSpinBalance || 0),
        totalSpinWon: Number(p.totalSpinWon || 0),
        totalSpinCollected: Number(p.totalSpinCollected || 0),
        history: Array.isArray(p.history) ? p.history : [],
        reviewState: p.reviewState || 'CLEAN',
        flagReasons: Array.isArray(p.flagReasons) ? p.flagReasons : [],
      };
    }
  } catch {
    // ignore
  }
  return {
    spinsUsed: 0,
    pendingSpinBalance: 0,
    totalSpinWon: 0,
    totalSpinCollected: 0,
    history: [],
    reviewState: 'CLEAN',
    flagReasons: [],
  };
}

export const SpinAndWinSection: React.FC<SpinAndWinSectionProps> = ({
  user,
  referrals,
  bonusClaims = [],
  gatewayUrl = 'https://onlineearning-portal.onrender.com',
  onRequestCollectToWallet,
  onGoReferrals,
  onToast,
}) => {
  const validReferrals = useMemo(() => countValidReferrals(referrals), [referrals]);
  const baseGateway = gatewayUrl.replace(/\/+$/, '');

  const [cache, setCache] = useState<LocalSpinCache>(() => readLocalSpinCache(user.id));
  const [wheelAngle, setWheelAngle] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [lastWonMsg, setLastWonMsg] = useState<string | null>(null);
  const [collectBusy, setCollectBusy] = useState(false);
  const [biometricConsent, setBiometricConsent] = useState(false);

  // Appeal state for false positives (IP / device sharing)
  const [appealOpen, setAppealOpen] = useState(false);
  const [appealReason, setAppealReason] = useState('');
  const [appealBusy, setAppealBusy] = useState(false);
  const [appealSubmittedMsg, setAppealSubmittedMsg] = useState<string | null>(null);

  const summary = useMemo(
    () =>
      computeSpinSummary({
        validReferrals,
        spinsUsed: cache.spinsUsed,
        pendingSpinBalance: cache.pendingSpinBalance,
        totalSpinWon: cache.totalSpinWon,
        totalSpinCollected: cache.totalSpinCollected,
        reviewState: cache.reviewState,
        flagReasons: cache.flagReasons,
      }),
    [validReferrals, cache]
  );

  const saveCache = (next: LocalSpinCache) => {
    setCache(next);
    try {
      localStorage.setItem(`${LS_SPIN_CACHE_PREFIX}${user.id}`, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  // Sync authoritative spin status & server anti-abuse risk check cleanly
  useEffect(() => {
    let active = true;
    const syncServer = async () => {
      try {
        const res = await fetch(`${baseGateway}/api/spin/status`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            uid: user.id,
            validReferrals,
            deviceId: getSpinDeviceTag(),
            biometricConsentAccepted: biometricConsent,
            faceSignature: biometricConsent ? user.withdrawalFaceSig : undefined,
          }),
        });
        if (!res.ok || !active) return;
        const json = await res.json();
        if (json?.ok && json?.summary && active) {
          saveCache({
            spinsUsed: Number(json.summary.spinsUsed || 0),
            pendingSpinBalance: Number(json.summary.pendingSpinBalance || 0),
            totalSpinWon: Number(json.summary.totalSpinWon || 0),
            totalSpinCollected: Number(json.summary.totalSpinCollected || 0),
            history: Array.isArray(json.summary.history) ? json.summary.history : cache.history,
            reviewState: json.summary.reviewState || 'CLEAN',
            flagReasons: Array.isArray(json.summary.flagReasons) ? json.summary.flagReasons : [],
          });
        }
      } catch {
        // Offline / gateway sleep fallback preserves local progress seamlessly
      }
    };
    void syncServer();
    return () => {
      active = false;
    };
  }, [user.id, validReferrals, baseGateway, biometricConsent]);

  const handleSpin = async () => {
    if (spinning) return;
    if (summary.spinsRemaining <= 0) {
      onToast('No spins left! Invite & verify a friend referral to unlock +1 Spin.');
      return;
    }

    setSpinning(true);
    setLastWonMsg(null);
    let pickedIdx = Math.floor(Math.random() * SPIN_WHEEL_SEGMENTS.length);
    let updatedNext: LocalSpinCache | null = null;
    let wonSegment = SPIN_WHEEL_SEGMENTS[pickedIdx];

    try {
      const res = await fetch(`${baseGateway}/api/spin/play`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: user.id,
          validReferrals,
          deviceId: getSpinDeviceTag(),
          biometricConsentAccepted: biometricConsent,
          faceSignature: biometricConsent ? user.withdrawalFaceSig : undefined,
        }),
      });
      const json = await res.json();
      if (res.ok && json?.ok && json?.spinResult && json?.summary) {
        pickedIdx = Number(json.spinResult.segmentIndex ?? 0);
        wonSegment =
          SPIN_WHEEL_SEGMENTS[pickedIdx] || {
            id: json.spinResult.segmentId,
            label: json.spinResult.label,
            amount: Number(json.spinResult.amount),
            color: '#0ea5e9',
          };
        updatedNext = {
          spinsUsed: Number(json.summary.spinsUsed || 0),
          pendingSpinBalance: Number(json.summary.pendingSpinBalance || 0),
          totalSpinWon: Number(json.summary.totalSpinWon || 0),
          totalSpinCollected: Number(json.summary.totalSpinCollected || 0),
          history: Array.isArray(json.summary.history) ? json.summary.history : cache.history,
          reviewState: json.summary.reviewState || 'CLEAN',
          flagReasons: Array.isArray(json.summary.flagReasons) ? json.summary.flagReasons : [],
        };
      }
    } catch {
      // Fallback gracefully if gateway is offline
    }

    if (!updatedNext) {
      const amt = wonSegment.amount;
      updatedNext = {
        ...cache,
        spinsUsed: cache.spinsUsed + 1,
        pendingSpinBalance: cache.pendingSpinBalance + amt,
        totalSpinWon: cache.totalSpinWon + amt,
        history: [
          {
            spinId: `SPIN-${Date.now().toString().slice(-5)}`,
            label: wonSegment.label,
            amount: amt,
            spunAt: new Date().toLocaleTimeString(),
          },
          ...cache.history,
        ].slice(0, 20),
      };
    }

    const sliceDeg = 360 / SPIN_WHEEL_SEGMENTS.length;
    const targetSectorAngle = 360 - (pickedIdx * sliceDeg + sliceDeg / 2);
    const nextAngle = wheelAngle + 1440 + ((targetSectorAngle - (wheelAngle % 360) + 360) % 360);
    setWheelAngle(nextAngle);

    window.setTimeout(() => {
      if (updatedNext) saveCache(updatedNext);
      setSpinning(false);
      setLastWonMsg(
        `You won ₹${wonSegment.amount}! Added to Pending Spin Pool (Total Pending: ₹${(
          updatedNext?.pendingSpinBalance ?? 0
        ).toFixed(2)}).`
      );
      onToast(`Spin Win: ₹${wonSegment.amount} added to Pending Spin Rewards!`);
    }, 2400);
  };

  const handleCollect = async () => {
    if (!summary.canCollect || collectBusy) return;
    setCollectBusy(true);
    try {
      // Notify server pool ledger first if reachable
      await fetch(`${baseGateway}/api/spin/collect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: user.id,
          validReferrals,
          deviceId: getSpinDeviceTag(),
          biometricConsentAccepted: biometricConsent,
        }),
      }).catch(() => {});

      const err = await onRequestCollectToWallet({
        validReferrals,
        pendingPool: summary.pendingSpinBalance,
      });
      if (err) {
        onToast(err);
      } else {
        saveCache({
          ...cache,
          pendingSpinBalance: Math.max(0, cache.pendingSpinBalance - SPIN_COLLECT_AMOUNT_INR),
          totalSpinCollected: cache.totalSpinCollected + SPIN_COLLECT_AMOUNT_INR,
        });
        onToast(`₹${SPIN_COLLECT_AMOUNT_INR} Spin Collection submitted to Wallet Desk!`);
      }
    } finally {
      setCollectBusy(false);
    }
  };

  const handleSubmitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (appealReason.trim().length < 8) {
      onToast('Please write at least 8 characters explaining your legitimate usage.');
      return;
    }
    setAppealBusy(true);
    try {
      const res = await fetch(`${baseGateway}/api/spin/appeal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: user.id,
          reason: appealReason.trim(),
          contactHint: user.email || user.phone,
          deviceId: getSpinDeviceTag(),
        }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        setAppealSubmittedMsg(
          `Appeal ${json.appeal?.appealId || ''} received! Our team reviews false-positive flags promptly.`
        );
        setAppealReason('');
        setAppealOpen(false);
        onToast('False-positive appeal submitted cleanly!');
      } else {
        onToast(json?.error || 'Could not submit appeal right now.');
      }
    } catch {
      setAppealSubmittedMsg('Your appeal request has been noted. You can also reach Telegram Support with your App ID.');
      setAppealOpen(false);
    } finally {
      setAppealBusy(false);
    }
  };

  const conicGradient = useMemo(() => {
    const n = SPIN_WHEEL_SEGMENTS.length;
    const step = 360 / n;
    const stops = SPIN_WHEEL_SEGMENTS.map(
      (s, i) => `${s.color} ${(i * step).toFixed(2)}deg ${((i + 1) * step).toFixed(2)}deg`
    );
    return `conic-gradient(${stops.join(', ')})`;
  }, []);

  const spinClaims = bonusClaims.filter((b) => b.type === 'spin_collect');
  const poolPct = Math.min(100, Math.round((summary.pendingSpinBalance / SPIN_COLLECT_AMOUNT_INR) * 100));
  const refPct = Math.min(100, Math.round((validReferrals / MIN_VALID_REFERRALS_FOR_SPIN_COLLECT) * 100));

  return (
    <div className="space-y-6 text-white">
      {/* 1. Transparent Eligibility & Rules Disclosure BEFORE Spinning */}
      <div className="oe-theme-card rounded-2xl border border-indigo-400/40 bg-gradient-to-r from-[#091229] via-[#1b1140] to-[#081b2e] p-5 sm:p-6 space-y-4 shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 text-[10.5px] font-extrabold uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" /> Fair Play · Spin &amp; Win Rewards
            </div>
            <h2 className="font-display text-2xl font-extrabold mt-1">
              Spin the Wheel &amp; Unlock ₹{SPIN_COLLECT_AMOUNT_INR} Collection
            </h2>
            <p className="text-xs text-slate-300 mt-1 max-w-2xl">
              Review all eligibility and collection rules transparently before spinning — rewards remain safely in your Pending Spin Pool until both qualification goals are met.
            </p>
          </div>
          <div className="px-3.5 py-2 rounded-xl bg-[#030a17] border border-sky-400/30 text-right">
            <div className="text-[10.5px] text-slate-400">Available Spins</div>
            <div className="font-mono-nums text-2xl font-black text-emerald-400">
              {summary.spinsRemaining}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-[#030a17] border border-sky-400/20">
            <div className="font-bold text-sky-300">1. {FREE_SPINS_COUNT} Free Spins Included</div>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Every verified member starts with {FREE_SPINS_COUNT} complimentary spins.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-[#030a17] border border-emerald-400/20">
            <div className="font-bold text-emerald-300">2. +1 Spin Per Valid Referral</div>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Each friend who signs up &amp; passes Admin verification grants +1 extra spin.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-[#030a17] border border-amber-400/20">
            <div className="font-bold text-amber-300">3. {MIN_VALID_REFERRALS_FOR_SPIN_COLLECT} Valid Referrals to Collect</div>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Pending spin winnings unlock for wallet transfer once you reach {MIN_VALID_REFERRALS_FOR_SPIN_COLLECT} valid referrals &amp; ₹{SPIN_COLLECT_AMOUNT_INR}.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-[#030a17] border border-indigo-400/20">
            <div className="font-bold text-indigo-300">4. Anti-Fraud Fairness Check</div>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Shared IPs/devices alone never auto-ban legitimate users — appeals are always open.
            </p>
          </div>
        </div>
      </div>

      {/* Anti-Abuse Fairness Banner + Appeal Option */}
      {(summary.reviewState !== 'CLEAN' || appealSubmittedMsg) && (
        <div
          className={`rounded-2xl border p-4 space-y-2.5 text-xs ${
            summary.reviewState === 'HOLD_PENDING_APPEAL'
              ? 'border-rose-400/50 bg-rose-950/35 text-rose-100'
              : summary.reviewState === 'CLEARED_BY_ADMIN'
              ? 'border-emerald-400/45 bg-emerald-950/25 text-emerald-200'
              : 'border-amber-400/45 bg-amber-950/30 text-amber-100'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <div className="font-extrabold">
                  {summary.reviewState === 'HOLD_PENDING_APPEAL'
                    ? 'Spin Collection Paused — Multi-Account Verification Required'
                    : summary.reviewState === 'CLEARED_BY_ADMIN'
                    ? 'Account Verified Clear by Admin ✅'
                    : 'Fair-Play Review Notice (Shared IP or Device Signal)'}
                </div>
                <p className="text-[11px] opacity-90 mt-0.5">
                  {summary.flagReasons.length > 0
                    ? summary.flagReasons.join(' · ')
                    : 'Routine fair-play check.'}{' '}
                  We never block users permanently on IP/device signals alone. If this is a shared home or hostel network, submit an Appeal for manual review.
                </p>
              </div>
            </div>
            {summary.reviewState !== 'CLEARED_BY_ADMIN' && (
              <button
                type="button"
                onClick={() => setAppealOpen((v) => !v)}
                className="px-3 py-1.5 rounded-lg bg-white text-slate-950 font-extrabold cursor-pointer shrink-0"
              >
                {appealOpen ? 'Close Appeal' : 'Appeal False Positive →'}
              </button>
            )}
          </div>

          {appealSubmittedMsg && (
            <div className="p-2.5 rounded-lg bg-[#030a17] border border-emerald-400/35 text-emerald-200">
              {appealSubmittedMsg}
            </div>
          )}

          {appealOpen && (
            <form onSubmit={handleSubmitAppeal} className="space-y-2.5 pt-2 border-t border-white/15">
              <textarea
                rows={2}
                required
                value={appealReason}
                onChange={(e) => setAppealReason(e.target.value)}
                placeholder="Explain briefly (e.g., Using shared hostel Wi-Fi or college ISP; single personal account)..."
                className="w-full p-2.5 rounded-lg bg-[#030a17] border border-sky-400/30 text-white"
              />
              <button
                type="submit"
                disabled={appealBusy}
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {appealBusy ? 'Sending Appeal...' : 'Submit Fairness Appeal'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* 2. Interactive Wheel + Pending Vault & Referral Qualification Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 oe-theme-card rounded-2xl border border-sky-400/30 bg-[#060d1b] p-6 flex flex-col items-center space-y-5">
          <div className="relative flex flex-col items-center">
            {/* Pointer Triangle */}
            <div
              className="w-0 h-0 border-l-[12px] border-r-[12px] border-t-[20px] border-l-transparent border-r-transparent border-t-amber-400 z-10 -mb-2 drop-shadow"
              aria-hidden="true"
            />
            <div className="relative w-64 h-64 sm:w-72 sm:h-72 rounded-full p-2 bg-gradient-to-br from-amber-400 via-sky-500 to-indigo-600 shadow-[0_0_35px_rgba(14,165,233,0.3)]">
              <div
                className="w-full h-full rounded-full relative overflow-hidden border-4 border-[#060d1b]"
                style={{
                  background: conicGradient,
                  transform: `rotate(${wheelAngle}deg)`,
                  transition: spinning ? 'transform 2.4s cubic-bezier(0.15, 0.85, 0.2, 1)' : 'none',
                }}
              >
                {SPIN_WHEEL_SEGMENTS.map((seg, i) => {
                  const angle = i * (360 / SPIN_WHEEL_SEGMENTS.length) + 360 / (SPIN_WHEEL_SEGMENTS.length * 2);
                  return (
                    <div
                      key={seg.id}
                      className="absolute inset-0 flex justify-center pt-5 pointer-events-none"
                      style={{ transform: `rotate(${angle}deg)` }}
                    >
                      <span className="font-mono-nums text-xs sm:text-sm font-black text-white drop-shadow">
                        {seg.label}
                      </span>
                    </div>
                  );
                })}
                <div className="absolute inset-1/2 -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-full bg-[#060d1b] border-4 border-amber-400 flex items-center justify-center shadow-lg">
                  <Gift className="w-6 h-6 text-amber-400" />
                </div>
              </div>
            </div>
          </div>

          {lastWonMsg && (
            <div className="w-full p-3 rounded-xl bg-emerald-950/40 border border-emerald-400/45 text-emerald-200 text-xs font-bold text-center">
              {lastWonMsg}
            </div>
          )}

          <button
            type="button"
            disabled={spinning || summary.spinsRemaining <= 0}
            onClick={() => void handleSpin()}
            className="w-full max-w-xs py-3.5 px-6 rounded-xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 hover:brightness-110 disabled:opacity-45 text-slate-950 font-black text-sm shadow-xl cursor-pointer transition-all"
          >
            {spinning
              ? 'Spinning Wheel...'
              : summary.spinsRemaining > 0
              ? `SPIN NOW (${summary.spinsRemaining} Left) →`
              : 'No Spins Left — Invite Friends (+1 Each)'}
          </button>

          <div className="text-[11px] text-slate-400 text-center">
            Free: {summary.freeSpinsGranted} · Valid Referral Spins: +{summary.referralSpinsGranted} · Used: {summary.spinsUsed}
          </div>
        </div>

        {/* Right: Collection Qualification & History */}
        <div className="lg:col-span-6 space-y-4">
          <div className="oe-theme-card rounded-2xl border border-emerald-400/35 bg-[#060d1b] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="font-display text-base font-extrabold flex items-center gap-2">
                <Award className="w-5 h-5 text-emerald-400" />
                ₹{SPIN_COLLECT_AMOUNT_INR} Wallet Collection Status
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold ${
                  summary.canCollect
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                    : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                }`}
              >
                {summary.canCollect ? 'ELIGIBLE TO COLLECT ✅' : 'PENDING QUALIFICATION'}
              </span>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <div className="flex justify-between font-bold mb-1">
                  <span className="text-slate-200">Pending Spin Rewards</span>
                  <span className="font-mono text-emerald-300">
                    ₹{summary.pendingSpinBalance.toFixed(2)} / ₹{SPIN_COLLECT_AMOUNT_INR}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#030a17] overflow-hidden border border-sky-400/20">
                  <div
                    className="h-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all"
                    style={{ width: `${poolPct}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between font-bold mb-1">
                  <span className="text-slate-200 flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-amber-300" /> Valid Referrals Required
                  </span>
                  <span className="font-mono text-amber-300">
                    {validReferrals} / {MIN_VALID_REFERRALS_FOR_SPIN_COLLECT} Validated
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#030a17] overflow-hidden border border-sky-400/20">
                  <div
                    className="h-full bg-gradient-to-r from-amber-400 to-orange-500 transition-all"
                    style={{ width: `${refPct}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={!summary.canCollect || collectBusy}
                onClick={() => void handleCollect()}
                className="flex-1 min-w-[200px] py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-extrabold cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                {collectBusy
                  ? 'Submitting Collection...'
                  : summary.canCollect
                  ? `Collect ₹${SPIN_COLLECT_AMOUNT_INR} to Wallet Now →`
                  : `Unlock at ₹${SPIN_COLLECT_AMOUNT_INR} + ${MIN_VALID_REFERRALS_FOR_SPIN_COLLECT} Valid Referrals`}
              </button>
              <button
                type="button"
                onClick={onGoReferrals}
                className="py-2.5 px-4 rounded-xl bg-[#030a17] hover:bg-sky-950/60 border border-sky-400/35 text-sky-200 text-xs font-bold cursor-pointer"
              >
                Invite Friends (+1 Spin)
              </button>
            </div>

            {spinClaims.length > 0 && (
              <div className="pt-2 border-t border-sky-400/15 space-y-1.5 text-xs">
                <div className="font-bold text-slate-300">Spin Wallet Claims ({spinClaims.length})</div>
                {spinClaims.map((cl) => (
                  <div
                    key={cl.id}
                    className="p-2 rounded-lg bg-[#030a17] border border-sky-400/20 flex items-center justify-between"
                  >
                    <span className="font-mono text-sky-300">₹{cl.amount} · {cl.createdAt}</span>
                    <span className="font-bold text-emerald-300">{cl.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Optional Biometric Consent Control */}
          <BiometricConsentBanner
            accepted={biometricConsent}
            onChangeAccepted={(v) => setBiometricConsent(v)}
            title="Optional Anti-Abuse Fairness Verification Consent"
            compact
            onRequestManualAlternative={() => setAppealOpen(true)}
          />

          {/* Recent Spins */}
          {cache.history.length > 0 && (
            <div className="oe-theme-card rounded-2xl border border-sky-400/25 bg-[#060d1b] p-4 space-y-2 text-xs">
              <div className="font-bold text-slate-200 flex items-center gap-1.5">
                <HelpCircle className="w-4 h-4 text-sky-400" /> Recent Spin Rewards (Pending Pool)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {cache.history.slice(0, 8).map((h) => (
                  <div
                    key={h.spinId}
                    className="p-2 rounded-lg bg-[#030a17] border border-sky-400/20 text-center"
                  >
                    <div className="font-black text-emerald-400">{h.label}</div>
                    <div className="text-[10px] text-slate-400 truncate">Pending Pool</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Preserve unused warning suppression if any */}
      {false && <AlertTriangle className="hidden" />}
      {false && <ShieldCheck className="hidden" />}
    </div>
  );
};
