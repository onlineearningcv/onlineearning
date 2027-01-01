import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Landmark,
  RefreshCw,
  Send,
  Wallet,
} from 'lucide-react';
import { INDIAN_BANKS } from '../data/indianBanks';
import { formatINR } from '../store/portalStore';
import type {
  BuyerProfile,
  BuyerStoreConfig,
  PaymentTransactionRecord,
  ReferralEntry,
  SavedPaymentDetails,
  TaskSubmission,
  UserAccount,
  WithdrawalMethod,
  WithdrawalRecord,
} from '../types';
import type { StreakState } from '../utils/spinAndStreak';
import type { BotEmailSubmissionDto, TelegramBindingInfo } from './TelegramBindCard';

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData?: string;
        initDataUnsafe?: { user?: { id?: number; username?: string; first_name?: string } };
        ready?: () => void;
        expand?: () => void;
        setHeaderColor?: (color: string) => void;
        setBackgroundColor?: (color: string) => void;
        openTelegramLink?: (url: string) => void;
        close?: () => void;
      };
    };
  }
}

interface TgBotWalletDto {
  addedBalance: number;
  approvedTaskAmt: number;
  bindBonusAmt?: number;
  withdrawnTotal?: number;
  pendingWdHold?: number;
  availableBalance: number;
  pendingAmt: number;
}

interface TgMiniAppBankDto {
  telegramUserId?: string;
  bankName: string;
  bankHolder: string;
  bankAccount: string;
  bankIfsc: string;
}

interface TgWithdrawalDto {
  id: string;
  method: string;
  destination: string;
  amount: number;
  taxAmount?: number;
  totalDeducted?: number;
  status: 'Pending' | 'Paid' | 'Rejected';
  requestedAt: string;
}

interface TelegramMiniAppProps {
  user: UserAccount | null;
  authReady: boolean;
  submissions?: TaskSubmission[];
  withdrawals: WithdrawalRecord[];
  referrals?: ReferralEntry[];
  buyerProfile?: BuyerProfile | null;
  buyerStoreConfig: BuyerStoreConfig;
  streakState?: StreakState;
  onCheckInStreakToday?: () => Promise<void>;
  onSavePayment: (details: Partial<SavedPaymentDetails>) => void;
  onRequestWithdrawal: (payload: {
    method: WithdrawalMethod;
    destination: string;
    amount: number;
    bankName?: string;
    bankAccount?: string;
    bankIfsc?: string;
  }) => Promise<string | null> | string | null;
  onRequestBuyerUpgrade?: (
    pin12: string,
    note: string,
    feePayment?: {
      feeAmount: number;
      utrNumber: string;
      gatewayOrderId?: string;
      gatewayTxId?: string;
      gatewayPaid?: boolean;
    }
  ) => Promise<string | null>;
  onRecordPaymentTxn?: (
    tx: Omit<PaymentTransactionRecord, 'createdAt' | 'updatedAtMs'>
  ) => Promise<void>;
  onBotDataSynced?: (payload: {
    binding?: TelegramBindingInfo | null;
    streak?: StreakState | null;
    botSubmissions?: BotEmailSubmissionDto[];
  }) => Promise<void> | void;
  onGoWebDashboard: () => void;
  onToast: (msg: string) => void;
}

function readSignedUrlToken(): {
  tgUid: string;
  tgTs: string;
  tgSig: string;
  tgName: string;
  tgUsername: string;
} | null {
  try {
    const qs = new URLSearchParams(window.location.search);
    const tgUid = qs.get('tg_uid') || '';
    const tgTs = qs.get('tg_ts') || '';
    const tgSig = qs.get('tg_sig') || '';
    if (!tgUid || !tgTs || !tgSig) return null;
    return {
      tgUid,
      tgTs,
      tgSig,
      tgName: qs.get('tg_name') || '',
      tgUsername: qs.get('tg_user') || '',
    };
  } catch {
    return null;
  }
}

/**
 * Dedicated Standalone Withdraw-Only Telegram Mini App (`/tg-app`).
 * Syncs strictly by Telegram User ID (`Telegram.WebApp.initData` / signed bot session),
 * completely separate from Website Login, Website Chrome, and Website Verifications.
 */
export const TelegramMiniApp: React.FC<TelegramMiniAppProps> = ({
  buyerStoreConfig,
  onToast,
}) => {
  const gatewayUrl = (
    buyerStoreConfig.gatewayUrl || 'https://onlineearning-portal.onrender.com'
  ).replace(/\/+$/, '');

  const [bootLoading, setBootLoading] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [tgUser, setTgUser] = useState<{
    id?: number | string;
    username?: string;
    first_name?: string;
  } | null>(() => {
    const unsafeUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
    if (unsafeUser?.id) return unsafeUser;
    const urlTok = readSignedUrlToken();
    return urlTok ? { id: urlTok.tgUid, username: urlTok.tgUsername, first_name: urlTok.tgName } : null;
  });
  const [botUsername, setBotUsername] = useState('onlineearning_cv_bot');
  const [bootBinding, setBootBinding] = useState<TelegramBindingInfo | null>(null);
  const [botWallet, setBotWallet] = useState<TgBotWalletDto>({
    addedBalance: 0,
    approvedTaskAmt: 0,
    bindBonusAmt: 0,
    availableBalance: 0,
    pendingAmt: 0,
  });
  const [tgWithdrawals, setTgWithdrawals] = useState<TgWithdrawalDto[]>([]);

  // Bank Withdraw states (pure Telegram-ID sync — zero website verification required)
  const [wdAmount, setWdAmount] = useState<number>(25);
  const [customWdStr, setCustomWdStr] = useState('');
  const [wdPrivacyOk, setWdPrivacyOk] = useState(true);
  const [wdBusy, setWdBusy] = useState(false);
  const [bankSaveBusy, setBankSaveBusy] = useState(false);
  const [wdSuccessAmt, setWdSuccessAmt] = useState<number | null>(null);
  const [editingBank, setEditingBank] = useState(false);

  const [bankName, setBankName] = useState<string>(
    INDIAN_BANKS[0]?.name || 'State Bank of India'
  );
  const [bankHolder, setBankHolder] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');

  const buildAuthPayload = () => {
    const initData = window.Telegram?.WebApp?.initData || '';
    const tgToken = readSignedUrlToken();
    return { initData, ...(tgToken ? { tgToken } : {}) };
  };

  const applyServerBank = (bank?: TgMiniAppBankDto | null) => {
    if (!bank) return;
    if (bank.bankName) setBankName(bank.bankName);
    if (bank.bankHolder) setBankHolder(bank.bankHolder);
    if (bank.bankAccount) setBankAccount(bank.bankAccount);
    if (bank.bankIfsc) setBankIfsc(bank.bankIfsc);
  };

  const syncTelegramWallet = useCallback(async () => {
    const authPayload = buildAuthPayload();
    if (!authPayload.initData && !authPayload.tgToken) {
      setBootLoading(false);
      setSyncError('Open directly from Telegram Bot → Balance → Withdraw to auto-sync your Telegram ID.');
      return;
    }

    setBootLoading(true);
    setSyncError(null);
    try {
      const res = await fetch(`${gatewayUrl}/api/tg-app/bootstrap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(authPayload),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setSyncError(json?.error || 'Could not sync Telegram Wallet.');
        return;
      }
      if (json.tgUser) setTgUser(json.tgUser);
      if (json.botUsername) setBotUsername(json.botUsername);
      setBootBinding(json.binding || null);
      if (json.botWallet) setBotWallet(json.botWallet);
      if (Array.isArray(json.withdrawals)) setTgWithdrawals(json.withdrawals);
      if (json.bankAccount) applyServerBank(json.bankAccount);
    } catch {
      setSyncError('Network error while syncing Telegram wallet.');
    } finally {
      setBootLoading(false);
    }
  }, [gatewayUrl]);

  useEffect(() => {
    const configureWebApp = () => {
      const wa = window.Telegram?.WebApp;
      if (wa) {
        wa.ready?.();
        wa.expand?.();
        wa.setHeaderColor?.('#040b1d');
        wa.setBackgroundColor?.('#040b1d');
        if (wa.initDataUnsafe?.user?.id) {
          setTgUser(wa.initDataUnsafe.user);
        }
      }
    };

    configureWebApp();
    void syncTelegramWallet();

    // If Telegram Desktop injects initData asynchronously milliseconds after mount, retry briefly
    let attempts = 0;
    const iv = window.setInterval(() => {
      attempts += 1;
      configureWebApp();
      const hasInit = Boolean(window.Telegram?.WebApp?.initData);
      if (hasInit) {
        window.clearInterval(iv);
        void syncTelegramWallet();
      } else if (attempts >= 12) {
        window.clearInterval(iv);
      }
    }, 200);

    return () => window.clearInterval(iv);
  }, [syncTelegramWallet]);

  const effectiveAvail = Number(botWallet.availableBalance ?? 0);
  const effectiveHold = Number(botWallet.pendingAmt ?? 0);
  const chosenAmt = customWdStr ? Number(customWdStr || 0) : wdAmount;
  const taxReserve = Math.round(chosenAmt * 25) / 100;
  const totalRequired = Math.round((chosenAmt + taxReserve) * 100) / 100;
  const hasSufficientBalance = effectiveAvail + 0.001 >= totalRequired && chosenAmt >= 25;

  const handleSaveBank = async () => {
    if (!bankHolder.trim() || bankAccount.trim().length < 6 || bankIfsc.trim().length !== 11) {
      onToast('Valid Bank Holder, Account No aur 11-char IFSC daalein.');
      return;
    }
    const authPayload = buildAuthPayload();
    if (!authPayload.initData && !authPayload.tgToken) {
      onToast('Open from Telegram Bot to save Bank account.');
      return;
    }
    setBankSaveBusy(true);
    try {
      const res = await fetch(`${gatewayUrl}/api/tg-app/bank`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...authPayload,
          bankName,
          bankHolder: bankHolder.trim(),
          bankAccount: bankAccount.trim(),
          bankIfsc: bankIfsc.trim().toUpperCase(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        onToast(json?.error || 'Could not save Bank account.');
        return;
      }
      applyServerBank(json.bankAccount);
      setEditingBank(false);
      onToast('Bank account saved for Telegram Wallet!');
    } catch {
      onToast('Network error saving Bank details.');
    } finally {
      setBankSaveBusy(false);
    }
  };

  const handleWithdrawSubmit = async () => {
    const authPayload = buildAuthPayload();
    if (!authPayload.initData && !authPayload.tgToken) {
      onToast('Open from Telegram Bot → Balance → Withdraw.');
      return;
    }
    if (!wdPrivacyOk) {
      onToast('Confirmation checkbox tick karein.');
      return;
    }
    if (!bankAccount.trim() || bankIfsc.trim().length !== 11 || !bankHolder.trim()) {
      setEditingBank(true);
      onToast('Pehle apna Bank Holder, Account No aur 11-char IFSC save karein.');
      return;
    }
    if (!Number.isFinite(chosenAmt) || chosenAmt < 25) {
      onToast('Minimum ₹25 bank withdrawal chunein.');
      return;
    }
    if (![25, 50, 75, 100].includes(chosenAmt) && chosenAmt <= 100) {
      onToast('Custom amount ₹100 se zyada hona chahiye (ya ₹25 / ₹50 / ₹75 / ₹100 select karein).');
      return;
    }
    setWdBusy(true);
    try {
      const res = await fetch(`${gatewayUrl}/api/tg-app/withdraw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...authPayload,
          bankName,
          bankHolder: bankHolder.trim(),
          bankAccount: bankAccount.trim(),
          bankIfsc: bankIfsc.trim().toUpperCase(),
          amount: chosenAmt,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        onToast(json?.error || 'Withdrawal failed.');
        return;
      }
      if (json.botWallet) setBotWallet(json.botWallet);
      if (Array.isArray(json.withdrawals)) setTgWithdrawals(json.withdrawals);
      if (json.bankAccount) applyServerBank(json.bankAccount);
      setWdSuccessAmt(chosenAmt);
      onToast(`✅ ₹${chosenAmt} Bank Withdrawal Submitted!`);
    } catch {
      onToast('Network error submitting withdrawal.');
    } finally {
      setWdBusy(false);
    }
  };

  const displayTgHandle =
    tgUser?.username
      ? `@${tgUser.username}`
      : bootBinding?.telegramUsername
        ? `@${bootBinding.telegramUsername}`
        : tgUser?.first_name || 'Telegram Wallet';
  const displayTgId = tgUser?.id || bootBinding?.telegramUserId || '';

  return (
    <div className="oe-neon-shell min-h-screen text-slate-100 pb-6">
      <div className="max-w-md mx-auto px-3.5 pt-3 space-y-3.5">
        {/* Clean Standalone Withdraw Mini App Header (No extra X button or website nav) */}
        <header className="oe-neon-panel rounded-2xl px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#229ED9] via-indigo-500 to-emerald-500 flex items-center justify-center shadow-lg shrink-0">
              <Wallet className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-display font-extrabold text-sm text-white truncate">
                  OnlineEarning
                </span>
                <span className="px-1.5 py-0.5 rounded bg-sky-500/25 border border-sky-400/45 text-[9.5px] font-extrabold text-sky-200">
                  TG WALLET
                </span>
              </div>
              <p className="text-[11px] text-sky-200 font-semibold truncate">
                {displayTgHandle}
                {displayTgId ? ` · ID ${displayTgId}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void syncTelegramWallet()}
            disabled={bootLoading}
            aria-label="Sync Telegram wallet"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#030a17] border border-sky-400/30 text-xs font-bold text-sky-200 hover:text-white cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${bootLoading ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>
        </header>

        {syncError && (
          <div className="oe-neon-panel rounded-2xl p-4 text-xs border-amber-400/45 bg-amber-950/25 space-y-2 text-center">
            <p className="font-bold text-amber-200">{syncError}</p>
            <a
              href={`https://t.me/${botUsername}?start=withdraw`}
              className="inline-flex items-center justify-center px-4 py-2 rounded-xl oe-neon-pill oe-neon-pill-blue font-bold text-white"
            >
              Open @{botUsername}
            </a>
          </div>
        )}

        {/* Withdraw-Only Flow Synced Directly by Telegram ID */}
        <div className="space-y-3.5 text-xs">
          {wdSuccessAmt !== null ? (
            <div className="oe-neon-panel rounded-3xl p-5 text-center space-y-4 border-emerald-400/50">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-400 mx-auto flex items-center justify-center shadow-xl">
                <CheckCircle2 className="w-9 h-9 text-white" />
              </div>

              <div>
                <p className="text-slate-300 font-semibold">Withdrawal Request Submitted</p>
                <p className="font-display text-4xl font-extrabold text-emerald-300 mt-1">
                  ₹{wdSuccessAmt.toFixed(2)}
                </p>
                <p className="text-[11px] text-slate-300 mt-1.5">
                  Bank Payout · {bankName} · 24–48 hrs processing
                </p>
              </div>

              <button
                type="button"
                onClick={() => setWdSuccessAmt(null)}
                className="w-full py-2.5 rounded-xl bg-[#030a17] border border-sky-400/30 font-bold text-slate-200 cursor-pointer"
              >
                Done
              </button>
            </div>
          ) : (
            <>
              {/* Hero Available Balance Card */}
              <div className="oe-neon-panel rounded-3xl p-5 text-center space-y-2">
                <p className="text-[11px] uppercase tracking-wider font-extrabold text-sky-300">
                  Available Balance
                </p>
                <p className="font-display text-4xl font-extrabold text-white tracking-tight">
                  {formatINR(effectiveAvail)}
                </p>
                <div className="flex items-center justify-center gap-2 flex-wrap pt-1 text-[10.5px] font-bold">
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-200">
                    ⏳ On Hold: {formatINR(effectiveHold)}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-200">
                    🎁 Bind Bonus: {formatINR(botWallet.bindBonusAmt ?? 0)}
                  </span>
                  {botWallet.addedBalance > 0 && (
                    <span className="px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/35 text-sky-200">
                      💳 Added: {formatINR(botWallet.addedBalance)}
                    </span>
                  )}
                </div>
              </div>

              {/* Quick Withdraw Card */}
              <div className="oe-neon-panel rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-sky-300 flex items-center gap-1.5">
                    ⚡ QUICK WITHDRAW · BANK ONLY
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingBank((v) => !v)}
                    className="text-amber-300 font-bold underline cursor-pointer"
                  >
                    {editingBank ? 'Close' : 'Edit Bank'}
                  </button>
                </div>

                {editingBank ? (
                  <div className="space-y-2 p-3 rounded-xl bg-[#030a17] border border-sky-400/25">
                    <select
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg bg-slate-900 border border-sky-400/30 text-white"
                    >
                      {INDIAN_BANKS.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                    <input
                      placeholder="Account Holder Name"
                      value={bankHolder}
                      onChange={(e) => setBankHolder(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg bg-slate-900 border border-sky-400/30 text-white"
                    />
                    <input
                      placeholder="Bank Account Number"
                      value={bankAccount}
                      onChange={(e) => setBankAccount(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg bg-slate-900 border border-sky-400/30 text-white font-mono"
                    />
                    <input
                      placeholder="IFSC Code (11 characters)"
                      value={bankIfsc}
                      onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                      className="w-full h-9 px-2.5 rounded-lg bg-slate-900 border border-sky-400/30 text-white font-mono"
                    />
                    <button
                      type="button"
                      disabled={bankSaveBusy}
                      onClick={() => void handleSaveBank()}
                      className="w-full py-2 rounded-lg oe-neon-pill oe-neon-pill-blue font-bold cursor-pointer disabled:opacity-50"
                    >
                      {bankSaveBusy ? 'Saving Bank...' : 'Save Bank Account'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditingBank(true)}
                    className="w-full text-left p-3 rounded-xl bg-[#030a17]/90 border border-sky-400/30 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
                        <Landmark className="w-4 h-4 text-emerald-300" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{bankName || 'Indian Bank Transfer'}</p>
                        <p className="font-mono text-[10.5px] text-slate-300 truncate">
                          {bankAccount
                            ? `${bankHolder || 'Saved'} · ****${bankAccount.slice(-4)} · ${bankIfsc}`
                            : 'Tap to add Bank A/C & IFSC'}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-bold text-sky-300">₹{chosenAmt} INR</p>
                      <p className="text-[10px] text-amber-300">+₹{taxReserve.toFixed(0)} tax</p>
                    </div>
                  </button>
                )}

                <div className="grid grid-cols-4 gap-2">
                  {[25, 50, 75, 100].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        setWdAmount(amt);
                        setCustomWdStr('');
                      }}
                      className={`py-2.5 rounded-xl font-extrabold cursor-pointer ${
                        !customWdStr && wdAmount === amt
                          ? 'oe-neon-pill oe-neon-pill-blue text-white'
                          : 'bg-[#030a17] border border-sky-400/25 text-slate-300'
                      }`}
                    >
                      ₹{amt}
                    </button>
                  ))}
                </div>

                <input
                  type="number"
                  min={101}
                  placeholder="Or enter custom amount > ₹100"
                  value={customWdStr}
                  onChange={(e) => setCustomWdStr(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[#030a17] border border-sky-400/25 text-white font-mono"
                />

                <div className="p-2.5 rounded-xl bg-[#030a17]/75 border border-sky-400/15 flex items-center justify-between text-[11px]">
                  <span>Payout ₹{chosenAmt} + 25% Tax Reserve ₹{taxReserve.toFixed(2)}</span>
                  <strong className={hasSufficientBalance ? 'text-emerald-300' : 'text-amber-300'}>
                    Total: ₹{totalRequired.toFixed(2)}
                  </strong>
                </div>

                <label className="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={wdPrivacyOk}
                    onChange={(e) => setWdPrivacyOk(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>I confirm genuine Bank payout request (25% Tax Reserve applies).</span>
                </label>

                <button
                  type="button"
                  onClick={() => void handleWithdrawSubmit()}
                  disabled={wdBusy}
                  className="w-full py-3 rounded-2xl oe-neon-pill oe-neon-pill-green text-white font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  {wdBusy ? 'Submitting Bank Payout...' : `Withdraw ₹${chosenAmt} to Bank`}
                </button>
              </div>
            </>
          )}

          {/* Recent Payouts Card */}
          <div className="oe-neon-panel rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-extrabold text-sky-300">RECENT PAYOUTS</p>
              <span className="text-[10.5px] text-slate-400">{tgWithdrawals.length} total</span>
            </div>
            {tgWithdrawals.length === 0 ? (
              <p className="text-slate-400">No withdrawals yet. Minimum Bank payout is ₹25.</p>
            ) : (
              tgWithdrawals.slice(0, 6).map((w) => (
                <div
                  key={w.id}
                  className="p-2.5 rounded-xl bg-[#030a17] border border-sky-400/20 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-white">
                      {w.method} · {w.requestedAt}
                    </p>
                    <p className="text-[10.5px] text-slate-400 truncate">{w.destination}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono font-extrabold text-white">-₹{w.amount}</p>
                    <span
                      className={`text-[10px] font-bold ${
                        w.status === 'Paid'
                          ? 'text-emerald-300'
                          : w.status === 'Rejected'
                            ? 'text-rose-300'
                            : 'text-amber-300'
                      }`}
                    >
                      {w.status}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
