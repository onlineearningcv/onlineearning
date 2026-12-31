import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  CalendarCheck2,
  CheckCircle2,
  Copy,
  ExternalLink,
  Gift,
  Lock,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { auth } from '../firebase';
import type { DashboardTab, TaskSubmission, UserAccount } from '../types';
import type { StreakState } from '../utils/spinAndStreak';

export interface TelegramBindingInfo {
  uid: string;
  telegramUserId: string;
  telegramUsername?: string;
  telegramFirstName?: string;
  boundAt: string;
  bonusAmount?: number;
  bonusStatus?: 'PendingSync' | 'Credited' | string;
  bonusCreditedAt?: string | null;
  lockSignature?: string;
}

export interface BotEmailSubmissionDto {
  id: string;
  uid: string;
  userName: string;
  userEmail: string;
  telegramUserId: string;
  telegramUsername?: string;
  submittedEmail: string;
  submittedPassword?: string;
  amount: number;
  status: string;
  syncedToFirestore?: boolean;
  createdAt: string;
}

interface BindStatusResponse {
  ok: boolean;
  bound?: boolean;
  binding?: TelegramBindingInfo | null;
  activeCode?: { code: string; expiresAt: string; expiresInSec: number } | null;
  botUsername?: string;
  channelUrl?: string;
  groupUrl?: string;
  streak?: StreakState | null;
  botSubmissions?: BotEmailSubmissionDto[];
  botWallet?: {
    addedBalance: number;
    approvedTaskAmt: number;
    availableBalance: number;
    pendingAmt: number;
    paidDepositsCount: number;
  } | null;
  error?: string;
}

interface TelegramBindCardProps {
  user: UserAccount;
  gatewayUrl?: string;
  existingSubmissions?: TaskSubmission[];
  onNavigateTab?: (tab: DashboardTab) => void;
  onBotDataSynced?: (payload: {
    binding?: TelegramBindingInfo | null;
    streak?: StreakState | null;
    botSubmissions?: BotEmailSubmissionDto[];
  }) => Promise<void> | void;
  onToast: (msg: string) => void;
}

export const TelegramBindCard: React.FC<TelegramBindCardProps> = ({
  user,
  gatewayUrl,
  onNavigateTab,
  onBotDataSynced,
  onToast,
}) => {
  const cleanGw = (gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
  const [loading, setLoading] = useState(false);
  const [joiningBot, setJoiningBot] = useState(false);
  const [awaitingBotReturn, setAwaitingBotReturn] = useState(false);
  const [showManualFallback, setShowManualFallback] = useState(true);
  const [botUsername, setBotUsername] = useState('onlineearning_cv_bot');
  const isPostResetUserBind = Boolean(
    user.telegramBound &&
      user.telegramUserId &&
      user.telegramBoundAt &&
      String(user.telegramBoundAt) >= '2026-12-31T19:55:00Z'
  );
  const [binding, setBinding] = useState<TelegramBindingInfo | null>(() =>
    isPostResetUserBind
      ? {
          uid: user.id,
          telegramUserId: user.telegramUserId || '',
          telegramUsername: user.telegramUsername,
          boundAt: user.telegramBoundAt || '',
          bonusAmount: 5,
          bonusStatus: user.telegramBonusCredited ? 'Credited' : 'PendingSync',
          lockSignature: user.telegramBindSignature,
        }
      : null
  );
  const [bindCode, setBindCode] = useState<string>('');
  const [expiresInSec, setExpiresInSec] = useState<number>(0);
  const [botWallet, setBotWallet] = useState<BindStatusResponse['botWallet']>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const onSyncedRef = useRef(onBotDataSynced);
  onSyncedRef.current = onBotDataSynced;

  const fetchStatus = async (silent = false): Promise<BindStatusResponse | null> => {
    const fbUser = auth.currentUser;
    if (!fbUser) return null;
    if (!silent) setLoading(true);
    setErrMsg(null);
    try {
      const idToken = await fbUser.getIdToken();
      const res = await fetch(`${cleanGw}/api/telegram/bind/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const json = (await res.json()) as BindStatusResponse;
      if (!res.ok || !json.ok) {
        if (!silent) setErrMsg(json.error || 'Could not check Telegram Bot status.');
        return null;
      }
      if (json.botUsername) setBotUsername(json.botUsername);
      if (json.botWallet) setBotWallet(json.botWallet);
      let activeBinding = json.binding || null;
      if (!activeBinding && isPostResetUserBind && user.telegramUserId) {
        // Restore permanent post-reset binding on Gateway if container restarted cleanly
        try {
          const restRes = await fetch(`${cleanGw}/api/telegram/bind/restore`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              idToken,
              email: user.email,
              name: user.name,
              appId: user.appId,
              telegramUserId: user.telegramUserId,
              telegramUsername: user.telegramUsername || '',
              boundAt: user.telegramBoundAt || '',
              bonusCredited: Boolean(user.telegramBonusCredited),
              lockSignature: user.telegramBindSignature || '',
            }),
          });
          const restJson = await restRes.json();
          if (restRes.ok && restJson?.binding) {
            activeBinding = restJson.binding;
          }
        } catch {
          // non-fatal
        }
      }

      if (activeBinding) {
        setBinding(activeBinding);
        setBindCode('');
        setAwaitingBotReturn(false);
      } else {
        setBinding(null);
        if (json.activeCode?.code) {
          setBindCode(json.activeCode.code);
          setExpiresInSec(json.activeCode.expiresInSec || 0);
        } else {
          // Auto-issue a fresh live /bind code so Dashboard always shows a valid ready-to-copy command
          try {
            const reqRes = await fetch(`${cleanGw}/api/telegram/bind/request`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                idToken,
                name: user.name,
                appId: user.appId,
                email: user.email,
              }),
            });
            const reqJson = await reqRes.json();
            if (reqRes.ok && reqJson?.bindCode) {
              setBindCode(String(reqJson.bindCode));
              setExpiresInSec(Number(reqJson.ttlSeconds || 1800));
            }
          } catch {
            // non-fatal
          }
        }
      }
      if (onSyncedRef.current) {
        await onSyncedRef.current({
          binding: activeBinding,
          streak: json.streak || null,
          botSubmissions: json.botSubmissions || [],
        });
      }
      if (!silent) {
        onToast(
          json.bound
            ? 'Telegram Bot Connected & ₹5 Bonus Synced!'
            : 'Status checked. Join Bot par click karke verify complete karein.'
        );
      }
      return json;
    } catch (err) {
      if (!silent) setErrMsg(err instanceof Error ? err.message : 'Network error');
      return null;
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void fetchStatus(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id, cleanGw]);

  useEffect(() => {
    if (expiresInSec <= 0) return;
    const t = window.setInterval(() => {
      setExpiresInSec((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [expiresInSec]);

  // Automatic polling while user is in Telegram clicking Start + Verify -> auto-collect ₹5 on return!
  useEffect(() => {
    if (!awaitingBotReturn || binding?.telegramUserId) return;
    let cancelled = false;
    let ticks = 0;
    const iv = window.setInterval(async () => {
      if (cancelled) return;
      ticks += 1;
      const res = await fetchStatus(true);
      if (res?.bound || ticks >= 30) {
        setAwaitingBotReturn(false);
        window.clearInterval(iv);
      }
    }, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(iv);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awaitingBotReturn, binding?.telegramUserId]);

  const handleJoinBotAutoBind = async () => {
    const fbUser = auth.currentUser;
    if (!fbUser) {
      onToast('Please sign in first.');
      return;
    }
    setJoiningBot(true);
    setErrMsg(null);
    try {
      const idToken = await fbUser.getIdToken();
      const res = await fetch(`${cleanGw}/api/telegram/bind/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          name: user.name,
          appId: user.appId,
          email: user.email,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        if (json.alreadyBound && json.binding) {
          setBinding(json.binding);
          await onSyncedRef.current?.({ binding: json.binding });
        }
        setErrMsg(json.error || 'Could not launch Join Bot.');
        onToast(json.error || 'Could not start Join Bot');
        return;
      }
      const nextBotUser = String(json.botUsername || botUsername || 'onlineearning_cv_bot');
      const code = String(json.bindCode || '');
      setBotUsername(nextBotUser);
      setBindCode(code);
      setExpiresInSec(Number(json.ttlSeconds || 600));
      setAwaitingBotReturn(true);

      const deepLink = `https://t.me/${nextBotUser}?start=${encodeURIComponent(code)}`;
      window.open(deepLink, '_blank', 'noopener,noreferrer');
      onToast('Telegram Bot open ho raha hai — START & Verify dabate hi ₹5 auto-collect ho jayega!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gateway unavailable';
      setErrMsg(msg);
      onToast(msg);
    } finally {
      setJoiningBot(false);
    }
  };

  const copyCommand = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
    } catch {
      // ignore
    }
    onToast(`${label} copied`);
  };

  const isLockedBound = Boolean(binding?.telegramUserId);
  const displayTgId = binding?.telegramUserId || '';
  const displayTgUser = binding?.telegramUsername || '';
  const bonusCredited = Boolean(user.telegramBonusCredited || binding?.bonusStatus === 'Credited');
  const deepLinkHref = bindCode
    ? `https://t.me/${botUsername}?start=${encodeURIComponent(bindCode)}`
    : `https://t.me/${botUsername}`;

  return (
    <div className="oe-tg-hero-card rounded-2xl border border-sky-400/40 p-5 sm:p-6 space-y-5 text-xs relative overflow-hidden">
      {/* Top Hero Row */}
      <div className="flex flex-wrap items-start justify-between gap-4 relative z-10">
        <div className="flex items-start gap-3.5 max-w-2xl">
          <div className="oe-bot-float w-12 h-12 rounded-2xl bg-gradient-to-br from-[#229ED9] via-indigo-500 to-emerald-500 text-white flex items-center justify-center shadow-lg shadow-sky-500/30 shrink-0 border border-white/25">
            <Bot className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#229ED9]/20 border border-[#229ED9]/45 text-sky-200 text-[10.5px] font-extrabold uppercase tracking-wider">
                <Sparkles className="w-3 h-3 text-amber-300" /> Telegram Official Bot
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500/25 to-emerald-500/25 border border-amber-400/45 text-amber-200 text-[10.5px] font-extrabold">
                <Gift className="w-3 h-3 text-amber-300" /> +₹5 Instant Auto-Bonus
              </span>
            </div>
            <h3 className="font-display text-lg sm:text-xl font-extrabold text-white tracking-tight">
              {isLockedBound
                ? '🎉 Telegram Bot Linked & +₹5 Bonus Unlocked!'
                : 'Join Official Telegram Bot — Instant Auto-Bind & ₹5 Free'}
            </h3>
            <p className="text-slate-200 leading-relaxed">
              {isLockedBound
                ? 'Aapka Telegram Bot permanently 1-to-1 connected hai. Bot ke zariye sirf Daily Check-In (Streak) aur Fresh Gmail Email Tasks perform karein!'
                : 'Niche "Join Bot" par click karein, Telegram me Channel + Group join karke Verify dabayein — automatic bind ke saath turant ₹5 wallet me collect ho jayega!'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void fetchStatus(false)}
          disabled={loading}
          className="px-3.5 py-2 rounded-xl bg-[#030a17]/80 hover:bg-[#030a17] border border-sky-400/35 text-sky-200 font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Syncing...' : 'Sync Status'}
        </button>
      </div>

      {errMsg && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/45 text-rose-100 font-medium">
          {errMsg}
        </div>
      )}

      {isLockedBound ? (
        <div className="rounded-xl bg-[#030a17]/85 border border-emerald-400/40 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-emerald-300 font-extrabold text-sm">
                  <Lock className="w-4 h-4" /> Permanently Connected (1 User = 1 Link)
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                    bonusCredited
                      ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
                      : 'bg-amber-500/20 border border-amber-400/40 text-amber-300'
                  }`}
                >
                  {bonusCredited ? '💰 ₹5 Bonus Credited ✅' : '⚡ Auto-Collecting ₹5 Bonus...'}
                </span>
                {botWallet && botWallet.addedBalance > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-sky-500/20 border border-sky-400/40 text-sky-300">
                    💳 TG Added: ₹{botWallet.addedBalance}
                  </span>
                )}
              </div>
              <p className="font-mono text-slate-200">
                Telegram ID: <strong className="text-white">{displayTgId}</strong>
                {displayTgUser ? ` (@${displayTgUser})` : ''}
              </p>
            </div>

            <a
              href={`https://t.me/${botUsername}`}
              target="_blank"
              rel="noopener noreferrer"
              className="oe-tg-btn-shimmer px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#229ED9] via-indigo-500 to-emerald-500 text-white font-extrabold inline-flex items-center gap-2 shadow-lg shadow-emerald-500/20"
            >
              <Bot className="w-4 h-4" /> Open @{botUsername} <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="flex flex-wrap gap-2">
            <a
              href="/tg-app"
              className="oe-neon-pill oe-neon-pill-blue px-4 py-2 rounded-xl text-white font-extrabold inline-flex items-center gap-1.5"
            >
              💸 Open Withdraw Mini App
            </a>
            {onNavigateTab && (
              <>
                <button
                  type="button"
                  onClick={() => onNavigateTab('wallet')}
                  className="oe-neon-pill oe-neon-pill-green px-3.5 py-2 rounded-xl text-white font-bold cursor-pointer"
                >
                  💸 Withdraw Bank
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('buyer_desk')}
                  className="oe-neon-pill oe-neon-pill-amber px-3.5 py-2 rounded-xl text-white font-bold cursor-pointer"
                >
                  🛍️ Upgrade to Buyer
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('payments')}
                  className="oe-neon-pill oe-neon-pill-purple px-3.5 py-2 rounded-xl text-white font-bold cursor-pointer"
                >
                  💳 Receive Payment QR
                </button>
              </>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-2.5 pt-2 border-t border-sky-400/15">
            <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-indigo-500/10 border border-indigo-400/30">
              <CalendarCheck2 className="w-4 h-4 text-amber-300 shrink-0" />
              <div>
                <p className="font-bold text-white">Daily Check-In in Bot</p>
                <p className="text-[11px] text-slate-300">Send `/checkin` or tap Daily Check-In button</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-400/30">
              <MailCheck className="w-4 h-4 text-emerald-300 shrink-0" />
              <div>
                <p className="font-bold text-white">Email (Gmail) Task in Bot</p>
                <p className="text-[11px] text-slate-300">Send `/gmail` for guided ₹14 Gmail task</p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Colorful 3-Step Animated Pipeline */}
          <div className="grid sm:grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl bg-[#030a17]/75 border border-[#229ED9]/35 flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-[#229ED9]/20 text-sky-300 font-extrabold flex items-center justify-center shrink-0">
                1
              </span>
              <div>
                <p className="font-bold text-white">Click Join Bot</p>
                <p className="text-[10.5px] text-slate-300">Auto-bind code sath open hoga</p>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#030a17]/75 border border-indigo-400/35 flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-indigo-500/20 text-indigo-300 font-extrabold flex items-center justify-center shrink-0">
                2
              </span>
              <div>
                <p className="font-bold text-white">Join Channel &amp; Group</p>
                <p className="text-[10.5px] text-slate-300">Bot me Verify button dabayein</p>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#030a17]/75 border border-emerald-400/35 flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-300 font-extrabold flex items-center justify-center shrink-0">
                ₹5
              </span>
              <div>
                <p className="font-bold text-white">Automatic ₹5 Collect</p>
                <p className="text-[10.5px] text-slate-300">Seedha aapke Wallet me credit!</p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleJoinBotAutoBind()}
              disabled={joiningBot}
              className="oe-tg-btn-shimmer px-6 py-3 rounded-xl bg-gradient-to-r from-[#229ED9] via-indigo-500 to-emerald-500 hover:brightness-110 text-white text-sm font-extrabold inline-flex items-center gap-2 shadow-xl shadow-indigo-500/25 cursor-pointer disabled:opacity-60"
            >
              <Bot className="w-5 h-5" />
              {joiningBot ? 'Opening Bot...' : 'Join Bot & Auto-Collect ₹5'}
              <ExternalLink className="w-4 h-4" />
            </button>

            {bindCode && (
              <a
                href={deepLinkHref}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-3 rounded-xl bg-[#030a17]/90 hover:bg-slate-900 border border-emerald-400/45 text-emerald-300 font-bold inline-flex items-center gap-1.5"
              >
                Open @{botUsername} Directly <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>

          {awaitingBotReturn && (
            <div className="p-3 rounded-xl bg-indigo-500/15 border border-indigo-400/40 text-indigo-100 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-semibold">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
                Waiting for Telegram verification… Bot me <strong>START</strong> aur <strong>Verify</strong> dabate hi ₹5 auto-collect ho jayega!
              </span>
              <span className="font-mono text-[11px] text-amber-300">
                Active Code: {bindCode} ({Math.floor(expiresInSec / 60)}m {expiresInSec % 60}s)
              </span>
            </div>
          )}

          {bindCode ? (
            <div className="rounded-xl bg-[#030a17]/95 border border-sky-400/35 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-sky-300 uppercase tracking-wide">
                  Telegram Bot Bind Command (Ya Bot me /login use karein)
                </span>
                <button
                  type="button"
                  onClick={() => setShowManualFallback((v) => !v)}
                  className="text-[11px] text-slate-300 hover:text-white underline cursor-pointer"
                >
                  {showManualFallback ? 'Hide command' : 'Show command'}
                </button>
              </div>
              {showManualFallback && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900/90 border border-emerald-400/30 rounded-lg px-3 py-2">
                    <span className="font-mono text-sm text-emerald-300 font-bold select-all">
                      /bind {bindCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyCommand(`/bind ${bindCode}`, 'Bot /bind Command')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy /bind
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-300">
                    Option 2 (Sabse Aasaan): Bot kholkar seedha <code className="text-amber-300">/login your@email.com password</code> bhejein — pehli baar login par auto-bind ho jayega aur kabhi logout nahi hoga!
                  </p>
                </>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-[#030a17]/80 border border-sky-400/25 p-3 text-[11px] text-slate-200">
              💡 <strong>Direct Bot Login Available:</strong> Telegram Bot me jakar <strong>🔐 Login Website Account</strong> dabayein ya <code className="text-amber-300">/login email password</code> bhejein!
            </div>
          )}

          <p className="text-[11px] text-slate-300 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>
              Security: 1 user sirf 1 baar permanently link ho sakta hai (<CheckCircle2 className="w-3 h-3 inline text-emerald-400" /> Verified Channel + Group required).
            </span>
          </p>
        </div>
      )}
    </div>
  );
};
