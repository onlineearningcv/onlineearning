import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  FileWarning,
  IndianRupee,
  MessageSquareWarning,
  Receipt,
  Search,
  Send,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {
  BuyerOrderRecord,
  BuyerProfile,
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
  'Paid After 5-Min Timer Expired (Late Payment)',
  '₹15 Buyer Upgrade Fee Paid, Upgrade Not Active',
  'Gmail Order Paid, Gmails Not Assigned',
  'Other (Specify Reason Below)',
] as const;

interface PaymentUserPortalProps {
  user: UserAccount;
  buyerProfile?: BuyerProfile | null;
  buyerOrders?: BuyerOrderRecord[];
  paymentTransactions: PaymentTransactionRecord[];
  complaints: ComplaintTicket[];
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
  paymentTransactions,
  complaints,
  onSubmitPaymentComplaint,
  onToast,
}) => {
  const [filter, setFilter] = useState<'All' | 'Paid' | 'Failed' | 'Pending' | 'Refunded'>('All');
  const [search, setSearch] = useState('');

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
      if (filter === 'Failed' && !(t.status === 'Failed' || t.status === 'Expired' || t.status === 'Cancelled')) {
        return false;
      } else if (filter !== 'All' && filter !== 'Failed' && t.status !== filter) {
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
      .filter((t) => t.status === 'Paid')
      .reduce((acc, t) => acc + t.amount, 0);
    const failedCount = combinedTxns.filter(
      (t) => t.status === 'Failed' || t.status === 'Expired' || t.status === 'Cancelled'
    ).length;
    const pendingCount = combinedTxns.filter((t) => t.status === 'Pending').length;
    return { total: combinedTxns.length, paidSum, failedCount, pendingCount };
  }, [combinedTxns]);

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
    if (isOther && otherReason.trim().length < 3) {
      onToast('Other Reason box me apni samasya likhein.');
      return;
    }
    if (problemDesc.trim().length < 6) {
      onToast('Problem details kam se kam 6 characters me explain karein.');
      return;
    }
    setBusy(true);
    try {
      await onSubmitPaymentComplaint({
        paymentTxnId: selectedTxn ? selectedTxn.id : `UNLISTED-${Date.now().toString().slice(-6)}`,
        paymentOrderId: selectedTxn?.gatewayOrderId || selectedTxn?.id,
        paymentAmount: selectedTxn ? selectedTxn.amount : Math.max(0, Number(manualAmount) || 0),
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

  return (
    <div className="space-y-6 text-xs text-white">
      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="oe-theme-card rounded-xl border border-emerald-400/35 bg-[#060d1b] p-4">
          <div className="text-[11px] text-emerald-300 font-semibold">Total Paid Amount</div>
          <div className="text-2xl font-black mt-1">₹{stats.paidSum}</div>
        </div>
        <div className="oe-theme-card rounded-xl border border-sky-400/35 bg-[#060d1b] p-4">
          <div className="text-[11px] text-sky-300 font-semibold">All Attempts Recorded</div>
          <div className="text-2xl font-black mt-1">{stats.total}</div>
        </div>
        <div className="oe-theme-card rounded-xl border border-rose-400/35 bg-[#060d1b] p-4">
          <div className="text-[11px] text-rose-300 font-semibold">Failed / Expired Payments</div>
          <div className="text-2xl font-black text-rose-300 mt-1">{stats.failedCount}</div>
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
              My Payment History (Success, Pending &amp; Failed Records)
            </h2>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Har payment attempt (chahe payment na hua ho ya failed/expired hua ho) yahan safe rehta hai. Kisi bhi payment par seedha Complain kar sakte hain.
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
              {k === 'Failed' ? 'Failed / Expired' : k}
            </button>
          ))}
        </div>

        {filteredTxns.length === 0 ? (
          <div className="p-6 text-center text-slate-400 bg-[#030a17] rounded-xl border border-slate-800">
            Koi matching payment record nahi mila.
          </div>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {filteredTxns.map((tx) => {
              const isFail = tx.status === 'Failed' || tx.status === 'Expired' || tx.status === 'Cancelled';
              return (
                <div
                  key={tx.id}
                  className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                    isFail
                      ? 'border-rose-400/35 bg-rose-950/15'
                      : tx.status === 'Paid'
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
                          tx.status === 'Paid'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : isFail
                            ? 'bg-rose-500/20 text-rose-300'
                            : tx.status === 'Refunded'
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
                  <div className="flex items-center gap-2">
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
                        onToast(`Transaction ${tx.id} complaint form me select ho gaya!`);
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
            Agar aapke bank/FamApp se paise debit ho gaye par payment failed/pending dikh raha hai, to transaction chunein, problem likhein aur screenshot attach karein.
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
                placeholder="Apna alag payment issue short me likhein..."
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
              placeholder="Batayein kab payment kiya, kis app (FamPay/PhonePe/GPay/Paytm) se debit hua, aur kya error aaya..."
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
            Abhi aapki koi payment complaint nahi hai.
          </div>
        ) : (
          <div className="space-y-2.5">
            {myPaymentComplaints.map((c) => (
              <div
                key={c.id}
                className="p-3.5 rounded-xl bg-[#030a17] border border-sky-400/20 flex flex-wrap items-start justify-between gap-3"
              >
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
                    <div className="p-2 rounded bg-emerald-950/35 border border-emerald-400/35 text-emerald-200 text-[11px]">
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
            ))}
          </div>
        )}
      </div>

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
