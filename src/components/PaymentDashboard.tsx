import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  IndianRupee,
  Lock,
  Receipt,
  RefreshCw,
  Save,
  ShieldCheck,
  ShoppingBag,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import QRCode from 'qrcode';
import type {
  BuyerOrderRecord,
  BuyerProfile,
  BuyerStoreConfig,
  TaskSubmission,
} from '../types';

interface PaymentDashboardProps {
  buyerProfiles: BuyerProfile[];
  buyerOrders: BuyerOrderRecord[];
  availableApprovedGmails: TaskSubmission[];
  buyerStoreConfig?: BuyerStoreConfig;
  onSaveBuyerStoreConfig: (cfg: BuyerStoreConfig) => Promise<void>;
  onCreateGatewayBuyerOrder: (payload: {
    buyer: BuyerProfile;
    qtyRequested: number;
    unitPriceInr: number;
    utrNumber: string;
    gatewayOrderId: string;
    gatewayTxId?: string;
    note?: string;
  }) => Promise<void>;
  onApproveBuyerOrder: (
    order: BuyerOrderRecord,
    buyerObj: BuyerProfile,
    poolToAssign: TaskSubmission[],
    adminRemark?: string
  ) => Promise<void>;
  onRejectBuyerOrder: (orderId: string, remark: string) => Promise<void>;
  onOpenGatewayLab: () => void;
  onToast: (msg: string) => void;
}

interface GatewaySessionState {
  orderId: string;
  amount: number;
  upiLink: string;
  expiresAt?: string;
  status: string;
  paid?: boolean;
  transactionId?: string | null;
  utr?: string | null;
  buyerUid: string;
  qtyRequested: number;
}

const LS_FAM_URL = 'oe_famapp_gateway_url_v1';

export const PaymentDashboard: React.FC<PaymentDashboardProps> = ({
  buyerProfiles,
  buyerOrders,
  availableApprovedGmails,
  buyerStoreConfig,
  onSaveBuyerStoreConfig,
  onCreateGatewayBuyerOrder,
  onApproveBuyerOrder,
  onRejectBuyerOrder,
  onOpenGatewayLab,
  onToast,
}) => {
  const approvedBuyers = useMemo(
    () => buyerProfiles.filter((b) => b.status === 'Approved'),
    [buyerProfiles]
  );

  // Store & Gateway Activation Config
  const [unitPrice, setUnitPrice] = useState(String(buyerStoreConfig?.unitPriceInr ?? 25));
  const [upiId, setUpiId] = useState(buyerStoreConfig?.upiId || '8544253547@fam');
  const [payeeName, setPayeeName] = useState(buyerStoreConfig?.payeeName || 'Sunny121521');
  const [gatewayUrl, setGatewayUrl] = useState(() => {
    const cfgGw = buyerStoreConfig?.gatewayUrl || '';
    if (cfgGw && !cfgGw.includes('localhost') && !cfgGw.includes('127.0.0.1')) {
      return cfgGw;
    }
    try {
      if (typeof window !== 'undefined' && window.location.hostname.endsWith('onrender.com')) {
        return window.location.origin;
      }
      const ls = localStorage.getItem(LS_FAM_URL) || '';
      if (ls && !ls.includes('localhost') && !ls.includes('127.0.0.1')) return ls;
      return 'https://onlineearning-portal.onrender.com';
    } catch {
      return 'https://onlineearning-portal.onrender.com';
    }
  });
  const [gatewayEnabled, setGatewayEnabled] = useState<boolean>(
    buyerStoreConfig?.gatewayEnabled !== false
  );
  const [savingCfg, setSavingCfg] = useState(false);

  // Gateway Live Health
  const [healthOk, setHealthOk] = useState<boolean | null>(null);
  const [emailAutoOn, setEmailAutoOn] = useState(false);
  const [healthBusy, setHealthBusy] = useState(false);

  // Choose Buyer + No. of Gmails (₹25) + Show Payment Gateway Checkout
  const [selectedBuyerUid, setSelectedBuyerUid] = useState('');
  const [qty, setQty] = useState<number>(10);
  const [startingSession, setStartingSession] = useState(false);
  const [session, setSession] = useState<GatewaySessionState | null>(null);
  const [qrUrl, setQrUrl] = useState('');
  const [countdown, setCountdown] = useState('05:00');
  const [submittedOrderForSession, setSubmittedOrderForSession] = useState<string | null>(null);
  const [orderBusyId, setOrderBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!buyerStoreConfig) return;
    setUnitPrice(String(buyerStoreConfig.unitPriceInr ?? 25));
    setUpiId(buyerStoreConfig.upiId || '8544253547@fam');
    setPayeeName(buyerStoreConfig.payeeName || 'Sunny121521');
    if (buyerStoreConfig.gatewayUrl) setGatewayUrl(buyerStoreConfig.gatewayUrl);
    if (buyerStoreConfig.gatewayEnabled !== undefined) {
      setGatewayEnabled(Boolean(buyerStoreConfig.gatewayEnabled));
    }
  }, [buyerStoreConfig]);

  useEffect(() => {
    if (!selectedBuyerUid && approvedBuyers.length > 0) {
      setSelectedBuyerUid(approvedBuyers[0].uid);
    }
  }, [approvedBuyers, selectedBuyerUid]);

  const cleanGatewayUrl = gatewayUrl.trim().replace(/\/+$/, '');

  const checkGatewayHealth = async () => {
    if (!cleanGatewayUrl) {
      setHealthOk(false);
      return;
    }
    setHealthBusy(true);
    try {
      const res = await fetch(`${cleanGatewayUrl}/health`);
      const json = await res.json();
      setHealthOk(Boolean(res.ok && json?.ok));
      setEmailAutoOn(Boolean(json?.emailPoller?.enabled));
    } catch {
      setHealthOk(false);
      setEmailAutoOn(false);
    } finally {
      setHealthBusy(false);
    }
  };

  useEffect(() => {
    void checkGatewayHealth();
  }, [cleanGatewayUrl]);

  // Metrics
  const stats = useMemo(() => {
    const approved = buyerOrders.filter((o) => o.status === 'Approved');
    const pending = buyerOrders.filter((o) => o.status === 'Pending');
    const rejected = buyerOrders.filter((o) => o.status === 'Rejected');
    const totalRevenue = approved.reduce((s, o) => s + Number(o.totalPaidInr || 0), 0);
    const pendingRevenue = pending.reduce((s, o) => s + Number(o.totalPaidInr || 0), 0);
    const totalGmailsSold = approved.reduce((s, o) => s + Number(o.assignedCount ?? o.qtyRequested ?? 0), 0);
    return {
      approvedCount: approved.length,
      pendingCount: pending.length,
      rejectedCount: rejected.length,
      totalRevenue,
      pendingRevenue,
      totalGmailsSold,
    };
  }, [buyerOrders]);

  const activeBuyer = useMemo(
    () => approvedBuyers.find((b) => b.uid === selectedBuyerUid) || approvedBuyers[0] || null,
    [approvedBuyers, selectedBuyerUid]
  );

  const effectiveRate = Math.max(1, Number(unitPrice) || 25);
  const totalCost = Math.max(1, Math.round(qty * effectiveRate));

  const handleActivateGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCfg(true);
    try {
      try {
        localStorage.setItem(LS_FAM_URL, cleanGatewayUrl);
      } catch {
        // ignore
      }
      await onSaveBuyerStoreConfig({
        ...(buyerStoreConfig || {
          minOrderQty: 5,
          maxOrderQty: 500,
          paymentNote: 'Pay exact total via UPI Gateway — Admin assigns Gmails after payment verification.',
        }),
        unitPriceInr: effectiveRate,
        minOrderQty: buyerStoreConfig?.minOrderQty ?? 5,
        maxOrderQty: buyerStoreConfig?.maxOrderQty ?? 500,
        upiId: upiId.trim() || '8544253547@fam',
        payeeName: payeeName.trim() || 'Sunny121521',
        gatewayUrl: cleanGatewayUrl,
        gatewayEnabled,
      });
      void checkGatewayHealth();
    } finally {
      setSavingCfg(false);
    }
  };

  const handleStartCheckoutSession = async () => {
    if (!activeBuyer) {
      onToast('Pehle kam se kam 1 Approved Buyer select karein.');
      return;
    }
    if (qty < 1) {
      onToast('Valid Gmail quantity daalein.');
      return;
    }
    if (!cleanGatewayUrl) {
      onToast('Gateway Base URL daalein.');
      return;
    }
    setStartingSession(true);
    setSubmittedOrderForSession(null);
    try {
      const res = await fetch(`${cleanGatewayUrl}/api/checkout/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: totalCost,
          note: `${activeBuyer.userName} ${qty}Gmails`,
          uniquePaise: true,
          deviceId: `BUYER_${activeBuyer.uid.slice(0, 12)}`,
          metadata: {
            buyerUid: activeBuyer.uid,
            buyerEmail: activeBuyer.userEmail,
            qtyRequested: qty,
            unitPriceInr: effectiveRate,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.order) {
        onToast(json?.error || `Gateway order fail (${res.status})`);
        return;
      }
      setSession({
        orderId: json.order.orderId,
        amount: Number(json.order.amount),
        upiLink: json.order.upiLink,
        expiresAt: json.order.expiresAt,
        status: json.order.status || 'PENDING',
        paid: false,
        buyerUid: activeBuyer.uid,
        qtyRequested: qty,
      });
      onToast(`Payment Checkout Ready (${json.order.orderId} • ₹${json.order.amount})`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gateway server unreachable');
    } finally {
      setStartingSession(false);
    }
  };

  // Generate QR for active gateway session or preview
  const previewUri =
    session?.upiLink ||
    `upi://pay?pa=${encodeURIComponent(upiId.trim() || '8544253547@fam')}&pn=${encodeURIComponent(payeeName.trim() || 'Sunny121521')}&am=${totalCost.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Buy ${qty} Gmails`)}`;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(previewUri, { width: 200, margin: 1, color: { dark: '#072654', light: '#ffffff' } })
      .then((u) => {
        if (active) setQrUrl(u);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [previewUri]);

  // Countdown + Auto-Poll Session Status every 4s
  useEffect(() => {
    if (!session || session.status !== 'PENDING') {
      setCountdown(session?.status === 'PAID' ? 'PAID' : '05:00');
      return;
    }
    const tick = () => {
      if (!session.expiresAt) return;
      const rem = Math.max(0, new Date(session.expiresAt).getTime() - Date.now());
      const s = Math.floor(rem / 1000);
      setCountdown(`${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [session?.expiresAt, session?.status]);

  const pollSessionNow = async (sess: GatewaySessionState) => {
    if (!cleanGatewayUrl) return;
    try {
      const res = await fetch(`${cleanGatewayUrl}/api/orders/${encodeURIComponent(sess.orderId)}`);
      const json = await res.json();
      if (!json?.ok) return;
      setSession((prev) =>
        prev && prev.orderId === sess.orderId
          ? {
              ...prev,
              status: json.status,
              paid: Boolean(json.paid),
              transactionId: json.transactionId,
              utr: json.utr,
            }
          : prev
      );
      if (json.status === 'PAID' && submittedOrderForSession !== sess.orderId) {
        setSubmittedOrderForSession(sess.orderId);
        const buyerObj = approvedBuyers.find((b) => b.uid === sess.buyerUid);
        if (buyerObj) {
          await onCreateGatewayBuyerOrder({
            buyer: buyerObj,
            qtyRequested: sess.qtyRequested,
            unitPriceInr: effectiveRate,
            utrNumber: String(json.utr || json.transactionId || sess.orderId),
            gatewayOrderId: sess.orderId,
            gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
            note: `Gateway Paid ₹${sess.amount} (${sess.orderId}) — Ready for Admin Assign`,
          });
          onToast(`Payment Complete ✅ Request Admin Queue me aa gayi hai!`);
        }
      }
    } catch {
      // ignore poll network hiccup
    }
  };

  useEffect(() => {
    if (!session || session.status !== 'PENDING') return;
    const t = window.setInterval(() => {
      void pollSessionNow(session);
    }, 4000);
    return () => window.clearInterval(t);
  }, [session?.orderId, session?.status]);

  const pendingOrders = useMemo(
    () => buyerOrders.filter((o) => o.status === 'Pending'),
    [buyerOrders]
  );

  return (
    <div className="space-y-5 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-extrabold text-white flex items-center gap-2">
            <Wallet className="w-5 h-5 text-emerald-400" />
            Payment &amp; Buyer Revenue Dashboard
          </h1>
          <p className="text-[11px] text-slate-300 mt-0.5">
            Live Payment Gateway Activate karein (₹{effectiveRate}/Gmail). Payment complete hone ke baad request Admin ke paas aayegi — bina payment verification ke directly Gmails nahi milenge.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="https://onlineearning-portal.onrender.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-700 hover:bg-teal-600 text-white font-bold"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Render Web
          </a>
          <a
            href="https://onlineearning-portal.onrender.com/admin"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-white font-bold"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Render Admin
          </a>
          <button
            type="button"
            disabled={healthBusy}
            onClick={checkGatewayHealth}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 font-bold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> {healthBusy ? 'Checking...' : 'Check Gateway'}
          </button>
          <button
            type="button"
            onClick={onOpenGatewayLab}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer"
          >
            <Activity className="w-3.5 h-3.5" /> Gateway Settings &amp; IMAP Lab
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="oe-theme-card rounded-xl border border-emerald-400/35 bg-[#060d1b] p-4">
          <div className="text-[11px] text-emerald-300 font-semibold">Total Paid Revenue</div>
          <div className="text-2xl font-black text-white mt-1">₹{stats.totalRevenue}</div>
          <div className="text-[10px] text-slate-400 mt-0.5">{stats.approvedCount} approved orders</div>
        </div>
        <div className="oe-theme-card rounded-xl border border-amber-400/40 bg-[#060d1b] p-4">
          <div className="text-[11px] text-amber-300 font-semibold">Pending Admin Assign</div>
          <div className="text-2xl font-black text-white mt-1">{stats.pendingCount}</div>
          <div className="text-[10px] text-amber-200 mt-0.5">₹{stats.pendingRevenue} waiting Admin action</div>
        </div>
        <div className="oe-theme-card rounded-xl border border-sky-400/35 bg-[#060d1b] p-4">
          <div className="text-[11px] text-sky-300 font-semibold">Gmail Sale Rate</div>
          <div className="text-2xl font-black text-white mt-1">₹{effectiveRate} / Gmail</div>
          <div className="text-[10px] text-slate-400 mt-0.5">{stats.totalGmailsSold} Gmails sold total</div>
        </div>
        <div className="oe-theme-card rounded-xl border border-indigo-400/35 bg-[#060d1b] p-4">
          <div className="text-[11px] text-indigo-300 font-semibold">Stock Available</div>
          <div className="text-2xl font-black text-white mt-1">{availableApprovedGmails.length}</div>
          <div className="text-[10px] text-slate-400 mt-0.5">Unsold Approved Gmails</div>
        </div>
        <div className="oe-theme-card rounded-xl border border-sky-400/35 bg-[#060d1b] p-4">
          <div className="text-[11px] text-slate-300 font-semibold">Gateway Engine</div>
          <div className={`text-sm font-extrabold mt-1.5 ${healthOk ? 'text-emerald-400' : 'text-rose-400'}`}>
            {healthOk ? 'ONLINE ✅' : 'OFFLINE ❌'}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            {emailAutoOn ? 'Gmail IMAP Auto-Verify ON ✅' : 'IMAP / MacroDroid Ready'}
          </div>
        </div>
      </div>

      {/* Row 2: Gateway Activation Config + Interactive Choose Buyer -> Pay ₹25/Gmail -> Request Admin */}
      <div className="grid lg:grid-cols-12 gap-4">
        {/* Left: Activate Gateway for Buyers */}
        <form
          onSubmit={handleActivateGateway}
          className="lg:col-span-5 oe-theme-card rounded-xl border border-emerald-400/35 bg-[#060d1b] p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              1. Activate Buyer Payment Gateway
            </h2>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-bold text-emerald-300">
              <input
                type="checkbox"
                checked={gatewayEnabled}
                onChange={(e) => setGatewayEnabled(e.target.checked)}
              />
              Live Active
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-300">Gmail Cost (₹ / Gmail)</span>
              <input
                type="number"
                min={1}
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-emerald-400/30 bg-[#030a17] text-white font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-300">Merchant UPI ID</span>
              <input
                type="text"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white font-mono"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-300">Payee Name</span>
              <input
                type="text"
                value={payeeName}
                onChange={(e) => setPayeeName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-300">Gateway Server URL</span>
              <input
                type="text"
                value={gatewayUrl}
                onChange={(e) => setGatewayUrl(e.target.value)}
                placeholder="http://localhost:3100"
                className="w-full px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white font-mono"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={savingCfg}
            className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {savingCfg ? 'Activating...' : 'Activate & Save Payment Gateway'}
          </button>
          <div className="rounded-lg bg-[#030a17] border border-amber-400/30 p-2.5 text-[11px] text-amber-200 flex items-start gap-2">
            <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              <strong>Strict Rule Active:</strong> Payment complete hone par Buyer ko Gmails directly nahi milte — request Admin Queue me aati hai. Bina Verified Payment ke Admin bhi directly assign nahi kar sakta.
            </span>
          </div>
        </form>

        {/* Right: Choose Buyer + No. of Gmails (₹25) + Show Razorpay-Style Payment Gateway */}
        <div className="lg:col-span-7 oe-theme-card rounded-xl border border-sky-400/35 bg-[#060d1b] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-sky-400" />
              2. Choose Buyer → Buy Gmails (₹{effectiveRate}/Gmail) → Live Payment Gateway
            </h2>
            <span className="px-2.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
              Total: ₹{totalCost}
            </span>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-semibold text-slate-300 flex items-center gap-1">
                <Users className="w-3.5 h-3.5 text-sky-400" /> Choose Approved Buyer
              </span>
              <select
                value={activeBuyer?.uid || ''}
                onChange={(e) => setSelectedBuyerUid(e.target.value)}
                className="w-full px-3 py-2 rounded border border-sky-400/30 bg-[#030a17] text-white"
              >
                {approvedBuyers.length === 0 ? (
                  <option value="">-- Pehle Buyer Approve karein --</option>
                ) : (
                  approvedBuyers.map((b) => (
                    <option key={b.uid} value={b.uid}>
                      {b.userName} ({b.userEmail})
                    </option>
                  ))
                )}
              </select>
            </label>

            <div className="space-y-1">
              <span className="font-semibold text-slate-300 block">
                No. of Gmails (₹{effectiveRate} × {qty} = ₹{totalCost})
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {[5, 10, 25, 50, 100].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setQty(n)}
                    className={`px-2.5 py-1.5 rounded font-bold cursor-pointer ${
                      qty === n ? 'bg-sky-600 text-white' : 'bg-[#030a17] border border-slate-700 text-slate-200'
                    }`}
                  >
                    {n}
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={qty}
                  onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
                  className="w-16 px-2 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white font-mono"
                />
              </div>
            </div>
          </div>

          {/* Razorpay-Style Payment Gateway Checkout Preview & Live Session */}
          <div className="rounded-2xl overflow-hidden border border-slate-300/80 bg-[#f8fafc] text-slate-900 shadow-xl">
            <div className="bg-gradient-to-r from-[#072654] via-[#0c3572] to-[#12458f] text-white px-4 py-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-white text-[#072654] font-black text-xs flex items-center justify-center">
                  OE
                </div>
                <div>
                  <div className="font-extrabold text-xs flex items-center gap-1.5">
                    {activeBuyer ? `${activeBuyer.userName} • ${qty} Gmails` : 'Buyer Payment Checkout'}
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/25 text-emerald-200 text-[9.5px] font-bold">
                      Trusted Checkout
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-sky-200">
                    {session ? `${session.orderId} • Timer ${countdown}` : `${upiId} • ₹${effectiveRate}/Gmail`}
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-lg font-black">₹{session ? session.amount.toFixed(2) : totalCost}</div>
              </div>
            </div>

            <div className="p-3.5 grid sm:grid-cols-12 gap-3 items-center bg-white">
              <div className="sm:col-span-5 text-center space-y-1.5">
                {qrUrl ? (
                  <img src={qrUrl} alt="Gateway QR" className="w-36 h-36 mx-auto rounded-xl border border-slate-200 p-1" />
                ) : null}
                <div className="flex items-center justify-center flex-wrap gap-1">
                  <span className="px-1.5 py-0.5 rounded-full bg-[#5f259f]/10 text-[#5f259f] text-[9.5px] font-extrabold">PhonePe</span>
                  <span className="px-1.5 py-0.5 rounded-full bg-blue-500/10 text-blue-700 text-[9.5px] font-extrabold">GPay</span>
                  <span className="px-1.5 py-0.5 rounded-full bg-sky-500/15 text-sky-700 text-[9.5px] font-extrabold">Paytm</span>
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 text-[9.5px] font-extrabold">FamApp</span>
                </div>
              </div>

              <div className="sm:col-span-7 space-y-2.5 text-xs">
                {session?.status === 'PAID' ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-center space-y-1">
                    <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                    <div className="font-black text-emerald-800">Payment Verified! Request Sent to Admin ✅</div>
                    <div className="text-[11px] font-mono text-emerald-700">
                      Order: {session.orderId} • TX: {session.transactionId || 'Verified'}
                    </div>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={startingSession || !activeBuyer}
                      onClick={handleStartCheckoutSession}
                      className="w-full py-2.5 rounded-xl bg-[#2b84ea] hover:bg-[#1d6cf5] disabled:opacity-50 text-white font-extrabold inline-flex items-center justify-center gap-1.5 shadow cursor-pointer"
                    >
                      <CreditCard className="w-4 h-4" />
                      {startingSession
                        ? 'Creating Session...'
                        : session
                        ? `New Checkout Session (₹${totalCost})`
                        : `Start Live Payment Gateway (₹${totalCost})`}
                    </button>
                    {session && (
                      <div className="flex flex-wrap gap-1.5">
                        <a
                          href={session.upiLink}
                          className="flex-1 py-2 px-3 rounded-lg bg-slate-900 text-white font-bold inline-flex items-center justify-center gap-1"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Pay Now
                        </a>
                        <button
                          type="button"
                          onClick={() => pollSessionNow(session)}
                          className="py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Check Status
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(session.upiLink);
                            onToast('UPI link copied!');
                          }}
                          className="py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" /> Copy
                        </button>
                      </div>
                    )}
                    <div className="text-[10.5px] text-slate-600 bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1.5">
                      {session
                        ? `Checking payment every 4s... Payment hone par request neeche Admin Assign Queue me aa jayegi.`
                        : `Start dabakar payment scan/pay karein — verify hote hi request Admin ke paas jayegi.`}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: Pending & Recent Buyer Payment Orders (Admin Assign Queue) */}
      <div className="oe-theme-card rounded-xl border border-amber-400/35 bg-[#060d1b] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
            <Receipt className="w-4 h-4 text-amber-400" />
            3. Buyer Payment Requests → Admin Verification &amp; Gmail Assign ({buyerOrders.length})
          </h2>
          <span className="text-[11px] text-amber-300 font-bold">
            Pending Admin Action: {pendingOrders.length} • Pool Ready: {availableApprovedGmails.length}
          </span>
        </div>

        {buyerOrders.length === 0 ? (
          <div className="p-6 text-center text-slate-400 bg-[#030a17] rounded-lg border border-slate-800">
            Abhi koi Buyer Payment Order nahi aaya hai.
          </div>
        ) : (
          <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
            {buyerOrders.map((ord) => {
              const buyerObj = buyerProfiles.find((b) => b.uid === ord.buyerUid);
              const canAssign = availableApprovedGmails.length >= ord.qtyRequested;
              return (
                <div
                  key={ord.id}
                  className={`p-3 rounded-lg border flex flex-wrap items-center justify-between gap-3 ${
                    ord.status === 'Pending'
                      ? 'border-amber-400/50 bg-amber-950/20'
                      : 'border-slate-800 bg-[#030a17]'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="font-bold text-white flex flex-wrap items-center gap-2">
                      <span>{ord.buyerName}</span>
                      <span className="text-emerald-400">
                        {ord.qtyRequested} Gmails • ₹{ord.totalPaidInr}
                      </span>
                      {ord.gatewayPaid ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-extrabold">
                          Gateway Paid ✅
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 text-[10px] font-bold">
                          Screenshot + UTR
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-sky-300">
                      UTR/TX: {ord.utrNumber}
                      {ord.gatewayOrderId ? ` • Session: ${ord.gatewayOrderId}` : ''} • {ord.buyerEmail}
                    </div>
                    <div className="text-[10px] text-slate-400">{ord.createdAt}</div>
                  </div>

                  <div className="flex items-center gap-2">
                    {ord.status === 'Pending' ? (
                      <>
                        <button
                          type="button"
                          disabled={orderBusyId === ord.id || !buyerObj}
                          onClick={async () => {
                            if (!buyerObj) {
                              onToast('Buyer profile missing!');
                              return;
                            }
                            if (!canAssign) {
                              onToast(`Pool me sirf ${availableApprovedGmails.length} Gmails bache hain (Order: ${ord.qtyRequested}).`);
                              return;
                            }
                            setOrderBusyId(ord.id);
                            try {
                              await onApproveBuyerOrder(
                                ord,
                                buyerObj,
                                availableApprovedGmails.slice(0, ord.qtyRequested)
                              );
                            } finally {
                              setOrderBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-extrabold cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {orderBusyId === ord.id ? 'Assigning...' : `Verify & Assign ${ord.qtyRequested} Gmails`}
                        </button>
                        <button
                          type="button"
                          disabled={orderBusyId === ord.id}
                          onClick={async () => {
                            const reason = window.prompt('Reject reason:', 'Payment match nahi hua') ?? '';
                            if (!reason.trim()) return;
                            setOrderBusyId(ord.id);
                            try {
                              await onRejectBuyerOrder(ord.id, reason.trim());
                            } finally {
                              setOrderBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </button>
                      </>
                    ) : (
                      <span
                        className={`px-2.5 py-1 rounded text-[11px] font-bold ${
                          ord.status === 'Approved'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {ord.status}
                        {ord.assignedCount ? ` (${ord.assignedCount} Assigned)` : ''}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
