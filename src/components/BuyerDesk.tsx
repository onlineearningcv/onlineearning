import React, { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  IndianRupee,
  KeyRound,
  Lock,
  Receipt,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Upload,
} from 'lucide-react';
import QRCode from 'qrcode';
import { PORTAL_CONFIG } from '../store/portalStore';
import type {
  BuyerGmailRecord,
  BuyerOrderRecord,
  BuyerProfile,
  BuyerStoreConfig,
  UserAccount,
} from '../types';

interface BuyerDeskProps {
  user: UserAccount;
  buyerProfile: BuyerProfile | null;
  buyerGmails: BuyerGmailRecord[];
  buyerStoreConfig?: BuyerStoreConfig;
  buyerOrders?: BuyerOrderRecord[];
  onRequestUpgrade: (pin12: string, note: string) => Promise<string | null>;
  onSetupPinFirstTime: (pin12: string) => Promise<string | null>;
  onSubmitBuyerOrder?: (payload: {
    qtyRequested: number;
    utrNumber: string;
    screenshotDataUrl: string;
    gatewayOrderId?: string;
    gatewayTxId?: string;
    gatewayPaid?: boolean;
    note?: string;
  }) => Promise<string | null>;
  onVerifyAdminOtp?: (enteredCode: string) => Promise<string | null>;
  onToast: (msg: string) => void;
}

export const BuyerDesk: React.FC<BuyerDeskProps> = ({
  buyerProfile,
  buyerStoreConfig,
  buyerOrders = [],
  onRequestUpgrade,
  onSubmitBuyerOrder,
  onVerifyAdminOtp,
  onToast,
}) => {
  const [pin1, setPin1] = useState('');
  const [pin2, setPin2] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const unitPrice = buyerStoreConfig?.unitPriceInr ?? 25;
  const minQty = buyerStoreConfig?.minOrderQty ?? 5;
  const maxQty = buyerStoreConfig?.maxOrderQty ?? 500;
  const upiId = buyerStoreConfig?.upiId || '8544253547@fam';
  const payeeName = buyerStoreConfig?.payeeName || 'Sunny121521';

  const [orderQty, setOrderQty] = useState<number>(Math.max(minQty, 10));
  const [utrNumber, setUtrNumber] = useState('');
  const [orderNote, setOrderNote] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState('');
  const [orderBusy, setOrderBusy] = useState(false);
  const [adminOtpInput, setAdminOtpInput] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [checkoutQrUrl, setCheckoutQrUrl] = useState('');
  const [gwOrder, setGwOrder] = useState<{
    orderId: string;
    amount: number;
    upiLink: string;
    expiresAt?: string;
    status: string;
    transactionId?: string | null;
    utr?: string | null;
  } | null>(null);
  const [gwBusy, setGwBusy] = useState(false);
  const [gwCountdown, setGwCountdown] = useState('05:00');
  const [gwAutoSentId, setGwAutoSentId] = useState<string | null>(null);

  const cleanGatewayUrl = (buyerStoreConfig?.gatewayUrl || '').trim().replace(/\/+$/, '');
  const liveGatewayActive = Boolean(buyerStoreConfig?.gatewayEnabled !== false && cleanGatewayUrl);

  const totalPayableLive = Math.max(0, Math.round(orderQty * unitPrice));
  const upiUriLive =
    gwOrder?.upiLink ||
    `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(payeeName)}&am=${totalPayableLive}&cu=INR&tn=${encodeURIComponent(`Buy ${orderQty} Gmails`)}`;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(upiUriLive, { width: 200, margin: 1, color: { dark: '#072654', light: '#ffffff' } })
      .then((u) => {
        if (active) setCheckoutQrUrl(u);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [upiUriLive]);

  const startLiveGatewayCheckout = async () => {
    if (!cleanGatewayUrl) return;
    if (orderQty < minQty || orderQty > maxQty) {
      onToast(`Quantity ${minQty} se ${maxQty} ke beech honi chahiye.`);
      return;
    }
    setGwBusy(true);
    setGwAutoSentId(null);
    try {
      const res = await fetch(`${cleanGatewayUrl}/api/checkout/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: totalPayableLive,
          note: `Buy ${orderQty} Gmails`,
          uniquePaise: true,
          deviceId: buyerProfile?.uid || 'BUYER_WEB',
          metadata: {
            buyerUid: buyerProfile?.uid,
            buyerEmail: buyerProfile?.userEmail,
            qtyRequested: orderQty,
            unitPriceInr: unitPrice,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.order) {
        onToast(json?.error || 'Live payment session start nahi ho saka. Neeche manual UTR + Screenshot upload karein.');
        return;
      }
      setGwOrder({
        orderId: json.order.orderId,
        amount: Number(json.order.amount),
        upiLink: json.order.upiLink,
        expiresAt: json.order.expiresAt,
        status: json.order.status || 'PENDING',
      });
      onToast(`Live Payment Session Ready (${json.order.orderId} • ₹${json.order.amount})`);
    } catch {
      onToast('Payment gateway unreachable — direct UPI QR pay karke screenshot + UTR upload karein.');
    } finally {
      setGwBusy(false);
    }
  };

  useEffect(() => {
    if (!gwOrder || gwOrder.status !== 'PENDING') {
      setGwCountdown(gwOrder?.status === 'PAID' ? 'PAID' : '05:00');
      return;
    }
    const tick = () => {
      if (!gwOrder.expiresAt) return;
      const rem = Math.max(0, new Date(gwOrder.expiresAt).getTime() - Date.now());
      const sec = Math.floor(rem / 1000);
      setGwCountdown(`${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`);
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [gwOrder?.expiresAt, gwOrder?.status]);

  useEffect(() => {
    if (!gwOrder || gwOrder.status !== 'PENDING' || !cleanGatewayUrl) return;
    const poll = async () => {
      try {
        const res = await fetch(`${cleanGatewayUrl}/api/orders/${encodeURIComponent(gwOrder.orderId)}`);
        const json = await res.json();
        if (!json?.ok) return;
        setGwOrder((prev) =>
          prev && prev.orderId === gwOrder.orderId
            ? {
                ...prev,
                status: json.status,
                transactionId: json.transactionId,
                utr: json.utr,
              }
            : prev
        );
        if (json.status === 'PAID' && gwAutoSentId !== gwOrder.orderId && onSubmitBuyerOrder) {
          setGwAutoSentId(gwOrder.orderId);
          const resolvedUtr = String(json.utr || json.transactionId || gwOrder.orderId);
          setUtrNumber(resolvedUtr);
          const err = await onSubmitBuyerOrder({
            qtyRequested: orderQty,
            utrNumber: resolvedUtr,
            screenshotDataUrl,
            gatewayOrderId: gwOrder.orderId,
            gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
            gatewayPaid: true,
            note: orderNote.trim() || `Gateway Paid ₹${gwOrder.amount} (${gwOrder.orderId})`,
          });
          if (!err) {
            onToast('Payment Verified ✅ Request Admin ke paas bhej di gayi hai!');
          }
        }
      } catch {
        // ignore transient poll error
      }
    };
    const timer = window.setInterval(poll, 4000);
    return () => window.clearInterval(timer);
  }, [gwOrder?.orderId, gwOrder?.status, cleanGatewayUrl, gwAutoSentId]);

  const handleCompressScreenshot = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxDim = 960;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const compressed = canvas.toDataURL('image/jpeg', 0.65);
          setScreenshotDataUrl(compressed.slice(0, 145000));
        } else {
          setScreenshotDataUrl(rawUrl.slice(0, 145000));
        }
      };
      img.onerror = () => setScreenshotDataUrl(rawUrl.slice(0, 145000));
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleUpgradeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const c1 = pin1.trim();
    const c2 = pin2.trim();
    if (!/^\d{12}$/.test(c1)) {
      onToast('12-digit security code bilkul 12 numbers (0-9) ka hona chahiye.');
      return;
    }
    if (c1 !== c2) {
      onToast('Dono 12-digit codes match nahi kar rahe.');
      return;
    }
    setBusy(true);
    try {
      const err = await onRequestUpgrade(c1, note.trim());
      if (err) {
        onToast(err);
      } else {
        setPin1('');
        setPin2('');
        setNote('');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubmitBuyerOrder) return;
    if (orderQty < minQty || orderQty > maxQty) {
      onToast(`Quantity ${minQty} se ${maxQty} ke beech honi chahiye.`);
      return;
    }
    if (!screenshotDataUrl && gwOrder?.status !== 'PAID') {
      onToast('Payment screenshot upload karein ya Live Auto-Verify Gateway se pay karein.');
      return;
    }
    if (utrNumber.trim().length < 4) {
      onToast('Valid UTR / Transaction Ref No. daalein.');
      return;
    }
    setOrderBusy(true);
    try {
      const err = await onSubmitBuyerOrder({
        qtyRequested: orderQty,
        utrNumber: utrNumber.trim(),
        screenshotDataUrl,
        gatewayOrderId: gwOrder?.status === 'PAID' ? gwOrder.orderId : undefined,
        gatewayTxId: gwOrder?.status === 'PAID' ? (gwOrder.transactionId || undefined) : undefined,
        gatewayPaid: gwOrder?.status === 'PAID',
        note: orderNote.trim(),
      });
      if (err) {
        onToast(err);
      } else {
        setUtrNumber('');
        setOrderNote('');
        setScreenshotDataUrl('');
      }
    } finally {
      setOrderBusy(false);
    }
  };

  // 1. Not a Buyer yet -> Upgrade to Buyer + Mandatory First-Time 12-Digit Auth Setup
  if (!buyerProfile || buyerProfile.status === 'Rejected' || buyerProfile.status === 'Revoked') {
    return (
      <div className="max-w-xl mx-auto space-y-4">
        <div className="oe-theme-card rounded-2xl border border-emerald-400/35 bg-[#060d1b] p-6 space-y-5 text-white shadow-xl">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
              <ShoppingBag className="w-6 h-6 text-emerald-400" />
            </div>
            <div>
              <h2 className="font-display text-xl font-extrabold">
                Upgrade to Verified Gmail Buyer
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                Gmail Buyer banne ke liye pehle apna <strong>12-Digit Auth Code</strong> set karein. Admin approve karte hi aapko <strong>Official Buyer APK</strong> aur Gmails Buy Portal mil jayega.
              </p>
            </div>
          </div>

          {buyerProfile && (
            <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-400/40 text-xs text-rose-200 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 text-rose-400" />
              <span>
                Previous status: <strong>{buyerProfile.status}</strong>
                {buyerProfile.note ? ` — ${buyerProfile.note}` : ''}
              </span>
            </div>
          )}

          <form onSubmit={handleUpgradeSubmit} className="space-y-4">
            <div className="rounded-xl border border-indigo-400/30 bg-indigo-950/25 p-4 space-y-3">
              <div className="flex items-center gap-2 text-indigo-300 text-xs font-bold">
                <KeyRound className="w-4 h-4" />
                First-Time Mandatory 12-Digit Security Code
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-200">Set 12-Digit Code</span>
                  <input
                    required
                    type="password"
                    inputMode="numeric"
                    maxLength={12}
                    value={pin1}
                    onChange={(e) => setPin1(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    placeholder="12 digits (0-9)"
                    className="w-full h-10 px-3 rounded border border-indigo-400/35 bg-[#030a17] text-sm font-mono tracking-widest text-white"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-200">Confirm 12-Digit Code</span>
                  <input
                    required
                    type="password"
                    inputMode="numeric"
                    maxLength={12}
                    value={pin2}
                    onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    placeholder="Re-enter 12 digits"
                    className="w-full h-10 px-3 rounded border border-indigo-400/35 bg-[#030a17] text-sm font-mono tracking-widest text-white"
                  />
                </label>
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-200">
                Requirement / Note for Admin (Optional)
              </span>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Daily 25 approved Gmails buy karna hai"
                className="w-full h-10 px-3 rounded border border-sky-400/25 bg-[#030a17] text-xs text-white"
              />
            </label>

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 disabled:opacity-50 text-white text-sm font-extrabold cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <ShieldCheck className="w-4 h-4" />
              {busy ? 'Submitting Upgrade Request...' : 'Upgrade to Buyer & Set 12-Digit Auth'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // 2. Pending Admin Approval -> Download link hidden!
  if (buyerProfile.status === 'Pending') {
    return (
      <div className="max-w-lg mx-auto oe-theme-card rounded-xl border border-amber-400/35 bg-[#060d1b] p-6 text-center space-y-4 text-white">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center">
          <Clock className="w-7 h-7 text-amber-400" />
        </div>
        <h2 className="font-display text-xl font-extrabold">
          Buyer Upgrade Request Pending
        </h2>
        <p className="text-xs text-slate-300 leading-relaxed">
          Aapka Buyer request Admin review me hai. Admin approve karte hi yahin par <strong>Buy Approved Gmails</strong> &amp; <strong>Buyer App Download</strong> unlock ho jayega.
        </p>
        <div className="rounded-lg bg-[#030a17] border border-sky-400/20 p-3 text-xs space-y-1 text-left">
          <div>Status: <strong className="text-amber-400">Pending Admin Approval</strong></div>
          <div>12-Digit Auth: <strong className="text-emerald-400">Configured ✅</strong></div>
          <div>Requested At: <span className="font-mono text-slate-300">{buyerProfile.requestedAt}</span></div>
        </div>
      </div>
    );
  }

  // 2B. One-Time Admin Verification Code Gate (Protects Approved Buyer login)
  const needsAdminOtp =
    !buyerProfile.adminOtpVerified &&
    (buyerProfile.adminOtpRequired !== false ||
      Boolean(buyerProfile.adminOtpHash) ||
      Boolean(buyerProfile.adminOtpCode));

  if (needsAdminOtp) {
    return (
      <div className="max-w-md mx-auto oe-theme-card rounded-2xl border-2 border-amber-400/50 bg-[#060d1b] p-6 space-y-4 text-white shadow-2xl">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center">
          <Lock className="w-6 h-6 text-amber-400" />
        </div>
        <div className="text-center space-y-1">
          <h2 className="font-display text-lg font-extrabold">
            One-Time Admin Verification Code Required
          </h2>
          <p className="text-xs text-slate-300 leading-relaxed">
            Aapka Buyer account Admin ne approve kar diya hai. Security ke liye pehli baar unlock karne ke liye Admin se mila <strong>6-Digit One-Time Code</strong> daalein.
          </p>
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!onVerifyAdminOtp) return;
            setOtpBusy(true);
            try {
              const err = await onVerifyAdminOtp(adminOtpInput.trim());
              if (err) onToast(err);
              else setAdminOtpInput('');
            } finally {
              setOtpBusy(false);
            }
          }}
          className="space-y-3"
        >
          <input
            required
            type="text"
            inputMode="numeric"
            maxLength={8}
            value={adminOtpInput}
            onChange={(e) => setAdminOtpInput(e.target.value.replace(/\D/g, '').slice(0, 8))}
            placeholder="Enter 6-Digit Admin Code"
            className="w-full h-11 px-4 rounded-xl border border-amber-400/40 bg-[#030a17] text-center font-mono text-lg tracking-[0.35em] text-white"
          />
          <button
            type="submit"
            disabled={otpBusy || adminOtpInput.trim().length < 4}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-sm font-extrabold cursor-pointer"
          >
            {otpBusy ? 'Verifying Code...' : 'Verify 1-Time Code & Unlock Buyer'}
          </button>
        </form>
        <p className="text-[11px] text-center text-slate-400">
          Ye code sirf 1 baar use hoga. Admin Portal → Buyers me Admin ye code dekh aur regenerate kar sakta hai.
        </p>
      </div>
    );
  }

  // 3. Approved Buyer -> Buying System (Qty + Payment + Screenshot) + Official Buyer APK Download (Vault strictly in APK!)
  const buyerApkUrl = `https://github.com/onlineearningcv/onlineearning/releases/download/latest-buyer-apk/${PORTAL_CONFIG.buyerApkFileName}`;
  const totalPayable = Math.max(0, Math.round(orderQty * unitPrice));
  const upiPayUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(payeeName)}&am=${totalPayable}&cu=INR&tn=${encodeURIComponent(`Buy ${orderQty} Gmails`)}`;

  return (
    <div className="max-w-3xl mx-auto space-y-6 text-white">
      {/* A. Official Buyer APK Download + Vault Lock Status */}
      <div className="oe-theme-card rounded-2xl border border-emerald-400/40 bg-[#060d1b] p-6 space-y-4 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-6 h-6 text-emerald-400" />
          </div>
          <div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold uppercase">
              Buyer Account Approved ✅
            </span>
            <h2 className="font-display text-xl font-extrabold mt-1">
              Download Official Buyer Android App ({PORTAL_CONFIG.buyerApkVersion})
            </h2>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              Neeche se Gmails buy karke payment screenshot upload karein. Admin payment verify karte hi Gmails aapke <strong>Official Buyer APK</strong> vault me assign kar dega (Web par credentials hidden rehte hain).
            </p>
          </div>
        </div>

        {buyerProfile.vaultPaused && (
          <div className="rounded-xl border border-amber-400/45 bg-amber-950/35 p-3.5 text-xs text-amber-200 space-y-1">
            <div className="font-bold text-amber-300">Buyer Vault Temporarily Paused by Admin</div>
            {buyerProfile.adminNote && <div>Notice: {buyerProfile.adminNote}</div>}
          </div>
        )}

        {!buyerProfile.vaultPaused && buyerProfile.adminNote && (
          <div className="rounded-xl border border-sky-400/35 bg-sky-950/30 p-3 text-xs text-sky-200">
            Admin Notice: <strong>{buyerProfile.adminNote}</strong>
          </div>
        )}

        <div className="grid sm:grid-cols-3 gap-2 text-[11px] bg-[#030a17] p-3.5 rounded-xl border border-indigo-400/25">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>1. Buyer APK me Email+Pass login</span>
          </div>
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
            <span>2. 12-Digit Auth {buyerProfile.pinConfigured ? '✅' : '(Set in App)'}</span>
          </div>
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-sky-400 shrink-0" />
            <span>3. 1-Time Live Face Capture</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <a
            href={buyerApkUrl}
            download={PORTAL_CONFIG.buyerApkFileName}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 min-w-[240px] py-3 px-5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-lg"
          >
            <Download className="w-5 h-5" />
            Download Official Buyer APK ({PORTAL_CONFIG.buyerApkVersion})
          </a>
          <div className="text-xs text-slate-300 bg-[#030a17] px-3.5 py-2.5 rounded-xl border border-sky-400/20">
            Vault Gmails Ready: <strong className="text-emerald-300">{buyerProfile.assignedCount ?? 0}</strong>
            {buyerProfile.maxQuota && buyerProfile.maxQuota > 0
              ? ` / Quota ${buyerProfile.maxQuota}`
              : ''}
          </div>
        </div>
      </div>

      {/* B. Buyer Buying System: Choose Qty -> Pay Total Amount -> Upload Screenshot */}
      <div className="oe-theme-card rounded-2xl border border-sky-400/35 bg-[#060d1b] p-6 space-y-5 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/20 pb-3">
          <div>
            <h3 className="text-lg font-extrabold text-white flex items-center gap-2">
              <IndianRupee className="w-5 h-5 text-sky-400" />
              Buy Approved Gmails (Order &amp; Payment Proof)
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Quantity select karein, total ₹ amount pay karein, aur screenshot upload karein. Admin payment verify karne ke baad Gmails assign karega.
            </p>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-xs font-extrabold">
            Rate: ₹{unitPrice} / Gmail
          </div>
        </div>

        <form onSubmit={handleOrderSubmit} className="space-y-4">
          {/* 1. Choose No. of Gmails */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-200 block">
              Step 1: Choose No. of Approved Gmails (Min {minQty} • Max {maxQty})
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {[5, 10, 25, 50, 100, 200]
                .filter((q) => q >= minQty && q <= maxQty)
                .map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setOrderQty(q)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      orderQty === q
                        ? 'bg-sky-600 border-sky-400 text-white'
                        : 'bg-[#030a17] border-sky-400/25 text-slate-200 hover:border-sky-400'
                    }`}
                  >
                    {q} Gmails (₹{q * unitPrice})
                  </button>
                ))}
              <input
                type="number"
                min={minQty}
                max={maxQty}
                value={orderQty}
                onChange={(e) => setOrderQty(Math.max(1, Number(e.target.value) || minQty))}
                className="w-24 px-3 py-1.5 rounded-lg border border-sky-400/35 bg-[#030a17] text-white font-mono text-xs"
              />
            </div>
          </div>

          {/* 2. Razorpay-Style Trusted Checkout Box */}
          <div className="rounded-2xl overflow-hidden border border-slate-300/80 bg-[#f8fafc] text-slate-900 shadow-2xl">
            <div className="bg-gradient-to-r from-[#072654] via-[#0c3572] to-[#12458f] text-white px-4 py-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white text-[#072654] font-black text-sm flex items-center justify-center shadow">
                  OE
                </div>
                <div>
                  <div className="font-extrabold text-sm flex items-center gap-1.5">
                    Online Earning Store
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/25 text-emerald-200 text-[10px] font-bold">
                      Trusted Checkout
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-sky-200">{upiId} • {payeeName}</div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-xl font-black">₹{totalPayable}</div>
                <div className="text-[10.5px] text-sky-200">
                  {orderQty} Approved Gmails × ₹{unitPrice}
                </div>
              </div>
            </div>

            <div className="p-4 space-y-4">
              <div className="grid sm:grid-cols-12 gap-4 items-center bg-white rounded-xl border border-slate-200 p-4">
                <div className="sm:col-span-5 text-center space-y-2">
                  {checkoutQrUrl ? (
                    <img
                      src={checkoutQrUrl}
                      alt="UPI Checkout QR"
                      className="w-40 h-40 mx-auto rounded-xl border border-slate-200 p-1 bg-white"
                    />
                  ) : (
                    <div className="w-40 h-40 mx-auto rounded-xl bg-slate-100 flex items-center justify-center text-xs text-slate-500">
                      Loading QR...
                    </div>
                  )}
                  <div className="flex items-center justify-center flex-wrap gap-1">
                    <span className="px-2 py-0.5 rounded-full bg-[#5f259f]/10 text-[#5f259f] text-[10px] font-extrabold">PhonePe</span>
                    <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-700 text-[10px] font-extrabold">GPay</span>
                    <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 text-[10px] font-extrabold">Paytm</span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 text-[10px] font-extrabold">FamApp</span>
                  </div>
                </div>

                <div className="sm:col-span-7 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2 bg-slate-50 px-3 py-2.5 rounded-lg border border-slate-200">
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-400">Merchant UPI ID ({payeeName})</div>
                      <div className="font-mono font-extrabold text-slate-800">{upiId}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(upiId);
                        onToast(`UPI ID copied: ${upiId}`);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy
                    </button>
                  </div>

                  {buyerStoreConfig?.bankDetails ? (
                    <div className="bg-slate-50 px-3 py-2 rounded-lg border border-slate-200 text-slate-700 whitespace-pre-line">
                      {buyerStoreConfig.bankDetails}
                    </div>
                  ) : (
                    <div className="bg-blue-50 px-3 py-2 rounded-lg border border-blue-200 text-[#072654] font-medium">
                      {buyerStoreConfig?.paymentNote ||
                        'Scan QR or tap Pay Now below, then upload UTR + payment screenshot.'}
                    </div>
                  )}

                  <a
                    href={upiUriLive}
                    className="w-full py-3 rounded-xl bg-[#2b84ea] hover:bg-[#1d6cf5] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-md"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Pay ₹{gwOrder ? gwOrder.amount.toFixed(2) : totalPayable} Now via UPI App
                  </a>
                  {liveGatewayActive && (
                    <div className="space-y-1.5">
                      {gwOrder?.status === 'PAID' ? (
                        <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-3 py-2 text-emerald-800 font-bold text-center">
                          ✅ Payment Auto-Verified ({gwOrder.orderId})! Request Admin ke paas ja chuki hai — Admin verify karke aapko Gmails assign karega.
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={gwBusy}
                          onClick={startLiveGatewayCheckout}
                          className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-55 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          {gwBusy
                            ? 'Starting Gateway Session...'
                            : gwOrder
                            ? `Live Auto-Verify Active (${gwOrder.orderId} • ${gwCountdown})`
                            : `Start Auto-Verify Gateway (₹${totalPayable})`}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="bg-slate-100 border-t border-slate-200 px-4 py-2 flex items-center justify-between text-[10px] text-slate-500 font-semibold">
              <span>🔒 256-bit Encrypted UPI Checkout</span>
              <span className="font-bold text-[#072654]">Instant Admin Verify &amp; Auto-Assign</span>
            </div>
          </div>

          {/* 3. Upload Screenshot & UTR */}
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-200">Step 3: UTR / Transaction Ref No. *</span>
              <input
                required
                type="text"
                value={utrNumber}
                onChange={(e) => setUtrNumber(e.target.value)}
                placeholder="e.g. 612345678901"
                className="w-full h-10 px-3 rounded-lg border border-sky-400/30 bg-[#030a17] text-xs font-mono text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-200">Order Note (Optional)</span>
              <input
                type="text"
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder="e.g. Paid from PhonePe"
                className="w-full h-10 px-3 rounded-lg border border-sky-400/30 bg-[#030a17] text-xs text-white"
              />
            </label>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-200 block">
              Upload Payment Screenshot (Required) *
            </label>
            <label className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 border-dashed border-sky-400/40 bg-[#030a17] hover:border-emerald-400 cursor-pointer">
              <Upload className="w-6 h-6 text-sky-400" />
              <span className="text-xs text-slate-300 font-semibold">
                {screenshotDataUrl
                  ? 'Screenshot Selected ✅ (Click to Change)'
                  : 'Click to Upload Payment Screenshot (JPG / PNG)'}
              </span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleCompressScreenshot(file);
                }}
              />
            </label>
            {screenshotDataUrl && (
              <div className="flex items-center gap-3 p-2.5 rounded-lg bg-[#030a17] border border-emerald-400/35">
                <img
                  src={screenshotDataUrl}
                  alt="Payment Proof Preview"
                  className="w-16 h-16 rounded object-cover border border-slate-700"
                />
                <div className="text-xs text-emerald-300 flex-1">
                  Payment screenshot ready for Admin verification!
                </div>
                <button
                  type="button"
                  onClick={() => setScreenshotDataUrl('')}
                  className="px-2.5 py-1 rounded bg-rose-600/80 text-white text-xs font-bold cursor-pointer"
                >
                  Remove
                </button>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={orderBusy || !screenshotDataUrl}
            className="w-full py-3.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:brightness-110 disabled:opacity-45 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shadow-lg"
          >
            <Receipt className="w-4 h-4" />
            {orderBusy
              ? 'Submitting Order & Screenshot...'
              : `Submit Order (${orderQty} Gmails • ₹${totalPayable}) for Admin Verify`}
          </button>
        </form>
      </div>

      {/* C. Buyer Purchase Orders Status */}
      <div className="oe-theme-card rounded-2xl border border-sky-400/25 bg-[#060d1b] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            <Lock className="w-4 h-4 text-emerald-400" />
            My Gmail Purchase Orders ({buyerOrders.length})
          </h3>
          <span className="text-[11px] text-slate-400">Approved orders appear inside Buyer APK Vault</span>
        </div>

        {buyerOrders.length === 0 ? (
          <div className="p-5 text-center text-xs text-slate-400 bg-[#030a17] rounded-xl border border-slate-800">
            Abhi aapne koi Gmail buy order submit nahi kiya hai.
          </div>
        ) : (
          <div className="space-y-2.5">
            {buyerOrders.map((ord) => (
              <div
                key={ord.id}
                className="p-3 rounded-xl bg-[#030a17] border border-sky-400/20 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-3">
                  {ord.screenshotDataUrl && (
                    <img
                      src={ord.screenshotDataUrl}
                      alt="Order Proof"
                      className="w-12 h-12 rounded object-cover border border-slate-700 shrink-0"
                    />
                  )}
                  <div className="space-y-0.5">
                    <div className="font-bold text-white">
                      {ord.qtyRequested} Gmails • <span className="text-emerald-400">₹{ord.totalPaidInr}</span>
                    </div>
                    <div className="text-[11px] text-sky-300 font-mono">
                      UTR: {ord.utrNumber} • {ord.id}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {ord.createdAt}
                      {ord.adminRemark ? ` • ${ord.adminRemark}` : ''}
                    </div>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
                    ord.status === 'Approved'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                      : ord.status === 'Rejected'
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                  }`}
                >
                  {ord.status === 'Approved'
                    ? `Approved ✅ (${ord.assignedCount ?? ord.qtyRequested} Assigned)`
                    : ord.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
