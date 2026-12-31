import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  CalendarCheck2,
  CheckCircle2,
  ChevronRight,
  Copy,
  CreditCard,
  ExternalLink,
  Flame,
  Gift,
  HelpCircle,
  KeyRound,
  Lock,
  LogIn,
  Megaphone,
  QrCode,
  RefreshCw,
  Send,
  Settings,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  UserPlus,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { signInWithEmailAndPassword, signInWithPopup } from 'firebase/auth';
import { PORTAL_CONFIG, formatINR } from '../store/portalStore';
import { INDIAN_BANKS } from '../data/indianBanks';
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
import { PaymentReceivePanel } from './PaymentReceivePanel';
import type { BotEmailSubmissionDto, TelegramBindingInfo } from './TelegramBindCard';

export type MiniAppTab =
  | 'menu'
  | 'register'
  | 'accounts'
  | 'withdraw'
  | 'referrals'
  | 'rewards'
  | 'buyer_pay'
  | 'settings'
  | 'help';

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
  submissions: TaskSubmission[];
  withdrawals: WithdrawalRecord[];
  referrals: ReferralEntry[];
  buyerProfile: BuyerProfile | null;
  buyerStoreConfig: BuyerStoreConfig;
  streakState: StreakState;
  onCheckInStreakToday: () => Promise<void>;
  onSavePayment: (details: Partial<SavedPaymentDetails>) => void;
  onRequestWithdrawal: (payload: {
    method: WithdrawalMethod;
    destination: string;
    amount: number;
    bankName?: string;
    bankAccount?: string;
    bankIfsc?: string;
  }) => Promise<string | null> | string | null;
  onRequestBuyerUpgrade: (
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

const FAQ_LIST = [
  {
    q: 'What is a hold balance?',
    a: 'Newly submitted Gmail tasks stay in Pending/Hold until Admin verifies the account credentials & security timer. After approval, funds move to your Available balance.',
  },
  {
    q: 'How to avoid SMS confirmation?',
    a: 'Use the exact guided First/Last name, Year-2000 DOB, and strong password on a clean mobile/Wi-Fi network with VPN disabled.',
  },
  {
    q: 'Why is my account temporarily unavailable?',
    a: 'Accounts flagged for duplicate Gmail submissions, VPN usage, or rapid burst spam (<60s cooldown) enter security review. Check Settings / Support.',
  },
  {
    q: 'How does the Withdrawal & 25% Tax rule work?',
    a: 'Withdrawals go directly to your saved Indian Bank Account (Presets ₹25, ₹50, ₹75, ₹100 or custom > ₹100). Your wallet balance must cover Payout + 25% Tax Reserve.',
  },
  {
    q: 'How does the Referral & Spin program work?',
    a: 'Invite friends using your link: each verified friend unlocks ₹2 Referral Bonus (after Admin 3-Level check) + 1 Extra Spin! Collect 20 valid referrals to unlock ₹100 Spin Rewards.',
  },
];

function getInitialMiniTab(): MiniAppTab {
  try {
    const t = new URLSearchParams(window.location.search).get('tab');
    const valid: MiniAppTab[] = [
      'menu', 'register', 'accounts', 'withdraw', 'referrals', 'rewards', 'buyer_pay', 'settings', 'help',
    ];
    if (t && valid.includes(t as MiniAppTab)) return t as MiniAppTab;
  } catch {
    // ignore
  }
  return 'menu';
}

export const TelegramMiniApp: React.FC<TelegramMiniAppProps> = ({
  user,
  authReady,
  submissions,
  withdrawals,
  referrals,
  buyerProfile,
  buyerStoreConfig,
  streakState,
  onCheckInStreakToday,
  onSavePayment,
  onRequestWithdrawal,
  onRequestBuyerUpgrade,
  onRecordPaymentTxn,
  onBotDataSynced,
  onGoWebDashboard,
  onToast,
}) => {
  const gatewayUrl = (buyerStoreConfig.gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
  const [tab, setTab] = useState<MiniAppTab>(getInitialMiniTab);
  const [tgWebAppReady, setTgWebAppReady] = useState(false);

  // Server bootstrap state (also supports Telegram WebApp initData auth)
  const [bootLoading, setBootLoading] = useState(true);
  const [bootData, setBootData] = useState<{
    bound: boolean;
    binding: TelegramBindingInfo | null;
    botUsername: string;
    channelUrl: string;
    groupUrl: string;
    streak: StreakState | null;
    botSubmissions: BotEmailSubmissionDto[];
    tgUser?: { id?: number; username?: string; first_name?: string } | null;
  } | null>(null);

  // Inline Sign-In fallback inside fresh Telegram WebView
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  // Withdraw states (Image 4)
  const [wdAmount, setWdAmount] = useState<number>(25);
  const [customWdStr, setCustomWdStr] = useState('');
  const [wdPrivacyOk, setWdPrivacyOk] = useState(true);
  const [wdBusy, setWdBusy] = useState(false);
  const [wdSuccessAmt, setWdSuccessAmt] = useState<number | null>(null);
  const [editingBank, setEditingBank] = useState(false);
  const [bankName, setBankName] = useState(user?.savedPayment?.bankName || INDIAN_BANKS[0]?.name || 'State Bank of India');
  const [bankHolder, setBankHolder] = useState(user?.savedPayment?.bankHolder || user?.name || '');
  const [bankAccount, setBankAccount] = useState(user?.savedPayment?.bankAccount || '');
  const [bankIfsc, setBankIfsc] = useState(user?.savedPayment?.bankIfsc || '');

  // Register Gmail states (Image 6)
  const [gmailSes, setGmailSes] = useState<{
    sessionId: string;
    fullName: string;
    dob: string;
    suggestedEmail: string;
    password: string;
    rewardAmount: number;
    startedAtMs: number;
  } | null>(null);
  const [gmailBusy, setGmailBusy] = useState(false);
  const [gmailTimerLeft, setGmailTimerLeft] = useState(0);
  const [customGmail, setCustomGmail] = useState('');

  // My Accounts pagination (Image 3B)
  const [accPage, setAccPage] = useState(0);

  // FAQ expanded index (Image 3A)
  const [faqOpenIdx, setFaqOpenIdx] = useState<number | null>(0);

  // Upgrade to Buyer PIN state
  const [buyerPin, setBuyerPin] = useState('');
  const [buyerPayTab, setBuyerPayTab] = useState<'upgrade' | 'receive'>('upgrade');

  // Inject Telegram WebApp SDK cleanly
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

  const getCallerCreds = async () => {
    const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
    const initData = window.Telegram?.WebApp?.initData || '';
    return { idToken, initData };
  };

  const loadBootstrap = async () => {
    setBootLoading(true);
    try {
      const creds = await getCallerCreds();
      if (!creds.idToken && !creds.initData) {
        setBootLoading(false);
        return;
      }
      const res = await fetch(`${gatewayUrl}/api/tg-app/bootstrap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(creds),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        setBootData(json);
        if (json.activeEmailSession) setGmailSes(json.activeEmailSession);
        if (onBotDataSynced && user) {
          void onBotDataSynced({
            binding: json.binding || null,
            streak: json.streak || null,
            botSubmissions: json.botSubmissions || [],
          });
        }
      }
    } catch {
      // non-fatal
    } finally {
      setBootLoading(false);
    }
  };

  useEffect(() => {
    if (authReady || tgWebAppReady) {
      void loadBootstrap();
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

  useEffect(() => {
    if (!gmailSes?.startedAtMs) {
      setGmailTimerLeft(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, 60 - Math.floor((Date.now() - gmailSes.startedAtMs) / 1000));
      setGmailTimerLeft(rem);
    };
    tick();
    const iv = window.setInterval(tick, 500);
    return () => window.clearInterval(iv);
  }, [gmailSes?.startedAtMs]);

  const copyStr = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
    } catch {
      // ignore
    }
    onToast(`${label} copied`);
  };

  const handleJoinBotClick = async () => {
    const creds = await getCallerCreds();
    if (!creds.idToken) {
      const tgUrl = `https://t.me/${bootData?.botUsername || 'onlineearning_cv_bot'}`;
      window.open(tgUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    try {
      const res = await fetch(`${gatewayUrl}/api/telegram/bind/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken: creds.idToken,
          name: user?.name || '',
          appId: user?.appId || '',
          email: user?.email || '',
        }),
      });
      const json = await res.json();
      if (json?.bindCode) {
        const deepUrl = `https://t.me/${json.botUsername || 'onlineearning_cv_bot'}?start=${encodeURIComponent(json.bindCode)}`;
        if (window.Telegram?.WebApp?.openTelegramLink) {
          window.Telegram.WebApp.openTelegramLink(deepUrl);
        } else {
          window.open(deepUrl, '_blank', 'noopener,noreferrer');
        }
        onToast('Bot opening — tap START & Verify to claim ₹5!');
      } else {
        onToast(json?.error || 'Check bind status');
      }
    } catch {
      onToast('Could not connect gateway');
    }
  };

  const handleStartGmailTask = async (forceNew = false) => {
    setGmailBusy(true);
    try {
      const creds = await getCallerCreds();
      const res = await fetch(`${gatewayUrl}/api/tg-app/gmail/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...creds, forceNew }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        onToast(json?.error || 'Pehle Join Bot & Verify complete karein');
        return;
      }
      setGmailSes(json.session);
      setCustomGmail('');
      onToast('Fresh Gmail profile ready!');
    } finally {
      setGmailBusy(false);
    }
  };

  const handleSubmitGmailTask = async () => {
    if (gmailTimerLeft > 0) {
      onToast(`Wait ${gmailTimerLeft}s security timer first`);
      return;
    }
    setGmailBusy(true);
    try {
      const creds = await getCallerCreds();
      const res = await fetch(`${gatewayUrl}/api/tg-app/gmail/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...creds, customEmail: customGmail }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        onToast(json?.error || 'Submission failed');
        return;
      }
      setGmailSes(null);
      onToast(`✅ Gmail Submitted (${json.submission.submittedEmail})!`);
      await loadBootstrap();
      setTab('accounts');
    } finally {
      setGmailBusy(false);
    }
  };

  const handleCancelGmailTask = async () => {
    const creds = await getCallerCreds();
    await fetch(`${gatewayUrl}/api/tg-app/gmail/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(creds),
    }).catch(() => {});
    setGmailSes(null);
    setTab('menu');
  };

  const handleMiniWithdraw = async () => {
    if (!user) {
      onToast('Bank withdrawal ke liye website account Sign-In karein.');
      return;
    }
    if (!wdPrivacyOk) {
      onToast('Consent checkbox tick karein.');
      return;
    }
    if (!bankAccount.trim() || bankIfsc.trim().length < 11 || !bankHolder.trim()) {
      setEditingBank(true);
      onToast('Pehle apna Bank Holder, Account No aur IFSC save karein.');
      return;
    }
    const amt = customWdStr ? Number(customWdStr) : wdAmount;
    if (!Number.isFinite(amt) || amt < 25) {
      onToast('Minimum ₹25 withdrawal select karein.');
      return;
    }
    if (![25, 50, 75, 100].includes(amt) && amt <= 100) {
      onToast('Custom amount ₹100 se zyada hona chahiye (ya ₹25/50/75/100 chunein).');
      return;
    }
    setWdBusy(true);
    try {
      const err = await onRequestWithdrawal({
        method: 'Bank',
        destination: `${bankName} | ${bankHolder} | A/C ${bankAccount} | IFSC ${bankIfsc.toUpperCase()}`,
        amount: amt,
        bankName,
        bankAccount,
        bankIfsc: bankIfsc.toUpperCase(),
      });
      if (err) {
        onToast(err);
      } else {
        setWdSuccessAmt(amt);
        onToast(`✅ ₹${amt} Bank Withdrawal Submitted!`);
      }
    } finally {
      setWdBusy(false);
    }
  };

  // Merge Accounts cleanly (Firestore + Bot submissions)
  const allGmailAccounts = useMemo(() => {
    const map = new Map<string, { id: string; email: string; status: string; amount: number; ts: string }>();
    for (const s of submissions) {
      if (s.taskCode === 'smart_gmail') {
        map.set(s.id, {
          id: s.id,
          email: s.submittedEmail || s.proofSummary,
          status: s.status,
          amount: s.amount,
          ts: s.submittedAt,
        });
      }
    }
    for (const b of bootData?.botSubmissions || []) {
      if (!map.has(b.id)) {
        map.set(b.id, {
          id: b.id,
          email: b.submittedEmail,
          status: b.status,
          amount: b.amount,
          ts: String(b.createdAt || '').slice(0, 10),
        });
      }
    }
    return Array.from(map.values());
  }, [submissions, bootData?.botSubmissions]);

  const perPage = 5;
  const totalAccPages = Math.max(1, Math.ceil(allGmailAccounts.length / perPage));
  const pagedAccounts = allGmailAccounts.slice(accPage * perPage, accPage * perPage + perPage);

  const creditedReferrals = referrals.filter((r) => r.bonusStatus === 'Credited').length;
  const totalRefEarn = referrals
    .filter((r) => r.bonusStatus === 'Credited')
    .reduce((a, b) => a + b.bonusAmount, 0);

  const effectiveAvail = Number(user?.balance ?? 0);
  const effectiveHold = Number(user?.pendingHold ?? 0);
  const chosenAmt = customWdStr ? Number(customWdStr || 0) : wdAmount;
  const taxReserve = Math.round(chosenAmt * 25) / 100;
  const totalRequired = Math.round((chosenAmt + taxReserve) * 100) / 100;

  const isBound = Boolean(bootData?.bound || user?.telegramBound);
  const effectiveTgId =
    bootData?.binding?.telegramUserId ||
    user?.telegramUserId ||
    (bootData?.tgUser?.id ? String(bootData.tgUser.id) : '');

  return (
    <div className="oe-neon-shell min-h-screen text-white px-3 py-4 sm:py-6 flex flex-col items-center">
      <div className="w-full max-w-[460px] space-y-4">
        {/* Top Verified Telegram Mini App Header */}
        <header className="oe-neon-panel rounded-2xl px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#229ED9] via-indigo-500 to-emerald-500 flex items-center justify-center shadow-lg shrink-0">
              <Bot className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <p className="font-display font-extrabold text-sm flex items-center gap-1 truncate">
                OnlineEarning
                <CheckCircle2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              </p>
              <p className="text-[11px] text-sky-200/80 truncate">
                {user ? `${user.name} · ${user.appId}` : 'Telegram Bot Mini App'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {tab !== 'menu' && (
              <button
                type="button"
                onClick={() => {
                  setWdSuccessAmt(null);
                  setTab('menu');
                }}
                className="px-2.5 py-1.5 rounded-xl bg-slate-900/90 border border-sky-400/35 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Menu
              </button>
            )}
            <button
              type="button"
              onClick={onGoWebDashboard}
              className="px-2.5 py-1.5 rounded-xl bg-sky-500/20 border border-sky-400/35 text-[11px] font-bold text-sky-200 cursor-pointer"
            >
              Web Portal
            </button>
          </div>
        </header>

        {/* Sign-in Bar inside fresh WebView when not logged into Firebase yet */}
        {!user && (
          <div className="oe-neon-panel rounded-2xl p-4 space-y-3 text-xs border-amber-400/40">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-amber-300 inline-flex items-center gap-1.5">
                <LogIn className="w-4 h-4" />
                {isBound ? 'Link Firebase for Full Wallet & Withdraw' : 'Sign In to OnlineEarning Account'}
              </span>
              <button
                type="button"
                onClick={async () => {
                  setLoginBusy(true);
                  try {
                    await signInWithPopup(auth, googleProvider);
                    onToast('Signed in!');
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Popup blocked — use email/password');
                  } finally {
                    setLoginBusy(false);
                  }
                }}
                disabled={loginBusy}
                className="px-3 py-1.5 rounded-lg oe-neon-pill-green text-white font-bold cursor-pointer"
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
                  onToast('Logged in cleanly!');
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
                placeholder="Email"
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
                className="col-span-2 h-9 rounded-lg oe-neon-pill-blue text-white font-bold cursor-pointer"
              >
                {loginBusy ? 'Signing In...' : 'Sign In & Sync Wallet'}
              </button>
            </form>
          </div>
        )}

        {/* SCREEN 1: MENU HUB (Images 1 + 2 layout) */}
        {tab === 'menu' && (
          <div className="space-y-3.5 text-xs">
            {/* Verification + ₹5 Bonus Hero Card (Image 1 inspired) */}
            <div className="oe-neon-panel rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-base font-extrabold text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-5 h-5" />
                    {isBound ? 'Already Verified & Bound!' : 'Verify & Get ₹5 Instant Bonus'}
                  </p>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    {isBound
                      ? 'Permanent 1-to-1 Lock active. Access all bot tasks & instant withdrawal below.'
                      : 'Join Channel + Group via Bot to unlock ₹5 wallet bonus & instant tasks.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadBootstrap()}
                  className="p-2 rounded-xl bg-[#030a17] border border-sky-400/30 cursor-pointer"
                  aria-label="Refresh Mini App"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${bootLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {effectiveTgId && (
                <div className="p-2.5 rounded-xl bg-[#030a17]/80 border border-sky-400/20 flex items-center justify-between font-mono text-[11px]">
                  <span>TG ID: <strong className="text-sky-300">{effectiveTgId}</strong></span>
                  <span className="text-emerald-300 font-bold">
                    {isBound ? 'Channel & Group ✅' : 'Pending Join'}
                  </span>
                </div>
              )}

              {!isBound ? (
                <button
                  type="button"
                  onClick={() => void handleJoinBotClick()}
                  className="w-full py-3 px-4 rounded-2xl oe-neon-pill oe-neon-pill-green flex items-center justify-between gap-2 font-extrabold cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 text-left">
                    <Gift className="w-5 h-5 text-amber-300 shrink-0" />
                    <span>Get ₹5 Instant Bonus!<br /><span className="text-[10.5px] font-normal text-emerald-100">Auto-Bind with Telegram Bot</span></span>
                  </span>
                  <span className="px-3 py-1.5 rounded-full bg-amber-400 text-slate-950 font-extrabold text-[11px] shrink-0">
                    Join Bot &gt;
                  </span>
                </button>
              ) : (
                <div className="w-full py-2.5 px-4 rounded-2xl oe-neon-pill-green flex items-center justify-between font-extrabold">
                  <span className="inline-flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-300" /> ₹5 Auto-Bind Bonus Active
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-[11px]">
                    {user?.telegramBonusCredited || bootData?.binding?.bonusStatus === 'Credited' ? 'Credited ✅' : 'Collecting ⚡'}
                  </span>
                </div>
              )}
            </div>

            {/* Menu Heading Pill */}
            <div className="oe-neon-pill-blue rounded-2xl px-4 py-2.5 flex items-center justify-between font-bold text-xs">
              <span>👇 Choose an option from the menu below:</span>
              <span className="font-mono text-sky-200">{formatINR(effectiveAvail)}</span>
            </div>

            {/* 2x2 Vibrant Button Grid (Image 2 arrangement) */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setTab('register');
                  if (!gmailSes) void handleStartGmailTask(false);
                }}
                className="oe-neon-pill oe-neon-pill-blue rounded-2xl p-3.5 flex items-center justify-between gap-2 font-extrabold cursor-pointer text-left"
              >
                <span className="inline-flex items-center gap-2">
                  <UserPlus className="w-5 h-5 text-sky-200 shrink-0" />
                  <span>Register Account</span>
                </span>
                <ChevronRight className="w-4 h-4 text-sky-200 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => setTab('accounts')}
                className="oe-neon-pill oe-neon-pill-cyan rounded-2xl p-3.5 flex items-center justify-between gap-2 font-extrabold cursor-pointer text-left"
              >
                <span className="inline-flex items-center gap-2">
                  <CreditCard className="w-5 h-5 text-cyan-100 shrink-0" />
                  <span>My Accounts</span>
                </span>
                <ChevronRight className="w-4 h-4 text-cyan-100 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setWdSuccessAmt(null);
                  setTab('withdraw');
                }}
                className="oe-neon-pill oe-neon-pill-green rounded-2xl p-3.5 flex items-center justify-between gap-2 font-extrabold cursor-pointer text-left"
              >
                <span className="inline-flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-emerald-100 shrink-0" />
                  <span>Balance &amp; Withdraw</span>
                </span>
                <ChevronRight className="w-4 h-4 text-emerald-100 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => setTab('referrals')}
                className="oe-neon-pill oe-neon-pill-purple rounded-2xl p-3.5 flex items-center justify-between gap-2 font-extrabold cursor-pointer text-left"
              >
                <span className="inline-flex items-center gap-2">
                  <Megaphone className="w-5 h-5 text-purple-100 shrink-0" />
                  <span>Referrals</span>
                </span>
                <ChevronRight className="w-4 h-4 text-purple-100 shrink-0" />
              </button>
            </div>

            {/* Full-width Rewards Pill (Image 2 Center Banner) */}
            <button
              type="button"
              onClick={() => setTab('rewards')}
              className="w-full oe-neon-pill oe-neon-pill-purple rounded-2xl px-4 py-3.5 flex items-center justify-between font-extrabold cursor-pointer"
            >
              <span className="inline-flex items-center gap-2.5 text-sm">
                <Gift className="w-5 h-5 text-amber-300" /> Daily Rewards, 30-Day Streak &amp; Bonuses
              </span>
              <ChevronRight className="w-5 h-5" />
            </button>

            {/* Buyer Upgrade + Receive Payment Systems */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setBuyerPayTab('upgrade');
                  setTab('buyer_pay');
                }}
                className="oe-neon-pill oe-neon-pill-amber rounded-2xl p-3.5 flex items-center justify-between gap-2 font-extrabold cursor-pointer text-left"
              >
                <span className="inline-flex items-center gap-2">
                  <ShoppingBag className="w-5 h-5 text-amber-100 shrink-0" />
                  <span>Upgrade to Buyer</span>
                </span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setBuyerPayTab('receive');
                  setTab('buyer_pay');
                }}
                className="oe-neon-pill oe-neon-pill-green rounded-2xl p-3.5 flex items-center justify-between gap-2 font-extrabold cursor-pointer text-left"
              >
                <span className="inline-flex items-center gap-2">
                  <QrCode className="w-5 h-5 text-emerald-100 shrink-0" />
                  <span>Receive Payment</span>
                </span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
            </div>

            {/* Settings & Help Row */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setTab('settings')}
                className="oe-neon-pill oe-neon-pill-blue rounded-2xl p-3.5 flex items-center justify-between font-extrabold cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Settings className="w-4 h-4" /> Settings
                </span>
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setTab('help')}
                className="oe-neon-pill oe-neon-pill-cyan rounded-2xl p-3.5 flex items-center justify-between font-extrabold cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <HelpCircle className="w-4 h-4" /> Help &amp; FAQ
                </span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* SCREEN 2: WITHDRAWAL MINI APP (Image 4 Side-A & Side-B) */}
        {tab === 'withdraw' && (
          <div className="space-y-4 text-xs">
            {wdSuccessAmt !== null ? (
              <div className="oe-neon-panel rounded-3xl p-5 text-center space-y-4 border-emerald-400/50">
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-400 mx-auto flex items-center justify-center shadow-xl">
                  <CheckCircle2 className="w-9 h-9 text-white" />
                </div>
                <div>
                  <p className="text-slate-300 font-semibold">Withdrawal Submitted!</p>
                  <p className="font-display text-3xl font-extrabold text-emerald-300 mt-1">
                    ₹{wdSuccessAmt.toFixed(2)}
                  </p>
                  <p className="text-[11px] text-slate-300 mt-1">
                    Bank Payout · Processing within 24–48 hrs ({bankName})
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-left space-y-1">
                  <p className="font-bold text-white">Let your friends earn too!</p>
                  <p className="text-[11px] text-emerald-200">
                    Share your Referral Link and earn ₹2 + +1 Spin on every verified friend!
                  </p>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setTab('referrals')}
                    className="flex-1 py-2.5 rounded-xl oe-neon-pill oe-neon-pill-green font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Share2 className="w-4 h-4" /> Share &amp; Invite Friends
                  </button>
                  <button
                    type="button"
                    onClick={() => setWdSuccessAmt(null)}
                    className="px-4 py-2.5 rounded-xl bg-[#030a17] border border-sky-400/35 font-bold cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="oe-neon-panel rounded-3xl p-5 text-center space-y-2">
                  <p className="text-[11px] uppercase tracking-wider font-extrabold text-sky-300">
                    Available Wallet Balance
                  </p>
                  <p className="font-display text-4xl font-extrabold text-white">
                    {formatINR(effectiveAvail)}
                  </p>
                  <p className="text-[11px] text-amber-300 font-semibold">
                    Pending Moderation Hold: {formatINR(effectiveHold)}
                  </p>
                </div>

                <div className="oe-neon-panel rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-sky-300 flex items-center gap-1.5">
                      ⚡ QUICK BANK WITHDRAW (25% Tax Reserve)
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
                        placeholder="IFSC Code (11 chars)"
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
                          onToast('Bank details saved!');
                        }}
                        className="w-full py-2 rounded-lg oe-neon-pill-blue font-bold cursor-pointer"
                      >
                        Save Bank Account
                      </button>
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl bg-[#030a17]/90 border border-sky-400/25 flex items-center justify-between">
                      <div>
                        <p className="font-bold text-white">{bankName || 'Indian Bank Transfer'}</p>
                        <p className="font-mono text-[11px] text-slate-300">
                          {bankAccount ? `${bankHolder} · ****${bankAccount.slice(-4)} · ${bankIfsc}` : 'Tap Edit Bank to add A/C & IFSC'}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[10px]">
                        Bank Only
                      </span>
                    </div>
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
                        className={`py-2 rounded-xl font-extrabold cursor-pointer ${
                          !customWdStr && wdAmount === amt
                            ? 'oe-neon-pill-blue text-white'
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
                    <span>Payout: ₹{chosenAmt} + 25% Tax: ₹{taxReserve.toFixed(2)}</span>
                    <strong className="text-amber-300">Total: ₹{totalRequired.toFixed(2)}</strong>
                  </div>

                  <label className="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={wdPrivacyOk}
                      onChange={(e) => setWdPrivacyOk(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>I confirm genuine Bank payout request (anti-fraud 1-account lock applies).</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => void handleMiniWithdraw()}
                    disabled={wdBusy}
                    className="w-full py-3 rounded-2xl oe-neon-pill oe-neon-pill-green text-white font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                    {wdBusy ? 'Processing...' : `Withdraw ₹${chosenAmt} to Bank`}
                  </button>
                </div>
              </>
            )}

            {/* Recent Withdrawals (Image 4 Bottom List) */}
            <div className="oe-neon-panel rounded-2xl p-4 space-y-2">
              <p className="font-extrabold text-sky-300">RECENT PAYOUTS</p>
              {withdrawals.length === 0 ? (
                <p className="text-slate-400">No withdrawals yet. Minimum Bank payout is ₹25.</p>
              ) : (
                withdrawals.slice(0, 5).map((w) => (
                  <div
                    key={w.id}
                    className="p-2.5 rounded-xl bg-[#030a17] border border-sky-400/20 flex items-center justify-between"
                  >
                    <div>
                      <p className="font-bold text-white">{w.method} · {w.requestedAt}</p>
                      <p className="text-[10.5px] text-slate-400 truncate max-w-[230px]">{w.destination}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono font-extrabold text-white">-₹{w.amount}</p>
                      <span className="text-[10px] font-bold text-emerald-300">{w.status}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* SCREEN 3: REGISTER ACCOUNT / FRESH GMAIL TASK (Image 6) */}
        {tab === 'register' && (
          <div className="space-y-3 text-xs">
            <div className="oe-neon-pill-blue rounded-2xl p-4 flex items-center justify-between">
              <div>
                <p className="font-display text-base font-extrabold">Register Account</p>
                <p className="text-[11px] text-sky-100">Fresh Gmail Creation Task</p>
              </div>
              <span className="px-3 py-1.5 rounded-xl bg-emerald-500/25 border border-emerald-400/50 text-emerald-200 font-extrabold">
                Get ₹14 to ₹35
              </span>
            </div>

            {!gmailSes ? (
              <div className="oe-neon-panel rounded-2xl p-5 text-center space-y-3">
                <p className="text-slate-300">
                  Generate your unique guided identity &amp; Year-2000 DOB to create a fresh Gmail account.
                </p>
                <button
                  type="button"
                  onClick={() => void handleStartGmailTask(false)}
                  disabled={gmailBusy}
                  className="w-full py-3 rounded-2xl oe-neon-pill oe-neon-pill-green font-extrabold cursor-pointer"
                >
                  {gmailBusy ? 'Loading...' : 'Generate Gmail Profile'}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="oe-neon-panel rounded-2xl p-4 space-y-2.5">
                  {[
                    ['First Name', gmailSes.fullName.split(' ')[0]],
                    ['Last Name', gmailSes.fullName.split(' ').slice(1).join(' ')],
                    ['Email', gmailSes.suggestedEmail],
                    ['DOB (Year 2000)', gmailSes.dob],
                    ['Password', gmailSes.password],
                  ].map(([k, v]) => (
                    <div
                      key={k}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#030a17]/90 border border-sky-400/20"
                    >
                      <span className="text-slate-300 font-semibold">{k}:</span>
                      <button
                        type="button"
                        onClick={() => void copyStr(v, k)}
                        className="font-mono text-sky-300 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>{v}</span>
                        <Copy className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  <input
                    type="email"
                    placeholder="Optional: paste exact created @gmail.com"
                    value={customGmail}
                    onChange={(e) => setCustomGmail(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[#030a17] border border-sky-400/25 text-white font-mono"
                  />
                </div>

                <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-400/45 text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0" />
                  <span>Be sure to use the specified data, otherwise the account will not be paid.</span>
                </div>

                <button
                  type="button"
                  onClick={() => void handleSubmitGmailTask()}
                  disabled={gmailBusy || gmailTimerLeft > 0}
                  className="w-full py-3.5 rounded-full oe-neon-pill oe-neon-pill-green font-extrabold text-sm cursor-pointer disabled:opacity-60"
                >
                  {gmailTimerLeft > 0
                    ? `⏳ Creation Timer (${gmailTimerLeft}s)`
                    : '✅ Done (Submit Account)'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCancelGmailTask()}
                  className="w-full py-3 rounded-full oe-neon-pill oe-neon-pill-rose font-extrabold text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <XCircle className="w-4 h-4" /> Cancel
                </button>
                <button
                  type="button"
                  onClick={() => setTab('help')}
                  className="w-full py-3 rounded-full oe-neon-pill oe-neon-pill-blue font-extrabold text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <HelpCircle className="w-4 h-4" /> How to create account?
                </button>
              </div>
            )}
          </div>
        )}

        {/* SCREEN 4: MY ACCOUNTS (Image 3B Paginated List) */}
        {tab === 'accounts' && (
          <div className="oe-neon-panel rounded-2xl p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <p className="font-display font-extrabold text-base flex items-center gap-2">
                <Users className="w-4 h-4 text-cyan-400" /> My Accounts
              </p>
              <span className="text-slate-300">{allGmailAccounts.length} submitted</span>
            </div>

            {pagedAccounts.length === 0 ? (
              <p className="text-slate-400 py-4 text-center">No Gmail accounts submitted yet.</p>
            ) : (
              <div className="space-y-2">
                {pagedAccounts.map((acc) => {
                  const dot =
                    acc.status === 'Approved'
                      ? 'bg-emerald-400'
                      : acc.status === 'Rejected'
                        ? 'bg-rose-400'
                        : 'bg-amber-400';
                  return (
                    <div
                      key={acc.id}
                      className="p-3 rounded-xl bg-[#030a17]/90 border border-sky-400/25 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dot}`} />
                        <div className="min-w-0">
                          <p className="font-mono font-bold text-sky-300 truncate">{acc.email}</p>
                          <p className="text-[10.5px] text-slate-400">
                            {acc.status} · ₹{acc.amount} · {acc.ts}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                    </div>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={accPage <= 0}
                onClick={() => setAccPage((p) => Math.max(0, p - 1))}
                className="py-2 rounded-xl bg-[#030a17] border border-sky-400/30 font-bold disabled:opacity-40 cursor-pointer"
              >
                {accPage + 1} / {totalAccPages} · Prev
              </button>
              <button
                type="button"
                disabled={accPage + 1 >= totalAccPages}
                onClick={() => setAccPage((p) => p + 1)}
                className="py-2 rounded-xl oe-neon-pill-blue font-bold inline-flex items-center justify-center gap-1 disabled:opacity-40 cursor-pointer"
              >
                Next <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* SCREEN 5: REFERRALS (Image 5) */}
        {tab === 'referrals' && (
          <div className="space-y-3 text-xs">
            <div className="oe-neon-panel rounded-2xl p-4 grid grid-cols-2 gap-3 items-center">
              <div className="text-center">
                <div className="w-12 h-12 rounded-2xl bg-indigo-500/25 border border-indigo-400/40 mx-auto flex items-center justify-center">
                  <Users className="w-6 h-6 text-sky-300" />
                </div>
                <p className="font-extrabold mt-1.5">My Referrals</p>
              </div>
              <div className="space-y-1">
                <p className="flex justify-between">
                  <span className="text-slate-300">Total Earnings</span>
                  <strong className="text-emerald-300">{formatINR(totalRefEarn)}</strong>
                </p>
                <p className="flex justify-between">
                  <span className="text-slate-300">Invited Users</span>
                  <strong className="text-sky-300">{referrals.length}</strong>
                </p>
                <p className="flex justify-between">
                  <span className="text-slate-300">Credited</span>
                  <strong className="text-emerald-300">{creditedReferrals}</strong>
                </p>
              </div>
            </div>

            <div className="oe-neon-panel rounded-2xl p-4 space-y-2">
              <p className="font-extrabold text-amber-300">🎁 Referral &amp; Spin Rules</p>
              <p className="text-slate-200 leading-relaxed">
                Every friend who registers with your link &amp; verifies unlocks{' '}
                <strong className="text-emerald-300">₹2 Referral Bonus</strong> +{' '}
                <strong className="text-sky-300">+1 Extra Spin</strong>. Collect{' '}
                <strong>20 valid referrals</strong> to withdraw your{' '}
                <strong className="text-amber-300">₹100 Spin Rewards Pool</strong>!
              </p>
            </div>

            {user && (
              <div className="oe-neon-panel rounded-2xl p-4 space-y-2.5">
                <p className="font-bold text-sky-300">💌 Your Invite Link</p>
                <div className="px-3 py-2 rounded-xl bg-[#030a17] border border-sky-400/25 font-mono text-[11px] truncate">
                  https://onlineearning.cv/?ref={user.referralCode}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void copyStr(`https://onlineearning.cv/?ref=${user.referralCode}`, 'Invite Link')}
                    className="py-2.5 rounded-xl oe-neon-pill oe-neon-pill-purple font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy Link
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const url = `https://onlineearning.cv/?ref=${user.referralCode}`;
                      if (navigator.share) {
                        void navigator.share({ title: 'Join OnlineEarning', url }).catch(() => {});
                      } else {
                        void copyStr(url, 'Invite Link');
                      }
                    }}
                    className="py-2.5 rounded-xl oe-neon-pill oe-neon-pill-green font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" /> Share Link
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* SCREEN 6: REWARDS & 30-DAY STREAK */}
        {tab === 'rewards' && (
          <div className="space-y-3 text-xs">
            <div className="oe-neon-panel rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-display text-base font-extrabold flex items-center gap-2">
                  <Flame className="w-5 h-5 text-amber-400" /> 30-Day Activity Streak
                </span>
                <span className="font-mono font-bold text-amber-300">
                  Day {streakState.currentStreak} / 30
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-900 overflow-hidden border border-sky-400/20">
                <div
                  className="h-full bg-gradient-to-r from-amber-400 via-pink-500 to-emerald-400"
                  style={{ width: `${Math.min(100, Math.round((streakState.currentStreak / 30) * 100))}%` }}
                />
              </div>
              <button
                type="button"
                onClick={async () => {
                  await onCheckInStreakToday();
                  await loadBootstrap();
                }}
                className="w-full py-2.5 rounded-xl oe-neon-pill oe-neon-pill-amber text-white font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <CalendarCheck2 className="w-4 h-4" /> Complete Today&apos;s Check-In
              </button>
            </div>

            <div className="oe-neon-panel rounded-2xl p-4 space-y-2">
              <p className="font-extrabold text-emerald-300 flex items-center gap-1.5">
                <Gift className="w-4 h-4" /> Telegram Bind Bonus (+₹5)
              </p>
              <p className="text-slate-300">
                Status:{' '}
                <strong className="text-white">
                  {user?.telegramBonusCredited || bootData?.binding?.bonusStatus === 'Credited'
                    ? '₹5 Credited to Wallet ✅'
                    : isBound
                      ? 'Bound — Syncing ₹5 ⚡'
                      : 'Click Join Bot on Menu to Claim ₹5'}
                </strong>
              </p>
            </div>
          </div>
        )}

        {/* SCREEN 7: UPGRADE TO BUYER + PAYMENT RECEIVE SYSTEM */}
        {tab === 'buyer_pay' && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-[#030a17] border border-sky-400/25">
              <button
                type="button"
                onClick={() => setBuyerPayTab('upgrade')}
                className={`py-2 rounded-xl font-extrabold cursor-pointer ${
                  buyerPayTab === 'upgrade' ? 'oe-neon-pill-amber text-white' : 'text-slate-300'
                }`}
              >
                🛍️ Upgrade to Buyer (₹15)
              </button>
              <button
                type="button"
                onClick={() => setBuyerPayTab('receive')}
                className={`py-2 rounded-xl font-extrabold cursor-pointer ${
                  buyerPayTab === 'receive' ? 'oe-neon-pill-green text-white' : 'text-slate-300'
                }`}
              >
                💳 Receive Payment QR
              </button>
            </div>

            {buyerPayTab === 'upgrade' ? (
              <div className="space-y-3">
                <div className="oe-neon-panel rounded-2xl p-4 space-y-2">
                  <p className="font-display font-extrabold text-sm flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-amber-400" />
                    Buyer Account Status:{' '}
                    <span className="text-amber-300">{buyerProfile?.status || 'Standard User'}</span>
                  </p>
                  {buyerProfile?.status === 'Approved' ? (
                    <p className="text-emerald-300">
                      Buyer account active! Open Web Dashboard -&gt; Buyer Store to purchase Gmails (₹25 each).
                    </p>
                  ) : (
                    <>
                      <p className="text-slate-300">
                        Enter a 12-Digit Security PIN, then pay exact ₹15 via Auto-Verify FamPay QR below:
                      </p>
                      <input
                        type="password"
                        maxLength={12}
                        value={buyerPin}
                        onChange={(e) => setBuyerPin(e.target.value.replace(/\D/g, ''))}
                        placeholder="Set 12-Digit Buyer PIN (12 digits)"
                        className="w-full h-9 px-3 rounded-xl bg-[#030a17] border border-amber-400/35 text-white font-mono"
                      />
                    </>
                  )}
                </div>

                {user && buyerProfile?.status !== 'Approved' && (
                  <PaymentReceivePanel
                    user={user}
                    buyerStoreConfig={buyerStoreConfig}
                    defaultAmount={buyerStoreConfig.upgradeFeeInr || 15}
                    defaultPurpose="buyer_upgrade"
                    defaultNote={`UpgradeBuyer_${user.appId}`}
                    onRecordPaymentTxn={onRecordPaymentTxn}
                    onPaymentVerified={async (paid) => {
                      if (buyerPin.length === 12) {
                        const err = await onRequestBuyerUpgrade(
                          buyerPin,
                          'Mini App Automated Buyer Upgrade Request',
                          {
                            feeAmount: paid.amount,
                            utrNumber: paid.utr || paid.orderId,
                            gatewayOrderId: paid.orderId,
                            gatewayTxId: paid.transactionId,
                            gatewayPaid: true,
                          }
                        );
                        onToast(err || '✅ ₹15 Paid & Buyer Upgrade Request Submitted!');
                      } else {
                        onToast('₹15 Paid! Save 12-digit PIN to complete request.');
                      }
                    }}
                    onToast={onToast}
                  />
                )}
              </div>
            ) : (
              user && (
                <PaymentReceivePanel
                  user={user}
                  buyerStoreConfig={buyerStoreConfig}
                  defaultAmount={25}
                  defaultPurpose="other"
                  defaultNote="OnlineEarning Payment Receive"
                  onRecordPaymentTxn={onRecordPaymentTxn}
                  onToast={onToast}
                />
              )
            )}
          </div>
        )}

        {/* SCREEN 8: SETTINGS */}
        {tab === 'settings' && (
          <div className="oe-neon-panel rounded-2xl p-4 space-y-3 text-xs">
            <h2 className="font-display text-base font-extrabold flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-400" /> Security &amp; Bind Settings
            </h2>
            <div className="space-y-2">
              <p className="flex justify-between px-3 py-2 rounded-xl bg-[#030a17]">
                <span className="text-slate-400">Telegram Status</span>
                <strong className="text-emerald-300">{isBound ? 'Locked 1:1 ✅' : 'Not Bound'}</strong>
              </p>
              <p className="flex justify-between px-3 py-2 rounded-xl bg-[#030a17]">
                <span className="text-slate-400">Telegram ID</span>
                <strong className="font-mono">{effectiveTgId || 'Open via @onlineearning_cv_bot'}</strong>
              </p>
              <p className="flex justify-between px-3 py-2 rounded-xl bg-[#030a17]">
                <span className="text-slate-400">App Version</span>
                <strong className="font-mono text-sky-300">{PORTAL_CONFIG.appVersion}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={onGoWebDashboard}
              className="w-full py-2.5 rounded-xl oe-neon-pill-blue font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              Open Full Desktop / Web Portal <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* SCREEN 9: HELP / MOST COMMON QUESTIONS (Image 3A) */}
        {tab === 'help' && (
          <div className="space-y-2.5 text-xs">
            <div className="oe-neon-panel rounded-2xl p-4">
              <h2 className="font-display text-base font-extrabold flex items-center gap-2 text-cyan-300">
                <HelpCircle className="w-5 h-5" /> Most Common Questions
              </h2>
            </div>
            {FAQ_LIST.map((f, idx) => (
              <div key={f.q} className="oe-neon-pill-blue rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setFaqOpenIdx(faqOpenIdx === idx ? null : idx)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left font-bold cursor-pointer"
                >
                  <span>{f.q}</span>
                  <ChevronRight
                    className={`w-4 h-4 shrink-0 transition-transform ${faqOpenIdx === idx ? 'rotate-90' : ''}`}
                  />
                </button>
                {faqOpenIdx === idx && (
                  <div className="px-4 pb-3 text-[11px] text-sky-100 leading-relaxed border-t border-white/15 pt-2 bg-[#030a17]/60">
                    {f.a}
                  </div>
                )}
              </div>
            ))}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <a
                href={PORTAL_CONFIG.tgSupport}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2.5 rounded-xl oe-neon-pill-cyan font-bold text-center"
              >
                🎧 Support Group
              </a>
              <a
                href={PORTAL_CONFIG.tgChannel}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2.5 rounded-xl oe-neon-pill-purple font-bold text-center"
              >
                📢 Project News
              </a>
            </div>
          </div>
        )}

        <footer className="text-center text-[10.5px] text-slate-400 pt-1">
          <ShieldCheck className="w-3 h-3 inline mr-1 text-emerald-400" />
          OnlineEarning Official Mini App · {PORTAL_CONFIG.appVersion}
        </footer>
      </div>
    </div>
  );
};
