import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { auth } from '../firebase';
import type { TaskSubmission, UserAccount } from '../types';
import type { StreakState } from '../utils/spinAndStreak';

export interface TelegramBindingInfo {
  uid: string;
  telegramUserId: string;
  telegramUsername?: string;
  telegramFirstName?: string;
  boundAt: string;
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
  error?: string;
}

interface TelegramBindCardProps {
  user: UserAccount;
  gatewayUrl?: string;
  existingSubmissions?: TaskSubmission[];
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
  onBotDataSynced,
  onToast,
}) => {
  const cleanGw = (gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [botUsername, setBotUsername] = useState('onlineearning_cv_bot');
  const [binding, setBinding] = useState<TelegramBindingInfo | null>(() =>
    user.telegramBound && user.telegramUserId
      ? {
          uid: user.id,
          telegramUserId: user.telegramUserId,
          telegramUsername: user.telegramUsername,
          boundAt: user.telegramBoundAt || '',
          lockSignature: user.telegramBindSignature,
        }
      : null
  );
  const [bindCode, setBindCode] = useState<string>('');
  const [expiresInSec, setExpiresInSec] = useState<number>(0);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const fetchStatus = async (silent = false) => {
    const fbUser = auth.currentUser;
    if (!fbUser) return;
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
        if (!silent) setErrMsg(json.error || 'Could not fetch Telegram bind status.');
        return;
      }
      if (json.botUsername) setBotUsername(json.botUsername);
      if (json.binding) {
        setBinding(json.binding);
        setBindCode('');
      } else if (json.activeCode?.code) {
        setBindCode(json.activeCode.code);
        setExpiresInSec(json.activeCode.expiresInSec || 0);
      }
      if (onBotDataSynced) {
        await onBotDataSynced({
          binding: json.binding || null,
          streak: json.streak || null,
          botSubmissions: json.botSubmissions || [],
        });
      }
      if (!silent) {
        onToast(
          json.bound
            ? 'Telegram Bind Verified & Synced!'
            : 'Status checked. Bot me /bind CODE bhejein.'
        );
      }
    } catch (err) {
      if (!silent) setErrMsg(err instanceof Error ? err.message : 'Network error');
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

  const handleGenerateCode = async () => {
    const fbUser = auth.currentUser;
    if (!fbUser) {
      onToast('Please sign in first.');
      return;
    }
    setGenerating(true);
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
        }
        setErrMsg(json.error || 'Could not generate bind code.');
        onToast(json.error || 'Bind code failed');
        return;
      }
      if (json.botUsername) setBotUsername(json.botUsername);
      setBindCode(String(json.bindCode || ''));
      setExpiresInSec(Number(json.ttlSeconds || 600));
      onToast('1-Time Bind Code generated! Copy karke bot me bhejein.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gateway unavailable';
      setErrMsg(msg);
      onToast(msg);
    } finally {
      setGenerating(false);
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

  const isLockedBound = Boolean(binding?.telegramUserId || user.telegramBound);
  const displayTgId = binding?.telegramUserId || user.telegramUserId || '';
  const displayTgUser = binding?.telegramUsername || user.telegramUsername || '';

  return (
    <div className="bg-[#060d1b] border border-sky-400/30 rounded-xl p-5 space-y-4 text-xs shadow-lg">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-300 text-[10.5px] font-bold uppercase tracking-wider">
            <ShieldCheck className="w-3.5 h-3.5" /> Telegram Account Bind • 1-Time Security Lock
          </div>
          <h3 className="font-display text-base font-extrabold text-white">
            {isLockedBound
              ? 'Telegram Bot Permanently Linked'
              : 'Bind Your Telegram Bot (Channel + Group Verified Required)'}
          </h3>
          <p className="text-slate-300 leading-relaxed max-w-2xl">
            {isLockedBound
              ? 'Aapka account permanently 1-to-1 Telegram Bot se bind hai. Bot ke zariye sirf Daily Check-In aur Fresh Gmail Email Task perform kar sakte hain.'
              : 'Pehle @' +
                botUsername +
                ' par Channel + Group join verify karein. Uske baad yahan se 1-Time Bind Code lekar bot me bhejein. Security rule: 1 account sirf 1 baar bind hota hai.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchStatus(false)}
          disabled={loading}
          className="px-3 py-1.5 rounded-lg border border-sky-400/30 hover:bg-sky-500/10 text-sky-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Syncing...' : 'Sync Bot'}
        </button>
      </div>

      {errMsg && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-400/40 text-rose-200">
          {errMsg}
        </div>
      )}

      {isLockedBound ? (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-400/35 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-emerald-300 font-extrabold flex items-center gap-1.5 text-sm">
              <Lock className="w-4 h-4" /> Bound &amp; Locked Permanently
            </p>
            <p className="font-mono text-slate-200">
              Telegram ID: <strong className="text-white">{displayTgId}</strong>
              {displayTgUser ? ` (@${displayTgUser})` : ''}
            </p>
            <p className="text-[11px] text-slate-400">
              Allowed inside Bot: <strong className="text-sky-300">Daily Check-In</strong> &amp;{' '}
              <strong className="text-sky-300">Fresh Email (Gmail) Task</strong> only.
            </p>
          </div>

          <a
            href={`https://t.me/${botUsername}`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5"
          >
            Open @{botUsername} <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`https://t.me/${botUsername}?start=verify`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold inline-flex items-center gap-1.5"
            >
              1. Verify Channel &amp; Group in Bot <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={() => void handleGenerateCode()}
              disabled={generating}
              className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {generating ? 'Generating...' : bindCode ? 'Regenerate 1-Time Code' : '2. Generate 1-Time Bind Code'}
            </button>
          </div>

          {bindCode && (
            <div className="p-4 rounded-xl bg-[#030a17] border border-indigo-400/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-indigo-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" /> Single-Use Bind Command (Valid {Math.floor(expiresInSec / 60)}m {expiresInSec % 60}s)
                </span>
                <span className="text-[11px] text-amber-300 font-semibold">
                  🔒 1 Account = 1 Permanent Link Only
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-slate-950 border border-sky-400/30 font-mono text-sm font-extrabold text-emerald-300 tracking-wide">
                  /bind {bindCode}
                </div>
                <button
                  type="button"
                  onClick={() => void copyCommand(`/bind ${bindCode}`, 'Bind Command')}
                  className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy `/bind`
                </button>
                <a
                  href={`https://t.me/${botUsername}?start=${encodeURIComponent(bindCode)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5"
                >
                  Open Bot &amp; Auto-Bind <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <p className="text-[11px] text-slate-400">
                Bot me code bhejne ke baad upar <strong className="text-sky-300">Sync Bot</strong> par click karein — turant{' '}
                <CheckCircle2 className="w-3 h-3 inline text-emerald-400" /> Permanently Linked dikhega.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
