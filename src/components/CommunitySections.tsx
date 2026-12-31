import React, { useState } from 'react';
import { CheckCircle2, Copy, ExternalLink, Gift, Lock, Send, Unlock, Users } from 'lucide-react';
import { COMPLAINT_CATEGORIES, PORTAL_CONFIG, formatINR } from '../store/portalStore';
import type {
  AffiliateVideo,
  AppSettings,
  BonusClaimRecord,
  ComplaintTicket,
  ReferralEntry,
  UserAccount,
} from '../types';
import {
  TelegramBindCard,
  type BotEmailSubmissionDto,
  type TelegramBindingInfo,
} from './TelegramBindCard';
import type { StreakState } from '../utils/spinAndStreak';

/* ── Refer & Earn ── */
interface ReferSectionProps {
  user: UserAccount;
  settings: AppSettings;
  referrals: ReferralEntry[];
  bonusClaims?: BonusClaimRecord[];
  gatewayUrl?: string;
  onBotDataSynced?: (payload: {
    binding?: TelegramBindingInfo | null;
    streak?: StreakState | null;
    botSubmissions?: BotEmailSubmissionDto[];
  }) => Promise<void> | void;
  onSubmitTelegramBonus?: (telegramHandle: string) => Promise<string | null>;
  onToast: (msg: string) => void;
}

export const ReferSection: React.FC<ReferSectionProps> = ({
  user,
  settings,
  referrals,
  bonusClaims = [],
  gatewayUrl,
  onBotDataSynced,
  onSubmitTelegramBonus,
  onToast,
}) => {
  const refLink = `https://onlineearning.cv/?ref=${user.referralCode}`;
  const [tgHandle, setTgHandle] = useState('');
  const [claimingTg, setClaimingTg] = useState(false);

  const pendingRefBonus = referrals
    .filter((r) => r.bonusStatus === 'Pending')
    .reduce((s, r) => s + r.bonusAmount, 0);
  const creditedRefBonus = referrals
    .filter((r) => r.bonusStatus === 'Credited')
    .reduce((s, r) => s + r.bonusAmount, 0);
  const tgClaim = bonusClaims.find((c) => c.type === 'telegram_join');
  const tgBonusAmt = Number(settings.telegramBonus ?? 3);
  const signupBonusAmt = Number(settings.signupBonus ?? 5);

  const copyText = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
    } catch {
      // Ignore clipboard restriction
    }
    onToast(`${label} copied`);
  };

  const handleTgClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubmitTelegramBonus) return;
    const clean = tgHandle.trim();
    if (clean.length < 3) {
      onToast('Enter your Telegram @username or mobile number after joining.');
      return;
    }
    setClaimingTg(true);
    try {
      const err = await onSubmitTelegramBonus(clean);
      if (err) onToast(err);
      else setTgHandle('');
    } finally {
      setClaimingTg(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <p className="text-xs font-semibold text-[#0D9488] dark:text-teal-400">
              Invite, Login &amp; Bonus Program
            </p>
            <h2 className="font-display text-2xl font-bold text-white dark:text-white mt-0.5">
              Refer Friends — ₹{settings.referralBonus.toFixed(0)} Per Login
            </h2>
            <p className="text-sm text-slate-300 dark:text-slate-300 mt-1.5 leading-relaxed">
              Jab aapka friend aapke link/code se Signup karke Login karta hai, ₹{settings.referralBonus.toFixed(2)} turant Balance mein &ldquo;Pending Verification&rdquo; dikhta hai. Admin 3-Level Tree verify karne ke baad yeh withdrawable ban jata hai.
            </p>
          </div>
          <div className="p-4 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/20 dark:border-sky-400/20 text-right shrink-0">
            <p className="text-xs text-slate-400 dark:text-slate-400">Per Friend Login</p>
            <p className="font-mono-nums text-2xl font-bold text-[#059669] dark:text-emerald-400">
              {formatINR(settings.referralBonus)}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          <div className="rounded-md bg-[#030a17] border border-sky-400/20 p-3.5">
            <p className="text-[11px] text-slate-400">Total Friends Joined</p>
            <p className="font-mono-nums text-lg font-bold text-white mt-0.5 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-sky-400" /> {referrals.length}
            </p>
          </div>
          <div className="rounded-md bg-[#030a17] border border-amber-400/30 p-3.5">
            <p className="text-[11px] text-amber-300">Pending Admin Verification</p>
            <p className="font-mono-nums text-lg font-bold text-amber-400 mt-0.5">
              {formatINR(pendingRefBonus)}
            </p>
            <p className="text-[10px] text-slate-400">Shown in Balance • Unlocks on verify</p>
          </div>
          <div className="rounded-md bg-[#030a17] border border-emerald-400/30 p-3.5">
            <p className="text-[11px] text-emerald-300">Verified &amp; Withdrawable</p>
            <p className="font-mono-nums text-lg font-bold text-emerald-400 mt-0.5">
              {formatINR(creditedRefBonus)}
            </p>
            <p className="text-[10px] text-slate-400">Signup Bonus: {formatINR(signupBonusAmt)}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-sky-400/20 dark:border-sky-400/20">
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
              Your Referral Code
            </span>
            <div className="flex gap-2">
              <div className="flex-1 h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 flex items-center font-mono-nums text-sm font-bold text-white dark:text-white">
                {user.referralCode}
              </div>
              <button
                type="button"
                onClick={() => copyText(user.referralCode, 'Referral code')}
                className="h-10 px-3.5 rounded-md bg-[#0F172A] dark:bg-sky-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> Copy
              </button>
            </div>
          </div>
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
              Your Referral Link
            </span>
            <div className="flex gap-2">
              <div className="flex-1 h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 flex items-center font-mono-nums text-xs text-slate-200 dark:text-slate-200 truncate">
                {refLink}
              </div>
              <button
                type="button"
                onClick={() => copyText(refLink, 'Referral link')}
                className="h-10 px-3.5 rounded-md bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> Copy Link
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Telegram Joining Bonus Card */}
      <div className="bg-[#060d1b] border border-sky-400/25 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-sky-400 flex items-center gap-1.5">
              <Gift className="w-4 h-4" /> Telegram Joining Bonus Program
            </p>
            <h3 className="font-display text-base font-bold text-white mt-0.5">
              Join Official Telegram &amp; Claim {formatINR(tgBonusAmt)} Bonus
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Join our official Telegram channel and submit your @username below. Bonus credits automatically once verified.
            </p>
          </div>
          <a
            href={PORTAL_CONFIG.tgChannel}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            Open Telegram <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        {tgClaim && tgClaim.status !== 'Rejected' ? (
          <div className="p-3 rounded-md bg-[#030a17] border border-emerald-400/30 flex items-center justify-between gap-3 text-xs">
            <span className="text-slate-200 inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              Telegram Handle: <strong className="text-white">{tgClaim.telegramHandle || 'Submitted'}</strong>
            </span>
            <span
              className={`px-2.5 py-0.5 rounded font-bold ${
                tgClaim.status === 'Credited'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {tgClaim.status === 'Credited' ? `Credited ${formatINR(tgClaim.amount)}` : 'Pending Verify'}
            </span>
          </div>
        ) : (
          <form onSubmit={handleTgClaim} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={tgHandle}
              onChange={(e) => setTgHandle(e.target.value)}
              placeholder="@YourTelegramUsername"
              className="flex-1 min-w-[200px] h-10 px-3 rounded-md bg-[#030a17] border border-sky-400/25 text-xs text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <button
              type="submit"
              disabled={claimingTg}
              className="h-10 px-4 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {claimingTg ? 'Submitting...' : `Claim ₹${tgBonusAmt} Bonus`}
            </button>
          </form>
        )}
      </div>

      <TelegramBindCard
        user={user}
        gatewayUrl={gatewayUrl}
        onBotDataSynced={onBotDataSynced}
        onToast={onToast}
      />

      {/* Referred Friends & Contact Details */}
      <div className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-sky-400/20 dark:border-sky-400/20 flex items-center justify-between">
          <h3 className="font-display text-sm font-bold text-white dark:text-white">
            Your Referred Friends &amp; Contact Details ({referrals.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#030a17] dark:bg-[#030a17] text-xs font-semibold text-slate-300 dark:text-slate-400 border-b border-sky-400/20 dark:border-sky-400/20">
              <tr>
                <th className="px-4 py-3">Friend</th>
                <th className="px-4 py-3">Contact Details</th>
                <th className="px-4 py-3">Login Activity</th>
                <th className="px-4 py-3 text-right">Bonus</th>
                <th className="px-4 py-3">Verification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-sky-400/15">
              {referrals.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-400">
                    No friends have signed in through your referral link yet.
                  </td>
                </tr>
              ) : (
                referrals.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-white">{r.name || 'Friend'}</div>
                      <div className="text-[11px] font-mono-nums text-slate-400">Joined {r.joinedAt}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="text-sky-300 font-mono-nums">{r.email || 'Email pending'}</div>
                      <div className="text-emerald-300 font-mono-nums">{r.phone || 'Mobile pending'}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="text-emerald-400 font-semibold">
                        {r.loggedIn === false ? 'Pending Login' : 'Logged In ✅'}
                      </span>
                      <div className="text-[10px] text-slate-400">{r.loggedInAt || r.joinedAt}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono-nums font-bold text-white">
                      ₹{r.bonusAmount.toFixed(2)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs font-semibold ${
                          r.bonusStatus === 'Credited'
                            ? 'text-emerald-400'
                            : r.bonusStatus === 'Rejected'
                            ? 'text-rose-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {r.bonusStatus === 'Credited'
                          ? 'Verified (Withdrawable)'
                          : r.bonusStatus === 'Rejected'
                          ? 'Rejected'
                          : 'Pending Verification'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bonus Ledger History */}
      {bonusClaims.length > 0 && (
        <div className="bg-[#060d1b] border border-sky-400/25 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-sky-400/20">
            <h3 className="font-display text-sm font-bold text-white">
              Bonus &amp; Rewards Ledger ({bonusClaims.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#030a17] text-xs font-semibold text-slate-300 border-b border-sky-400/20">
                <tr>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Details</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sky-400/15 text-xs">
                {bonusClaims.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-2.5 font-semibold text-sky-300 uppercase">{b.type.replace('_', ' ')}</td>
                    <td className="px-4 py-2.5 text-slate-200">{b.note || b.telegramHandle || '—'}</td>
                    <td className="px-4 py-2.5 text-right font-mono-nums font-bold text-emerald-400">
                      +₹{b.amount.toFixed(2)}
                    </td>
                    <td className="px-4 py-2.5 font-semibold">
                      <span
                        className={
                          b.status === 'Credited'
                            ? 'text-emerald-400'
                            : b.status === 'Rejected'
                            ? 'text-rose-400'
                            : 'text-amber-400'
                        }
                      >
                        {b.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono-nums text-slate-400">{b.createdAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

/* ── Creator Affiliate ── */
interface AffiliateSectionProps {
  user: UserAccount;
  videos: AffiliateVideo[];
  onSubmitVideo: (payload: { platform: 'YouTube Shorts' | 'Instagram Reels'; url: string; views: number }) => void;
  onToast: (msg: string) => void;
}

export const AffiliateSection: React.FC<AffiliateSectionProps> = ({
  user,
  videos,
  onSubmitVideo,
  onToast,
}) => {
  const isNaturallyUnlocked = user.verifiedGmails >= 6 && user.activeReferrals >= 2;
  const [previewUnlocked, setPreviewUnlocked] = useState(false);
  const unlocked = isNaturallyUnlocked || previewUnlocked;

  const [platform, setPlatform] = useState<'YouTube Shorts' | 'Instagram Reels'>('YouTube Shorts');
  const [url, setUrl] = useState('');
  const [views, setViews] = useState('1000');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim().startsWith('http')) {
      return onToast('Enter a valid video URL starting with https://');
    }
    const v = Math.max(100, parseInt(views, 10) || 1000);
    onSubmitVideo({ platform, url: url.trim(), views: v });
    setUrl('');
    setViews('1000');
  };

  const gmailPct = Math.min(100, (user.verifiedGmails / 6) * 100);
  const refPct = Math.min(100, (user.activeReferrals / 2) * 100);
  const myVideos = videos.filter((v) => v.userId === user.id);

  return (
    <div className="space-y-6">
      <div className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <p className="text-xs font-semibold text-[#2563EB] dark:text-sky-400 inline-flex items-center gap-1.5">
              {unlocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              {unlocked ? 'Creator Affiliate Program Active' : 'Creator Affiliate Program (Locked)'}
            </p>
            <h2 className="font-display text-2xl font-bold text-white dark:text-white mt-0.5">
              Earn ₹10 Per 1,000 Verified Views
            </h2>
            <p className="text-sm text-slate-300 dark:text-slate-300 mt-1">
              Publish YouTube Shorts or Instagram Reels about OnlineEarning and receive daily payout tracking.
            </p>
          </div>
          {!isNaturallyUnlocked && (
            <button
              type="button"
              onClick={() => setPreviewUnlocked((v) => !v)}
              className="px-3.5 py-2 rounded-md border border-sky-400/25 dark:border-sky-400/30 text-xs font-semibold text-white dark:text-white hover:bg-[#030a17] dark:hover:bg-[#092646] cursor-pointer whitespace-nowrap"
            >
              {previewUnlocked ? 'View Locked State' : 'Preview Submission Form'}
            </button>
          )}
        </div>

        {/* Eligibility bars */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-sky-400/20 dark:border-sky-400/20">
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-semibold">
              <span className="text-white dark:text-white">Verified Gmails</span>
              <span className="font-mono-nums text-[#0D9488] dark:text-teal-400">
                {user.verifiedGmails} / 6
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-slate-800 dark:bg-[#030a17] overflow-hidden">
              <div className="h-full bg-[#0D9488]" style={{ width: `${gmailPct}%` }} />
            </div>
            <p className="text-[11px] text-slate-400 dark:text-slate-400">
              Minimum 6 verified Gmail tasks required.
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-semibold">
              <span className="text-white dark:text-white">Active Referrals</span>
              <span className="font-mono-nums text-[#2563EB] dark:text-sky-400">
                {user.activeReferrals} / 2
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-slate-800 dark:bg-[#030a17] overflow-hidden">
              <div className="h-full bg-[#2563EB]" style={{ width: `${refPct}%` }} />
            </div>
            <p className="text-[11px] text-slate-400 dark:text-slate-400">
              Minimum 2 active referrals required.
            </p>
          </div>
        </div>

        {unlocked && (
          <form onSubmit={handleSubmit} className="pt-5 border-t border-sky-400/20 dark:border-sky-400/20 space-y-4">
            <h3 className="font-display text-sm font-bold text-white dark:text-white">
              Submit Your Video for Review &amp; Daily Payout
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">Platform</span>
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as typeof platform)}
                  className="w-full h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm text-white dark:text-white"
                >
                  <option>YouTube Shorts</option>
                  <option>Instagram Reels</option>
                </select>
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">Video URL</span>
                <input
                  required
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://youtube.com/shorts/..."
                  className="w-full h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm text-white dark:text-white"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">Current Views</span>
                <input
                  required
                  type="number"
                  min={100}
                  value={views}
                  onChange={(e) => setViews(e.target.value)}
                  className="w-full h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm font-mono-nums text-white dark:text-white"
                />
              </label>
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-md bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold cursor-pointer"
            >
              Submit Video (Est. ₹{((parseInt(views, 10) || 0) / 1000 * 10).toFixed(2)})
            </button>
          </form>
        )}
      </div>

      <div className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-sky-400/20 dark:border-sky-400/20">
          <h3 className="font-display text-sm font-bold text-white dark:text-white">
            My Submitted Videos &amp; Payout History
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#030a17] dark:bg-[#030a17] text-xs font-semibold text-slate-300 dark:text-slate-400 border-b border-sky-400/20 dark:border-sky-400/20">
              <tr>
                <th className="px-4 py-3">Platform</th>
                <th className="px-4 py-3">URL</th>
                <th className="px-4 py-3 text-right">Views</th>
                <th className="px-4 py-3 text-right">Est. Payout</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-sky-400/15">
              {myVideos.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-400 dark:text-slate-400">
                    No affiliate videos submitted yet.
                  </td>
                </tr>
              ) : (
                myVideos.map((v) => (
                  <tr key={v.id}>
                    <td className="px-4 py-3 font-medium text-white dark:text-white whitespace-nowrap">{v.platform}</td>
                    <td className="px-4 py-3 text-xs font-mono-nums text-[#2563EB] dark:text-sky-400 max-w-[260px] truncate">{v.url}</td>
                    <td className="px-4 py-3 text-right font-mono-nums">{v.views.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3 text-right font-mono-nums font-bold">₹{v.payout.toFixed(2)}</td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-semibold ${v.status === 'Approved' ? 'text-[#059669] dark:text-emerald-400' : 'text-[#D97706] dark:text-amber-400'}`}>
                        {v.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

/* ── Support & Complaints ── */
interface SupportSectionProps {
  user: UserAccount;
  complaints: ComplaintTicket[];
  onSubmitComplaint: (payload: { category: string; subject: string; message: string }) => void;
}

type SupportLang = 'hinglish' | 'hi' | 'en';

function getSupportReply(question: string, user: UserAccount, lang: SupportLang): string {
  const q = question.toLowerCase();
  const isWithdraw = /withdraw|upi|payout|bank|minimum|redeem|voucher|recharge|paisa|nikal/.test(q);
  const isGmail = /gmail|email|account|copy|password|dob/.test(q);
  const isWhatsapp = /whatsapp|share|group|batch/.test(q);
  const isRefer = /refer|invite|code|link|bonus/.test(q);
  const isAffiliate = /affiliate|reel|youtube|short|view/.test(q);
  const isBalance = /balance|hold|pending|wallet|earn|kitna/.test(q);
  const isTelegram = /telegram|tg|channel|apk|app|download/.test(q);

  const snap = `Balance: ${formatINR(user.balance)} · Pending: ${formatINR(user.pendingHold)} · Verified Gmails: ${user.verifiedGmails}`;

  if (isWithdraw) {
    if (lang === 'hi') {
      return `न्यूनतम निकासी ₹${PORTAL_CONFIG.minWithdrawal}+ (बैंक प्रीसेट ₹112, वाउचर ₹100) है। भुगतान 24–48 घंटों में प्रोसेस होता है। (${snap})`;
    }
    if (lang === 'en') {
      return `Fixed payout presets start at ₹112 for Bank Transfer and ₹100 for Vouchers. Payouts settle within 24–48 hours. (${snap})`;
    }
    return `Fixed payout boxes Bank ke liye ₹112 aur Voucher ke liye ₹100 se start hote hain. Payout 24–48 ghante me process hota hai. (${snap})`;
  }
  if (isGmail) {
    if (lang === 'hi') {
      return `Tasks -> Fresh Gmail Account Creation खोलें। सभी 4 फ़ील्ड (Name, DOB, Gmail, Password) कॉपी करने पर ही Submit बटन अनलॉक होगा। इनाम: ₹${PORTAL_CONFIG.smartTaskMinReward}–₹${PORTAL_CONFIG.smartTaskMaxReward}।`;
    }
    if (lang === 'en') {
      return `Open Tasks -> Fresh Gmail Account Creation. Copy all 4 fields (Name, DOB, Gmail, Password) to unlock Submit. Reward range: ₹${PORTAL_CONFIG.smartTaskMinReward}–₹${PORTAL_CONFIG.smartTaskMaxReward}.`;
    }
    return `Tasks -> Fresh Gmail Account Creation kholein. Charo fields (Name, DOB, Gmail, Password) Copy karne par hi Submit unlock hoga. Reward: ₹${PORTAL_CONFIG.smartTaskMinReward}–₹${PORTAL_CONFIG.smartTaskMaxReward}.`;
  }
  if (isWhatsapp) {
    if (lang === 'hi') {
      return `WhatsApp Share टास्क में +5 बैच (6 सेकंड कूलडाउन) से 25 शेयर पर ₹25, 50 पर ₹50 और 100 पर ₹100 मिलते हैं। आपका प्रगति: ${user.whatsappShares}/100।`;
    }
    if (lang === 'en') {
      return `WhatsApp Share pays ₹25 at 25 shares, ₹50 at 50, and ₹100 at 100 (supports +5 batch with 6s cooldown). Current progress: ${user.whatsappShares}/100.`;
    }
    return `WhatsApp Share me +5 batch (6s cooldown) se 25 shares par ₹25, 50 par ₹50 aur 100 par ₹100 milte hain. Aapki progress: ${user.whatsappShares}/100.`;
  }
  if (isRefer) {
    if (lang === 'hi') {
      return `आपका रेफरल कोड ${user.referralCode} है। दोस्त द्वारा 2 सत्यापित टास्क पूरे करने पर ₹${PORTAL_CONFIG.referralBonus} बोनस मिलता है।`;
    }
    if (lang === 'en') {
      return `Your referral code is ${user.referralCode}. Earn ₹${PORTAL_CONFIG.referralBonus} once your friend finishes 2 verified tasks.`;
    }
    return `Aapka referral code ${user.referralCode} hai. Friend ke 2 verified tasks complete hone par ₹${PORTAL_CONFIG.referralBonus} milta hai.`;
  }
  if (isAffiliate) {
    if (lang === 'hi') {
      return `Affiliate के लिए ${PORTAL_CONFIG.affiliateMinGmails} verified Gmails (आपके: ${user.verifiedGmails}) और ${PORTAL_CONFIG.affiliateMinRefers} active referrals (आपके: ${user.activeReferrals}) चाहिए। ₹${PORTAL_CONFIG.affiliateRatePer1k} / 1,000 व्यूज़।`;
    }
    if (lang === 'en') {
      return `Creator Affiliate unlocks at ${PORTAL_CONFIG.affiliateMinGmails} verified Gmails (you: ${user.verifiedGmails}) and ${PORTAL_CONFIG.affiliateMinRefers} active referrals (you: ${user.activeReferrals}), paying ₹${PORTAL_CONFIG.affiliateRatePer1k} per 1,000 views.`;
    }
    return `Affiliate unlock ke liye ${PORTAL_CONFIG.affiliateMinGmails} verified Gmails (aapke: ${user.verifiedGmails}) aur ${PORTAL_CONFIG.affiliateMinRefers} active referrals (aapke: ${user.activeReferrals}) chahiye. ₹${PORTAL_CONFIG.affiliateRatePer1k} / 1k views.`;
  }
  if (isBalance) {
    return lang === 'hi'
      ? `आपका लाइव वॉलेट स्नैपशॉट — ${snap}। अप्रूवल के बाद पेंडिंग बैलेंस उपलब्ध बैलेंस में जुड़ जाता है।`
      : `Live wallet snapshot — ${snap}. Pending balance moves to available once admin verifies your submissions.`;
  }
  if (isTelegram) {
    return `Official Channel: ${PORTAL_CONFIG.tgChannel} · Support Group: ${PORTAL_CONFIG.tgSupport} · App Version: ${PORTAL_CONFIG.appVersion}`;
  }

  // Strict website-only guardrail
  if (lang === 'hi') {
    return `मैं केवल OnlineEarning वेबसाइट (वॉलेट, निकासी, Gmail/WhatsApp टास्क, रेफरल, Affiliate, Telegram और APK) से जुड़े सवालों का जवाब दे सकता हूँ। किसी खास समस्या के लिए नीचे टिकट जमा करें।`;
  }
  if (lang === 'en') {
    return `I only answer questions about OnlineEarning (wallet, withdrawals, Gmail/WhatsApp tasks, referrals, affiliate payouts, Telegram, and APK). Please file a ticket below for account-specific help.`;
  }
  return `Main sirf OnlineEarning website (wallet, withdrawal, Gmail/WhatsApp task, referral, affiliate, Telegram/APK) ke sawalon ka jawab de sakta hoon. Account issue ke liye neeche Complaint Ticket submit karein.`;
}

export const SupportSection: React.FC<SupportSectionProps> = ({
  user,
  complaints,
  onSubmitComplaint,
}) => {
  const [lang, setLang] = useState<SupportLang>('en');
  const [chatInput, setChatInput] = useState('');
  const [chatLog, setChatLog] = useState<{ role: 'bot' | 'user'; text: string }[]>([
    {
      role: 'bot',
      text: `Hello! I am the official OnlineEarning support assistant. Live Snapshot — Balance: ${formatINR(user.balance)} · Pending: ${formatINR(user.pendingHold)}.`,
    },
  ]);

  const [category, setCategory] = useState<string>(COMPLAINT_CATEGORIES[0]);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');

  const handleChatSend = (e: React.FormEvent) => {
    e.preventDefault();
    const q = chatInput.trim();
    if (!q) return;
    const reply = getSupportReply(q, user, lang);
    setChatLog((prev) => [...prev, { role: 'user', text: q }, { role: 'bot', text: reply }]);
    setChatInput('');
  };

  const handleTicket = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return;
    onSubmitComplaint({ category, subject: subject.trim(), message: message.trim() });
    setSubject('');
    setMessage('');
  };

  const myTickets = complaints.filter((c) => c.userId === user.id);

  return (
    <div className="space-y-6">
      {/* Quick Telegram & APK strip */}
      <div className="oe-theme-card flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sky-400/25 dark:border-sky-400/25 bg-[#060d1b] dark:bg-[#060d1b] p-4">
        <div className="text-xs text-slate-200 dark:text-slate-200">
          <strong className="text-white dark:text-white">Official Community &amp; App:</strong>{' '}
          {PORTAL_CONFIG.appVersion}
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={PORTAL_CONFIG.tgChannel}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Telegram Channel
          </a>
          <a
            href={PORTAL_CONFIG.tgSupport}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/25 dark:border-sky-400/30 px-3 py-1.5 text-xs font-semibold text-white dark:text-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Support Group
          </a>
          <a
            href={PORTAL_CONFIG.appDownloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Download APK
          </a>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Help Desk Assistant */}
        <div className="oe-theme-card lg:col-span-5 bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg p-5 flex flex-col h-[440px]">
          <div className="flex items-start justify-between gap-2 border-b border-sky-400/20 dark:border-sky-400/20 pb-3 mb-3">
            <div>
              <h2 className="font-display text-base font-bold text-white dark:text-white">
                Support AI (Website-Only)
              </h2>
              <p className="text-[11px] text-slate-400 dark:text-slate-400">
                Live wallet snapshot &amp; instant portal help.
              </p>
            </div>
            <div className="inline-flex rounded border border-sky-400/25 dark:border-sky-400/25 p-0.5 text-[10px] font-semibold">
              {([
                { id: 'hinglish', label: 'Hinglish' },
                { id: 'hi', label: 'हिंदी में' },
                { id: 'en', label: 'EN' },
              ] as const).map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setLang(l.id)}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    lang === l.id ? 'bg-[#0F172A] text-white dark:bg-sky-600' : 'text-slate-300 dark:text-slate-300'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 oe-scroll">
            {chatLog.map((m, i) => (
              <div
                key={i}
                className={`p-3 rounded-md text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-[#0F172A] dark:bg-sky-600 text-white ml-8'
                    : 'bg-[#030a17] dark:bg-[#030a17] text-slate-100 dark:text-slate-200 border border-sky-400/20 dark:border-sky-400/20 mr-6'
                }`}
              >
                {m.text}
              </div>
            ))}
          </div>
          <form onSubmit={handleChatSend} className="pt-3 mt-2 border-t border-sky-400/20 dark:border-sky-400/20 flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={lang === 'hi' ? 'वॉलेट या टास्क के बारे में पूछें...' : 'Ask about wallet, tasks, payouts...'}
              className="flex-1 h-9 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-xs text-white dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            />
            <button
              type="submit"
              aria-label="Send question"
              className="h-9 px-3 rounded-md bg-[#0D9488] hover:bg-[#0F766E] text-white cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>

        {/* Complaint Form */}
        <form
          onSubmit={handleTicket}
          className="lg:col-span-7 bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg p-6 space-y-4"
        >
          <div>
            <h2 className="font-display text-base font-bold text-white dark:text-white">
              Raise a Complaint or Support Query
            </h2>
            <p className="text-xs text-slate-300 dark:text-slate-400 mt-0.5">
              Issues with hold balance, pending payouts, or rejected tasks? Submit a ticket below.
            </p>
          </div>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
              Complaint Category
            </span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm text-white dark:text-white"
            >
              {COMPLAINT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">Subject</span>
            <input
              required
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Pending payout WD-8820"
              className="w-full h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm text-white dark:text-white"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">Details</span>
            <textarea
              required
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Include task ID or withdrawal ID for faster resolution..."
              className="w-full px-3 py-2.5 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm text-white dark:text-white"
            />
          </label>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-md bg-[#0F172A] hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-sm font-semibold cursor-pointer"
          >
            Submit Complaint Ticket
          </button>
        </form>
      </div>

      {/* Submitted Complaints */}
      <div className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-sky-400/20 dark:border-sky-400/20">
          <h3 className="font-display text-sm font-bold text-white dark:text-white">
            My Submitted Complaints
          </h3>
        </div>
        <div className="divide-y divide-[#E2E8F0] dark:divide-sky-400/15">
          {myTickets.length === 0 ? (
            <p className="p-6 text-sm text-center text-slate-400 dark:text-slate-400">
              No complaints submitted yet.
            </p>
          ) : (
            myTickets.map((t) => (
              <div key={t.id} className="p-5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-slate-400 dark:text-slate-400">
                    <span className="font-mono-nums font-bold text-white dark:text-white">{t.id}</span>
                    <span aria-hidden="true">·</span>
                    <span>{t.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-nums">{t.createdAt}</span>
                  </div>
                  <span className={`font-semibold ${t.status === 'Resolved' ? 'text-[#059669] dark:text-emerald-400' : 'text-[#D97706] dark:text-amber-400'}`}>
                    {t.status}
                  </span>
                </div>
                <p className="font-display text-sm font-bold text-white dark:text-white">
                  {t.subject}
                </p>
                <p className="text-xs text-slate-300 dark:text-slate-300">{t.message}</p>
                {t.reply && (
                  <p className="mt-2 p-2.5 rounded bg-[#030a17] dark:bg-[#030a17] border border-sky-400/20 dark:border-sky-400/20 text-xs text-white dark:text-sky-200">
                    <strong>Desk Reply:</strong> {t.reply}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
