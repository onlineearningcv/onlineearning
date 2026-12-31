import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Eye,
  FileText,
  FileWarning,
  HelpCircle,
  IndianRupee,
  LifeBuoy,
  MessageSquareWarning,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { PORTAL_CONFIG } from '../store/portalStore';
import {
  buildLocalPaymentReceipt,
  classifyPaymentStatus,
  getComplaintTimelineStep,
  validatePaymentComplaintDraft,
} from '../utils/paymentHelpers';
import { BuyerRechargeFeedback } from './BuyerRechargeFeedback';
import { PaymentReceivePanel } from './PaymentReceivePanel';
import type {
  BuyerFeedbackEntry,
  BuyerOrderRecord,
  BuyerProfile,
  BuyerStoreConfig,
  ComplaintTicket,
  PaymentTransactionRecord,
  PaymentTxnStatus,
  UserAccount,
} from '../types';

export const PAYMENT_COMPLAINT_REASONS = [
  'Amount Debited from Bank, Payment Failed',
  'Amount Debited, Verification Pending / Stuck',
  'Double Payment Debited (Paid Twice)',
  'Paid Extra / Unique Paise Mismatch',
  'Paid After 2-Min Timer Expired (Late Payment)',
  '₹15 Buyer Upgrade Fee Paid, Upgrade Not Active',
  'Gmail Order Paid, Gmails Not Assigned',
  'Other (Specify Reason Below)',
] as const;

interface PaymentUserPortalProps {
  user: UserAccount;
  buyerProfile?: BuyerProfile | null;
  buyerOrders?: BuyerOrderRecord[];
  buyerStoreConfig?: BuyerStoreConfig;
  buyerFeedbacks?: BuyerFeedbackEntry[];
  paymentTransactions: PaymentTransactionRecord[];
  complaints: ComplaintTicket[];
  onRecordPaymentTxn?: (
    tx: Omit<PaymentTransactionRecord, 'createdAt' | 'updatedAtMs'>
  ) => Promise<void>;
  onSubmitBuyerFeedback?: (payload: { rating: number; tags: string[]; comment: string }) => Promise<string | null>;
  onSubmitPaymentComplaint: (payload: {
    paymentTxnId: string;
    paymentOrderId?: string;
    paymentAmount: number;
    paymentStatus: string;
    paymentReason: string;
    otherReasonText?: string;
    paymentUtr?: string;
    message: string;
    proofImage?: string;
  }) => Promise<void>;
  onToast: (msg: string) => void;
}

export const PaymentUserPortal: React.FC<PaymentUserPortalProps> = ({
  user,
  buyerProfile,
  buyerOrders = [],
  buyerStoreConfig,
  buyerFeedbacks = [],
  paymentTransactions,
  complaints,
  onRecordPaymentTxn,
  onSubmitBuyerFeedback,
  onSubmitPaymentComplaint,
  onToast,
}) => {
  const [filter, setFilter] = useState<'All' | 'Paid' | 'Failed' | 'Pending' | 'Refunded'>('All');
  const [search, setSearch] = useState('');
  const [helpOpen, setHelpOpen] = useState(false);
  const [showUtilities, setShowUtilities] = useState(false);
  const [showReceiveQr, setShowReceiveQr] = useState(false);
  const [activeReceiptTxn, setActiveReceiptTxn] = useState<PaymentTransactionRecord | null>(null);
  const [gatewayVerifyLoading, setGatewayVerifyLoading] = useState(false);
  const [gatewayReceiptData, setGatewayReceiptData] = useState<Record<string, unknown> | null>(null);
  const [gatewayReceiptError, setGatewayReceiptError] = useState<string | null>(null);

  const gatewayBaseUrl = (
    buyerStoreConfig?.gatewayUrl || 'https://onlineearning-portal.onrender.com'
  ).replace(/\/+$/, '');

  // Payment Complaint Form State
  const [selectedTxnKey, setSelectedTxnKey] = useState<string>('UNLISTED');
  const [reason, setReason] = useState<string>(PAYMENT_COMPLAINT_REASONS[0]);
  const [otherReason, setOtherReason] = useState('');
  const [manualAmount, setManualAmount] = useState('15');
  const [manualUtr, setManualUtr] = useState('');
  const [problemDesc, setProblemDesc] = useState('');
  const [proofDataUrl, setProofDataUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  // Merge stored paymentTransactions + fallback entries from buyerOrders / upgrade fee so user sees 100% history
  const combinedTxns = useMemo<PaymentTransactionRecord[]>(() => {
    const map = new Map<string, PaymentTransactionRecord>();
    for (const tx of paymentTransactions) {
      if (tx.userId === user.id) {
        map.set(tx.id, tx);
      }
    }
    for (const ord of buyerOrders) {
      if (ord.buyerUid !== user.id) continue;
      const existsByGateway =
        ord.gatewayOrderId &&
        Array.from(map.values()).some((t) => t.gatewayOrderId === ord.gatewayOrderId);
      if (!existsByGateway && !map.has(ord.id)) {
        const st: PaymentTxnStatus =
          ord.status === 'Approved' ? 'Paid' : ord.status === 'Rejected' ? 'Failed' : ord.gatewayPaid ? 'Paid' : 'Pending';
        map.set(ord.id, {
          id: ord.id,
          userId: ord.buyerUid,
          userName: ord.buyerName,
          userEmail: ord.buyerEmail,
          purpose: 'gmail_order',
          purposeLabel: `Buy ${ord.qtyRequested} Gmails`,
          amount: ord.totalPaidInr,
          status: st,
          method: ord.gatewayPaid ? 'FamApp Gateway' : 'Manual UPI + UTR',
          gatewayOrderId: ord.gatewayOrderId,
          gatewayTxId: ord.gatewayTxId,
          utrNumber: ord.utrNumber,
          screenshotDataUrl: ord.screenshotDataUrl,
          note: ord.note,
          createdAt: ord.createdAt,
          updatedAtMs: ord.updatedAtMs,
        });
      }
    }
    if (buyerProfile && buyerProfile.uid === user.id && (buyerProfile.upgradeUtr || buyerProfile.upgradeGatewayOrderId)) {
      const upgId = buyerProfile.upgradeGatewayOrderId || `UPG-${user.id.slice(0, 8)}`;
      const exists = Array.from(map.values()).some(
        (t) => t.id === upgId || t.gatewayOrderId === buyerProfile.upgradeGatewayOrderId
      );
      if (!exists) {
        map.set(upgId, {
          id: upgId,
          userId: user.id,
          userName: buyerProfile.userName,
          userEmail: buyerProfile.userEmail,
          purpose: 'buyer_upgrade',
          purposeLabel: 'One-Time Buyer Upgrade Fee',
          amount: buyerProfile.upgradeFeeAmount ?? 15,
          status: buyerProfile.status === 'Rejected' ? 'Failed' : buyerProfile.upgradeFeePaid ? 'Paid' : 'Pending',
          method: buyerProfile.upgradeGatewayOrderId ? 'FamApp Gateway' : 'Manual UPI + UTR',
          gatewayOrderId: buyerProfile.upgradeGatewayOrderId,
          utrNumber: buyerProfile.upgradeUtr,
          screenshotDataUrl: buyerProfile.upgradeScreenshotUrl,
          createdAt: buyerProfile.requestedAt,
          updatedAtMs: Date.now() - 1000,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }, [paymentTransactions, buyerOrders, buyerProfile, user.id]);

  useEffect(() => {
    if (selectedTxnKey === 'UNLISTED' && combinedTxns.length > 0) {
      setSelectedTxnKey(combinedTxns[0].id);
    }
  }, [combinedTxns.length]);

  const filteredTxns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return combinedTxns.filter((t) => {
      const bucket = classifyPaymentStatus(t.status);
      if (filter === 'Failed' && bucket !== 'failed') {
        return false;
      } else if (filter === 'Refunded' && bucket !== 'reversed') {
        return false;
      } else if (filter === 'Paid' && bucket !== 'paid') {
        return false;
      } else if (filter === 'Pending' && bucket !== 'pending') {
        return false;
      }
      if (!q) return true;
      return (
        t.id.toLowerCase().includes(q) ||
        t.purposeLabel.toLowerCase().includes(q) ||
        String(t.utrNumber || '').toLowerCase().includes(q) ||
        String(t.gatewayOrderId || '').toLowerCase().includes(q)
      );
    });
  }, [combinedTxns, filter, search]);

  const stats = useMemo(() => {
    const paidSum = combinedTxns
      .filter((t) => classifyPaymentStatus(t.status) === 'paid')
      .reduce((acc, t) => acc + t.amount, 0);
    const failedCount = combinedTxns.filter((t) => classifyPaymentStatus(t.status) === 'failed').length;
    const reversedCount = combinedTxns.filter((t) => classifyPaymentStatus(t.status) === 'reversed').length;
    const pendingCount = combinedTxns.filter((t) => classifyPaymentStatus(t.status) === 'pending').length;
    return { total: combinedTxns.length, paidSum, failedCount, reversedCount, pendingCount };
  }, [combinedTxns]);

  const openReceiptDrawer = (tx: PaymentTransactionRecord) => {
    setActiveReceiptTxn(tx);
    setGatewayReceiptData(null);
    setGatewayReceiptError(null);
  };

  const verifyReceiptOnGateway = async (tx: PaymentTransactionRecord) => {
    const oid = tx.gatewayOrderId || tx.id.replace(/^TXN-|^GW-/, '');
    setGatewayVerifyLoading(true);
    setGatewayReceiptError(null);
    try {
      const qs = new URLSearchParams({
        ...(tx.amount ? { amount: String(tx.amount) } : {}),
        ...(tx.utrNumber ? { utr: tx.utrNumber } : {}),
        ...(tx.gatewayTxId ? { txId: tx.gatewayTxId } : {}),
        ...(tx.paymentSignature ? { sig: tx.paymentSignature } : {}),
        ...(tx.paidAt ? { paidAt: tx.paidAt } : {}),
        purpose: tx.purpose,
        status: tx.status,
      });
      const res = await fetch(`${gatewayBaseUrl}/api/orders/${encodeURIComponent(oid)}/receipt?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok || !json?.ok || !json?.receipt) {
        setGatewayReceiptError(json?.error || `Gateway returned HTTP ${res.status}`);
        return;
      }
      setGatewayReceiptData(json.receipt as Record<string, unknown>);
      onToast(`Live FamPay Receipt verified (${json.receipt.receiptId}) ✅`);
    } catch {
      setGatewayReceiptError('Could not reach live FamPay Gateway right now — showing local verified record.');
    } finally {
      setGatewayVerifyLoading(false);
    }
  };

  const myPaymentComplaints = useMemo(
    () =>
      complaints.filter(
        (c) => c.userId === user.id && (c.complaintKind === 'payment' || c.category === 'Payment Dispute')
      ),
    [complaints, user.id]
  );

  const selectedTxn = useMemo(
    () => combinedTxns.find((t) => t.id === selectedTxnKey) || null,
    [combinedTxns, selectedTxnKey]
  );

  const handleProofUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxDim = 920;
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
          setProofDataUrl(canvas.toDataURL('image/jpeg', 0.65).slice(0, 145000));
        } else {
          setProofDataUrl(rawUrl.slice(0, 145000));
        }
      };
      img.onerror = () => setProofDataUrl(rawUrl.slice(0, 145000));
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    const isOther = reason.startsWith('Other');
    const chosenAmount = selectedTxn ? selectedTxn.amount : Math.max(0, Number(manualAmount) || 0);
    const validationErr = validatePaymentComplaintDraft({
      reason,
      otherReasonText: isOther ? otherReason : undefined,
      message: problemDesc,
      amount: chosenAmount,
    });
    if (validationErr) {
      onToast(validationErr);
      return;
    }
    setBusy(true);
    try {
      await onSubmitPaymentComplaint({
        paymentTxnId: selectedTxn ? selectedTxn.id : `UNLISTED-${Date.now().toString().slice(-6)}`,
        paymentOrderId: selectedTxn?.gatewayOrderId || selectedTxn?.id,
        paymentAmount: chosenAmount,
        paymentStatus: selectedTxn ? selectedTxn.status : 'Failed / Unlisted',
        paymentReason: reason,
        otherReasonText: isOther ? otherReason.trim() : undefined,
        paymentUtr: selectedTxn?.utrNumber || manualUtr.trim() || undefined,
        message: problemDesc.trim(),
        proofImage: proofDataUrl || undefined,
      });
      setProblemDesc('');
      setOtherReason('');
      setManualUtr('');
      setProofDataUrl('');
    } finally {
      setBusy(false);
    }
  };

  const localReceipt = activeReceiptTxn
    ? buildLocalPaymentReceipt(activeReceiptTxn, {
        upiId: buyerStoreConfig?.upiId,
        merchantName: buyerStoreConfig?.payeeName,
      })
    : null;

  return (
    <div className="space-y-6 text-xs text-white">
      {/* Top Help & Support Header Bar near Billing & Payment Area */}
      <div className="oe-theme-card rounded-2xl border border-sky-400/40 bg-gradient-to-r from-[#07152f] via-[#0b1f44] to-[#07152f] p-4 sm:p-5 space-y-3 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-400/40 flex items-center justify-center shrink-0">
              <LifeBuoy className="w-5 h-5 text-sky-300" />
            </div>
            <div>
              <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-sky-300">
                Help &amp; Support · Billing, Receipts &amp; Disputes
              </div>
              <h2 className="font-display text-base font-extrabold text-white mt-0.5">
                Need Help with a FamPay Payment or Receipt?
              </h2>
              <p className="text-[11px] text-slate-300 mt-0.5">
                Inspect official receipts, check Pending / Reversed transactions, or file a verified payment complaint.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setHelpOpen((v) => !v)}
              className="px-3 py-1.5 rounded-lg bg-[#030a17] border border-sky-400/35 hover:border-sky-300 text-sky-200 font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              {helpOpen ? 'Hide Help FAQ' : 'Help & Support Guide'}
            </button>
            <button
              type="button"
              onClick={() => document.getElementById('pay-complain-box')?.scrollIntoView({ behavior: 'smooth' })}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquareWarning className="w-3.5 h-3.5" /> Raise Dispute
            </button>
            <button
              type="button"
              onClick={() => setShowReceiveQr((v) => !v)}
              className="px-3 py-1.5 rounded-lg oe-neon-pill-green text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              {showReceiveQr ? 'Hide Receive QR' : 'Receive Payment (QR)'}
            </button>
            <button
              type="button"
              onClick={() => setShowUtilities((v) => !v)}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer"
            >
              {showUtilities ? 'Hide Recharge & Feedback' : 'Recharge & Feedback'}
            </button>
            <a
              href={PORTAL_CONFIG.tgSupport}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1"
            >
              Telegram Help <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        {helpOpen && (
          <div className="grid sm:grid-cols-3 gap-2.5 pt-2 border-t border-sky-400/20 text-[11px] text-slate-200">
            <div className="p-3 rounded-xl bg-[#030a17] border border-sky-400/20 space-y-1">
              <div className="font-bold text-emerald-300">1. Paid but Pending / Missing Receipt</div>
              <p className="text-slate-300">
                Click <strong>Receipt → Verify on Gateway</strong> on your order below, or select the transaction in the Complaint Desk with your 12-digit UTR.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#030a17] border border-sky-400/20 space-y-1">
              <div className="font-bold text-amber-300">2. Bank Debited After 2-Min Timer</div>
              <p className="text-slate-300">
                Background auto-verify tracks late UPI confirmations. Submit a complaint with UTR if status stayed Expired / Failed.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#030a17] border border-sky-400/20 space-y-1">
              <div className="font-bold text-indigo-300">3. Reversed or Refunded Payments</div>
              <p className="text-slate-300">
                Reversed UPI settlements typically return to source bank in 3–5 business days. Filter by <strong>Reversed / Refunded</strong> below to inspect full audit status.
              </p>
            </div>
          </div>
        )}
      </div>

      {showReceiveQr && (
        <PaymentReceivePanel
          user={user}
          buyerStoreConfig={buyerStoreConfig}
          defaultAmount={25}
          defaultPurpose="other"
          defaultNote="OnlineEarning Payment Receive"
          onRecordPaymentTxn={onRecordPaymentTxn}
          onToast={onToast}
        />
      )}

      {showUtilities && (
        <BuyerRechargeFeedback
          user={user}
          buyerStoreConfig={buyerStoreConfig}
          feedbackEntries={buyerFeedbacks}
          onRecordPaymentTxn={onRecordPaymentTxn}
          onSubmitFeedback={onSubmitBuyerFeedback}
          onToast={onToast}
        />
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="oe-theme-card rounded-xl border border-emerald-400/35 bg-[#060d1b] p-4">
          <div className="text-[11px] text-emerald-300 font-semibold">Total Paid Amount</div>
          <div className="text-2xl font-black mt-1">₹{stats.paidSum}</div>
        </div>
        <div className="oe-theme-card rounded-xl border border-sky-400/35 bg-[#060d1b] p-4">
          <div className="text-[11px] text-sky-300 font-semibold">Pending / Total Recorded</div>
          <div className="text-2xl font-black mt-1">
            {stats.pendingCount} <span className="text-sm font-semibold text-slate-400">/ {stats.total}</span>
          </div>
        </div>
        <div className="oe-theme-card rounded-xl border border-rose-400/35 bg-[#060d1b] p-4">
          <div className="text-[11px] text-rose-300 font-semibold">Failed / Expired · Reversed</div>
          <div className="text-2xl font-black text-rose-300 mt-1">
            {stats.failedCount}{' '}
            <span className="text-sm font-bold text-indigo-300">· {stats.reversedCount} Rev</span>
          </div>
        </div>
        <div className="oe-theme-card rounded-xl border border-amber-400/35 bg-[#060d1b] p-4">
          <div className="text-[11px] text-amber-300 font-semibold">Payment Complaints</div>
          <div className="text-2xl font-black text-amber-300 mt-1">{myPaymentComplaints.length}</div>
        </div>
      </div>

      {/* Section 1: My All Payment Transactions (Including Failed / Expired / Cancelled) */}
      <div className="oe-theme-card rounded-2xl border border-sky-400/35 bg-[#060d1b] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-sky-400" />
              My Payment History (Paid, Pending, Failed &amp; Reversed Records)
            </h2>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Every FamPay/UPI transaction is logged with full receipt verification. View any official receipt or raise a dispute.
            </p>
          </div>
          <div className="relative min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search TXN, UTR, Order..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-sky-400/30 bg-[#030a17] text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(['All', 'Paid', 'Failed', 'Pending', 'Refunded'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                filter === k
                  ? 'bg-sky-600 text-white'
                  : 'bg-[#030a17] border border-slate-700 text-slate-300 hover:border-sky-400'
              }`}
            >
              {k === 'Failed' ? 'Failed / Expired' : k === 'Refunded' ? 'Reversed / Refunded' : k}
            </button>
          ))}
        </div>

        {filteredTxns.length === 0 ? (
          <div className="p-6 text-center text-slate-400 bg-[#030a17] rounded-xl border border-slate-800">
            No matching payment records found.
          </div>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {filteredTxns.map((tx) => {
              const bucket = classifyPaymentStatus(tx.status);
              const isFail = bucket === 'failed';
              const isRev = bucket === 'reversed';
              return (
                <div
                  key={tx.id}
                  className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                    isFail
                      ? 'border-rose-400/35 bg-rose-950/15'
                      : isRev
                      ? 'border-indigo-400/40 bg-indigo-950/20'
                      : bucket === 'paid'
                      ? 'border-emerald-400/30 bg-[#030a17]'
                      : 'border-amber-400/30 bg-[#030a17]'
                  }`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-bold flex flex-wrap items-center gap-2">
                      <span>{tx.purposeLabel}</span>
                      <span className="text-emerald-400 font-black">₹{tx.amount}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                          bucket === 'paid'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : isFail
                            ? 'bg-rose-500/20 text-rose-300'
                            : isRev
                            ? 'bg-indigo-500/20 text-indigo-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {tx.status}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-sky-300 truncate">
                      ID: {tx.id}
                      {tx.gatewayOrderId ? ` • Session: ${tx.gatewayOrderId}` : ''}
                      {tx.utrNumber ? ` • UTR: ${tx.utrNumber}` : ''}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {tx.createdAt} • {tx.method}
                      {tx.note ? ` • ${tx.note}` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openReceiptDrawer(tx)}
                      className="px-2.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" /> Receipt
                    </button>
                    {tx.screenshotDataUrl && (
                      <button
                        type="button"
                        onClick={() => setPreviewImg(tx.screenshotDataUrl || null)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" /> Proof
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTxnKey(tx.id);
                        onToast(`Transaction ${tx.id} selected for Complaint Desk`);
                        document.getElementById('pay-complain-box')?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <MessageSquareWarning className="w-3.5 h-3.5" /> Complain
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Section 2: Payment-Related Complaint Form */}
      <div
        id="pay-complain-box"
        className="oe-theme-card rounded-2xl border border-amber-400/40 bg-[#060d1b] p-5 space-y-4"
      >
        <div>
          <h2 className="text-base font-extrabold flex items-center gap-2">
            <FileWarning className="w-5 h-5 text-amber-400" />
            Raise Payment-Related Complaint (Choose Transaction &amp; Attach Proof)
          </h2>
          <p className="text-[11px] text-slate-300 mt-0.5">
            If funds were debited via UPI/Bank while the order remains Pending or Failed, choose the transaction below, describe the issue, and attach screenshot proof.
          </p>
        </div>

        <form onSubmit={handleSubmitDispute} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-bold text-slate-200">1. Choose Transaction *</span>
              <select
                value={selectedTxnKey}
                onChange={(e) => setSelectedTxnKey(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-sky-400/35 bg-[#030a17] text-white"
              >
                {combinedTxns.map((tx) => (
                  <option key={tx.id} value={tx.id}>
                    [{tx.status}] ₹{tx.amount} — {tx.purposeLabel} ({tx.gatewayOrderId || tx.id})
                  </option>
                ))}
                <option value="UNLISTED">Other / Transaction Not Listed Above</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-bold text-slate-200">2. Select Payment Problem Reason *</span>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-amber-400/35 bg-[#030a17] text-white"
              >
                {PAYMENT_COMPLAINT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {selectedTxn ? (
            <div className="rounded-lg bg-[#030a17] border border-sky-400/25 p-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div>
                Selected: <strong className="text-sky-300">{selectedTxn.id}</strong> • Amount:{' '}
                <strong className="text-emerald-400">₹{selectedTxn.amount}</strong> • Status:{' '}
                <strong className="text-amber-300">{selectedTxn.status}</strong>
                {selectedTxn.utrNumber ? ` • UTR: ${selectedTxn.utrNumber}` : ''}
              </div>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-bold text-slate-200">Paid / Debited Amount (₹) *</span>
                <input
                  type="number"
                  min={1}
                  required
                  value={manualAmount}
                  onChange={(e) => setManualAmount(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-sky-400/30 bg-[#030a17] text-white font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-bold text-slate-200">Bank / UPI UTR Number (Optional)</span>
                <input
                  type="text"
                  value={manualUtr}
                  onChange={(e) => setManualUtr(e.target.value)}
                  placeholder="e.g. 612345678901"
                  className="w-full h-10 px-3 rounded-lg border border-sky-400/30 bg-[#030a17] text-white font-mono"
                />
              </label>
            </div>
          )}

          {reason.startsWith('Other') && (
            <label className="block space-y-1">
              <span className="font-bold text-amber-300">Other Reason Detail (Specify) *</span>
              <input
                type="text"
                required
                value={otherReason}
                onChange={(e) => setOtherReason(e.target.value)}
                placeholder="Briefly describe your payment issue..."
                className="w-full h-10 px-3 rounded-lg border border-amber-400/45 bg-[#030a17] text-white"
              />
            </label>
          )}

          <label className="block space-y-1">
            <span className="font-bold text-slate-200">3. Explain Problem in Detail *</span>
            <textarea
              rows={3}
              required
              value={problemDesc}
              onChange={(e) => setProblemDesc(e.target.value)}
              placeholder="Mention payment time, UPI app used (FamPay/PhonePe/GPay/Paytm), UTR reference, and error shown..."
              className="w-full p-3 rounded-lg border border-sky-400/30 bg-[#030a17] text-white"
            />
          </label>

          <div className="space-y-2">
            <span className="font-bold text-slate-200 block">4. Attach Payment Debit Screenshot (Proof)</span>
            <label className="flex flex-col items-center justify-center gap-1.5 p-4 rounded-xl border-2 border-dashed border-sky-400/40 bg-[#030a17] hover:border-emerald-400 cursor-pointer">
              <Upload className="w-5 h-5 text-sky-400" />
              <span className="text-slate-300 font-semibold">
                {proofDataUrl
                  ? 'Proof Screenshot Attached ✅ (Click to Change)'
                  : 'Click to Upload Debit / Payment Proof Screenshot (JPG / PNG)'}
              </span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleProofUpload(file);
                }}
              />
            </label>
            {proofDataUrl && (
              <div className="flex items-center gap-3 p-2.5 rounded-lg bg-[#030a17] border border-emerald-400/35">
                <img src={proofDataUrl} alt="Complaint Proof" className="w-14 h-14 rounded object-cover" />
                <div className="flex-1 text-emerald-300 font-semibold">Proof screenshot ready to attach!</div>
                <button
                  type="button"
                  onClick={() => setProofDataUrl('')}
                  className="px-2.5 py-1 rounded bg-rose-600 text-white font-bold cursor-pointer"
                >
                  Remove
                </button>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 hover:brightness-110 disabled:opacity-50 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            {busy ? 'Submitting Payment Complaint...' : 'Submit Payment Complaint to Admin'}
          </button>
        </form>
      </div>

      {/* Section 3: My Payment Complaints Status */}
      <div className="oe-theme-card rounded-2xl border border-sky-400/25 bg-[#060d1b] p-5 space-y-3">
        <h3 className="text-sm font-extrabold flex items-center gap-2">
          <Receipt className="w-4 h-4 text-sky-400" />
          My Payment Complaints ({myPaymentComplaints.length})
        </h3>
        {myPaymentComplaints.length === 0 ? (
          <div className="p-5 text-center text-slate-400 bg-[#030a17] rounded-xl border border-slate-800">
            You have no payment complaints yet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {myPaymentComplaints.map((c) => {
              const step = getComplaintTimelineStep(c);
              return (
                <div
                  key={c.id}
                  className="p-3.5 rounded-xl bg-[#030a17] border border-sky-400/20 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 flex-1 min-w-[220px]">
                      <div className="font-bold flex flex-wrap items-center gap-2">
                        <span className="text-amber-300">{c.paymentReason || c.subject}</span>
                        {c.paymentAmount !== undefined && (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono">
                            ₹{c.paymentAmount}
                          </span>
                        )}
                        {c.otherReasonText && (
                          <span className="text-sky-300 text-[11px]">({c.otherReasonText})</span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">
                        Ticket: {c.id} • TXN: {c.paymentTxnId || 'N/A'} • {c.createdAt}
                      </div>
                      <p className="text-slate-200">{c.message}</p>
                      {c.reply && (
                        <div className="p-2.5 rounded-lg bg-emerald-950/35 border border-emerald-400/35 text-emerald-200 text-[11px]">
                          <strong>Admin Response{c.resolutionAction ? ` (${c.resolutionAction})` : ''}:</strong> {c.reply}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10.5px] font-extrabold inline-flex items-center gap-1 ${
                          c.status === 'Resolved'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {c.status === 'Resolved' ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                        {c.status}
                      </span>
                      {c.proofImage && (
                        <button
                          type="button"
                          onClick={() => setPreviewImg(c.proofImage || null)}
                          className="px-2.5 py-1 rounded bg-sky-700 hover:bg-sky-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" /> View Proof
                        </button>
                      )}
                    </div>
                  </div>
                  {/* 3-Step Clear Status Timeline */}
                  <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-sky-400/15 text-[10px]">
                    {[
                      { idx: 1, label: '1. Submitted' },
                      { idx: 2, label: '2. Admin Review' },
                      { idx: 3, label: '3. Resolved' },
                    ].map((st) => (
                      <div
                        key={st.idx}
                        className={`px-2 py-1 rounded text-center font-bold ${
                          step >= st.idx
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                            : 'bg-slate-900 text-slate-500 border border-slate-800'
                        }`}
                      >
                        {st.label}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Official Verified FamPay Receipt Drawer / Modal */}
      {activeReceiptTxn && localReceipt && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActiveReceiptTxn(null)}
        >
          <div
            className="max-w-md w-full bg-[#060d1b] border border-sky-400/45 rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-sky-400/20 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                <div>
                  <div className="font-extrabold text-sm text-white">Official Payment Receipt</div>
                  <div className="text-[10.5px] font-mono text-sky-300">
                    {String(gatewayReceiptData?.receiptId || localReceipt.receiptId)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveReceiptTxn(null)}
                className="p-1.5 rounded bg-slate-800 text-white cursor-pointer"
                aria-label="Close Receipt"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-[#030a17] border border-sky-400/25 p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Status</span>
                <span className="font-extrabold uppercase text-emerald-300">
                  {String(gatewayReceiptData?.status || localReceipt.status)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Payable Amount</span>
                <span className="font-mono font-black text-base text-white">
                  ₹{Number(gatewayReceiptData?.amount ?? localReceipt.amount).toFixed(2)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Purpose</span>
                <span className="font-semibold text-white">{localReceipt.purposeLabel}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Merchant / UPI</span>
                <span className="font-mono text-sky-300">
                  {String(gatewayReceiptData?.merchantName || localReceipt.merchantName)} ({String(gatewayReceiptData?.upiId || localReceipt.upiId)})
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Gateway Order / TXN</span>
                <span className="font-mono text-slate-200">
                  {String(gatewayReceiptData?.orderId || localReceipt.orderId)} / {String(gatewayReceiptData?.transactionId || localReceipt.transactionId)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">UTR / RRN Reference</span>
                <span className="font-mono text-emerald-300">
                  {String(gatewayReceiptData?.utr || localReceipt.utr)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">HMAC Receipt Lock</span>
                <span className="font-mono text-[10.5px] text-emerald-300">
                  {gatewayReceiptData?.signatureVerified || localReceipt.signaturePresent
                    ? 'Verified Signature ✅'
                    : 'Session Logged'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Timestamp</span>
                <span className="font-mono text-slate-300">
                  {String(gatewayReceiptData?.paidAt || localReceipt.paidAt || localReceipt.createdAt)}
                </span>
              </div>
            </div>

            {gatewayReceiptError && (
              <div className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-400/35 text-amber-200 text-[11px]">
                {gatewayReceiptError}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={gatewayVerifyLoading}
                onClick={() => void verifyReceiptOnGateway(activeReceiptTxn)}
                className="flex-1 py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${gatewayVerifyLoading ? 'animate-spin' : ''}`} />
                {gatewayVerifyLoading ? 'Checking Gateway...' : 'Verify Live Receipt'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = activeReceiptTxn.id;
                  setActiveReceiptTxn(null);
                  setSelectedTxnKey(id);
                  document.getElementById('pay-complain-box')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="py-2 px-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <MessageSquareWarning className="w-3.5 h-3.5" /> Dispute
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Proof Modal */}
      {previewImg && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewImg(null)}
        >
          <div
            className="max-w-lg w-full bg-[#060d1b] border border-sky-400/40 rounded-2xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-white flex items-center gap-1.5">
                <IndianRupee className="w-4 h-4 text-emerald-400" /> Payment Proof Screenshot
              </span>
              <button
                type="button"
                onClick={() => setPreviewImg(null)}
                className="p-1.5 rounded bg-slate-800 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img src={previewImg} alt="Proof" className="w-full max-h-[70vh] object-contain rounded-xl bg-black" />
          </div>
        </div>
      )}
    </div>
  );
};

// Keep subtle icons referenced cleanly if needed
void AlertCircle;
void XCircle;
