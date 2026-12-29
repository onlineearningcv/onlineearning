import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  INDIAN_BANKS,
  WITHDRAWAL_AMOUNT_PRESETS,
  calcWithdrawalTaxBreakdown,
  isValidIfscFormat,
  lookupIfscPublic,
  normalizeBankAccountKey,
  type IfscLookupResult,
} from '../data/indianBanks';
import { formatINR } from '../store/portalStore';
import {
  checkAndClaimBankLock,
} from '../services/firestoreSync';
import {
  verifyAndIndexWithdrawalFace,
  type CapturedFaceResult,
} from '../services/userFaceService';
import type {
  AppSettings,
  SavedPaymentDetails,
  UserAccount,
  WithdrawalMethod,
  WithdrawalRecord,
} from '../types';
import { WebFaceCaptureModal } from './WebFaceCaptureModal';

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
  pendingReferralBonus?: number;
  methodAvailability?: MethodAvailability;
  onSavePayment: (details: Partial<SavedPaymentDetails>) => void;
  onRequestWithdrawal: (payload: {
    method: WithdrawalMethod;
    destination: string;
    amount: number;
    bankName?: string;
    bankAccount?: string;
    bankIfsc?: string;
    bankBranch?: string;
    facePreview?: string;
    faceSignature?: number[];
    baselineFacePreview?: string;
    faceSelfMatchPct?: number;
    faceFraudFlag?: string;
    faceMatchedUid?: string;
    faceMatchedPct?: number;
  }) => Promise<string | null> | string | null;
  onToast: (msg: string) => void;
}

const DEFAULT_AVAILABILITY: MethodAvailability = {
  UPI: false,
  Bank: true,
  Voucher: false,
  Recharge: false,
};

export const WalletSection: React.FC<WalletSectionProps> = ({
  user,
  settings,
  withdrawals,
  pendingReferralBonus = 0,
  methodAvailability = DEFAULT_AVAILABILITY,
  onSavePayment,
  onRequestWithdrawal,
  onToast,
}) => {
  const [selectedPreset, setSelectedPreset] = useState<number | 'custom'>(100);
  const [customAmountStr, setCustomAmountStr] = useState<string>('150');

  // Bank-only inputs
  const [bankQuery, setBankQuery] = useState('');
  const [bankName, setBankName] = useState<string>(
    user.savedPayment.bankName || INDIAN_BANKS[0].name
  );
  const [bankHolder, setBankHolder] = useState(user.savedPayment.bankHolder || user.name);
  const [bankAccount, setBankAccount] = useState(user.savedPayment.bankAccount);
  const [bankIfsc, setBankIfsc] = useState(user.savedPayment.bankIfsc);
  const [ifscInfo, setIfscInfo] = useState<IfscLookupResult | null>(null);
  const [ifscChecking, setIfscChecking] = useState(false);

  // Live Face Capture & Submit State
  const [faceModalOpen, setFaceModalOpen] = useState(false);
  const [capturedFace, setCapturedFace] = useState<CapturedFaceResult | null>(null);
  const [faceFlagMessage, setFaceFlagMessage] = useState<string | null>(
    user.faceFraudFlag || null
  );
  const [submitting, setSubmitting] = useState(false);

  const myWithdrawals = useMemo(
    () => withdrawals.filter((w) => w.userId === user.id),
    [withdrawals, user.id]
  );

  const hasPaidWithdrawal = myWithdrawals.some((w) => w.status === 'Paid');

  const filteredBanks = useMemo(() => {
    const q = bankQuery.trim().toLowerCase();
    if (!q) return INDIAN_BANKS;
    return INDIAN_BANKS.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.ifscPrefix.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q)
    );
  }, [bankQuery]);

  const selectedBankMeta = useMemo(
    () => INDIAN_BANKS.find((b) => b.name === bankName) || null,
    [bankName]
  );

  useEffect(() => {
    const clean = bankIfsc.trim().toUpperCase();
    if (!isValidIfscFormat(clean)) {
      setIfscInfo(null);
      return;
    }
    let active = true;
    setIfscChecking(true);
    lookupIfscPublic(clean).then((res) => {
      if (!active) return;
      setIfscChecking(false);
      setIfscInfo(res);
    });
    return () => {
      active = false;
    };
  }, [bankIfsc]);

  const customNumeric = Number(customAmountStr);
  const activeAmount =
    selectedPreset === 'custom'
      ? Number.isFinite(customNumeric)
        ? Math.round(customNumeric * 100) / 100
        : 0
      : selectedPreset;

  const isCustomInvalid =
    selectedPreset === 'custom' && (!Number.isFinite(customNumeric) || customNumeric <= 100);

  const taxInfo = calcWithdrawalTaxBreakdown(isCustomInvalid ? 0 : activeAmount);
  const hasEnoughWithTax =
    taxInfo.totalWalletDebit > 0 && user.balance + 0.001 >= taxInfo.totalWalletDebit;
  const deficit = Math.max(0, Number((taxInfo.totalWalletDebit - user.balance).toFixed(2)));
  const isBankEnabled = methodAvailability.Bank !== false;

  const handleSaveBank = async () => {
    const acctKey = normalizeBankAccountKey(bankAccount);
    if (!bankName.trim()) {
      onToast('Please select your Bank or Payments Bank.');
      return;
    }
    if (!bankHolder.trim() || acctKey.length < 8) {
      onToast('Enter valid Account Holder Name and Account Number (min 8 digits).');
      return;
    }
    const cleanIfsc = bankIfsc.trim().toUpperCase();
    if (!isValidIfscFormat(cleanIfsc)) {
      onToast('IFSC must be 11 characters (e.g. SBIN0001234, AIRP0000001, IPOS0000001).');
      return;
    }
    if (
      selectedBankMeta?.ifscPrefix &&
      !cleanIfsc.startsWith(selectedBankMeta.ifscPrefix)
    ) {
      onToast(
        `${selectedBankMeta.name} IFSC normally starts with "${selectedBankMeta.ifscPrefix}". Please verify IFSC code.`
      );
      return;
    }
    const lock = await checkAndClaimBankLock(user.id, bankName, acctKey, cleanIfsc);
    if (!lock.ok && lock.ownerUid) {
      onToast('Yeh Bank Account pehle hi kisi doosre account par use ho chuka hai!');
      return;
    }
    onSavePayment({
      bankName: bankName.trim(),
      bankHolder: bankHolder.trim(),
      bankAccount: acctKey,
      bankIfsc: cleanIfsc,
    });
    onToast('Bank details verified & saved.');
  };

  const handleOpenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings.withdrawalsEnabled || !isBankEnabled) {
      onToast('Bank withdrawals are currently paused by admin.');
      return;
    }
    if (selectedPreset === 'custom' && (!Number.isFinite(customNumeric) || customNumeric <= 100)) {
      onToast('Enter Amount ₹100 se zyada (minimum ₹101) hona chahiye! ₹25/₹50/₹75/₹100 ke liye preset choose karein.');
      return;
    }
    const acctKey = normalizeBankAccountKey(bankAccount);
    const cleanIfsc = bankIfsc.trim().toUpperCase();
    if (!bankName.trim() || !bankHolder.trim() || acctKey.length < 8) {
      onToast('Complete Bank Name, Account Holder Name & Account Number (min 8 digits).');
      return;
    }
    if (!isValidIfscFormat(cleanIfsc)) {
      onToast('Valid 11-character IFSC Code daalein (e.g. SBIN0001234).');
      return;
    }
    if (!hasEnoughWithTax) {
      onToast(
        `Wallet me ₹${taxInfo.totalWalletDebit.toFixed(2)} hona chahiye (₹${taxInfo.netPayout} + 25% tax ₹${taxInfo.taxAmount.toFixed(2)}).`
      );
      return;
    }
    // Live face capture required on EVERY withdrawal
    setFaceModalOpen(true);
  };

  const handleFaceCapturedAndSubmit = async (capture: CapturedFaceResult) => {
    setFaceModalOpen(false);
    setCapturedFace(capture);
    setSubmitting(true);
    try {
      const acctKey = normalizeBankAccountKey(bankAccount);
      const cleanIfsc = bankIfsc.trim().toUpperCase();
      const lock = await checkAndClaimBankLock(user.id, bankName, acctKey, cleanIfsc);
      if (!lock.ok && lock.ownerUid) {
        onToast(
          'Yeh Bank Account pehle hi kisi doosre user dwara use kiya ja chuka hai! Apna alag bank account dalein.'
        );
        return;
      }

      const faceCheck = await verifyAndIndexWithdrawalFace({
        uid: user.id,
        userName: user.name,
        capture,
        existingBaselineSig: user.withdrawalFaceSig,
        existingBaselinePreview: user.withdrawalFacePreview,
      });

      const combinedFlags: string[] = [];
      if (faceCheck.duplicateFlag) {
        combinedFlags.push(faceCheck.duplicateFlag);
        setFaceFlagMessage(
          `⚠️ ACCOUNT FLAGGED: Aapka face ek aur account (${faceCheck.matchedUserName || faceCheck.matchedUid}) ke saath match hua hai (${faceCheck.matchedPct?.toFixed(1)}%). Admin fraud audit ke liye flag kar diya gaya hai.`
        );
      }
      if (faceCheck.selfMismatch) {
        combinedFlags.push(
          `Self Face Mismatch (${faceCheck.selfMatchPct?.toFixed(1)}% vs first withdrawal face)`
        );
        setFaceFlagMessage(
          `⚠️ Warning: Live face aapke pichhle withdrawal face se sirf ${faceCheck.selfMatchPct?.toFixed(1)}% match hua hai. Admin compare karke verify karega.`
        );
      }

      const branchLabel = ifscInfo?.branch ? ` · ${ifscInfo.branch}` : '';
      const destination = `${bankName} | ${bankHolder.trim()} · A/C ${acctKey} · IFSC ${cleanIfsc}${branchLabel}`;

      await onSavePayment({
        bankName: bankName.trim(),
        bankHolder: bankHolder.trim(),
        bankAccount: acctKey,
        bankIfsc: cleanIfsc,
      });

      const err = await Promise.resolve(
        onRequestWithdrawal({
          method: 'Bank',
          destination,
          amount: taxInfo.netPayout,
          bankName: bankName.trim(),
          bankAccount: acctKey,
          bankIfsc: cleanIfsc,
          bankBranch: ifscInfo?.branch ? `${ifscInfo.branch}, ${ifscInfo.city}` : undefined,
          facePreview: capture.facePreview,
          faceSignature: capture.faceSignature,
          baselineFacePreview: user.withdrawalFacePreview || capture.facePreview,
          faceSelfMatchPct: faceCheck.selfMatchPct,
          faceFraudFlag: combinedFlags.length ? combinedFlags.join(' • ') : undefined,
          faceMatchedUid: faceCheck.matchedUid,
          faceMatchedPct: faceCheck.matchedPct,
        })
      );
      if (err) {
        onToast(err);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <WebFaceCaptureModal
        open={faceModalOpen}
        userName={user.name}
        onClose={() => setFaceModalOpen(false)}
        onCaptured={handleFaceCapturedAndSubmit}
      />

      {/* User Duplicate Face / Security Flag Alert */}
      {(faceFlagMessage || user.faceFraudFlag || user.status === 'pending_review') && (
        <div
          role="alert"
          className="rounded-lg border-2 border-rose-500/70 bg-rose-950/60 p-4 flex items-start gap-3 text-rose-100"
        >
          <ShieldAlert className="w-6 h-6 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs">
            <p className="font-extrabold text-sm text-rose-300">
              Face Fraud / Multi-Account Security Flag
            </p>
            <p>
              {faceFlagMessage ||
                user.faceFraudFlag ||
                user.suspiciousReason ||
                'Your account is currently flagged under Face & Security verification review.'}
            </p>
          </div>
        </div>
      )}

      {/* Top Balance Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="oe-theme-card bg-[#060d1b] border border-sky-400/25 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-400">Available Wallet Balance</p>
          <p className="font-mono-nums text-2xl font-bold text-[#0D9488] dark:text-teal-400 mt-1">
            {formatINR(user.balance)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            {pendingReferralBonus > 0
              ? `+ ${formatINR(pendingReferralBonus)} Referral Verify Pending (Total Showing ${formatINR(user.balance + pendingReferralBonus)})`
              : 'Includes reserve for 25% withdrawal tax'}
          </p>
        </div>
        <div className="oe-theme-card bg-[#060d1b] border border-sky-400/25 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-400">Pending Hold Balance</p>
          <p className="font-mono-nums text-2xl font-bold text-[#D97706] dark:text-amber-400 mt-1">
            {formatINR(user.pendingHold)}
          </p>
        </div>
        <div className="oe-theme-card bg-[#060d1b] border border-sky-400/25 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-400">Locked Bank Account</p>
          <div className="flex items-center gap-1.5 mt-2">
            {hasPaidWithdrawal && <Lock className="w-3.5 h-3.5 text-emerald-400" />}
            <p className="font-mono-nums text-xs font-bold text-white truncate">
              {user.savedPayment.bankAccount
                ? `${user.savedPayment.bankName || 'Bank'} • ****${user.savedPayment.bankAccount.slice(-4)}`
                : 'No bank saved yet'}
            </p>
          </div>
        </div>
      </div>

      {!settings.withdrawalsEnabled && (
        <div className="p-4 rounded-lg bg-amber-950/40 border border-amber-500/40 text-sm text-amber-200">
          <strong>Withdrawals Currently Paused:</strong> Admin has temporarily disabled payout requests. Please check back later.
        </div>
      )}

      {/* Bank-Only Withdrawal Request Form */}
      <form
        onSubmit={handleOpenSubmit}
        className="oe-theme-card bg-[#060d1b] border border-sky-400/25 rounded-lg p-6 space-y-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Building2 className="w-5 h-5 text-emerald-400" />
              Bank Transfer Withdrawal (Only Bank Supported)
            </h2>
            <p className="text-xs text-slate-300 mt-1">
              All Commercial &amp; Payments Banks supported. Live Face Verification + Unique Bank Lock + 25% Extra Wallet Tax apply on every withdrawal.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-[11px] font-bold">
            <ShieldCheck className="w-3.5 h-3.5" /> Bank Only • 25% Tax
          </span>
        </div>

        {/* Searchable Full Indian Banks & Payments Banks Picker */}
        <div className="space-y-3 pt-2 border-t border-sky-400/20">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-200">
                Search Bank / Payments Bank
              </span>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={bankQuery}
                  onChange={(e) => setBankQuery(e.target.value)}
                  placeholder="Type SBI, Airtel, Paytm, IPPB, HDFC, Jio..."
                  className="w-full h-10 pl-9 pr-3 rounded-md bg-[#030a17] border border-sky-400/25 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                />
              </div>
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-200">
                Select Bank ({filteredBanks.length} Banks &amp; Payments Banks)
              </span>
              <select
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="w-full h-10 px-3 rounded-md bg-[#030a17] border border-sky-400/25 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
              >
                {filteredBanks.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name} ({b.category}{b.ifscPrefix ? ` • ${b.ifscPrefix}` : ''})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-200">Account Holder Name</span>
              <input
                type="text"
                value={bankHolder}
                onChange={(e) => setBankHolder(e.target.value)}
                placeholder="Full name on passbook"
                className="w-full h-10 px-3 rounded-md bg-[#030a17] border border-sky-400/25 text-sm text-white"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-200">
                Account Number (1 User Only)
              </span>
              <input
                type="text"
                value={bankAccount}
                onChange={(e) => setBankAccount(e.target.value.replace(/[^A-Za-z0-9]/g, ''))}
                placeholder="9–18 digits"
                className="w-full h-10 px-3 rounded-md bg-[#030a17] border border-sky-400/25 text-sm font-mono-nums text-white"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-200">
                IFSC Code {selectedBankMeta?.ifscPrefix ? `(Starts ${selectedBankMeta.ifscPrefix}0...)` : '(11 chars)'}
              </span>
              <input
                type="text"
                maxLength={11}
                value={bankIfsc}
                onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                placeholder={selectedBankMeta?.ifscPrefix ? `${selectedBankMeta.ifscPrefix}0000123` : 'SBIN0001234'}
                className="w-full h-10 px-3 rounded-md bg-[#030a17] border border-sky-400/25 text-sm font-mono-nums text-white"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleSaveBank}
              className="h-9 px-4 rounded-md border border-sky-400/30 text-xs font-semibold text-white hover:bg-[#092646] cursor-pointer"
            >
              Verify &amp; Save Bank Details
            </button>
            <div className="text-xs">
              {ifscChecking && <span className="text-sky-300">Checking IFSC branch...</span>}
              {!ifscChecking && ifscInfo && (
                <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {ifscInfo.bank} — {ifscInfo.branch}, {ifscInfo.city}
                </span>
              )}
              {!ifscChecking && !ifscInfo && bankIfsc.length === 11 && isValidIfscFormat(bankIfsc) && (
                <span className="text-slate-400">IFSC format valid</span>
              )}
            </div>
          </div>
          <p className="text-[11px] text-amber-300/90">
            Note: Ek baar kisi bank account par withdrawal lagane ke baad wahi bank detail kisi doosre user account par use nahi ho sakti.
          </p>
        </div>

        {/* Amount Presets (25, 50, 75, 100 + Custom >100) */}
        <div className="space-y-3 pt-2 border-t border-sky-400/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-200">
              Select Withdrawal Amount (₹25, ₹50, ₹75, ₹100 or Enter Custom &gt; ₹100)
            </span>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {WITHDRAWAL_AMOUNT_PRESETS.map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setSelectedPreset(amt)}
                className={`h-12 rounded-md border font-mono-nums text-sm font-bold transition-colors cursor-pointer ${
                  selectedPreset === amt
                    ? 'bg-[#0D9488] border-[#0D9488] text-white'
                    : 'bg-[#030a17] border-sky-400/25 text-white hover:border-[#0D9488]'
                }`}
              >
                ₹{amt}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSelectedPreset('custom')}
              className={`h-12 rounded-md border text-xs sm:text-sm font-bold transition-colors cursor-pointer px-2 ${
                selectedPreset === 'custom'
                  ? 'bg-sky-600 border-sky-400 text-white'
                  : 'bg-[#030a17] border-sky-400/25 text-sky-300 hover:border-sky-400'
              }`}
            >
              Enter Amount
            </button>
          </div>

          {selectedPreset === 'custom' && (
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-sky-300">
                Enter Custom Amount (Strictly more than ₹100)
              </label>
              <input
                type="number"
                min={101}
                step="1"
                value={customAmountStr}
                onChange={(e) => setCustomAmountStr(e.target.value)}
                placeholder="e.g. 150, 200, 500..."
                className="w-full sm:max-w-xs h-10 px-3 rounded-md bg-[#030a17] border border-sky-400/35 text-sm font-mono-nums text-white"
              />
              {isCustomInvalid && (
                <p className="text-xs text-rose-400 font-semibold">
                  Enter Amount ₹100 se zyada (minimum ₹101) hona zaroori hai.
                </p>
              )}
            </div>
          )}

          {/* Live 25% Tax & Wallet Deduction Breakdown */}
          <div
            className={`p-4 rounded-lg border text-xs space-y-1.5 ${
              hasEnoughWithTax
                ? 'bg-[#030a17] border-emerald-500/35'
                : 'bg-rose-950/30 border-rose-500/40'
            }`}
          >
            <div className="flex justify-between">
              <span className="text-slate-300">Bank Payout Amount (You Receive):</span>
              <span className="font-mono-nums font-bold text-white">{formatINR(taxInfo.netPayout)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-300">25% Extra Withdrawal Tax:</span>
              <span className="font-mono-nums font-bold text-amber-300">+ {formatINR(taxInfo.taxAmount)}</span>
            </div>
            <div className="flex justify-between pt-1.5 border-t border-slate-800 text-sm">
              <span className="font-bold text-white">Total Wallet Required &amp; Deducted:</span>
              <span className={`font-mono-nums font-extrabold ${hasEnoughWithTax ? 'text-emerald-400' : 'text-rose-400'}`}>
                {formatINR(taxInfo.totalWalletDebit)}
              </span>
            </div>
            {!hasEnoughWithTax && taxInfo.totalWalletDebit > 0 && (
              <p className="text-[11px] text-rose-300 font-semibold pt-1 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                Withdrawal tabhi lagega jab wallet me 25% extra tax ho — ₹{deficit.toFixed(2)} aur chahiye.
              </p>
            )}
          </div>
        </div>

        {/* Last Captured Face Preview (if already scanned in session) */}
        {capturedFace && (
          <div className="flex items-center gap-3 p-3 rounded-lg border border-sky-400/25 bg-[#030a17]">
            <img
              src={capturedFace.facePreview}
              alt="Last captured face"
              className="w-12 h-12 rounded-full object-cover border-2 border-emerald-400"
            />
            <div className="text-xs">
              <p className="font-bold text-emerald-300">Last Live Face Audit Attached</p>
              <p className="text-slate-400">Next submit par phir se fresh live face verify hoga.</p>
            </div>
          </div>
        )}

        <div className="pt-1">
          <button
            type="submit"
            disabled={
              submitting ||
              !settings.withdrawalsEnabled ||
              !isBankEnabled ||
              isCustomInvalid ||
              !hasEnoughWithTax
            }
            className="inline-flex items-center gap-2 px-6 py-3 rounded-md bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            {submitting
              ? 'Verifying Face & Submitting...'
              : `Verify Face & Withdraw ₹${taxInfo.netPayout} (+₹${taxInfo.taxAmount.toFixed(2)} Tax)`}
          </button>
        </div>
      </form>

      {/* Withdrawal History Table */}
      <div className="oe-theme-card bg-[#060d1b] border border-sky-400/25 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-sky-400/20">
          <h3 className="font-display text-sm font-bold text-white">Withdrawal History</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#030a17] text-xs font-semibold text-slate-300 border-b border-sky-400/20">
              <tr>
                <th className="px-4 py-3">ID</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Bank / Destination</th>
                <th className="px-4 py-3 text-right">Payout / Tax</th>
                <th className="px-4 py-3">Face Audit</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Requested</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sky-400/15">
              {myWithdrawals.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-400">
                    No withdrawals requested yet.
                  </td>
                </tr>
              ) : (
                myWithdrawals.map((w) => (
                  <tr key={w.id} className="hover:bg-[#092646]/40">
                    <td className="px-4 py-3 font-mono-nums text-xs text-slate-400 whitespace-nowrap">{w.id}</td>
                    <td className="px-4 py-3 font-semibold text-white whitespace-nowrap">{w.method}</td>
                    <td className="px-4 py-3 font-mono-nums text-xs text-slate-200 max-w-[260px] truncate">
                      <div>{w.destination || '—'}</div>
                      {w.note && <div className="text-[11px] text-amber-300/90 truncate">{w.note}</div>}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-nums font-bold text-white whitespace-nowrap">
                      <div>₹{w.amount.toFixed(2)}</div>
                      {w.taxAmount !== undefined && (
                        <div className="text-[10px] text-amber-300 font-normal">
                          +₹{w.taxAmount.toFixed(2)} tax (₹{(w.totalDeducted ?? w.amount).toFixed(2)})
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {w.faceFraudFlag ? (
                        <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-bold">
                          Flagged
                        </span>
                      ) : w.facePreview ? (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-bold">
                          Verified
                        </span>
                      ) : (
                        <span className="text-slate-500 text-[10px]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold ${
                          w.status === 'Paid'
                            ? 'text-emerald-400'
                            : w.status === 'Rejected'
                            ? 'text-rose-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {w.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono-nums text-slate-400 whitespace-nowrap">{w.requestedAt}</td>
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
