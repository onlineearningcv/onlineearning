import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Landmark,
  LogIn,
  RefreshCw,
  Send,
  Share2,
  Wallet,
  X,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { signInWithEmailAndPassword, signInWithPopup } from 'firebase/auth';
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

/**
 * Dedicated Withdraw-Only Telegram Mini App (`/tg-app`).
 * Launched exclusively when the user taps "Withdraw" inside the Telegram Bot.
 * All other user flows remain inside Telegram Bot chat or the main Website.
 */
export const TelegramMiniApp: React.FC<TelegramMiniAppProps> = ({
  user,
  authReady,
  withdrawals,
  buyerStoreConfig,
  onSavePayment,
  onRequestWithdrawal,
  onBotDataSynced,
  onGoWebDashboard,
  onToast,
}) => {
  const gatewayUrl = (buyerStoreConfig.gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
  const [tgWebAppReady, setTgWebAppReady] = useState(false);
  const [bootLoading, setBootLoading] = useState(false);
  const [bootBinding, setBootBinding] = useState<TelegramBindingInfo | null>(null);

  // Compact Sign-In fallback inside Telegram WebView if user isn't authenticated yet
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  // Bank Withdraw states (preserving real ₹25/50/75/100/>100 + 25% Tax Reserve rules)
  const [wdAmount, setWdAmount] = useState<number>(25);
  const [customWdStr, setCustomWdStr] = useState('');
  const [wdPrivacyOk, setWdPrivacyOk] = useState(true);
  const [wdBusy, setWdBusy] = useState(false);
  const [wdSuccessAmt, setWdSuccessAmt] = useState<number | null>(null);
  const [editingBank, setEditingBank] = useState(false);
  const [bankName, setBankName] = useState(
    user?.savedPayment?.bankName || INDIAN_BANKS[0]?.name || 'State Bank of India'
  );
  const [bankHolder, setBankHolder] = useState(user?.savedPayment?.bankHolder || user?.name || '');
  const [bankAccount, setBankAccount] = useState(user?.savedPayment?.bankAccount || '');
  const [bankIfsc, setBankIfsc] = useState(user?.savedPayment?.bankIfsc || '');

  useEffect(() => {
    const initSdk = () => {
      const wa = window.Telegram?.WebApp;
      if (wa) {
        wa.ready?.();
        wa.expand?.();
        wa.setHeaderColor?.('#040b1d');
        wa.setBackgroundColor?.('#040b1d');
        setTgWebAppReady(true);
      }
    };
    if (window.Telegram?.WebApp) {
      initSdk();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-web-app.js';
    script.async = true;
    script.onload = initSdk;
    document.head.appendChild(script);
  }, []);

  const syncTelegramContext = async () => {
    setBootLoading(true);
    try {
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
      const initData = window.Telegram?.WebApp?.initData || '';
      if (!idToken && !initData) return;

      const res = await fetch(`${gatewayUrl}/api/tg-app/bootstrap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, initData }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        setBootBinding(json.binding || null);
        if (onBotDataSynced && user) {
          void onBotDataSynced({
            binding: json.binding || null,
            streak: json.streak || null,
            botSubmissions: json.botSubmissions || [],
          });
        }
      }
    } catch {
      // ignore offline sync noise
    } finally {
      setBootLoading(false);
    }
  };

  useEffect(() => {
    if (authReady || tgWebAppReady) {
      void syncTelegramContext();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user?.id, tgWebAppReady]);

  useEffect(() => {
    if (user?.savedPayment) {
      setBankName(user.savedPayment.bankName || INDIAN_BANKS[0]?.name || 'State Bank of India');
      setBankHolder(user.savedPayment.bankHolder || user.name || '');
      setBankAccount(user.savedPayment.bankAccount || '');
      setBankIfsc(user.savedPayment.bankIfsc || '');
    }
  }, [user?.savedPayment, user?.name]);

  const effectiveAvail = Number(user?.balance ?? 0);
  const effectiveHold = Number(user?.pendingHold ?? 0);
  const chosenAmt = customWdStr ? Number(customWdStr || 0) : wdAmount;
  const taxReserve = Math.round(chosenAmt * 25) / 100;
  const totalRequired = Math.round((chosenAmt + taxReserve) * 100) / 100;
  const hasSufficientBalance = effectiveAvail >= totalRequired && chosenAmt >= 25;

  const inviteLink = user?.id
    ? `https://onlineearning.cv/?ref=${encodeURIComponent(user.id)}`
    : 'https://onlineearning.cv';

  const handleCloseMiniApp = () => {
    if (window.Telegram?.WebApp?.close) {
      window.Telegram.WebApp.close();
      return;
    }
    onGoWebDashboard();
  };

  const handleShareInvite = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'OnlineEarning',
          text: 'Join OnlineEarning! Earn on verified accounts + ₹2 & +1 Spin referral rewards:',
          url: inviteLink,
        });
        return;
      }
    } catch {
      // fallback to clipboard
    }
    try {
      await navigator.clipboard.writeText(inviteLink);
    } catch {
      // ignore
    }
    onToast('Invite link copied!');
  };

  const handleWithdrawSubmit = async () => {
    if (!user) {
      onToast('Pehle apna OnlineEarning account Sign In karein.');
      return;
    }
    if (!wdPrivacyOk) {
      onToast('Confirmation checkbox tick karein.');
      return;
    }
    if (!bankAccount.trim() || bankIfsc.trim().length < 11 || !bankHolder.trim()) {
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
      const err = await onRequestWithdrawal({
        method: 'Bank',
        destination: `${bankName} | ${bankHolder} | A/C ${bankAccount} | IFSC ${bankIfsc.toUpperCase()}`,
        amount: chosenAmt,
        bankName,
        bankAccount,
        bankIfsc: bankIfsc.toUpperCase(),
      });
      if (err) {
        onToast(err);
      } else {
        setWdSuccessAmt(chosenAmt);
        onToast(`✅ ₹${chosenAmt} Bank Withdrawal Submitted!`);
      }
    } finally {
      setWdBusy(false);
    }
  };

  return (
    <div className="oe-neon-shell min-h-screen text-slate-100 pb-8">
      <div className="max-w-md mx-auto px-3.5 pt-3 space-y-3.5">
        {/* Focused Withdraw Mini App Header (Image 4 Style) */}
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
                  VERIFIED
                </span>
              </div>
              <p className="text-[11px] text-sky-200 font-semibold truncate">
                {user?.appId
                  ? `${user.appId} · Withdraw Mini App`
                  : bootBinding?.telegramUsername
                    ? `@${bootBinding.telegramUsername} · Withdraw Mini App`
                    : 'Bank Withdraw Mini App'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void syncTelegramContext()}
              disabled={bootLoading}
              aria-label="Sync wallet"
              className="p-2 rounded-xl bg-[#030a17] border border-sky-400/30 text-sky-200 hover:text-white cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${bootLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleCloseMiniApp}
              aria-label="Close Withdraw Mini App"
              className="p-2 rounded-xl bg-[#030a17] border border-sky-400/30 text-slate-200 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Compact Sign-In Fallback ONLY when Firebase user isn't logged in yet inside Telegram WebView */}
        {!user && (
          <div className="oe-neon-panel rounded-2xl p-4 space-y-3 text-xs border-amber-400/40">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-amber-300 inline-flex items-center gap-1.5">
                <LogIn className="w-4 h-4" />
                Sign In to Withdraw Wallet
              </span>
              <button
                type="button"
                onClick={async () => {
                  setLoginBusy(true);
                  try {
                    await signInWithPopup(auth, googleProvider);
                    onToast('Signed in!');
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Popup blocked — use email & password below');
                  } finally {
                    setLoginBusy(false);
                  }
                }}
                disabled={loginBusy}
                className="px-3 py-1.5 rounded-lg oe-neon-pill oe-neon-pill-green text-white font-bold cursor-pointer"
              >
                Google Login
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!loginEmail || !loginPass) return;
                setLoginBusy(true);
                try {
                  await signInWithEmailAndPassword(auth, loginEmail.trim(), loginPass);
                  onToast('Signed in cleanly!');
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Invalid credentials');
                } finally {
                  setLoginBusy(false);
                }
              }}
              className="grid grid-cols-2 gap-2"
            >
              <input
                type="email"
                placeholder="Account Email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-[#030a17] border border-sky-400/30 text-white"
              />
              <input
                type="password"
                placeholder="Password"
                value={loginPass}
                onChange={(e) => setLoginPass(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-[#030a17] border border-sky-400/30 text-white"
              />
              <button
                type="submit"
                disabled={loginBusy}
                className="col-span-2 h-9 rounded-lg oe-neon-pill oe-neon-pill-blue text-white font-bold cursor-pointer"
              >
                {loginBusy ? 'Signing In...' : 'Sign In & Load Withdraw Balance'}
              </button>
            </form>
          </div>
        )}

        {/* Withdraw Flow (Image 4 Side-A Request & Image 4 Side-B Celebration) */}
        <div className="space-y-3.5 text-xs">
          {wdSuccessAmt !== null ? (
            <div className="oe-neon-panel rounded-3xl p-5 text-center space-y-4 border-emerald-400/50">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-400 mx-auto flex items-center justify-center shadow-xl">
                <CheckCircle2 className="w-9 h-9 text-white" />
              </div>

              <div>
                <p className="text-slate-300 font-semibold">You&apos;ve withdrawn</p>
                <p className="font-display text-4xl font-extrabold text-emerald-300 mt-1">
                  ₹{wdSuccessAmt.toFixed(2)}
                </p>
                <p className="text-[11px] text-slate-300 mt-1.5">
                  Bank Payout · {bankName} · 24–48 hrs processing
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-left space-y-1">
                <p className="font-bold text-white">Let your friends earn too!</p>
                <p className="text-[11px] text-emerald-200">
                  Earn ₹2 Referral Bonus + 1 Extra Spin on every verified friend.
                </p>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleShareInvite()}
                  className="flex-1 py-2.5 rounded-xl oe-neon-pill oe-neon-pill-green font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="w-4 h-4" /> Share &amp; invite friends
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareInvite()}
                  aria-label="Copy invite link"
                  className="p-2.5 rounded-xl bg-[#030a17] border border-sky-400/35 text-sky-200 cursor-pointer"
                >
                  <Copy className="w-4 h-4" />
                </button>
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
              {/* Hero Available Balance Card (Image 4 Top) */}
              <div className="oe-neon-panel rounded-3xl p-5 text-center space-y-2">
                <p className="text-[11px] uppercase tracking-wider font-extrabold text-sky-300">
                  Available Balance
                </p>
                <p className="font-display text-4xl font-extrabold text-white tracking-tight">
                  {formatINR(effectiveAvail)}
                </p>
                <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-[10.5px] font-bold text-amber-200">
                    ⏳ On Hold: {formatINR(effectiveHold)}
                  </span>
                  {bootBinding && (
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[10.5px] font-bold text-emerald-200">
                      🎁 +₹5 TG Bonus {bootBinding.bonusStatus === 'Credited' ? 'Synced ✅' : 'Pending'}
                    </span>
                  )}
                </div>
              </div>

              {/* ⚡ QUICK WITHDRAW Card (Bank-Only Real Rules Preserved) */}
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
                      onClick={() => {
                        onSavePayment({
                          bankName,
                          bankHolder,
                          bankAccount,
                          bankIfsc: bankIfsc.toUpperCase(),
                        });
                        setEditingBank(false);
                        onToast('Bank account details saved!');
                      }}
                      className="w-full py-2 rounded-lg oe-neon-pill oe-neon-pill-blue font-bold cursor-pointer"
                    >
                      Save Bank Account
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
                            ? `${bankHolder || 'Verified'} · ****${bankAccount.slice(-4)} · ${bankIfsc}`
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
                  <span>I confirm genuine Bank payout request (25% Tax Reserve &amp; 1-account lock applies).</span>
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

              {/* Bright Green Invite Strip (Image 4 Middle Pill) */}
              <button
                type="button"
                onClick={() => void handleShareInvite()}
                className="w-full py-3 px-4 rounded-2xl oe-neon-pill oe-neon-pill-green font-extrabold text-white flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-emerald-500/20"
              >
                <Share2 className="w-4 h-4" /> Share &amp; invite friends (+₹2 &amp; +1 Spin)
              </button>
            </>
          )}

          {/* Recent Payouts Card (Image 4 Bottom) */}
          <div className="oe-neon-panel rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-extrabold text-sky-300">RECENT PAYOUTS</p>
              <span className="text-[10.5px] text-slate-400">{withdrawals.length} total</span>
            </div>
            {withdrawals.length === 0 ? (
              <p className="text-slate-400">No withdrawals yet. Minimum Bank payout is ₹25.</p>
            ) : (
              withdrawals.slice(0, 6).map((w) => (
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
