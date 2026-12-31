import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  IndianRupee,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Smartphone,
  Star,
} from 'lucide-react';
import {
  RECHARGE_CATEGORY_LABELS,
  TELECOM_CIRCLES,
  VERIFIED_RECHARGE_PLANS,
  type RechargeCategory,
  type RechargePlan,
  type TelecomOperator,
} from '../data/rechargePlans';
import type { BuyerFeedbackEntry, BuyerStoreConfig, PaymentTransactionRecord, UserAccount } from '../types';

interface BuyerRechargeFeedbackProps {
  user: UserAccount;
  buyerStoreConfig?: BuyerStoreConfig;
  feedbackEntries?: BuyerFeedbackEntry[];
  onRecordPaymentTxn?: (
    tx: Omit<PaymentTransactionRecord, 'createdAt' | 'updatedAtMs'>
  ) => Promise<void>;
  onSubmitFeedback?: (payload: { rating: number; tags: string[]; comment: string }) => Promise<string | null>;
  onOpenPaymentsTab?: () => void;
  onToast: (msg: string) => void;
}

const FEEDBACK_TAGS = [
  'Instant UPI Auto-Verify',
  'Clean Payment Receipts',
  'Genuine Gmail Accounts',
  'Fast Help & Support',
  'Smooth Mobile Recharge',
] as const;

export const BuyerRechargeFeedback: React.FC<BuyerRechargeFeedbackProps> = ({
  user,
  buyerStoreConfig,
  feedbackEntries = [],
  onRecordPaymentTxn,
  onSubmitFeedback,
  onOpenPaymentsTab,
  onToast,
}) => {
  const [subMode, setSubMode] = useState<'recharge' | 'feedback'>('recharge');

  // Mobile Recharge state
  const [operator, setOperator] = useState<TelecomOperator>('Jio');
  const [circle, setCircle] = useState<string>(TELECOM_CIRCLES[0]);
  const [category, setCategory] = useState<RechargeCategory>('all');
  const [mobileNo, setMobileNo] = useState(() =>
    user.phone ? user.phone.replace(/\D/g, '').slice(-10) : ''
  );
  const [selectedPlan, setSelectedPlan] = useState<RechargePlan | null>(null);
  const [rechargeBusy, setRechargeBusy] = useState(false);

  // Feedback state
  const [rating, setRating] = useState<number>(5);
  const [selectedTags, setSelectedTags] = useState<string[]>(['Fast Help & Support']);
  const [comment, setComment] = useState('');
  const [fbBusy, setFbBusy] = useState(false);

  const gatewayUrl = (
    buyerStoreConfig?.gatewayUrl || 'https://onlineearning-portal.onrender.com'
  ).replace(/\/+$/, '');

  const visiblePlans = useMemo(() => {
    const list = VERIFIED_RECHARGE_PLANS[operator] || [];
    if (category === 'all') return list.slice(0, 12);
    return list.filter((p) => p.category === category).slice(0, 12);
  }, [operator, category]);

  const handleToggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleStartRechargeCheckout = async () => {
    const cleanPhone = mobileNo.replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      onToast('Please enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (!selectedPlan) {
      onToast('Please select a recharge plan first.');
      return;
    }
    setRechargeBusy(true);
    try {
      const orderRes = await fetch(`${gatewayUrl}/api/checkout/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: selectedPlan.price,
          note: `${operator} ₹${selectedPlan.price} Recharge +91${cleanPhone}`,
          uniquePaise: true,
          metadata: {
            purpose: 'mobile_recharge',
            userId: user.id,
            operator,
            circle,
            mobileNo: cleanPhone,
            planId: selectedPlan.id,
          },
        }),
      });
      const data = await orderRes.json();
      if (!orderRes.ok || !data?.ok || !data?.order?.orderId) {
        onToast(data?.error || 'Could not start recharge payment session.');
        return;
      }

      if (onRecordPaymentTxn) {
        await onRecordPaymentTxn({
          id: `TXN-${data.order.orderId}`,
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          purpose: 'mobile_recharge',
          purposeLabel: `${operator} Recharge ₹${selectedPlan.price} (+91 ${cleanPhone})`,
          amount: Number(data.order.amount || selectedPlan.price),
          status: 'Pending',
          method: 'FamApp Gateway',
          gatewayOrderId: data.order.orderId,
          note: `${circle} • ${selectedPlan.validity} (${selectedPlan.benefit})`,
        });
      }

      onToast(
        `Recharge Checkout Created (${data.order.orderId}) for ₹${data.order.amount}. Track live status & receipt in Payments!`
      );
      if (data.order.upiLink && /Android|iPhone/i.test(navigator.userAgent)) {
        window.location.href = data.order.upiLink;
      }
      onOpenPaymentsTab?.();
    } catch {
      onToast('Could not connect to FamApp Gateway right now. Please retry.');
    } finally {
      setRechargeBusy(false);
    }
  };

  const handleSubmitFb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (comment.trim().length < 5) {
      onToast('Please share brief feedback (minimum 5 characters).');
      return;
    }
    if (!onSubmitFeedback) {
      onToast('Feedback service is initializing.');
      return;
    }
    setFbBusy(true);
    try {
      const err = await onSubmitFeedback({
        rating,
        tags: selectedTags,
        comment: comment.trim(),
      });
      if (err) {
        onToast(err);
      } else {
        setComment('');
        onToast('Thank you! Your buyer feedback has been saved & sent to Admin.');
      }
    } finally {
      setFbBusy(false);
    }
  };

  return (
    <div className="oe-theme-card rounded-2xl border border-indigo-400/35 bg-[#060d1b] p-5 sm:p-6 space-y-5 text-white shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-400/20 pb-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-300">
            Buyer Store Utilities
          </p>
          <h3 className="font-display text-lg font-extrabold flex items-center gap-2 mt-0.5">
            <Smartphone className="w-5 h-5 text-sky-400" />
            Buyer Mobile Recharge &amp; Experience Feedback
          </h3>
          <p className="text-xs text-slate-300 mt-0.5">
            Recharge prepaid numbers via Verified UPI Gateway (wallet payouts remain Bank-only + 25% Tax) or share feedback with Admin.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-xl bg-[#030a17] border border-indigo-400/30 text-xs">
          <button
            type="button"
            onClick={() => setSubMode('recharge')}
            className={`px-3.5 py-1.5 rounded-lg font-bold cursor-pointer inline-flex items-center gap-1.5 ${
              subMode === 'recharge' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" /> Mobile Recharge
          </button>
          <button
            type="button"
            onClick={() => setSubMode('feedback')}
            className={`px-3.5 py-1.5 rounded-lg font-bold cursor-pointer inline-flex items-center gap-1.5 ${
              subMode === 'feedback' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <MessageSquarePlus className="w-3.5 h-3.5" /> Buyer Feedback ({feedbackEntries.length})
          </button>
        </div>
      </div>

      {subMode === 'recharge' ? (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3 text-xs">
            <label className="block space-y-1">
              <span className="font-bold text-slate-200">1. Telecom Operator</span>
              <div className="grid grid-cols-4 gap-1.5">
                {(['Jio', 'Airtel', 'Vi', 'BSNL'] as const).map((op) => (
                  <button
                    key={op}
                    type="button"
                    onClick={() => {
                      setOperator(op);
                      setSelectedPlan(null);
                    }}
                    className={`h-9 rounded-lg font-extrabold border cursor-pointer ${
                      operator === op
                        ? 'bg-sky-600 border-sky-400 text-white'
                        : 'bg-[#030a17] border-slate-700 text-slate-300'
                    }`}
                  >
                    {op}
                  </button>
                ))}
              </div>
            </label>

            <label className="block space-y-1">
              <span className="font-bold text-slate-200">2. Telecom Circle</span>
              <select
                value={circle}
                onChange={(e) => setCircle(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-sky-400/30 bg-[#030a17] text-white"
              >
                {TELECOM_CIRCLES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-bold text-slate-200">3. 10-Digit Mobile Number</span>
              <input
                type="tel"
                maxLength={10}
                value={mobileNo}
                onChange={(e) => setMobileNo(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="9876543210"
                className="w-full h-9 px-3 rounded-lg border border-sky-400/30 bg-[#030a17] text-white font-mono"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5 text-xs">
            {RECHARGE_CATEGORY_LABELS.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`px-3 py-1 rounded-full font-bold cursor-pointer border ${
                  category === cat.id
                    ? 'bg-emerald-600 border-emerald-400 text-white'
                    : 'bg-[#030a17] border-slate-700 text-slate-300'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-64 overflow-y-auto pr-1">
            {visiblePlans.map((plan) => {
              const chosen = selectedPlan?.id === plan.id;
              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => setSelectedPlan(plan)}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    chosen
                      ? 'bg-sky-950/70 border-sky-400 shadow-md'
                      : 'bg-[#030a17] border-slate-800 hover:border-sky-400/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-nums text-base font-black text-emerald-400 flex items-center">
                      <IndianRupee className="w-3.5 h-3.5" />
                      {plan.price}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-bold">
                      {plan.validity}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-200 mt-1 line-clamp-2">{plan.benefit}</p>
                  {plan.tag && (
                    <span className="inline-block mt-1.5 text-[10px] font-bold text-amber-300">
                      {plan.tag}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="rounded-xl bg-[#030a17] border border-sky-400/25 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              {selectedPlan ? (
                <>
                  Selected: <strong className="text-white">{operator} ₹{selectedPlan.price}</strong> ({selectedPlan.validity}) for{' '}
                  <strong className="font-mono text-sky-300">+91 {mobileNo || '__________'}</strong>
                </>
              ) : (
                <span className="text-slate-400">Select any verified plan above to initiate FamApp UPI recharge checkout.</span>
              )}
            </div>
            <button
              type="button"
              disabled={rechargeBusy || !selectedPlan}
              onClick={() => void handleStartRechargeCheckout()}
              className="px-4 py-2 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 disabled:opacity-50 text-white font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              {rechargeBusy
                ? 'Creating Checkout...'
                : selectedPlan
                ? `Pay ₹${selectedPlan.price} via FamApp UPI`
                : 'Choose a Plan'}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <form onSubmit={handleSubmitFb} className="space-y-3.5 text-xs">
            <div className="space-y-1.5">
              <span className="font-bold text-slate-200 block">1. Overall Experience Rating</span>
              <div className="flex items-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    className={`p-2 rounded-lg border cursor-pointer transition-colors ${
                      rating >= star
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                        : 'bg-[#030a17] border-slate-700 text-slate-500'
                    }`}
                    aria-label={`Rate ${star} stars`}
                  >
                    <Star className="w-4 h-4 fill-current" />
                  </button>
                ))}
                <span className="font-bold text-amber-300 ml-1">{rating} / 5 Stars</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="font-bold text-slate-200 block">2. Highlights (Optional)</span>
              <div className="flex flex-wrap gap-1.5">
                {FEEDBACK_TAGS.map((tag) => {
                  const active = selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleToggleTag(tag)}
                      className={`px-3 py-1 rounded-full font-semibold border cursor-pointer ${
                        active
                          ? 'bg-indigo-600 border-indigo-400 text-white'
                          : 'bg-[#030a17] border-slate-700 text-slate-300'
                      }`}
                    >
                      {active ? '✓ ' : ''}
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block space-y-1">
              <span className="font-bold text-slate-200">3. Feedback / Suggestions *</span>
              <textarea
                rows={3}
                required
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Share your feedback on Gmail delivery, FamPay receipts, recharge speed, or support..."
                className="w-full p-3 rounded-lg border border-indigo-400/30 bg-[#030a17] text-white"
              />
            </label>

            <button
              type="submit"
              disabled={fbBusy}
              className="px-5 py-2.5 rounded-lg bg-gradient-to-r from-indigo-600 to-sky-600 hover:brightness-110 disabled:opacity-50 text-white font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {fbBusy ? 'Submitting Feedback...' : 'Submit Buyer Feedback'}
            </button>
          </form>

          {feedbackEntries.length > 0 && (
            <div className="space-y-2 pt-3 border-t border-indigo-400/20">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Your Recent Feedback ({feedbackEntries.length})
              </div>
              {feedbackEntries.slice(0, 5).map((fb) => (
                <div
                  key={fb.id}
                  className="p-3 rounded-xl bg-[#030a17] border border-indigo-400/25 flex flex-wrap items-start justify-between gap-2 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 font-bold text-amber-300">
                      <span>{'★'.repeat(fb.rating)}</span>
                      <span className="text-slate-400 font-mono text-[10px]">{fb.createdAt}</span>
                    </div>
                    <p className="text-slate-200">{fb.comment}</p>
                    {fb.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {fb.tags.map((t) => (
                          <span
                            key={t}
                            className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 text-[10px] font-semibold"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-300">
                    <CheckCircle2 className="w-3 h-3" /> Recorded
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
