import React, { useEffect, useState } from 'react';
import {
  Activity,
  BellRing,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  IndianRupee,
  RefreshCw,
  Server,
  ShieldCheck,
  Smartphone,
  Terminal,
  XCircle,
} from 'lucide-react';
import QRCode from 'qrcode';

interface FamAppGatewayTesterProps {
  onToast: (msg: string) => void;
}

interface FamOrder {
  orderId: string;
  sessionId?: string;
  amount: number;
  baseAmount?: number;
  status: string;
  paid?: boolean;
  latePayment?: boolean;
  upiLink?: string;
  expiresAt?: string;
  paidAt?: string | null;
  transactionId?: string | null;
  createdAt?: string;
}

interface EmailPollerInfo {
  enabled: boolean;
  user?: string;
  hasPassword?: boolean;
  intervalSec?: number;
  running?: boolean;
  lastPollAt?: string | null;
  lastError?: string | null;
  lastMatchedCount?: number;
  lastEmailsScanned?: number;
}

const LS_FAM_URL = 'oe_famapp_gateway_url_v1';
const LS_FAM_KEY = 'oe_famapp_gateway_key_v1';

export const FamAppGatewayTester: React.FC<FamAppGatewayTesterProps> = ({ onToast }) => {
  const [gatewayUrl, setGatewayUrl] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(LS_FAM_URL);
      if (saved && !saved.includes('localhost') && !saved.includes('127.0.0.1')) return saved;
      if (typeof window !== 'undefined' && window.location.hostname.endsWith('onrender.com')) {
        return window.location.origin;
      }
      return 'https://onlineearning-portal.onrender.com';
    } catch {
      return 'https://onlineearning-portal.onrender.com';
    }
  });
  const [apiKey, setApiKey] = useState<string>(() => {
    try {
      return localStorage.getItem(LS_FAM_KEY) || 'oe-famapp-test-2026';
    } catch {
      return 'oe-famapp-test-2026';
    }
  });
  const [showKey, setShowKey] = useState(false);

  const [healthStatus, setHealthStatus] = useState<string>('Not checked yet');
  const [healthOk, setHealthOk] = useState<boolean | null>(null);
  const [healthBusy, setHealthBusy] = useState(false);
  const [emailPoller, setEmailPoller] = useState<EmailPollerInfo | null>(null);
  const [lanWebhookUrl, setLanWebhookUrl] = useState<string>('http://192.168.31.151:3100/api/webhook/notification');

  const [gmailUserInput, setGmailUserInput] = useState('sunnykumar121521@gmail.com');
  const [gmailAppPassInput, setGmailAppPassInput] = useState('');
  const [showGmailPass, setShowGmailPass] = useState(false);
  const [emailConfigBusy, setEmailConfigBusy] = useState(false);
  const [emailConfigError, setEmailConfigError] = useState<string>('');
  const [pollNowBusy, setPollNowBusy] = useState(false);
  const [manualUtrInput, setManualUtrInput] = useState('');
  const [manualVerifyBusy, setManualVerifyBusy] = useState(false);

  const [amountInput, setAmountInput] = useState('100');
  const [noteInput, setNoteInput] = useState('Buyer Test Order');
  const [deviceIdInput, setDeviceIdInput] = useState('ADMIN_TEST_DEV_01');
  const [uniquePaise, setUniquePaise] = useState(true);
  const [createBusy, setCreateBusy] = useState(false);

  const [activeOrder, setActiveOrder] = useState<FamOrder | null>(null);
  const [autoPoll, setAutoPoll] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);

  const [hookTitle, setHookTitle] = useState('FamPay Credit Alert');
  const [hookText, setHookText] = useState(
    'You received ₹100.00 from TestPayer via UPI UTR 612345678901'
  );
  const [hookPkg, setHookPkg] = useState('com.fampay.in');
  const [hookBusy, setHookBusy] = useState(false);

  const [recentOrders, setRecentOrders] = useState<FamOrder[]>([]);
  const [recentTxns, setRecentTxns] = useState<Array<Record<string, unknown>>>([]);
  const [rawLog, setRawLog] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [countdownText, setCountdownText] = useState<string>('05:00');

  const baseUrl = gatewayUrl.trim().replace(/\/+$/, '');

  const saveConfig = () => {
    try {
      localStorage.setItem(LS_FAM_URL, baseUrl);
      localStorage.setItem(LS_FAM_KEY, apiKey.trim());
    } catch {
      // ignore
    }
    onToast('FamApp Gateway URL & API Key saved locally.');
  };

  const checkHealth = async () => {
    setHealthBusy(true);
    try {
      const res = await fetch(`${baseUrl}/health`);
      const json = await res.json();
      setHealthOk(Boolean(res.ok && json?.ok));
      if (json?.emailPoller) {
        setEmailPoller(json.emailPoller);
        if (json.emailPoller.user) setGmailUserInput(String(json.emailPoller.user));
      }
      if (json?.lanWebhookUrl) {
        setLanWebhookUrl(String(json.lanWebhookUrl));
      }
      setHealthStatus(
        res.ok && json?.ok
          ? `Online ✅ (${json.service || 'famapp-gateway'} @ ${json.upiId || 'UPI'})`
          : `Error (${res.status})`
      );
      setRawLog(JSON.stringify(json, null, 2));
    } catch (err) {
      setHealthOk(false);
      setHealthStatus(
        `Offline / Unreachable (${err instanceof Error ? err.message : 'Network error'})`
      );
    } finally {
      setHealthBusy(false);
    }
  };

  useEffect(() => {
    void checkHealth();
    void fetchOrdersAndTxns();
  }, []);

  const handleSaveGmailConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPass = gmailAppPassInput.replace(/\s+/g, '').trim();
    if (!gmailUserInput.trim().includes('@') || cleanPass.length < 4) {
      const msg = 'Valid Gmail ID aur Google App Password daalein.';
      setEmailConfigError(msg);
      onToast(msg);
      return;
    }
    setEmailConfigError('');
    setEmailConfigBusy(true);
    try {
      const res = await fetch(`${baseUrl}/api/config/email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey.trim(),
        },
        body: JSON.stringify({
          gmailUser: gmailUserInput.trim(),
          gmailAppPassword: cleanPass,
          pollSeconds: 10,
        }),
      });
      const json = await res.json();
      setRawLog(JSON.stringify(json, null, 2));
      if (!res.ok || !json.ok) {
        const msg = json.error || 'Gmail IMAP login fail ho gaya.';
        setEmailConfigError(msg);
        onToast(msg);
        return;
      }
      if (json.emailPoller) setEmailPoller(json.emailPoller);
      setEmailConfigError('');
      setGmailAppPassInput('');
      onToast(
        json.matchedCount > 0
          ? `Gmail connected ✅ aur ${json.matchedCount} payment verify ho gayi!`
          : 'Gmail Auto-Verify ON ✅ ab har 10s me INBOX + Spam scan hoga!'
      );
      void fetchOrdersAndTxns();
      if (activeOrder?.orderId) void checkOrderStatus(activeOrder.orderId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gmail config save failed';
      setEmailConfigError(msg);
      onToast(msg);
    } finally {
      setEmailConfigBusy(false);
    }
  };

  const handlePollGmailNow = async () => {
    setPollNowBusy(true);
    try {
      const res = await fetch(`${baseUrl}/api/verify/poll-now`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey.trim(),
        },
        body: JSON.stringify({ forceRescan: true }),
      });
      const json = await res.json();
      setRawLog(JSON.stringify(json, null, 2));
      if (json.emailPoller) setEmailPoller(json.emailPoller);
      if (!res.ok || !json.ok) {
        onToast(json.error || 'Gmail scan failed');
        return;
      }
      onToast(
        json.matchedCount > 0
          ? `Payment Matched ✅ (${json.matchedCount} order PAID!)`
          : `Gmail scanned (${json.scannedCount ?? 0} emails checked) — koi naya match nahi mila.`
      );
      void fetchOrdersAndTxns();
      if (activeOrder?.orderId) void checkOrderStatus(activeOrder.orderId);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gmail poll request failed');
    } finally {
      setPollNowBusy(false);
    }
  };

  const handleManualUtrVerify = async () => {
    if (!activeOrder?.orderId) return;
    const utr = manualUtrInput.trim();
    if (utr.length < 6) {
      onToast('Kam se kam 6 digit ka UTR number daalein.');
      return;
    }
    setManualVerifyBusy(true);
    try {
      const res = await fetch(
        `${baseUrl}/api/orders/${encodeURIComponent(activeOrder.orderId)}/verify-manual`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey.trim(),
          },
          body: JSON.stringify({ utr, sender: 'AdminVerified' }),
        }
      );
      const json = await res.json();
      setRawLog(JSON.stringify(json, null, 2));
      if (!res.ok || !json.ok) {
        onToast(json.error || 'Manual verify failed');
        return;
      }
      setActiveOrder((prev) => (prev ? { ...prev, ...json.order, status: 'PAID', paid: true } : json.order));
      setAutoPoll(false);
      setManualUtrInput('');
      onToast(`Order ${activeOrder.orderId} PAID verified ✅`);
      void fetchOrdersAndTxns();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Manual verify error');
    } finally {
      setManualVerifyBusy(false);
    }
  };

  const fetchOrdersAndTxns = async () => {
    try {
      const headers = { 'x-api-key': apiKey.trim() };
      const [oRes, tRes] = await Promise.all([
        fetch(`${baseUrl}/api/orders`, { headers }),
        fetch(`${baseUrl}/api/transactions`, { headers }),
      ]);
      if (oRes.ok) {
        const od = await oRes.json();
        if (Array.isArray(od.orders)) setRecentOrders(od.orders.slice(0, 15));
      }
      if (tRes.ok) {
        const td = await tRes.json();
        if (Array.isArray(td.transactions)) setRecentTxns(td.transactions.slice(0, 15));
      }
    } catch {
      // ignore
    }
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(amountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      onToast('Valid amount daalein.');
      return;
    }
    setCreateBusy(true);
    try {
      const res = await fetch(`${baseUrl}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey.trim(),
        },
        body: JSON.stringify({
          amount: amt,
          note: noteInput.trim(),
          uniquePaise,
          deviceId: deviceIdInput.trim() || null,
          metadata: { source: 'admin_payment_testing' },
        }),
      });
      const json = await res.json();
      setRawLog(JSON.stringify(json, null, 2));
      if (!res.ok || !json.ok) {
        onToast(json?.error || `Failed (${res.status})`);
        return;
      }
      setActiveOrder(json.order);
      setHookText(
        `You received ₹${Number(json.order.amount).toFixed(2)} from TestPayer for ${json.order.orderId} UTR 612345678901`
      );
      setAutoPoll(true);
      onToast(`Session created: ${json.order.orderId} (₹${json.order.amount})`);
      void fetchOrdersAndTxns();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create order.');
    } finally {
      setCreateBusy(false);
    }
  };

  const checkOrderStatus = async (orderId: string) => {
    setStatusBusy(true);
    try {
      const res = await fetch(`${baseUrl}/api/orders/${encodeURIComponent(orderId)}`);
      const json = await res.json();
      setRawLog(JSON.stringify(json, null, 2));
      if (json.ok) {
        setActiveOrder((prev) => (prev ? { ...prev, ...json } : json));
        if (json.status === 'PAID' || json.status === 'CANCELLED' || json.status === 'EXPIRED') {
          setAutoPoll(false);
        }
        void fetchOrdersAndTxns();
      }
    } catch {
      // ignore
    } finally {
      setStatusBusy(false);
    }
  };

  const cancelActiveOrder = async () => {
    if (!activeOrder) return;
    try {
      const res = await fetch(
        `${baseUrl}/api/orders/${encodeURIComponent(activeOrder.orderId)}/cancel`,
        { method: 'POST' }
      );
      const json = await res.json();
      setRawLog(JSON.stringify(json, null, 2));
      if (json.ok) {
        setActiveOrder((prev) => (prev ? { ...prev, status: 'CANCELLED' } : prev));
        setAutoPoll(false);
        onToast(`Order ${activeOrder.orderId} cancelled.`);
        void fetchOrdersAndTxns();
      } else {
        onToast(json.error || 'Could not cancel');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cancel failed');
    }
  };

  const sendTestWebhook = async () => {
    setHookBusy(true);
    try {
      const res = await fetch(`${baseUrl}/api/webhook/notification`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey.trim(),
        },
        body: JSON.stringify({
          title: hookTitle.trim(),
          text: hookText.trim(),
          packageName: hookPkg.trim(),
        }),
      });
      const json = await res.json();
      setRawLog(JSON.stringify(json, null, 2));
      if (json.ok && json.matched) {
        onToast(`Payment Matched ✅ Order: ${json.orderId}`);
        if (activeOrder && json.orderId === activeOrder.orderId) {
          void checkOrderStatus(activeOrder.orderId);
        }
      } else if (json.ok) {
        onToast(json.reason || 'Webhook received — no active pending order matched.');
      } else {
        onToast(json.error || 'Webhook failed');
      }
      void fetchOrdersAndTxns();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Webhook request failed');
    } finally {
      setHookBusy(false);
    }
  };

  useEffect(() => {
    if (!autoPoll || !activeOrder?.orderId) return;
    const t = window.setInterval(() => {
      void checkOrderStatus(activeOrder.orderId);
    }, 4000);
    return () => window.clearInterval(t);
  }, [autoPoll, activeOrder?.orderId]);

  const previewAmountNum = Number(activeOrder?.amount ?? (Number(amountInput) || 100));
  const previewUpiId = '8544253547@fam';
  const previewMerchant = 'Sunny121521';
  const previewOrderId = activeOrder?.orderId || 'FAM_PREVIEW';
  const previewUpiUri =
    activeOrder?.upiLink ||
    `upi://pay?pa=${encodeURIComponent(previewUpiId)}&pn=${encodeURIComponent(previewMerchant)}&am=${previewAmountNum.toFixed(2)}&cu=INR&tn=${encodeURIComponent(noteInput.trim() || previewOrderId)}`;

  useEffect(() => {
    let mounted = true;
    QRCode.toDataURL(previewUpiUri, { width: 220, margin: 1, color: { dark: '#030a17', light: '#ffffff' } })
      .then((url) => {
        if (mounted) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [previewUpiUri]);

  useEffect(() => {
    if (!activeOrder?.expiresAt || activeOrder.status !== 'PENDING') {
      setCountdownText(activeOrder?.status === 'PAID' ? 'PAID' : '05:00');
      return;
    }
    const tick = () => {
      const remMs = Math.max(0, new Date(activeOrder.expiresAt!).getTime() - Date.now());
      const sec = Math.floor(remMs / 1000);
      const m = String(Math.floor(sec / 60)).padStart(2, '0');
      const s = String(sec % 60).padStart(2, '0');
      setCountdownText(`${m}:${s}`);
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [activeOrder?.expiresAt, activeOrder?.status]);

  return (
    <div className="space-y-5 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-extrabold text-white flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-emerald-400" />
            FamApp UPI Payment Gateway — Admin Testing Lab
          </h1>
          <p className="text-[11px] text-slate-300 mt-0.5">
            Open-source <strong>famapp-gateway</strong> (`POST /api/orders`, Unique Session ID + Unique Paise, Gmail IMAP + MacroDroid Notification Webhook) ko live test karein.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={healthBusy}
            onClick={checkHealth}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
          >
            <Activity className="w-3.5 h-3.5" />
            {healthBusy ? 'Checking...' : 'Check Gateway Health'}
          </button>
          <button
            type="button"
            onClick={fetchOrdersAndTxns}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 font-bold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Sync Orders
          </button>
        </div>
      </div>

      {/* 1. Connection & Required Details Checklist */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 oe-theme-card rounded-xl border border-sky-400/30 bg-[#060d1b] p-4 space-y-3">
          <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
            <Server className="w-4 h-4 text-sky-400" />
            1. Gateway Server Connection
          </h2>
          <label className="block space-y-1">
            <span className="font-semibold text-slate-300">Gateway Base URL</span>
            <input
              type="text"
              value={gatewayUrl}
              onChange={(e) => setGatewayUrl(e.target.value)}
              placeholder="http://localhost:3100 or https://pay.yourdomain.com"
              className="w-full px-3 py-2 rounded border border-sky-400/30 bg-[#030a17] text-white font-mono"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-semibold text-slate-300">API Key (`x-api-key`)</span>
            <div className="flex items-center gap-1.5">
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="flex-1 px-3 py-2 rounded border border-sky-400/30 bg-[#030a17] text-white font-mono"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="p-2 rounded border border-slate-700 bg-slate-800 text-slate-200 cursor-pointer"
              >
                {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </label>
          <div className="flex items-center justify-between gap-2 pt-1">
            <span
              className={`text-[11px] font-bold ${
                healthOk === true
                  ? 'text-emerald-400'
                  : healthOk === false
                  ? 'text-rose-400'
                  : 'text-slate-400'
              }`}
            >
              Status: {healthStatus}
            </span>
            <button
              type="button"
              onClick={saveConfig}
              className="px-3.5 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold cursor-pointer"
            >
              Save Config
            </button>
          </div>
        </div>

        {/* 2. Payment Verification Setup System (Gmail IMAP + Android MacroDroid Webhook) */}
        <div className="lg:col-span-6 oe-theme-card rounded-xl border border-amber-400/40 bg-[#060d1b] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-400" />
              2. Auto-Verify Setup System
            </h2>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                emailPoller?.enabled
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                  : 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
              }`}
            >
              {emailPoller?.enabled
                ? 'Gmail Auto-Verify ON ✅'
                : 'Gmail Auto-Verify OFF (Password Missing)'}
            </span>
          </div>

          <form onSubmit={handleSaveGmailConfig} className="rounded-lg border border-sky-400/25 bg-[#030a17] p-3 space-y-2">
            <div className="text-[11px] font-bold text-sky-300">
              Method A: Gmail IMAP Auto-Verify (INBOX + Spam every 10s)
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              <input
                type="email"
                value={gmailUserInput}
                onChange={(e) => setGmailUserInput(e.target.value)}
                placeholder="sunnykumar121521@gmail.com"
                className="px-2.5 py-1.5 rounded border border-slate-700 bg-[#060d1b] text-white font-mono text-[11px]"
              />
              <div className="flex items-center gap-1">
                <input
                  type={showGmailPass ? 'text' : 'password'}
                  value={gmailAppPassInput}
                  onChange={(e) => setGmailAppPassInput(e.target.value)}
                  placeholder="16-digit Google App Password"
                  className="flex-1 px-2.5 py-1.5 rounded border border-amber-400/35 bg-[#060d1b] text-white font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => setShowGmailPass((v) => !v)}
                  className="p-1.5 rounded border border-slate-700 bg-slate-800 text-slate-200 cursor-pointer"
                >
                  {showGmailPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={emailConfigBusy}
                className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold cursor-pointer"
              >
                {emailConfigBusy ? 'Testing IMAP...' : 'Verify & Save Gmail App Password'}
              </button>
              <button
                type="button"
                disabled={pollNowBusy}
                onClick={handlePollGmailNow}
                className="px-3 py-1.5 rounded bg-sky-700 hover:bg-sky-600 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> {pollNowBusy ? 'Scanning...' : 'Scan Gmail Now'}
              </button>
              <a
                href="https://myaccount.google.com/apppasswords"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-bold inline-flex items-center gap-1"
              >
                <ExternalLink className="w-3 h-3" /> Open Google App Passwords
              </a>
            </div>
            <div className="text-[10.5px] text-slate-300 leading-relaxed">
              <strong>Note:</strong> 2FA account me aapka normal Gmail login password (kam letters wala) Google block karta hai. Upar orange button dabakar 10 sec me <strong>16-letter App Password</strong> banayein (real Gmail password nahi badlega) aur yahan paste karein.
              {emailPoller?.lastPollAt ? (
                <div className="mt-1 text-emerald-300">
                  Last scan: {new Date(emailPoller.lastPollAt).toLocaleTimeString()} • Scanned: {emailPoller.lastEmailsScanned ?? 0} • Matched: {emailPoller.lastMatchedCount ?? 0}
                </div>
              ) : null}
              {emailConfigError ? (
                <div className="mt-1.5 p-2 rounded bg-rose-950/60 border border-rose-400/40 text-rose-200 font-semibold">
                  {emailConfigError}
                </div>
              ) : emailPoller?.lastError ? (
                <div className="mt-1 text-rose-300 font-semibold">Error: {emailPoller.lastError}</div>
              ) : null}
            </div>
          </form>

          <div className="rounded-lg border border-indigo-400/30 bg-[#030a17] p-3 space-y-1.5 text-[10.5px] text-slate-300">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-indigo-300">
                Method B: Android Phone MacroDroid Webhook (Instant Push — bina email ke bhi!)
              </span>
              <button
                type="button"
                onClick={() => {
                  const macroUrl =
                    baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1')
                      ? lanWebhookUrl
                      : `${baseUrl}/api/webhook/notification`;
                  navigator.clipboard?.writeText(macroUrl);
                  onToast('MacroDroid Webhook URL copied!');
                }}
                className="px-2 py-0.5 rounded bg-indigo-700 hover:bg-indigo-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3 h-3" /> Copy URL
              </button>
            </div>
            <div>
              FamApp har ₹1 UPI par email nahi bhejta — phone notification hamesha aata hai. MacroDroid me trigger <strong>Notification Received (FamApp / PhonePe / GPay)</strong> lagayein aur POST bhejein:
            </div>
            <div className="font-mono text-[10px] text-emerald-300 break-all bg-[#060d1b] px-2 py-1 rounded border border-slate-800">
              POST {baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1') ? lanWebhookUrl : `${baseUrl}/api/webhook/notification`}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
              <span>Header: <code className="text-sky-300">x-api-key: {apiKey.trim()}</code></span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(
                    JSON.stringify(
                      { title: '{not_title}', text: '{notification}', packageName: 'com.fampay.in' },
                      null,
                      2
                    )
                  );
                  onToast('MacroDroid JSON body copied!');
                }}
                className="px-2 py-0.5 rounded bg-slate-800 text-sky-300 font-bold cursor-pointer"
              >
                Copy JSON Body
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Create Session + Webhook Simulator */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 oe-theme-card rounded-xl border border-emerald-400/35 bg-[#060d1b] p-4 space-y-3">
          <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
            <IndianRupee className="w-4 h-4 text-emerald-400" />
            3. Create Test Payment Session (POST /api/orders)
          </h2>
          <form onSubmit={handleCreateOrder} className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="font-semibold text-slate-300">Amount (₹)</span>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full px-3 py-1.5 rounded border border-emerald-400/30 bg-[#030a17] text-white font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-slate-300">Device ID</span>
                <input
                  type="text"
                  value={deviceIdInput}
                  onChange={(e) => setDeviceIdInput(e.target.value)}
                  className="w-full px-3 py-1.5 rounded border border-emerald-400/30 bg-[#030a17] text-white font-mono"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold text-slate-300">Payment Note (tn)</span>
              <input
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                className="w-full px-3 py-1.5 rounded border border-emerald-400/30 bg-[#030a17] text-white"
              />
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-200">
              <input
                type="checkbox"
                checked={uniquePaise}
                onChange={(e) => setUniquePaise(e.target.checked)}
              />
              <span>Enable Anti-Mismatch Unique Paise (`+.01`)</span>
            </label>
            <button
              type="submit"
              disabled={createBusy}
              className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold cursor-pointer"
            >
              {createBusy ? 'Creating Session...' : 'Create Payment Session (POST /api/orders)'}
            </button>
          </form>

          {activeOrder && (
            <div className="p-3 rounded-lg bg-[#030a17] border border-emerald-400/40 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-sky-300">{activeOrder.orderId}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                    activeOrder.status === 'PAID'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : activeOrder.status === 'PENDING'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-rose-500/20 text-rose-300'
                  }`}
                >
                  {activeOrder.status}
                </span>
              </div>
              <div className="text-slate-200">
                Payable: <strong className="text-emerald-400">₹{activeOrder.amount}</strong>
                {activeOrder.transactionId ? (
                  <span className="ml-2 text-sky-300 font-mono">TX: {activeOrder.transactionId}</span>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeOrder.upiLink && (
                  <>
                    <a
                      href={activeOrder.upiLink}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold"
                    >
                      <ExternalLink className="w-3 h-3" /> Open UPI App
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(activeOrder.upiLink || '');
                        onToast('UPI payment link copied!');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 text-slate-200 font-bold cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> Copy UPI Link
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={statusBusy}
                  onClick={() => checkOrderStatus(activeOrder.orderId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600 text-white font-bold cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" /> Check Status
                </button>
                <button
                  type="button"
                  onClick={cancelActiveOrder}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600/80 text-white font-bold cursor-pointer"
                >
                  <XCircle className="w-3 h-3" /> Cancel
                </button>
              </div>
              {activeOrder.status !== 'PAID' && (
                <div className="pt-2 border-t border-slate-800 flex items-center gap-1.5">
                  <input
                    type="text"
                    value={manualUtrInput}
                    onChange={(e) => setManualUtrInput(e.target.value)}
                    placeholder="Real UTR / Ref No. daalkar Verify karein..."
                    className="flex-1 px-2.5 py-1 rounded border border-emerald-400/30 bg-[#060d1b] text-white font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    disabled={manualVerifyBusy}
                    onClick={handleManualUtrVerify}
                    className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer shrink-0"
                  >
                    {manualVerifyBusy ? 'Verifying...' : 'Confirm UTR'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Webhook Notification Simulator */}
        <div className="lg:col-span-6 oe-theme-card rounded-xl border border-indigo-400/35 bg-[#060d1b] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
              <BellRing className="w-4 h-4 text-indigo-400" />
              4. Test FamApp Notification Webhook
            </h2>
            {activeOrder && (
              <button
                type="button"
                onClick={() =>
                  setHookText(
                    `You received ₹${Number(activeOrder.amount).toFixed(2)} from TestPayer for ${activeOrder.orderId} UTR 612345678901`
                  )
                }
                className="px-2 py-1 rounded bg-indigo-700 hover:bg-indigo-600 text-white text-[10px] font-bold cursor-pointer"
              >
                Auto-Fill Active Order
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-300">
            MacroDroid / FamPay Android notification ko simulate karke dekhein ki session automatic <strong>PAID</strong> hota hai ya nahi:
          </p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="font-semibold text-slate-300">Notification Title</span>
              <input
                type="text"
                value={hookTitle}
                onChange={(e) => setHookTitle(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-indigo-400/30 bg-[#030a17] text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-slate-300">Package Name</span>
              <input
                type="text"
                value={hookPkg}
                onChange={(e) => setHookPkg(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-indigo-400/30 bg-[#030a17] text-white font-mono"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-semibold text-slate-300">Notification Body Text</span>
            <textarea
              rows={2}
              value={hookText}
              onChange={(e) => setHookText(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded border border-indigo-400/30 bg-[#030a17] text-white font-mono"
            />
          </label>
          <button
            type="button"
            disabled={hookBusy}
            onClick={sendTestWebhook}
            className="w-full py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            {hookBusy ? 'Sending Webhook...' : 'Simulate Payment Webhook (Mark PAID)'}
          </button>

          {rawLog && (
            <div className="space-y-1">
              <div className="text-[10px] font-bold text-slate-400 flex items-center gap-1">
                <Terminal className="w-3 h-3" /> Latest Gateway API Response
              </div>
              <pre className="p-2.5 rounded bg-[#030a17] border border-slate-800 text-[10.5px] font-mono text-sky-300 max-h-40 overflow-auto whitespace-pre-wrap break-all">
                {rawLog}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* 3. Razorpay-Style Mobile Phone Payment Gateway Preview */}
      <div className="oe-theme-card rounded-xl border border-sky-400/35 bg-[#060d1b] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-white flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-sky-400" />
              Live Phone Checkout Preview (Razorpay-Style UI)
            </h2>
            <p className="text-[11px] text-slate-300">
              Buyer / User ko mobile par Razorpay jaisa clean &amp; trusted checkout UI dikhega (Live Scannable UPI QR + App Badges + 5-min timer + Auto Status).
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-sky-500/20 border border-sky-400/40 text-sky-300 font-bold text-[11px]">
            {activeOrder ? `Live Session: ${activeOrder.orderId}` : 'Preview Mode (Create Session for Live Timer)'}
          </span>
        </div>

        <div className="flex justify-center">
          {/* Phone Outer Bezel */}
          <div className="w-full max-w-[375px] rounded-[34px] border-[6px] border-slate-800 bg-[#0b1220] p-2 shadow-2xl">
            {/* Razorpay Checkout Card Inside Phone */}
            <div className="oe-light-surface rounded-[24px] overflow-hidden bg-[#f8fafc] text-slate-900 shadow-lg">
              {/* Razorpay Signature Royal Navy Top Header */}
              <div className="bg-gradient-to-r from-[#072654] via-[#0c3572] to-[#12458f] text-white px-4 py-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-[10px] text-sky-200/90 font-semibold">
                  <span>9:41 • 5G</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-bold">
                    <ShieldCheck className="w-3 h-3" /> Trusted Checkout
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-white text-[#072654] font-black text-base flex items-center justify-center shadow shrink-0">
                      OE
                    </div>
                    <div className="min-w-0">
                      <div className="font-extrabold text-sm truncate">Online Earning</div>
                      <div className="text-[10.5px] text-sky-200 font-mono truncate">
                        {previewUpiId}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-black text-white leading-tight">
                      ₹{previewAmountNum.toFixed(2)}
                    </div>
                    <div className="text-[10px] text-sky-200 font-mono">
                      ⏱ {countdownText}
                    </div>
                  </div>
                </div>
              </div>

              {/* Razorpay Crisp Body */}
              {activeOrder?.status === 'PAID' ? (
                <div className="p-6 text-center space-y-3 bg-white">
                  <div className="w-16 h-16 mx-auto rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
                    <CheckCircle2 className="w-10 h-10" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-lg font-black text-emerald-700">Payment Successful!</div>
                    <div className="text-xs text-slate-600">
                      ₹{previewAmountNum.toFixed(2)} received via UPI
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-700 font-mono space-y-1">
                    <div>Order: {activeOrder.orderId}</div>
                    <div>TXN: {activeOrder.transactionId || 'Verified'}</div>
                  </div>
                  <div className="text-[10.5px] font-bold text-emerald-600">
                    Redirecting &amp; unlocking order...
                  </div>
                </div>
              ) : (
                <div className="p-3.5 space-y-3">
                  {/* Method Header Strip */}
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
                      UPI / QR Payment
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      #{previewOrderId}
                    </span>
                  </div>

                  {/* White Recommended QR Card */}
                  <div className="rounded-xl bg-white border border-slate-200 p-3.5 text-center space-y-2.5 shadow-sm">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-slate-800">Scan QR with any UPI App</span>
                      <span className="px-1.5 py-0.5 rounded bg-blue-50 text-[#1d6cf5] font-bold text-[10px]">
                        Instant
                      </span>
                    </div>

                    {qrDataUrl ? (
                      <div className="inline-block p-2 rounded-xl border-2 border-slate-100 bg-white shadow-sm">
                        <img
                          src={qrDataUrl}
                          alt="UPI Payment QR Code"
                          className="w-40 h-40 mx-auto"
                        />
                      </div>
                    ) : (
                      <div className="w-40 h-40 mx-auto rounded-xl bg-slate-100 flex items-center justify-center text-xs text-slate-500">
                        Generating QR...
                      </div>
                    )}

                    {activeOrder?.baseAmount !== undefined && activeOrder.amount !== activeOrder.baseAmount && (
                      <div className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                        Unique paise ₹{(activeOrder.amount - activeOrder.baseAmount).toFixed(2)} added for auto-match
                      </div>
                    )}

                    {/* Popular UPI App Pills */}
                    <div className="flex items-center justify-center flex-wrap gap-1.5 pt-0.5">
                      <span className="px-2 py-0.5 rounded-full bg-[#5f259f]/10 text-[#5f259f] text-[10px] font-extrabold">PhonePe</span>
                      <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-700 text-[10px] font-extrabold">GPay</span>
                      <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 text-[10px] font-extrabold">Paytm</span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 text-[10px] font-extrabold">FamApp</span>
                    </div>
                  </div>

                  {/* UPI ID Copy Row */}
                  <div className="rounded-xl bg-white border border-slate-200 px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[9.5px] font-bold uppercase text-slate-400">Merchant UPI ID ({previewMerchant})</div>
                      <div className="font-mono font-bold text-xs text-slate-800 truncate">{previewUpiId}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(previewUpiId);
                        onToast(`Copied UPI ID: ${previewUpiId}`);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Copy className="w-3 h-3" /> Copy
                    </button>
                  </div>

                  {/* Razorpay Electric Blue Primary Pay Button */}
                  <a
                    href={previewUpiUri}
                    className="w-full py-3 rounded-xl bg-[#2b84ea] hover:bg-[#1d6cf5] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-md"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Pay ₹{previewAmountNum.toFixed(2)} Now
                  </a>

                  <button
                    type="button"
                    onClick={() => (activeOrder ? checkOrderStatus(activeOrder.orderId) : sendTestWebhook())}
                    className="w-full py-2 rounded-xl bg-slate-200/80 hover:bg-slate-300/80 text-slate-800 text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" /> {activeOrder ? 'Check Payment Status' : 'Simulate Payment Success'}
                  </button>

                  {/* Live Status Footer */}
                  <div
                    className={`rounded-lg px-2.5 py-2 text-center text-[10.5px] font-bold ${
                      activeOrder?.status === 'CANCELLED' || activeOrder?.status === 'EXPIRED'
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : 'bg-blue-50 text-[#072654] border border-blue-200'
                    }`}
                  >
                    {activeOrder?.status === 'CANCELLED' || activeOrder?.status === 'EXPIRED'
                      ? `Session ${activeOrder.status} — Please create new order`
                      : '🔒 Secured by UPI Auto-Verify • Checking every 4s...'}
                  </div>
                </div>
              )}

              {/* Razorpay Powered-By Footer Bar */}
              <div className="bg-slate-100 border-t border-slate-200 px-4 py-2 flex items-center justify-between text-[9.5px] text-slate-500 font-semibold">
                <span>🔒 256-bit Encrypted</span>
                <span className="font-bold text-[#072654]">FamApp UPI Checkout</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Recent Gateway Orders & Transactions */}
      {(recentOrders.length > 0 || recentTxns.length > 0) && (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="oe-theme-card rounded-xl border border-sky-400/25 bg-[#060d1b] p-4 space-y-2">
            <h3 className="font-bold text-white">Recent Gateway Sessions ({recentOrders.length})</h3>
            <div className="max-h-56 overflow-y-auto space-y-1.5">
              {recentOrders.map((o) => (
                <div
                  key={o.orderId}
                  className="p-2 rounded bg-[#030a17] border border-slate-800 flex items-center justify-between"
                >
                  <div>
                    <span className="font-mono font-bold text-sky-300">{o.orderId}</span>
                    <span className="ml-2 text-emerald-400 font-bold">₹{o.amount}</span>
                  </div>
                  <span className="font-bold text-amber-300">{o.status}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="oe-theme-card rounded-xl border border-sky-400/25 bg-[#060d1b] p-4 space-y-2">
            <h3 className="font-bold text-white">Matched Webhook / IMAP Transactions ({recentTxns.length})</h3>
            <div className="max-h-56 overflow-y-auto space-y-1.5">
              {recentTxns.map((t, idx) => (
                <div
                  key={String(t.txId || idx)}
                  className="p-2 rounded bg-[#030a17] border border-slate-800 flex items-center justify-between gap-2"
                >
                  <div className="truncate">
                    <span className="font-mono font-bold text-emerald-400">₹{String(t.amount || 0)}</span>
                    <span className="ml-2 text-slate-300">{String(t.sender || 'Payer')}</span>
                    {t.matchedOrderId ? (
                      <span className="ml-2 text-sky-300 font-mono">→ {String(t.matchedOrderId)}</span>
                    ) : null}
                  </div>
                  <span className="font-mono text-[10px] text-slate-400 shrink-0">{String(t.utr || t.txId || '')}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
