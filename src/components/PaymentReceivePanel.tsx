import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  IndianRupee,
  QrCode,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import QRCode from 'qrcode';
import type { BuyerStoreConfig, PaymentTransactionRecord, PaymentTxnPurpose, UserAccount } from '../types';

interface PaymentReceivePanelProps {
  user: UserAccount;
  buyerStoreConfig?: BuyerStoreConfig;
  defaultAmount?: number;
  defaultPurpose?: PaymentTxnPurpose;
  defaultNote?: string;
  onRecordPaymentTxn?: (
    tx: Omit<PaymentTransactionRecord, 'createdAt' | 'updatedAtMs'>
  ) => Promise<void>;
  onPaymentVerified?: (payload: {
    orderId: string;
    amount: number;
    utr: string;
    transactionId: string;
    paymentSignature?: string;
  }) => Promise<void> | void;
  onToast: (msg: string) => void;
}

interface ActiveReceiveOrder {
  orderId: string;
  amount: number;
  upiLink: string;
  expiresAt: string;
  status: string;
  utr?: string | null;
  transactionId?: string | null;
  paymentSignature?: string | null;
}

export const PaymentReceivePanel: React.FC<PaymentReceivePanelProps> = ({
  user,
  buyerStoreConfig,
  defaultAmount = 25,
  defaultPurpose = 'other',
  defaultNote = 'OnlineEarning Instant UPI Receive',
  onRecordPaymentTxn,
  onPaymentVerified,
  onToast,
}) => {
  const gatewayBase = (buyerStoreConfig?.gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
  const upiId = buyerStoreConfig?.upiId || '8544253547@fam';
  const payeeName = buyerStoreConfig?.payeeName || 'Sunny121521';

  const [amountInput, setAmountInput] = useState(String(defaultAmount));
  const [noteInput, setNoteInput] = useState(defaultNote);
  const [creating, setCreating] = useState(false);
  const [order, setOrder] = useState<ActiveReceiveOrder | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [countdown, setCountdown] = useState('02:00');
  const [utrInput, setUtrInput] = useState('');
  const [claimingUtr, setClaimingUtr] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!order?.upiLink) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(order.upiLink, { width: 240, margin: 2 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [order?.upiLink]);

  useEffect(() => {
    if (!order?.expiresAt || order.status === 'PAID') return;
    const tick = () => {
      const rem = Math.max(0, Math.floor((new Date(order.expiresAt).getTime() - Date.now()) / 1000));
      const mm = String(Math.floor(rem / 60)).padStart(2, '0');
      const ss = String(rem % 60).padStart(2, '0');
      setCountdown(`${mm}:${ss}`);
    };
    tick();
    const iv = window.setInterval(tick, 1000);
    return () => window.clearInterval(iv);
  }, [order?.expiresAt, order?.status]);

  // Background auto-poll FamPay Gateway every 3.5s while PENDING
  useEffect(() => {
    if (!order?.orderId || order.status === 'PAID') return;
    let cancelled = false;
    const iv = window.setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await fetch(`${gatewayBase}/api/orders/${encodeURIComponent(order.orderId)}/status`);
        if (!res.ok) return;
        const json = await res.json();
        if (json?.status && json.status !== order.status) {
          setOrder((prev) =>
            prev
              ? {
                  ...prev,
                  status: json.status,
                  utr: json.utr || prev.utr,
                  transactionId: json.transactionId || prev.transactionId,
                  paymentSignature: json.paymentSignature || prev.paymentSignature,
                }
              : prev
          );
          if (json.status === 'PAID') {
            onToast(`🎉 Payment ₹${order.amount} Received & Auto-Verified!`);
            if (onRecordPaymentTxn) {
              void onRecordPaymentTxn({
                id: `RCV-${order.orderId}`,
                userId: user.id,
                userName: user.name,
                userEmail: user.email,
                purpose: defaultPurpose,
                purposeLabel: noteInput || `UPI Receive ₹${order.amount}`,
                method: 'FamApp Gateway',
                amount: Number(json.amount || order.amount),
                status: 'Paid',
                utrNumber: json.utr || undefined,
                gatewayOrderId: order.orderId,
                gatewayTxId: json.transactionId || undefined,
                paymentSignature: json.paymentSignature || undefined,
                paidAt: new Date().toLocaleString('en-IN'),
              });
            }
            if (onPaymentVerified) {
              void onPaymentVerified({
                orderId: order.orderId,
                amount: Number(json.amount || order.amount),
                utr: String(json.utr || ''),
                transactionId: String(json.transactionId || ''),
                paymentSignature: json.paymentSignature || undefined,
              });
            }
          }
        }
      } catch {
        // ignore transient poll glitch
      }
    }, 3500);
    return () => {
      cancelled = true;
      window.clearInterval(iv);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.orderId, order?.status, gatewayBase]);

  const handleGenerateQr = async () => {
    const amt = Math.round(Number(amountInput || 0) * 100) / 100;
    if (!Number.isFinite(amt) || amt < 1 || amt > 50000) {
      setErrMsg('Valid amount ₹1 se ₹50,000 ke beech daalein.');
      return;
    }
    setCreating(true);
    setErrMsg(null);
    try {
      const res = await fetch(`${gatewayBase}/api/orders/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: amt,
          note: noteInput.trim() || `OE_RCV_${user.appId}`,
          uniquePaise: true,
          metadata: {
            userId: user.id,
            buyerUid: user.id,
            userName: user.name,
            userEmail: user.email,
            purpose: defaultPurpose,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.orderId) {
        setErrMsg(json?.error || 'Could not generate payment QR.');
        return;
      }
      setOrder({
        orderId: json.orderId,
        amount: Number(json.amount || amt),
        upiLink: json.upiLink,
        expiresAt: json.expiresAt,
        status: json.status || 'PENDING',
      });
      if (onRecordPaymentTxn) {
        void onRecordPaymentTxn({
          id: `RCV-${json.orderId}`,
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          purpose: defaultPurpose,
          purposeLabel: noteInput.trim() || `UPI Receive ₹${amt}`,
          method: 'FamApp Gateway',
          amount: Number(json.amount || amt),
          status: 'Pending',
          gatewayOrderId: json.orderId,
        });
      }
      onToast(`Live UPI QR generated for ₹${json.amount || amt}`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Payment gateway unreachable.');
    } finally {
      setCreating(false);
    }
  };

  const handleClaimUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order?.orderId) return;
    const clean = utrInput.trim().toUpperCase().replace(/\s+/g, '');
    if (clean.length < 6) {
      setErrMsg('Valid 12-digit UTR number daalein.');
      return;
    }
    setClaimingUtr(true);
    setErrMsg(null);
    try {
      const res = await fetch(`${gatewayBase}/api/orders/${encodeURIComponent(order.orderId)}/claim-utr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ utr: clean }),
      });
      const json = await res.json();
      if (!res.ok || !json?.paid) {
        setErrMsg(json?.error || 'UTR match abhi nahi mila. 10 second baad dubara Check karein.');
        return;
      }
      setOrder((prev) =>
        prev
          ? {
              ...prev,
              status: 'PAID',
              utr: json.utr || clean,
              transactionId: json.transactionId || prev.transactionId,
              paymentSignature: json.paymentSignature || prev.paymentSignature,
            }
          : prev
      );
      onToast(`✅ Payment Verified via UTR (${clean})!`);
      if (onPaymentVerified) {
        await onPaymentVerified({
          orderId: order.orderId,
          amount: Number(json.amount || order.amount),
          utr: clean,
          transactionId: String(json.transactionId || ''),
          paymentSignature: json.paymentSignature || undefined,
        });
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'UTR verify request failed');
    } finally {
      setClaimingUtr(false);
    }
  };

  return (
    <div className="oe-neon-panel rounded-2xl p-4 sm:p-5 space-y-4 text-xs text-white">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 to-cyan-500 flex items-center justify-center shadow">
            <QrCode className="w-4 h-4 text-white" />
          </span>
          <div>
            <h3 className="font-display text-sm font-extrabold">
              Payment Receive System (Auto-Verify FamPay UPI)
            </h3>
            <p className="text-[11px] text-sky-200/80">
              Merchant: {payeeName} · {upiId}
            </p>
          </div>
        </div>
        <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-bold text-[10.5px] inline-flex items-center gap-1">
          <ShieldCheck className="w-3 h-3" /> Anti-Fraud UTR Lock
        </span>
      </div>

      {!order ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {[15, 25, 50, 100, 250].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setAmountInput(String(amt))}
                className={`px-3 py-1.5 rounded-lg font-extrabold cursor-pointer transition-all ${
                  Number(amountInput) === amt
                    ? 'oe-neon-pill-blue text-white'
                    : 'bg-[#030a17] border border-sky-400/25 text-slate-300 hover:text-white'
                }`}
              >
                ₹{amt}
              </button>
            ))}
          </div>
          <div className="grid sm:grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-slate-300 font-semibold">Amount (₹ INR)</span>
              <div className="relative">
                <IndianRupee className="w-3.5 h-3.5 text-emerald-400 absolute left-3 top-2.5" />
                <input
                  type="number"
                  min={1}
                  max={50000}
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full h-9 pl-8 pr-3 rounded-lg bg-[#030a17] border border-sky-400/30 text-white font-mono font-bold"
                />
              </div>
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300 font-semibold">Purpose / Label</span>
              <input
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#030a17] border border-sky-400/30 text-white"
              />
            </label>
          </div>
          {errMsg && <p className="text-rose-300 font-semibold">{errMsg}</p>}
          <button
            type="button"
            onClick={() => void handleGenerateQr()}
            disabled={creating}
            className="w-full py-2.5 rounded-xl oe-neon-pill oe-neon-pill-green text-white font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <QrCode className="w-4 h-4" />
            {creating ? 'Generating Live QR...' : `Generate Receive UPI QR (₹${amountInput || 0})`}
          </button>
        </div>
      ) : order.status === 'PAID' ? (
        <div className="p-4 rounded-xl bg-emerald-500/15 border border-emerald-400/45 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-emerald-300 font-extrabold text-sm inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-5 h-5" /> ₹{order.amount} Payment Received &amp; Verified!
            </span>
            <button
              type="button"
              onClick={() => {
                setOrder(null);
                setUtrInput('');
              }}
              className="px-3 py-1 rounded-lg bg-[#030a17] border border-emerald-400/40 text-emerald-200 font-bold cursor-pointer"
            >
              New Receive QR
            </button>
          </div>
          <p className="font-mono text-[11px] text-slate-200">
            Order: {order.orderId} · UTR: {order.utr || 'AUTO'} · TXN: {order.transactionId || 'VERIFIED'}
          </p>
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-[#030a17]/90 border border-sky-400/35 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-sky-300">
              Scan &amp; Pay Exact <strong className="text-white text-sm">₹{order.amount}</strong>
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-mono font-bold inline-flex items-center gap-1">
              <Clock className="w-3 h-3" /> {countdown}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-4">
            {qrDataUrl && (
              <div className="p-2 rounded-xl bg-white shrink-0 shadow-md">
                <img src={qrDataUrl} alt="Receive UPI QR" className="w-36 h-36" />
              </div>
            )}
            <div className="flex-1 w-full space-y-2.5">
              <div className="flex items-center gap-2">
                <span className="flex-1 px-2.5 py-1.5 rounded bg-slate-900 border border-sky-400/25 font-mono text-[11px]">
                  {upiId}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(upiId);
                    onToast('UPI ID copied');
                  }}
                  className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer inline-flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" /> Copy
                </button>
              </div>
              <a
                href={order.upiLink}
                className="w-full py-2 rounded-xl oe-neon-pill oe-neon-pill-blue text-white font-bold inline-flex items-center justify-center gap-1.5"
              >
                Pay ₹{order.amount} via UPI App <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <form onSubmit={handleClaimUtr} className="flex gap-1.5">
                <input
                  type="text"
                  value={utrInput}
                  onChange={(e) => setUtrInput(e.target.value)}
                  placeholder="Enter 12-digit UTR if already paid"
                  className="flex-1 h-8 px-2.5 rounded-lg bg-slate-900 border border-sky-400/30 font-mono text-[11px] text-white"
                />
                <button
                  type="submit"
                  disabled={claimingUtr}
                  className="px-3 h-8 rounded-lg oe-neon-pill-green text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {claimingUtr ? '...' : 'Verify UTR'}
                </button>
              </form>
              {errMsg && <p className="text-[11px] text-rose-300">{errMsg}</p>}
            </div>
          </div>

          <div className="flex justify-between items-center pt-1 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <RefreshCw className="w-3 h-3 animate-spin text-emerald-400" /> Auto-checking FamPay email / webhook...
            </span>
            <button
              type="button"
              onClick={() => {
                setOrder(null);
                setErrMsg(null);
              }}
              className="text-rose-300 hover:underline cursor-pointer"
            >
              Cancel / New Amount
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
