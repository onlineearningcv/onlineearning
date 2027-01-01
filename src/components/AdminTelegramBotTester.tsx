import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  Send,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import type { TelegramSettings } from '../types';
import type { BotEmailSubmissionDto, TelegramBindingInfo } from './TelegramBindCard';

interface ChatDiag {
  label: string;
  chatId: string | null;
  username?: string | null;
  title?: string;
  joinUrl?: string;
  reachable: boolean;
  botStatus?: string;
  botIsAdmin?: boolean;
  joined?: boolean;
  memberStatus?: string;
  botNeedsAdmin?: boolean;
  error?: string | null;
}

interface TelegramTesterRecord {
  userId: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  lastSeenAt?: string;
}

interface TelegramVerifyLog {
  id: string;
  telegramUserId: string;
  username?: string | null;
  bothJoined: boolean;
  channelJoined: boolean;
  channelStatus?: string;
  groupJoined: boolean;
  groupStatus?: string;
  checkedAt: string;
}

interface BotDailyLogItem {
  id: string;
  uid: string;
  email?: string;
  telegramUserId: string;
  dateKey: string;
  currentStreak: number;
  longestStreak?: number;
  checkedAt: string;
}

interface TelegramBotStatusResponse {
  ok: boolean;
  configured?: boolean;
  tokenHint?: string;
  mode?: string;
  channelUrl?: string;
  groupUrl?: string;
  webhookUrl?: string | null;
  lastError?: string | null;
  lastSyncAt?: string | null;
  bot?: { id: number; username?: string; firstName?: string } | null;
  diagnostics?: { channel: ChatDiag; group: ChatDiag } | null;
  testers?: TelegramTesterRecord[];
  verifyLogs?: TelegramVerifyLog[];
  bindings?: TelegramBindingInfo[];
  botEmailSubmissions?: BotEmailSubmissionDto[];
  botDailyLogs?: BotDailyLogItem[];
  telegramWithdrawals?: Array<{
    id: string;
    telegramUserId: string;
    userName?: string;
    amount: number;
    taxAmount?: number;
    totalDeducted?: number;
    destination: string;
    status: string;
    requestedAt: string;
  }>;
  error?: string;
}

interface VerifyJoinResult {
  ok: boolean;
  telegramUserId?: string;
  username?: string | null;
  bothJoined?: boolean;
  channel?: ChatDiag;
  group?: ChatDiag;
  error?: string;
}

interface AdminTelegramBotTesterProps {
  tgDraft: TelegramSettings;
  gatewayUrl: string;
  onImportBotSubmission?: (sub: BotEmailSubmissionDto) => Promise<boolean>;
  onAdminResetUserBind?: (uid: string) => Promise<boolean>;
  onToast: (msg: string) => void;
}

function getStoredGatewayKey(): string {
  try {
    return localStorage.getItem('oe_famapp_gateway_key_v1') || 'oe-famapp-test-2026';
  } catch {
    return 'oe-famapp-test-2026';
  }
}

export const AdminTelegramBotTester: React.FC<AdminTelegramBotTesterProps> = ({
  tgDraft,
  gatewayUrl,
  onImportBotSubmission,
  onAdminResetUserBind,
  onToast,
}) => {
  const cleanGw = (gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
  const [apiKey, setApiKey] = useState(getStoredGatewayKey);
  const [botMode, setBotMode] = useState<'auto' | 'webhook' | 'polling'>('auto');
  const [statusData, setStatusData] = useState<TelegramBotStatusResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [pollBusy, setPollBusy] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [testUserId, setTestUserId] = useState('');
  const [verifyResult, setVerifyResult] = useState<VerifyJoinResult | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const persistKey = (next: string) => {
    setApiKey(next);
    try {
      localStorage.setItem('oe_famapp_gateway_key_v1', next);
    } catch {
      // ignore
    }
  };

  const fetchStatus = async (refreshChats = true) => {
    setBusy(true);
    setErrMsg(null);
    try {
      const res = await fetch(`${cleanGw}/api/telegram/status?refresh=${refreshChats ? '1' : '0'}`, {
        headers: { 'x-api-key': apiKey },
      });
      const json = (await res.json()) as TelegramBotStatusResponse;
      if (!res.ok || !json.ok) {
        setErrMsg(json.error || `Gateway returned HTTP ${res.status}`);
      } else {
        setStatusData(json);
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to reach Render Gateway');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void fetchStatus(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanGw]);

  // Auto-restore Bot webhook immediately on Tester open if Render rebooted & Firestore has a token
  const [autoSyncAttempted, setAutoSyncAttempted] = useState(false);
  useEffect(() => {
    if (autoSyncAttempted) return;
    if (!statusData || statusData.configured) return;
    const tok = tgDraft.botToken.trim();
    if (!tok) return;
    setAutoSyncAttempted(true);
    void (async () => {
      try {
        const res = await fetch(`${cleanGw}/api/telegram/config`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
          body: JSON.stringify({
            botToken: tok,
            channelUrl: tgDraft.channelUrl.trim(),
            groupUrl: tgDraft.groupUrl.trim(),
            publicUrl: cleanGw,
            mode: 'auto',
          }),
        });
        const json = (await res.json()) as TelegramBotStatusResponse;
        if (res.ok && json.ok) {
          setStatusData(json);
          onToast(`Bot @${json.bot?.username || 'onlineearning_cv_bot'} auto-restored on Render!`);
        }
      } catch {
        // ignore network hiccup
      }
    })();
  }, [statusData, autoSyncAttempted, tgDraft.botToken, tgDraft.channelUrl, tgDraft.groupUrl, cleanGw, apiKey, onToast]);

  const handleActivateBotOnRender = async () => {
    const cleanToken = tgDraft.botToken.trim();
    if (!cleanToken && !statusData?.configured) {
      onToast('Pehle upar Telegram Bot API Token paste karein');
      return;
    }
    setSyncBusy(true);
    setErrMsg(null);
    try {
      const res = await fetch(`${cleanGw}/api/telegram/config`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
        },
        body: JSON.stringify({
          ...(cleanToken ? { botToken: cleanToken } : {}),
          channelUrl: tgDraft.channelUrl.trim(),
          groupUrl: tgDraft.groupUrl.trim(),
          mode: botMode,
        }),
      });
      const json = (await res.json()) as TelegramBotStatusResponse;
      setStatusData(json);
      if (!res.ok || !json.ok) {
        setErrMsg(json.error || 'Bot activation failed on Render');
        onToast(json.error || 'Bot activation failed');
      } else {
        onToast(`Telegram Bot @${json.bot?.username || 'bot'} synced (${json.mode})!`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to connect Render Gateway';
      setErrMsg(msg);
      onToast(msg);
    } finally {
      setSyncBusy(false);
    }
  };

  const handlePollNow = async () => {
    setPollBusy(true);
    setErrMsg(null);
    try {
      const res = await fetch(`${cleanGw}/api/telegram/poll-now`, {
        method: 'POST',
        headers: { 'x-api-key': apiKey },
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setErrMsg(json.error || 'Poll failed');
      } else {
        if (json.status) setStatusData(json.status);
        onToast(`Checked Telegram updates (${json.processed ?? 0} processed)`);
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Poll request failed');
    } finally {
      setPollBusy(false);
    }
  };

  const handleVerifyUser = async (overrideId?: string) => {
    const targetId = (overrideId ?? testUserId).trim();
    if (!targetId) {
      onToast('Telegram User ID (numeric) ya @username daalein');
      return;
    }
    setVerifyBusy(true);
    setErrMsg(null);
    try {
      const res = await fetch(`${cleanGw}/api/telegram/verify-join`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
        },
        body: JSON.stringify({
          telegramUserId: targetId,
          channelUrl: tgDraft.channelUrl.trim(),
          groupUrl: tgDraft.groupUrl.trim(),
          ...(tgDraft.botToken.trim() && !statusData?.configured
            ? { botToken: tgDraft.botToken.trim() }
            : {}),
        }),
      });
      const json = (await res.json()) as VerifyJoinResult;
      setVerifyResult(json);
      if (json.ok) {
        onToast(
          json.bothJoined
            ? 'VERIFIED: User joined BOTH Channel & Group!'
            : 'INCOMPLETE: User has not joined both Channel & Group.'
        );
        void fetchStatus(false);
      } else {
        setErrMsg(json.error || 'Verification failed');
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Verification request failed');
    } finally {
      setVerifyBusy(false);
    }
  };

  const botUsername = statusData?.bot?.username;
  const chDiag = statusData?.diagnostics?.channel;
  const gpDiag = statusData?.diagnostics?.group;

  const handleAdminRemoveBind = async (b: TelegramBindingInfo) => {
    try {
      const res = await fetch(`${cleanGw}/api/telegram/admin/unbind`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
        body: JSON.stringify({ uid: b.uid, telegramUserId: b.telegramUserId }),
      });
      if (!res.ok) {
        onToast('Render unbind failed');
        return;
      }
      if (onAdminResetUserBind) {
        await onAdminResetUserBind(b.uid);
      }
      onToast(`Removed Telegram binding for ${b.telegramUserId}`);
      void fetchStatus(false);
    } catch {
      onToast('Failed to remove binding');
    }
  };

  const handleImportBotSubmission = async (sub: BotEmailSubmissionDto) => {
    if (!onImportBotSubmission) return;
    const ok = await onImportBotSubmission(sub);
    if (ok) {
      await fetch(`${cleanGw}/api/telegram/admin/mark-synced`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
        body: JSON.stringify({ submissionIds: [sub.id] }),
      }).catch(() => {});
      void fetchStatus(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Render Gateway Bot Activation & Chat Diagnostics */}
      <div className="oe-theme-card rounded-lg border border-sky-400/25 bg-[#060d1b] p-5 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
              Telegram Join Bot — Admin Testing Console
            </h2>
            <p className="text-slate-400 mt-0.5">
              Strict Admin-only testing tool to verify both Channel &amp; Group membership before rolling out to users.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {botUsername && (
              <a
                href={`https://t.me/${botUsername}?start=admin_test`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold inline-flex items-center gap-1.5"
              >
                Open @{botUsername} <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={() => void fetchStatus(true)}
              disabled={busy}
              className="px-3 py-1.5 rounded border border-sky-400/30 hover:bg-sky-500/10 text-sky-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> Refresh Status
            </button>
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-3">
          <label className="block space-y-1 sm:col-span-2">
            <span className="font-semibold text-slate-300">Render Gateway API Key (`x-api-key`)</span>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => persistKey(e.target.value)}
              className="w-full px-3 py-2 rounded border border-sky-400/25 bg-[#030a17] text-white font-mono"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-semibold text-slate-300">Bot Transport Mode</span>
            <select
              value={botMode}
              onChange={(e) => setBotMode(e.target.value as 'auto' | 'webhook' | 'polling')}
              className="w-full px-3 py-2 rounded border border-sky-400/25 bg-[#030a17] text-white font-semibold"
            >
              <option value="auto">Auto (Webhook on Render)</option>
              <option value="webhook">Webhook Only</option>
              <option value="polling">Polling Only (Local)</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleActivateBotOnRender()}
            disabled={syncBusy}
            className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Bot className="w-4 h-4" />
            {syncBusy ? 'Syncing Bot...' : 'Sync & Activate Bot on Render'}
          </button>
          <button
            type="button"
            onClick={() => void handlePollNow()}
            disabled={pollBusy}
            className="px-3 py-2 rounded border border-sky-400/30 hover:bg-sky-500/10 text-slate-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {pollBusy ? 'Polling...' : 'Pull Recent /start Testers'}
          </button>
          {statusData && (
            <span className="px-2.5 py-1 rounded bg-[#030a17] border border-sky-400/20 font-mono text-[11px] text-slate-300">
              Mode: <strong className="text-sky-300 uppercase">{statusData.mode || 'idle'}</strong>
              {statusData.tokenHint ? ` · Token: ${statusData.tokenHint}` : ' · No Token Yet'}
            </span>
          )}
        </div>

        {statusData && !statusData.configured && (
          <div className="p-3 rounded-lg bg-amber-500/15 border border-amber-400/50 text-amber-100 space-y-1.5">
            <div className="font-bold flex items-center gap-1.5 text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Render Container Restarted — Bot Token Needed in Render Env
            </div>
            <p className="text-[11px] leading-relaxed text-amber-100/90">
              Render&apos;s free disk resets after updates/restarts, clearing runtime tokens. Click{' '}
              <strong>Sync &amp; Activate Bot on Render</strong> above to restore immediately, and add{' '}
              <code className="px-1 rounded bg-slate-900">TELEGRAM_BOT_TOKEN</code>,{' '}
              <code className="px-1 rounded bg-slate-900">PUBLIC_GATEWAY_URL</code>, and{' '}
              <code className="px-1 rounded bg-slate-900">EMAILVALIDATION_KEY</code> inside Render → Environment so it never disconnects on restart!
            </p>
          </div>
        )}

        {errMsg && (
          <div className="p-3 rounded bg-rose-500/10 border border-rose-400/40 text-rose-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{errMsg}</span>
          </div>
        )}

        {/* Channel & Group Permission Diagnostics */}
        {(chDiag || gpDiag) && (
          <div className="grid sm:grid-cols-2 gap-3 pt-1">
            {[chDiag, gpDiag].filter(Boolean).map((chat) => (
              <div
                key={chat!.label}
                className={`p-3 rounded-lg border ${
                  chat!.reachable && chat!.botIsAdmin
                    ? 'bg-emerald-500/10 border-emerald-400/30'
                    : 'bg-amber-500/10 border-amber-400/40'
                } space-y-1`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-white">
                    {chat!.label}: {chat!.title || chat!.joinUrl}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      chat!.botIsAdmin
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-200'
                    }`}
                  >
                    {chat!.botIsAdmin ? 'BOT ADMIN OK' : `STATUS: ${chat!.botStatus || 'NOT ADMIN'}`}
                  </span>
                </div>
                <p className="font-mono text-[11px] text-slate-300">
                  ID: {chat!.chatId || 'N/A'} {chat!.username ? `(@${chat!.username})` : ''}
                </p>
                {chat!.error && <p className="text-[11px] text-amber-200">{chat!.error}</p>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. Admin Join Verification Tester (Channel + Group) */}
      <div className="oe-theme-card rounded-lg border border-sky-400/25 bg-[#060d1b] p-5 space-y-4 text-xs">
        <h3 className="text-sm font-bold text-white flex items-center gap-2">
          <Users className="w-4 h-4 text-sky-400" /> Verify User Joined Both (Channel + Group)
        </h3>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={testUserId}
            onChange={(e) => setTestUserId(e.target.value)}
            placeholder="Telegram Numeric ID (e.g. 123456789) or @username after /start"
            className="flex-1 min-w-[220px] px-3 py-2 rounded border border-sky-400/25 bg-[#030a17] text-white font-mono"
          />
          <button
            type="button"
            onClick={() => void handleVerifyUser()}
            disabled={verifyBusy}
            className="px-4 py-2 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold cursor-pointer disabled:opacity-50"
          >
            {verifyBusy ? 'Checking...' : 'Check Channel + Group Join'}
          </button>
        </div>

        {(statusData?.testers?.length || 0) > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-400">
              Recent Bot Testers (/start users — click to test):
            </p>
            <div className="flex flex-wrap gap-2">
              {statusData!.testers!.map((t) => (
                <button
                  key={t.userId}
                  type="button"
                  onClick={() => {
                    setTestUserId(t.userId);
                    void handleVerifyUser(t.userId);
                  }}
                  className="px-2.5 py-1 rounded bg-[#030a17] hover:bg-sky-500/20 border border-sky-400/30 text-slate-200 font-mono text-[11px] cursor-pointer"
                >
                  {t.firstName || 'User'} {t.username ? `(@${t.username})` : ''} · {t.userId}
                </button>
              ))}
            </div>
          </div>
        )}

        {verifyResult?.ok && (
          <div
            className={`p-4 rounded-lg border space-y-3 ${
              verifyResult.bothJoined
                ? 'bg-emerald-500/10 border-emerald-400/40'
                : 'bg-rose-500/10 border-rose-400/40'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="font-bold text-sm text-white flex items-center gap-2">
                {verifyResult.bothJoined ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                ) : (
                  <XCircle className="w-5 h-5 text-rose-400" />
                )}
                {verifyResult.bothJoined
                  ? 'VERIFIED: User has joined BOTH Channel & Group'
                  : 'INCOMPLETE: Both Channel & Group membership required'}
              </div>
              <span className="font-mono text-[11px] text-slate-300">
                ID: {verifyResult.telegramUserId}
                {verifyResult.username ? ` (@${verifyResult.username})` : ''}
              </span>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              {[verifyResult.channel, verifyResult.group].filter(Boolean).map((item) => (
                <div
                  key={item!.label}
                  className="p-3 rounded bg-[#030a17]/80 border border-sky-400/20 flex items-start justify-between gap-2"
                >
                  <div>
                    <p className="font-bold text-white">
                      {item!.label}: {item!.title || item!.chatId}
                    </p>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      Member Status: <span className="font-mono">{item!.memberStatus}</span>
                    </p>
                    {item!.error && <p className="text-[11px] text-amber-300 mt-1">{item!.error}</p>}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-bold shrink-0 ${
                      item!.joined ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {item!.joined ? 'JOINED' : 'NOT JOINED'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {(statusData?.verifyLogs?.length || 0) > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-sky-400/15">
            <p className="font-semibold text-slate-300">Recent Verification Tests</p>
            <div className="max-h-44 overflow-y-auto space-y-1">
              {statusData!.verifyLogs!.slice(0, 10).map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded bg-[#030a17] border border-sky-400/15 text-[11px]"
                >
                  <span className="font-mono text-slate-200">
                    {log.telegramUserId} {log.username ? `(@${log.username})` : ''}
                  </span>
                  <span className="text-slate-400">
                    Ch: {log.channelJoined ? 'OK' : log.channelStatus} · Gp: {log.groupJoined ? 'OK' : log.groupStatus}
                  </span>
                  <span className={`font-bold ${log.bothJoined ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {log.bothJoined ? 'VERIFIED' : 'INCOMPLETE'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 3. Permanent 1-Time Bindings, Bot Gmail Submissions & Daily Check-Ins */}
      <div className="oe-theme-card rounded-lg border border-sky-400/25 bg-[#060d1b] p-5 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-white">
            Bound Accounts ({statusData?.bindings?.length ?? 0}) · Bot Email Tasks ({statusData?.botEmailSubmissions?.length ?? 0}) · Daily Check-Ins ({statusData?.botDailyLogs?.length ?? 0})
          </h3>
        </div>

        {(statusData?.bindings?.length || 0) > 0 && (
          <div className="space-y-1.5">
            <p className="font-semibold text-emerald-300">Permanent 1-to-1 Telegram ↔ Website Bindings</p>
            <div className="max-h-36 overflow-y-auto space-y-1">
              {statusData!.bindings!.map((b) => (
                <div
                  key={b.uid}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded bg-[#030a17] border border-emerald-400/25 text-[11px]"
                >
                  <span className="text-white font-semibold">
                    {b.telegramUserId} {b.telegramUsername ? `(@${b.telegramUsername})` : ''}
                  </span>
                  <span className="font-mono text-sky-300">{b.uid}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-emerald-300 font-bold">
                      {b.bonusStatus === 'Credited' ? '₹5 Credited' : 'LOCKED'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleAdminRemoveBind(b)}
                      className="px-2 py-0.5 rounded bg-rose-600/80 hover:bg-rose-500 text-white font-bold cursor-pointer"
                    >
                      Remove Bind
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {(statusData?.botEmailSubmissions?.length || 0) > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-sky-400/15">
            <p className="font-semibold text-sky-300">Email (Gmail) Tasks Submitted via Telegram Bot</p>
            <div className="max-h-44 overflow-y-auto space-y-1.5">
              {statusData!.botEmailSubmissions!.map((sub) => (
                <div
                  key={sub.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded bg-[#030a17] border border-sky-400/20 text-[11px]"
                >
                  <div>
                    <p className="font-mono text-white font-bold">{sub.submittedEmail}</p>
                    <p className="text-slate-400">
                      {sub.id} · TG {sub.telegramUserId} · UID {sub.uid.slice(0, 8)}… · ₹{sub.amount}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded font-bold ${
                        sub.syncedToFirestore
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {sub.syncedToFirestore ? 'Synced to Queue' : 'In Bot Queue'}
                    </span>
                    {!sub.syncedToFirestore && onImportBotSubmission && (
                      <button
                        type="button"
                        onClick={() => void handleImportBotSubmission(sub)}
                        className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold cursor-pointer"
                      >
                        Import to Review Queue
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {(statusData?.botDailyLogs?.length || 0) > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-sky-400/15">
            <p className="font-semibold text-amber-300">Recent Daily Check-Ins via Telegram Bot</p>
            <div className="max-h-32 overflow-y-auto space-y-1">
              {statusData!.botDailyLogs!.slice(0, 10).map((d) => (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded bg-[#030a17] border border-amber-400/20 text-[11px]"
                >
                  <span className="font-mono text-slate-200">{d.dateKey} · TG {d.telegramUserId}</span>
                  <span className="font-bold text-amber-300">Day {d.currentStreak}/30</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {(statusData?.telegramWithdrawals?.length || 0) > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-sky-400/15">
            <p className="font-semibold text-emerald-300">
              Telegram Mini App Withdrawals ({statusData!.telegramWithdrawals!.length})
            </p>
            <div className="max-h-48 overflow-y-auto space-y-1.5">
              {statusData!.telegramWithdrawals!.map((wd) => (
                <div
                  key={wd.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded bg-[#030a17] border border-emerald-400/25 text-[11px]"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-white">
                      ₹{wd.amount} (+25% tax = ₹{wd.totalDeducted ?? wd.amount}) · TG {wd.telegramUserId}
                    </p>
                    <p className="text-slate-400 truncate max-w-md">{wd.destination}</p>
                    <p className="text-[10px] text-slate-500">{wd.id} · {wd.requestedAt}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded font-bold ${
                        wd.status === 'Paid'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : wd.status === 'Rejected'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {wd.status}
                    </span>
                    {wd.status === 'Pending' && (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            await fetch(
                              `${cleanGw}/api/telegram/admin/withdrawals/${encodeURIComponent(wd.id)}/resolve`,
                              {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
                                body: JSON.stringify({ status: 'Paid' }),
                              }
                            );
                            onToast(`Marked ${wd.id} as Paid!`);
                            void fetchStatus(false);
                          }}
                          className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                        >
                          Pay
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await fetch(
                              `${cleanGw}/api/telegram/admin/withdrawals/${encodeURIComponent(wd.id)}/resolve`,
                              {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
                                body: JSON.stringify({ status: 'Rejected' }),
                              }
                            );
                            onToast(`Rejected ${wd.id} (funds returned to TG wallet)`);
                            void fetchStatus(false);
                          }}
                          className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                        >
                          Reject
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
