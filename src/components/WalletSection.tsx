import React, { useMemo, useState } from 'react';
import { Lock } from 'lucide-react';
import {
  RECHARGE_CATEGORY_LABELS,
  RECHARGE_PLANS,
  TELECOM_CIRCLES,
  WITHDRAWAL_METHOD_PRESETS,
  detectOperator,
  formatINR,
  type RechargeCategory,
  type TelecomOperator,
} from '../store/portalStore';
import type {
  AppSettings,
  SavedPaymentDetails,
  UserAccount,
  VoucherType,
  WithdrawalMethod,
  WithdrawalRecord,
} from '../types';

export interface MethodAvailability {
  UPI: boolean;
  Bank: boolean;
  Voucher: boolean;
  Recharge: boolean;
}

interface WalletSectionProps {
  user: UserAccount;
  settings: AppSettings;
  withdrawals: WithdrawalRecord[];
  methodAvailability?: MethodAvailability;
  onSavePayment: (details: Partial<SavedPaymentDetails>) => void;
  onRequestWithdrawal: (payload: {
    method: WithdrawalMethod;
    destination: string;
    amount: number;
  }) => string | null;
  onToast: (msg: string) => void;
}

const DEFAULT_AVAILABILITY: MethodAvailability = {
  UPI: true,
  Bank: true,
  Voucher: true,
  Recharge: true,
};

export const WalletSection: React.FC<WalletSectionProps> = ({
  user,
  settings,
  withdrawals,
  methodAvailability = DEFAULT_AVAILABILITY,
  onSavePayment,
  onRequestWithdrawal,
  onToast,
}) => {
  const [method, setMethod] = useState<WithdrawalMethod>('Bank');
  const [selectedAmount, setSelectedAmount] = useState<number>(WITHDRAWAL_METHOD_PRESETS.Bank[0]);

  // Method inputs
  const [upiId, setUpiId] = useState(user.savedPayment.upiId);
  const [bankHolder, setBankHolder] = useState(user.savedPayment.bankHolder);
  const [bankAccount, setBankAccount] = useState(user.savedPayment.bankAccount);
  const [bankIfsc, setBankIfsc] = useState(user.savedPayment.bankIfsc);
  const [voucherType, setVoucherType] = useState<VoucherType>(user.savedPayment.voucherType);
  const [voucherEmail, setVoucherEmail] = useState(user.savedPayment.voucherEmail || user.email);

  // Recharge inputs
  const [rechargeNumber, setRechargeNumber] = useState(user.phone);
  const [circle, setCircle] = useState<string>(TELECOM_CIRCLES[0]);
  const [operator, setOperator] = useState<TelecomOperator>(() => detectOperator(user.phone));
  const [rechargeCategory, setRechargeCategory] = useState<RechargeCategory>('all');
  const [planSearch, setPlanSearch] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState<string>(RECHARGE_PLANS.Jio[0].id);

  const myWithdrawals = useMemo(
    () => withdrawals.filter((w) => w.userId === user.id),
    [withdrawals, user.id]
  );

  // Mirrors production onlineearning.cv paymentMethodLocked behavior after first Paid payout
  const hasPaidWithdrawal = myWithdrawals.some((w) => w.status === 'Paid');

  const filteredPlans = useMemo(() => {
    const all = RECHARGE_PLANS[operator];
    const q = planSearch.trim().toLowerCase();
    return all.filter((p) => {
      if (rechargeCategory !== 'all' && p.category !== rechargeCategory) return false;
      if (!q) return true;
      return (
        String(p.price).includes(q) ||
        p.validity.toLowerCase().includes(q) ||
        p.benefit.toLowerCase().includes(q) ||
        (p.tag ? p.tag.toLowerCase().includes(q) : false)
      );
    });
  }, [operator, rechargeCategory, planSearch]);

  const activePlan =
    RECHARGE_PLANS[operator].find((p) => p.id === selectedPlanId) ||
    filteredPlans[0] ||
    RECHARGE_PLANS[operator][0];

  const methodPresets = WITHDRAWAL_METHOD_PRESETS[method];
  const isMethodEnabled = methodAvailability[method];

  const switchMethod = (next: WithdrawalMethod) => {
    setMethod(next);
    const presets = WITHDRAWAL_METHOD_PRESETS[next];
    if (!presets.includes(selectedAmount as never)) {
      setSelectedAmount(presets[0]);
    }
  };

  const handleNumberChange = (val: string) => {
    const clean = val.replace(/\D/g, '').slice(0, 10);
    setRechargeNumber(clean);
    if (clean.length >= 2) {
      const detected = detectOperator(clean);
      setOperator(detected);
      setSelectedPlanId(RECHARGE_PLANS[detected][0].id);
    }
  };

  const handleSaveUpi = () => {
    if (!upiId.trim().includes('@') && !/^\d{10}$/.test(upiId.trim())) {
      onToast('Enter a valid UPI ID (e.g. name@ybl) or 10-digit number.');
      return;
    }
    onSavePayment({ upiId: upiId.trim() });
    onToast('UPI ID saved for fast withdrawals.');
  };

  const handleSaveBank = () => {
    if (!bankHolder.trim() || bankAccount.trim().length < 8) {
      onToast('Enter valid account holder name and account number.');
      return;
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(bankIfsc.trim())) {
      onToast('IFSC must be 11 characters (e.g. SBIN0001234).');
      return;
    }
    onSavePayment({
      bankHolder: bankHolder.trim(),
      bankAccount: bankAccount.trim(),
      bankIfsc: bankIfsc.trim().toUpperCase(),
    });
    onToast('Bank details saved.');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings.withdrawalsEnabled) {
      onToast('Withdrawals are currently paused by admin.');
      return;
    }
    if (!isMethodEnabled) {
      onToast(`${method} withdrawals are currently turned off by admin.`);
      return;
    }

    let destination = '';
    let amount = selectedAmount;

    if (method === 'UPI') {
      if (!upiId.trim()) return onToast('Please enter and save your UPI ID first.');
      destination = upiId.trim();
    } else if (method === 'Bank') {
      if (!bankAccount.trim() || !bankIfsc.trim()) {
        return onToast('Please enter and save your bank account details.');
      }
      destination = `${bankHolder.trim()} · ${bankAccount.trim()} (${bankIfsc.trim().toUpperCase()})`;
    } else if (method === 'Voucher') {
      destination = `${voucherType}${voucherEmail.trim() ? ` · ${voucherEmail.trim()}` : ''}`;
      onSavePayment({ voucherType, voucherEmail: voucherEmail.trim() });
    } else {
      if (!/^\d{10}$/.test(rechargeNumber)) {
        return onToast('Please enter a valid 10-digit mobile number.');
      }
      amount = activePlan.price;
      destination = `${operator} (${circle}) · ${rechargeNumber} (₹${activePlan.price} · ${activePlan.validity})`;
    }

    const err = onRequestWithdrawal({ method, destination, amount });
    if (err) {
      onToast(err);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Balance Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="oe-theme-card bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-400 dark:text-slate-400">Available to Withdraw</p>
          <p className="font-mono-nums text-2xl font-bold text-[#0D9488] dark:text-teal-400 mt-1">
            {formatINR(user.balance)}
          </p>
        </div>
        <div className="oe-theme-card bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-400 dark:text-slate-400">Pending Hold Balance</p>
          <p className="font-mono-nums text-2xl font-bold text-[#D97706] dark:text-amber-400 mt-1">
            {formatINR(user.pendingHold)}
          </p>
        </div>
        <div className="oe-theme-card bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-400 dark:text-slate-400">Saved Payment Lock</p>
          <div className="flex items-center gap-1.5 mt-2">
            {hasPaidWithdrawal && <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
            <p className="font-mono-nums text-xs font-bold text-white dark:text-white truncate">
              {hasPaidWithdrawal
                ? 'Verified destination active'
                : user.savedPayment.upiId || user.savedPayment.bankAccount || 'Not configured yet'}
            </p>
          </div>
        </div>
      </div>

      {!settings.withdrawalsEnabled && (
        <div className="p-4 rounded-lg bg-amber-950/40 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-600/50 text-sm text-amber-900 dark:text-amber-200">
          <strong>Withdrawals Currently Paused:</strong> Admin has temporarily disabled payout requests. Please check back later.
        </div>
      )}

      {/* Withdrawal Request Form */}
      <form
        onSubmit={handleSubmit}
        className="oe-theme-card bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg p-6 space-y-6"
      >
        <div>
          <h2 className="font-display text-lg font-bold text-white dark:text-white">
            Request Withdrawal (UPI / Bank / Voucher / Recharge)
          </h2>
          <p className="text-xs text-slate-300 dark:text-slate-400 mt-1">
            Payouts are sent within 24–48 hours. Bank preset starts at ₹112; 107 verified 2026 recharge plans loaded.
          </p>
        </div>

        {/* 4 Method Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {(['UPI', 'Bank', 'Voucher', 'Recharge'] as WithdrawalMethod[]).map((m) => {
            const enabled = methodAvailability[m];
            return (
              <button
                key={m}
                type="button"
                onClick={() => switchMethod(m)}
                className={`h-10 rounded-md border text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${
                  method === m
                    ? 'bg-[#0F172A] border-[#0F172A] text-white dark:bg-sky-600 dark:border-sky-500'
                    : 'bg-[#030a17] dark:bg-[#030a17] border-sky-400/25 dark:border-sky-400/25 text-slate-200 dark:text-slate-300 hover:border-[#0D9488]'
                } ${!enabled ? 'opacity-60' : ''}`}
              >
                <span>{m === 'Bank' ? 'Bank Transfer' : m === 'Voucher' ? 'Gift Voucher' : m}</span>
                {!enabled && <span className="text-[10px] uppercase tracking-tight">(Off)</span>}
              </button>
            );
          })}
        </div>

        {!isMethodEnabled && (
          <div className="p-3 rounded-md bg-rose-950/40 dark:bg-rose-950/40 border border-rose-500/40 dark:border-rose-500/30 text-xs text-rose-200 dark:text-rose-200">
            <strong>{method}</strong> withdrawals are currently turned OFF by admin. Please switch to an enabled payout method.
          </div>
        )}

        {/* Method-specific panel */}
        {method === 'UPI' && (
          <div className="space-y-3 pt-2 border-t border-sky-400/20 dark:border-sky-400/20">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
                UPI ID or Phone Number
              </span>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="yourname@ybl"
                  className="flex-1 min-w-[200px] h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm font-mono-nums text-white dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                />
                <button
                  type="button"
                  onClick={handleSaveUpi}
                  className="h-10 px-4 rounded-md border border-sky-400/25 dark:border-sky-400/30 text-xs font-semibold text-white dark:text-white hover:bg-[#030a17] dark:hover:bg-[#092646] cursor-pointer whitespace-nowrap"
                >
                  Save UPI ID
                </button>
              </div>
            </label>
          </div>
        )}

        {method === 'Bank' && (
          <div className="space-y-3 pt-2 border-t border-sky-400/20 dark:border-sky-400/20">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
                  Account Holder Name
                </span>
                <input
                  type="text"
                  value={bankHolder}
                  onChange={(e) => setBankHolder(e.target.value)}
                  placeholder="Full name"
                  className="w-full h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm text-white dark:text-white"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
                  Account Number
                </span>
                <input
                  type="text"
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value.replace(/\D/g, ''))}
                  placeholder="12-16 digits"
                  className="w-full h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm font-mono-nums text-white dark:text-white"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
                  IFSC Code (11 chars)
                </span>
                <input
                  type="text"
                  maxLength={11}
                  value={bankIfsc}
                  onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                  placeholder="SBIN0001234"
                  className="w-full h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm font-mono-nums text-white dark:text-white"
                />
              </label>
            </div>
            <button
              type="button"
              onClick={handleSaveBank}
              className="h-9 px-4 rounded-md border border-sky-400/25 dark:border-sky-400/30 text-xs font-semibold text-white dark:text-white hover:bg-[#030a17] dark:hover:bg-[#092646] cursor-pointer"
            >
              Save Bank Details
            </button>
          </div>
        )}

        {method === 'Voucher' && (
          <div className="space-y-4 pt-2 border-t border-sky-400/20 dark:border-sky-400/20">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  {
                    type: 'Amazon Voucher',
                    desc: 'Amazon Pay Gift Card Voucher code for shopping.',
                  },
                  {
                    type: 'Google Play Redeem Code',
                    desc: 'Official 16-digit Play Store Redeem Code for apps & games.',
                  },
                ] as const
              ).map((v) => (
                <button
                  key={v.type}
                  type="button"
                  onClick={() => setVoucherType(v.type)}
                  className={`p-4 rounded-md border text-left transition-colors cursor-pointer ${
                    voucherType === v.type
                      ? 'border-[#0D9488] bg-teal-950/40/70 dark:bg-teal-900/25'
                      : 'border-sky-400/25 dark:border-sky-400/25 bg-[#030a17] dark:bg-[#030a17]'
                  }`}
                >
                  <p className="font-display text-sm font-bold text-white dark:text-white">
                    {v.type}
                  </p>
                  <p className="text-xs text-slate-300 dark:text-slate-300 mt-1">{v.desc}</p>
                </button>
              ))}
            </div>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
                Email for Voucher Delivery
              </span>
              <input
                type="email"
                value={voucherEmail}
                onChange={(e) => setVoucherEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full max-w-md h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm text-white dark:text-white"
              />
            </label>
          </div>
        )}

        {method === 'Recharge' && (
          <div className="space-y-4 pt-2 border-t border-sky-400/20 dark:border-sky-400/20">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
                  10-Digit Mobile (Auto: {operator})
                </span>
                <input
                  type="tel"
                  maxLength={10}
                  value={rechargeNumber}
                  onChange={(e) => handleNumberChange(e.target.value)}
                  placeholder="9876543210"
                  className="w-full h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm font-mono-nums text-white dark:text-white"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
                  Telecom Circle / Area
                </span>
                <select
                  value={circle}
                  onChange={(e) => setCircle(e.target.value)}
                  className="w-full h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm text-white dark:text-white"
                >
                  {TELECOM_CIRCLES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
                  ISP Operator
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['Jio', 'Airtel', 'Vi', 'BSNL'] as TelecomOperator[]).map((op) => (
                    <button
                      key={op}
                      type="button"
                      onClick={() => {
                        setOperator(op);
                        setSelectedPlanId(RECHARGE_PLANS[op][0].id);
                      }}
                      className={`h-10 rounded-md border text-xs font-semibold cursor-pointer ${
                        operator === op
                          ? 'bg-[#0F172A] text-white border-[#0F172A] dark:bg-sky-600 dark:border-sky-500'
                          : 'bg-[#030a17] dark:bg-[#030a17] border-sky-400/25 dark:border-sky-400/25 text-slate-200 dark:text-slate-300'
                      }`}
                    >
                      {op}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Category filter + search */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {RECHARGE_CATEGORY_LABELS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setRechargeCategory(cat.id)}
                    className={`px-3 py-1.5 rounded-md border text-xs font-semibold cursor-pointer transition-colors ${
                      rechargeCategory === cat.id
                        ? 'bg-[#0D9488] border-[#0D9488] text-white'
                        : 'bg-[#030a17] dark:bg-[#030a17] border-sky-400/25 dark:border-sky-400/25 text-slate-300 dark:text-slate-300'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <input
                type="search"
                value={planSearch}
                onChange={(e) => setPlanSearch(e.target.value)}
                placeholder="Search price or validity..."
                className="h-9 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-xs text-white dark:text-white w-full sm:w-52"
              />
            </div>

            <div className="text-[11px] text-slate-400 dark:text-slate-400">
              Showing {filteredPlans.length} of {RECHARGE_PLANS[operator].length} verified {operator} plans ({circle})
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-80 overflow-y-auto pr-1 oe-scroll">
              {filteredPlans.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPlanId(p.id)}
                  className={`p-3.5 rounded-md border text-left transition-colors cursor-pointer ${
                    activePlan.id === p.id
                      ? 'border-[#0D9488] bg-teal-950/40/70 dark:bg-teal-900/25 ring-1 ring-[#0D9488]'
                      : 'border-sky-400/25 dark:border-sky-400/20 bg-[#030a17] dark:bg-[#030a17]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-mono-nums text-lg font-bold text-white dark:text-white">
                      ₹{p.price}
                    </p>
                    {p.tag && (
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-[#0D9488] dark:text-teal-400">
                        {p.tag}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-semibold text-white dark:text-slate-200 mt-0.5">
                    {p.validity}
                  </p>
                  <p className="text-[11px] text-slate-300 dark:text-slate-400 mt-1 line-clamp-2">
                    {p.benefit}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Fixed amount preset boxes (for non-recharge methods) */}
        {method !== 'Recharge' && (
          <div className="space-y-2.5 pt-2 border-t border-sky-400/20 dark:border-sky-400/20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
                Select Fixed Payout Box ({method})
              </span>
              <span className="text-xs text-slate-400 dark:text-slate-400">
                Manual amount entry disabled
              </span>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {methodPresets.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setSelectedAmount(amt)}
                  className={`h-12 rounded-md border font-mono-nums text-sm font-bold transition-colors cursor-pointer ${
                    selectedAmount === amt
                      ? 'bg-[#0D9488] border-[#0D9488] text-white'
                      : 'bg-[#030a17] dark:bg-[#030a17] border-sky-400/25 dark:border-sky-400/25 text-white dark:text-white hover:border-[#0D9488]'
                  }`}
                >
                  ₹{amt}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="pt-2">
          <button
            type="submit"
            disabled={!settings.withdrawalsEnabled || !isMethodEnabled}
            className="px-6 py-3 rounded-md bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            Submit Withdrawal Request (₹{method === 'Recharge' ? activePlan.price : selectedAmount})
          </button>
        </div>
      </form>

      {/* Withdrawal History Table */}
      <div className="oe-theme-card bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-sky-400/20 dark:border-sky-400/20">
          <h3 className="font-display text-sm font-bold text-white dark:text-white">
            Withdrawal History
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#030a17] dark:bg-[#030a17] text-xs font-semibold text-slate-300 dark:text-slate-400 border-b border-sky-400/20 dark:border-sky-400/20">
              <tr>
                <th className="px-4 py-3">ID</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Destination</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Requested</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-sky-400/15">
              {myWithdrawals.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-400 dark:text-slate-400">
                    No withdrawals requested yet.
                  </td>
                </tr>
              ) : (
                myWithdrawals.map((w) => (
                  <tr key={w.id} className="hover:bg-[#030a17] dark:hover:bg-[#092646]/40">
                    <td className="px-4 py-3 font-mono-nums text-xs text-slate-400 dark:text-slate-400 whitespace-nowrap">{w.id}</td>
                    <td className="px-4 py-3 font-semibold text-white dark:text-white whitespace-nowrap">{w.method}</td>
                    <td className="px-4 py-3 font-mono-nums text-xs text-slate-200 dark:text-slate-300 max-w-[260px] truncate">
                      <div>{w.destination || '—'}</div>
                      {w.note && <div className="text-[11px] text-amber-300/90 truncate">{w.note}</div>}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-nums font-bold text-white dark:text-white">₹{w.amount.toFixed(2)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold ${
                          w.status === 'Paid'
                            ? 'text-[#059669] dark:text-emerald-400'
                            : w.status === 'Rejected'
                            ? 'text-[#DC2626] dark:text-rose-400'
                            : 'text-[#D97706] dark:text-amber-400'
                        }`}
                      >
                        {w.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono-nums text-slate-400 dark:text-slate-400 whitespace-nowrap">{w.requestedAt}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
