import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  CheckSquare,
  Copy,
  CreditCard,
  Flame,
  History,
  Home,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Palette,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Star,
  Sun,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { createInitialState, formatINR } from '../store/portalStore';
import { getVisibleUserTasks, UPCOMING_FACEBOOK_TASK } from '../utils/taskSync';
import type {
  AffiliateVideo,
  AppSettings,
  BonusClaimRecord,
  BuyerFeedbackEntry,
  BuyerGmailRecord,
  BuyerOrderRecord,
  BuyerProfile,
  BuyerStoreConfig,
  ComplaintTicket,
  DashboardTab,
  PaymentTransactionRecord,
  ReferralEntry,
  SavedPaymentDetails,
  SpecialTaskConfig,
  SpecialTaskRequest,
  TaskDefinition,
  TaskSubmission,
  UserAccount,
  WithdrawalMethod,
  WithdrawalRecord,
} from '../types';
import { stripIndianPrefix } from './AuthPortal';
import { BrandMark } from './BrandMark';
import { BuyerDesk } from './BuyerDesk';
import { AffiliateSection, ReferSection, SupportSection } from './CommunitySections';
import { DailyStreakSection } from './DailyStreakSection';
import { GameActionCard, GameStatPill } from './GameUiPrimitives';
import { PaymentUserPortal } from './PaymentUserPortal';
import { SpinAndWinSection } from './SpinAndWinSection';
import { TaskWorkspace } from './TaskWorkspace';
import {
  TelegramBindCard,
  type BotEmailSubmissionDto,
  type TelegramBindingInfo,
} from './TelegramBindCard';
import { WalletSection, type MethodAvailability } from './WalletSection';
import type { StreakState } from '../utils/spinAndStreak';

interface DashboardProps {
  user: UserAccount;
  settings: AppSettings;
  tasks: TaskDefinition[];
  submissions: TaskSubmission[];
  withdrawals: WithdrawalRecord[];
  complaints: ComplaintTicket[];
  referrals: ReferralEntry[];
  affiliateVideos: AffiliateVideo[];
  bonusClaims?: BonusClaimRecord[];
  buyerProfile?: BuyerProfile | null;
  buyerGmails?: BuyerGmailRecord[];
  buyerStoreConfig?: BuyerStoreConfig;
  buyerOrders?: BuyerOrderRecord[];
  buyerFeedbacks?: BuyerFeedbackEntry[];
  onSubmitBuyerFeedback?: (payload: { rating: number; tags: string[]; comment: string }) => Promise<string | null>;
  paymentTransactions?: PaymentTransactionRecord[];
  specialConfig: SpecialTaskConfig;
  specialRequest: SpecialTaskRequest | null;
  isDark: boolean;
  isAdminPreview?: boolean;
  onReturnFromPreview?: () => void;
  methodAvailability: MethodAvailability;
  submitCooldownSec?: number;
  requestedTab?: DashboardTab | null;
  requestedTaskCode?: TaskDefinition['code'] | null;
  onClearRequestedRoute?: () => void;
  onOpenThemeStudio: () => void;
  onOpenNotifications: () => void;
  onToggleTheme: () => void;
  onGoPublic: () => void;
  onSwitchToAdmin: () => void;
  onLogout: () => void;
  onSubmitTask: (payload: {
    taskId?: string;
    taskCode: TaskDefinition['code'];
    taskTitle: string;
    proofSummary: string;
    proofImage?: string;
    amount: number;
    submittedEmail?: string;
    submittedPassword?: string;
  }) => Promise<void> | void;
  onToggleSpecialBox: (boxNum: number) => void;
  onSubmitSpecialRequest: (
    payload: Omit<
      SpecialTaskRequest,
      'uid' | 'status' | 'assignedPassword' | 'assignedNumbers' | 'createdAt'
    >
  ) => Promise<void>;
  onIncrementShare: (step?: number) => void;
  onResetShares: () => void;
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
  onSubmitComplaint: (payload: { category: string; subject: string; message: string }) => void;
  onSubmitAffiliateVideo: (payload: {
    platform: 'YouTube Shorts' | 'Instagram Reels';
    url: string;
    views: number;
  }) => void;
  onSubmitTelegramBonus?: (telegramHandle: string) => Promise<string | null>;
  onBotDataSynced?: (payload: {
    binding?: TelegramBindingInfo | null;
    streak?: StreakState | null;
    botSubmissions?: BotEmailSubmissionDto[];
  }) => Promise<void> | void;
  streakState?: StreakState;
  streakCheckingIn?: boolean;
  onCheckInStreakToday?: () => Promise<void>;
  onCollectSpinRewards?: (payload: { validReferrals: number; pendingPool: number }) => Promise<string | null>;
  onRequestBuyerUpgrade?: (
    pin12: string,
    note: string,
    feePayment?: {
      feeAmount: number;
      utrNumber: string;
      screenshotDataUrl?: string;
      gatewayOrderId?: string;
      gatewayTxId?: string;
      gatewayPaid?: boolean;
    }
  ) => Promise<string | null>;
  onSetupBuyerPinFirstTime?: (pin12: string) => Promise<string | null>;
  onSubmitBuyerOrder?: (payload: {
    qtyRequested: number;
    utrNumber: string;
    screenshotDataUrl: string;
    gatewayOrderId?: string;
    gatewayTxId?: string;
    gatewayPaid?: boolean;
    note?: string;
  }) => Promise<string | null>;
  onRecordPaymentTxn?: (
    tx: Omit<PaymentTransactionRecord, 'createdAt' | 'updatedAtMs'>
  ) => Promise<void>;
  onSubmitPaymentComplaint?: (payload: {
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
  onVerifyBuyerAdminOtp?: (enteredCode: string) => Promise<string | null>;
  onDismissWarning: () => void;
  onSaveProfile: (payload: { name: string; phone: string; newPassword?: string }) => Promise<string | null>;
  onChangePassword?: (currentPassword: string, newPassword: string) => Promise<string | null>;
  onMarkMobileVerified: (phone: string) => void;
  onToast: (msg: string) => void;
}

const SIDEBAR_ITEMS: {
  key: DashboardTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { key: 'home', label: 'Dashboard', icon: Home },
  { key: 'tasks', label: 'Micro-Tasks & Surveys', icon: CheckSquare },
  { key: 'spin_win', label: 'Spin & Win (₹100)', icon: Sparkles },
  { key: 'daily_streak', label: '30-Day Activity Streak', icon: Flame },
  { key: 'wallet', label: 'Withdraw Funds', icon: Wallet },
  { key: 'affiliate', label: 'Creator Affiliate', icon: Video },
  { key: 'refer', label: 'Refer & Earn', icon: Users },
  { key: 'buyer_desk', label: 'Buy Gmail (Buyer)', icon: ShoppingBag },
  { key: 'payments', label: 'Payments & Complaints', icon: CreditCard },
  { key: 'verify_mobile', label: 'Verify Mobile (OTP)', icon: Smartphone },
  { key: 'history', label: 'History', icon: History },
  { key: 'support', label: 'Support Desk', icon: MessageSquare },
  { key: 'settings', label: 'Settings', icon: Settings },
];

export const Dashboard: React.FC<DashboardProps> = (props) => {
  const { user, settings, tasks: rawTasks, submissions, withdrawals, isDark, onToggleTheme, onToast } = props;
  const tasks = useMemo(() => getVisibleUserTasks(rawTasks || []), [rawTasks]);
  const [tab, setTab] = useState<DashboardTab>('home');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [taskSeed, setTaskSeed] = useState<TaskDefinition['code']>('smart_gmail');
  const [taskSeedId, setTaskSeedId] = useState<string>('');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'Approved' | 'Pending' | 'Rejected'>(
    'all'
  );

  useEffect(() => {
    if (props.requestedTab) {
      setTab(props.requestedTab);
      if (props.requestedTaskCode) {
        setTaskSeed(props.requestedTaskCode);
        setTaskSeedId('');
      }
      props.onClearRequestedRoute?.();
    }
  }, [props.requestedTab, props.requestedTaskCode]);

  // Mobile OTP tab state
  const [otpPhone, setOtpPhone] = useState(stripIndianPrefix(user.phone));
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');

  // Locked Profile & Change Password state
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confPwd, setConfPwd] = useState('');
  const [pwdErr, setPwdErr] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const openTask = (code: TaskDefinition['code'], id?: string) => {
    if (code === 'special_login') {
      setTab('special_login');
      return;
    }
    setTaskSeed(code);
    setTaskSeedId(id || '');
    setTab('tasks');
  };

  const handleCopyAppId = async () => {
    try {
      await navigator.clipboard.writeText(user.appId);
    } catch {
      // ignore
    }
    onToast(`APP ID ${user.appId} copied`);
  };

  const mySubs = useMemo(
    () => submissions.filter((s) => s.userId === user.id),
    [submissions, user.id]
  );
  const myWds = useMemo(
    () => withdrawals.filter((w) => w.userId === user.id),
    [withdrawals, user.id]
  );

  // Anti-Double-Withdrawal Ledger metrics
  const ledger = useMemo(() => {
    const approvedEarnings = mySubs
      .filter((s) => s.status === 'Approved')
      .reduce((acc, s) => acc + s.amount, 0);
    const pendingVerify = mySubs
      .filter((s) => s.status === 'Pending')
      .reduce((acc, s) => acc + s.amount, 0);
    const pendingWithdraw = myWds
      .filter((w) => w.status === 'Pending')
      .reduce((acc, w) => acc + w.amount, 0);
    const totalWithdrawn = myWds
      .filter((w) => w.status === 'Paid')
      .reduce((acc, w) => acc + w.amount, 0);
    const derivedAvailable = Math.max(0, approvedEarnings - (pendingWithdraw + totalWithdrawn));
    // Reconcile smoothly with Firestore balance while never double-spending pending withdrawals
    const available = Math.min(user.balance, Math.max(derivedAvailable, user.balance));
    const pendingReferral = props.referrals
      .filter((r) => r.bonusStatus === 'Pending')
      .reduce((acc, r) => acc + r.bonusAmount, 0);
    return {
      available,
      pendingReferral,
      totalDisplayBalance: available + pendingReferral,
      lifetimeEarned: Math.max(user.totalEarned, approvedEarnings),
      pendingVerify,
      pendingWithdraw,
      totalWithdrawn,
    };
  }, [mySubs, myWds, props.referrals, user.balance, user.totalEarned]);

  const filteredSubs =
    historyFilter === 'all' ? mySubs : mySubs.filter((s) => s.status === historyFilter);

  const tabTitle = SIDEBAR_ITEMS.find((i) => i.key === tab)?.label || 'Dashboard';

  const SidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 border-b border-sky-400/20 dark:border-sky-400/20 flex items-center justify-between">
        <button
          type="button"
          onClick={props.onGoPublic}
          className="flex items-center gap-2.5 cursor-pointer"
        >
          <span className="gpe-brand-logo-slot inline-flex">
            <BrandMark className="h-10 w-auto" />
          </span>
        </button>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label="Close drawer"
          className="lg:hidden text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto oe-scroll">
        {SIDEBAR_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setTab(item.key);
                setDrawerOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#09090B] text-white dark:bg-sky-600'
                  : 'text-slate-200 dark:text-slate-300 hover:bg-[#030a17] dark:hover:bg-slate-800/70'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-sky-400/20 dark:border-sky-400/20 space-y-1.5">
        {user.role === 'admin' && (
          <button
            type="button"
            onClick={props.onSwitchToAdmin}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded text-xs font-semibold text-[#2563EB] dark:text-sky-300 hover:bg-blue-950/40 dark:hover:bg-sky-900/40 transition-colors cursor-pointer"
          >
            <Shield className="w-4 h-4" />
            Admin Command Center
          </button>
        )}
        <button
          type="button"
          onClick={props.onLogout}
          className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded text-xs font-semibold text-[#DC2626] dark:text-rose-400 hover:bg-rose-950/40 dark:hover:bg-rose-900/30 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div
      id="view-dashboard"
      className="min-h-screen flex bg-[#030a17] dark:bg-[#060d1b] text-white dark:text-slate-100"
    >
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-[#060d1b] dark:bg-[#0c1322] border-r border-sky-400/25 dark:border-sky-400/20 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setDrawerOpen(false)} />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-[#060d1b] dark:bg-[#0c1322] h-full shadow-xl">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-[#060d1b]/95 dark:bg-[#061121]/95 backdrop-blur border-b border-sky-400/25 dark:border-sky-400/20 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open menu"
              className="lg:hidden h-9 w-9 inline-flex items-center justify-center rounded border border-sky-400/25 dark:border-sky-400/25 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="font-display text-lg font-bold text-white dark:text-white truncate">
              {tabTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTab('wallet')}
              className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded bg-[#030a17] dark:bg-slate-900 border border-sky-400/25 dark:border-sky-400/25 text-xs font-mono-nums font-bold text-[#0D9488] dark:text-teal-400 cursor-pointer whitespace-nowrap"
            >
              {formatINR(ledger.available)}
            </button>
            <button
              type="button"
              onClick={props.onOpenNotifications}
              aria-label="Open notifications"
              className="h-9 px-2.5 rounded border border-sky-400/25 dark:border-sky-400/25 text-slate-200 dark:text-slate-200 cursor-pointer"
            >
              <Bell className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={props.onOpenThemeStudio}
              aria-label="Open Theme Studio"
              className="h-9 px-2.5 rounded border border-sky-400/25 dark:border-sky-400/25 text-slate-200 dark:text-slate-200 cursor-pointer"
            >
              <Palette className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1200px] w-full mx-auto space-y-6">
          {props.isAdminPreview && (
            <div className="rounded-xl border border-indigo-400/50 bg-gradient-to-r from-indigo-950/90 via-sky-950/90 to-indigo-950/90 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-white shadow-lg">
              <div className="flex items-center gap-2.5 text-xs">
                <Shield className="w-4 h-4 text-sky-300 shrink-0" />
                <div>
                  <span className="font-extrabold uppercase tracking-wider text-sky-300">
                    Admin User-Experience Preview Mode
                  </span>
                  <span className="text-slate-200 ml-2">
                    Showing live User UI ({tasks.length} published active task{tasks.length === 1 ? '' : 's'})
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={props.onReturnFromPreview || props.onSwitchToAdmin}
                className="px-3.5 py-1.5 rounded-lg bg-white text-slate-950 hover:bg-sky-100 text-xs font-extrabold cursor-pointer transition-colors shrink-0"
              >
                ← Back to Admin Panel
              </button>
            </div>
          )}
          {user.status === 'suspended' && user.role !== 'admin' && tab !== 'support' && (
            <div className="rounded-lg border border-rose-500/60 bg-rose-950/50 p-6 space-y-4 text-center">
              <AlertTriangle className="w-10 h-10 text-rose-400 mx-auto" />
              <h2 className="text-lg font-extrabold text-white">Account Temporarily Blocked / Suspended</h2>
              <p className="text-xs text-rose-200 max-w-lg mx-auto">
                {user.adminWarning || 'Your account was flagged by automated security checks (rapid spam or suspicious multi-account activity).'}
              </p>
              <div className="flex flex-wrap justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setTab('support')}
                  className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                >
                  Open Support Appeal Ticket
                </button>
                <button
                  type="button"
                  onClick={props.onLogout}
                  className="px-4 py-2 rounded border border-rose-400/50 text-rose-200 hover:bg-rose-900/40 text-xs font-bold cursor-pointer"
                >
                  Sign Out
                </button>
              </div>
            </div>
          )}

          {/* Face Fraud / Multi-Account Alert Banner (Shown directly to flagged User) */}
          {(user.faceFraudFlag || user.status === 'pending_review') && (
            <div
              role="alert"
              className="rounded border-2 border-rose-500/70 bg-rose-950/60 p-4 flex items-start gap-3 text-rose-100"
            >
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5 text-xs">
                <p className="font-extrabold text-sm text-rose-300">
                  Security Flag: Duplicate Face / Identity Review
                </p>
                <p>
                  {user.faceFraudFlag ||
                    user.suspiciousReason ||
                    'Your account is flagged for face/identity verification review.'}
                </p>
              </div>
            </div>
          )}

          {/* Official Admin Warning Banner */}
          {user.adminWarning && !user.adminWarningDismissed && (
            <div
              role="alert"
              className="rounded border border-rose-400 bg-rose-950/40 dark:bg-rose-950/40 p-4 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-[#DC2626] dark:text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold text-[#DC2626] dark:text-rose-300">
                    Official Admin Warning
                  </p>
                  <p className="text-sm text-rose-900 dark:text-rose-100 mt-0.5">
                    {user.adminWarning}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={props.onDismissWarning}
                className="px-4 py-2 rounded bg-[#DC2626] hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                I Understand
              </button>
            </div>
          )}

          {tab === 'home' && (
            <>
              {/* Gaming Command Wallet Hero + Live Qualification Pills */}
              <div className="rounded-2xl bg-gradient-to-br from-[#071124] via-[#0e1b38] to-[#060d1b] border border-sky-400/35 p-5 sm:p-7 text-white space-y-5 shadow-2xl">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[10.5px] font-extrabold uppercase tracking-wider">
                      Official Member Workspace · {user.appId}
                    </div>
                    <p className="text-xs text-sky-200 font-semibold mt-2">
                      Welcome back, {user.name.split(' ')[0]} · Anti-Double-Withdrawal Protected Wallet
                    </p>
                    <p className="font-mono-nums text-4xl sm:text-5xl font-black tracking-tight mt-1 text-white">
                      {formatINR(ledger.totalDisplayBalance)}
                    </p>
                    {ledger.pendingReferral > 0 && (
                      <p className="text-[11px] font-semibold text-amber-300 mt-1">
                        Withdrawable: {formatINR(ledger.available)} + Pending Ref Verification: {formatINR(ledger.pendingReferral)}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={handleCopyAppId}
                      className="mt-1.5 inline-flex items-center gap-1 font-mono-nums text-xs text-sky-300 hover:text-white cursor-pointer"
                    >
                      Copy APP ID: {user.appId} <Copy className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setTab('tasks')}
                      className="h-10 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-600 hover:brightness-110 text-white text-sm font-extrabold transition-all whitespace-nowrap cursor-pointer shadow-lg"
                    >
                      Tasks &amp; Surveys →
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('spin_win')}
                      className="h-10 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:brightness-110 text-slate-950 text-sm font-extrabold transition-all whitespace-nowrap cursor-pointer shadow-lg"
                    >
                      Spin &amp; Win
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('wallet')}
                      className="h-10 px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-bold transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Withdraw Funds
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                  <GameStatPill
                    label="Lifetime Earned"
                    value={formatINR(ledger.lifetimeEarned)}
                    tone="emerald"
                  />
                  <GameStatPill
                    label="Pending Review"
                    value={formatINR(ledger.pendingVerify)}
                    tone="amber"
                  />
                  <GameStatPill
                    label="30-Day Streak"
                    value={`${props.streakState?.currentStreak ?? 0} / 30 Days`}
                    tone="indigo"
                  />
                  <GameStatPill
                    label="Valid Referrals"
                    value={props.referrals.filter((r) => r.bonusStatus === 'Credited').length}
                    tone="sky"
                  />
                </div>
              </div>

              {/* Gaming Feature Focus: Spin & Win + 30-Day Streak */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <GameActionCard
                  badge="Spin & Win"
                  badgeRight={`${3 + props.referrals.filter((r) => r.bonusStatus === 'Credited').length} Total Spins`}
                  title="Spin & Win ₹100 Collection Pool"
                  subtitle="Start with 3 free spins + 1 spin per valid referral. Reach ₹100 pending rewards & 20 valid referrals to collect straight to wallet."
                  ctaLabel="Play Spin & Win"
                  accent="indigo"
                  icon={<Sparkles className="w-3.5 h-3.5" />}
                  onClick={() => setTab('spin_win')}
                />
                <GameActionCard
                  badge="30-Day Activity"
                  badgeRight={`${props.streakState?.currentStreak ?? 0}/30 Days`}
                  title="30-Day Check-In Streak (+ Legacy 100-Box)"
                  subtitle="Tap daily to advance your 30-day activity milestones at your own pace, or switch anytime to view preserved 100-Box records."
                  ctaLabel="Open 30-Day Streak"
                  accent="amber"
                  icon={<Flame className="w-3.5 h-3.5" />}
                  onClick={() => setTab('daily_streak')}
                />
              </div>

              {/* Quick Store, Recharge & Help Access */}
              <TelegramBindCard
                user={user}
                gatewayUrl={props.buyerStoreConfig?.gatewayUrl}
                existingSubmissions={submissions}
                onNavigateTab={setTab}
                onBotDataSynced={props.onBotDataSynced}
                onToast={onToast}
              />

              {/* Bot-Style Colourful Quick Web Menu */}
              <div className="oe-neon-panel rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-sm sm:text-base font-extrabold text-white">
                    ⚡ Quick Bot-Style Menu — Choose an Option
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('wallet')}
                    className="oe-neon-pill oe-neon-pill-green px-3 py-1 rounded-full text-[11px] font-extrabold text-white cursor-pointer"
                  >
                    💸 Quick Bank Withdraw →
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  <button
                    type="button"
                    onClick={() => openTask('smart_gmail')}
                    className="oe-neon-pill oe-neon-pill-blue rounded-xl px-3 py-2.5 font-extrabold text-white text-left cursor-pointer"
                  >
                    📧 Register Gmail
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('history')}
                    className="oe-neon-pill oe-neon-pill-cyan rounded-xl px-3 py-2.5 font-extrabold text-white text-left cursor-pointer"
                  >
                    💳 My Accounts
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('wallet')}
                    className="oe-neon-pill oe-neon-pill-green rounded-xl px-3 py-2.5 font-extrabold text-white text-left cursor-pointer"
                  >
                    💰 Bank Withdraw
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('refer')}
                    className="oe-neon-pill oe-neon-pill-purple rounded-xl px-3 py-2.5 font-extrabold text-white text-left cursor-pointer"
                  >
                    📣 Referrals (₹2+Spin)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('daily_streak')}
                    className="oe-neon-pill oe-neon-pill-purple rounded-xl px-3 py-2.5 font-extrabold text-white text-left cursor-pointer"
                  >
                    🎁 Rewards &amp; Streak
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('buyer_desk')}
                    className="oe-neon-pill oe-neon-pill-amber rounded-xl px-3 py-2.5 font-extrabold text-white text-left cursor-pointer"
                  >
                    🛍️ Upgrade to Buyer
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('payments')}
                    className="oe-neon-pill oe-neon-pill-green rounded-xl px-3 py-2.5 font-extrabold text-white text-left cursor-pointer"
                  >
                    📲 Receive Payments
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('support')}
                    className="oe-neon-pill oe-neon-pill-cyan rounded-xl px-3 py-2.5 font-extrabold text-white text-left cursor-pointer"
                  >
                    ❓ Help &amp; FAQ
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <GameActionCard
                  badge="Buyer Store & Recharge"
                  badgeRight={props.buyerProfile?.status === 'Approved' ? `${props.buyerGmails?.length ?? 0} Vault` : 'Official Store'}
                  title={
                    props.buyerProfile?.status === 'Approved'
                      ? 'Buy Verified Gmails & Mobile Recharge'
                      : props.buyerProfile?.status === 'Pending'
                      ? 'Buyer Upgrade Pending Admin Approval'
                      : 'Upgrade to Gmail Buyer Account & Recharge'
                  }
                  subtitle="Instant UPI auto-verification, Prepaid Mobile Recharge plans, buyer feedback ratings, and Official Buyer APK access."
                  ctaLabel={props.buyerProfile?.status === 'Approved' ? 'Open Buyer Store' : 'Open Store & Info'}
                  accent="emerald"
                  icon={<ShoppingBag className="w-3.5 h-3.5" />}
                  onClick={() => setTab('buyer_desk')}
                />
                <GameActionCard
                  badge="Payments & Support"
                  badgeRight="FamPay Receipts"
                  title="Payment History, Receipts & Dispute Help"
                  subtitle="View verified receipts for Paid, Pending, Failed & Reversed transactions, or file a dispute with full response tracking."
                  ctaLabel="Open Payments & Help"
                  accent="sky"
                  icon={<CreditCard className="w-3.5 h-3.5" />}
                  onClick={() => setTab('payments')}
                />
              </div>

              {/* Scannable Active Tasks Showcase */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-extrabold text-white dark:text-white">
                    Available Earning Tasks ({tasks.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('tasks')}
                    className="text-xs font-bold text-sky-400 hover:text-sky-300 cursor-pointer"
                  >
                    Open Full Workspace →
                  </button>
                </div>
                {tasks.length === 0 ? (
                  <div className="rounded-xl border border-sky-400/25 bg-[#060d1b] p-6 text-center text-xs text-slate-300">
                    No tasks are currently published by Admin. Explore Spin &amp; Win, 30-Day Streak, or Referral rewards above!
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {tasks.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => openTask(t.code, t.id)}
                        className="oe-game-card oe-theme-card text-left bg-[#060d1b] border border-sky-400/30 hover:border-teal-400 rounded-2xl p-5 flex flex-col justify-between cursor-pointer"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="px-2 py-0.5 rounded-full bg-teal-500/15 border border-teal-400/30 text-[10px] font-bold text-teal-300">
                              {t.category}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-[10px] font-extrabold text-emerald-300">
                              LIVE
                            </span>
                          </div>
                          <h3 className="font-display text-base font-extrabold text-white mt-2">
                            {t.title}
                          </h3>
                          <p className="text-xs text-slate-300 mt-1.5 leading-relaxed line-clamp-2">
                            {t.shortDesc}
                          </p>
                        </div>
                        <div className="flex items-center justify-between font-mono-nums text-xs font-extrabold text-emerald-400 mt-4 pt-3 border-t border-sky-400/20">
                          <span>{t.rewardLabel}</span>
                          <span className="text-sky-300 font-sans">Start Task →</span>
                        </div>
                      </button>
                    ))}

                    {/* Upcoming Work Preview Card — View Only */}
                    <div className="oe-theme-card text-left bg-[#071126] border border-indigo-400/40 rounded-2xl p-5 flex flex-col justify-between opacity-95">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/40 text-[10px] font-bold text-indigo-200">
                            {UPCOMING_FACEBOOK_TASK.badge}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-[10px] font-extrabold text-amber-200">
                            ⏳ {UPCOMING_FACEBOOK_TASK.statusLabel}
                          </span>
                        </div>
                        <h3 className="font-display text-base font-extrabold text-white mt-2">
                          {UPCOMING_FACEBOOK_TASK.title}
                        </h3>
                        <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                          {UPCOMING_FACEBOOK_TASK.description}
                        </p>
                      </div>
                      <div className="flex items-center justify-between font-mono-nums text-xs font-extrabold text-amber-300 mt-4 pt-3 border-t border-indigo-400/25">
                        <span>{UPCOMING_FACEBOOK_TASK.rewardText}</span>
                        <span className="text-indigo-200 font-sans">Coming Soon</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {tab === 'tasks' && (
            <TaskWorkspace
              key={`${taskSeed}_${taskSeedId}`}
              user={user}
              tasks={tasks}
              submissions={submissions}
              initialSelectedTask={taskSeed}
              initialSelectedTaskId={taskSeedId}
              submitCooldownSec={props.submitCooldownSec || 0}
              gatewayUrl={props.buyerStoreConfig?.gatewayUrl}
              onSubmitTask={props.onSubmitTask}
              onToggleSpecialBox={props.onToggleSpecialBox}
              onIncrementShare={props.onIncrementShare}
              onResetShares={props.onResetShares}
              onToast={onToast}
            />
          )}

          {(tab === 'daily_streak' || tab === 'special_login') && (
            <DailyStreakSection
              user={user}
              streak={
                props.streakState || {
                  currentStreak: 0,
                  longestStreak: 0,
                  lastCheckInDate: '',
                  checkedDates: [],
                }
              }
              checkingIn={Boolean(props.streakCheckingIn)}
              onCheckInToday={props.onCheckInStreakToday || (async () => {})}
              specialConfig={props.specialConfig}
              specialRequest={props.specialRequest}
              onSubmitSpecialRequest={props.onSubmitSpecialRequest}
              onToggleSpecialBox={props.onToggleSpecialBox}
              onToast={onToast}
            />
          )}

          {tab === 'spin_win' && (
            <SpinAndWinSection
              user={user}
              referrals={props.referrals}
              bonusClaims={props.bonusClaims}
              gatewayUrl={props.buyerStoreConfig?.gatewayUrl}
              onRequestCollectToWallet={
                props.onCollectSpinRewards || (async () => 'Spin collection service unavailable.')
              }
              onGoReferrals={() => setTab('refer')}
              onToast={onToast}
            />
          )}

          {tab === 'wallet' && (
            <WalletSection
              user={user}
              settings={settings}
              withdrawals={withdrawals}
              pendingReferralBonus={ledger.pendingReferral}
              methodAvailability={props.methodAvailability}
              onSavePayment={props.onSavePayment}
              onRequestWithdrawal={props.onRequestWithdrawal}
              onToast={onToast}
            />
          )}

          {tab === 'verify_mobile' && (
            <div className="oe-theme-card max-w-lg bg-[#060d1b] dark:bg-slate-900/80 border border-sky-400/25 dark:border-sky-400/25 rounded p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-white dark:text-white flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-[#0D9488]" />
                  Verify Mobile Number (OTP)
                </h2>
                {user.mobileVerified && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-[#059669] dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" /> Verified
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-300 dark:text-slate-400">
                Prefixes like +91 or leading 0 are automatically stripped to keep a clean 10-digit mobile number linked to your account.
              </p>

              <label className="block space-y-1">
                <span className="text-xs font-semibold">10-Digit Mobile Number</span>
                <input
                  type="tel"
                  value={otpPhone}
                  onChange={(e) => setOtpPhone(stripIndianPrefix(e.target.value))}
                  placeholder="9876543210"
                  className="w-full h-10 px-3 rounded border border-sky-400/25 dark:border-slate-700 bg-[#030a17] dark:bg-[#060d1b] text-sm font-mono-nums"
                />
              </label>

              {!otpSent ? (
                <button
                  type="button"
                  onClick={() => {
                    if (otpPhone.length !== 10) {
                      onToast('Enter a valid 10-digit mobile number.');
                      return;
                    }
                    setOtpSent(true);
                    onToast(`OTP verification requested for +91 ${otpPhone}`);
                  }}
                  className="px-4 py-2 rounded bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
                >
                  Save &amp; Send Verification OTP
                </button>
              ) : (
                <div className="space-y-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold">Enter 6-Digit OTP Code</span>
                    <input
                      type="text"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full h-10 px-3 rounded border border-sky-400/25 dark:border-slate-700 bg-[#030a17] dark:bg-[#060d1b] text-sm font-mono-nums tracking-widest"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      if (otpCode.length !== 6) {
                        onToast('Enter the 6-digit OTP code.');
                        return;
                      }
                      props.onMarkMobileVerified(otpPhone);
                      setOtpSent(false);
                      setOtpCode('');
                    }}
                    className="px-4 py-2 rounded bg-[#09090B] dark:bg-sky-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    Verify &amp; Save Mobile
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'settings' && (
            <div className="oe-theme-card max-w-xl bg-[#060d1b] dark:bg-slate-900/80 border border-sky-400/25 rounded-xl p-6 space-y-5">
              <div className="flex items-center gap-4 border-b border-sky-400/20 pb-4">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.name}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-full object-cover border-2 border-emerald-400 shadow"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 text-white font-black text-2xl flex items-center justify-center border-2 border-emerald-300 shadow">
                    {(user.name || 'M').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-display text-lg font-extrabold text-white">{user.name}</h2>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-300 text-[10px] font-bold">
                      <Lock className="w-3 h-3" /> Identity Locked
                    </span>
                  </div>
                  <p className="text-xs text-sky-300 font-mono mt-0.5">{user.email}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">ID: {user.appId} • Joined {user.joinedAt || 'Active'}</p>
                </div>
              </div>

              <div className="rounded-lg bg-amber-950/25 border border-amber-400/30 px-3.5 py-2.5 text-[11.5px] text-amber-200 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Security Policy: Your Profile Photo, Full Name, Phone Number, and Email are permanently <strong>Read-Only Locked</strong> and cannot be modified by members. Only your Account Password can be updated below.
                </span>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-300 flex items-center gap-1">
                    Full Name <Lock className="w-3 h-3 text-slate-400" />
                  </span>
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={user.name}
                    className="w-full h-10 px-3 rounded border border-slate-700 bg-[#030a17]/80 text-slate-300 text-sm cursor-not-allowed opacity-85"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-300 flex items-center gap-1">
                    Mobile Number <Lock className="w-3 h-3 text-slate-400" />
                  </span>
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={user.phone ? `+91 ${stripIndianPrefix(user.phone)}` : 'Not Set'}
                    className="w-full h-10 px-3 rounded border border-slate-700 bg-[#030a17]/80 text-slate-300 text-sm font-mono-nums cursor-not-allowed opacity-85"
                  />
                </label>
                <label className="block space-y-1 sm:col-span-2">
                  <span className="font-semibold text-slate-300 flex items-center gap-1">
                    Registered Email <Lock className="w-3 h-3 text-slate-400" />
                  </span>
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={user.email}
                    className="w-full h-10 px-3 rounded border border-slate-700 bg-[#030a17]/80 text-slate-300 text-sm font-mono cursor-not-allowed opacity-85"
                  />
                </label>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setPwdErr(null);
                  if (newPwd.length < 6) {
                    setPwdErr('New password must be at least 6 characters.');
                    return;
                  }
                  if (newPwd !== confPwd) {
                    setPwdErr('New Password and Confirm Password do not match.');
                    return;
                  }
                  setSavingSettings(true);
                  const err = props.onChangePassword
                    ? await props.onChangePassword(curPwd, newPwd)
                    : await props.onSaveProfile({
                        name: user.name,
                        phone: user.phone,
                        newPassword: newPwd,
                      });
                  setSavingSettings(false);
                  if (err) {
                    setPwdErr(err);
                    onToast(err);
                  } else {
                    setCurPwd('');
                    setNewPwd('');
                    setConfPwd('');
                  }
                }}
                className="pt-4 border-t border-sky-400/20 space-y-3"
              >
                <h3 className="text-sm font-extrabold text-white">Change Account Password</h3>
                {pwdErr && (
                  <div className="p-2.5 rounded-lg bg-rose-950/50 border border-rose-400/50 text-rose-200 text-xs font-semibold">
                    {pwdErr}
                  </div>
                )}
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-300">
                    Current Password (required unless recently authenticated)
                  </span>
                  <input
                    type="password"
                    value={curPwd}
                    onChange={(e) => setCurPwd(e.target.value)}
                    placeholder="Enter current password (optional if just signed in)"
                    className="w-full h-10 px-3 rounded border border-sky-400/25 bg-[#030a17] text-sm text-white"
                  />
                </label>
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-300">New Password (min 6 chars)</span>
                    <input
                      required
                      type="password"
                      value={newPwd}
                      onChange={(e) => setNewPwd(e.target.value)}
                      placeholder="New password"
                      className="w-full h-10 px-3 rounded border border-sky-400/25 bg-[#030a17] text-sm text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-300">Confirm New Password</span>
                    <input
                      required
                      type="password"
                      value={confPwd}
                      onChange={(e) => setConfPwd(e.target.value)}
                      placeholder="Confirm password"
                      className="w-full h-10 px-3 rounded border border-sky-400/25 bg-[#030a17] text-sm text-white"
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="px-5 py-2.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
                >
                  {savingSettings ? 'Updating Password...' : 'Update Password'}
                </button>
              </form>
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-6">
              <div className="flex flex-wrap gap-2">
                {(['all', 'Approved', 'Pending', 'Rejected'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setHistoryFilter(st)}
                    className={`px-3.5 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                      historyFilter === st
                        ? 'bg-[#09090B] text-white dark:bg-sky-600'
                        : 'bg-[#060d1b] dark:bg-slate-900 text-slate-300 dark:text-slate-300 border border-sky-400/25 dark:border-sky-400/25'
                    }`}
                  >
                    {st === 'all' ? 'All Submissions' : st}
                  </button>
                ))}
              </div>

              <div className="oe-theme-card bg-[#060d1b] dark:bg-slate-900/80 border border-sky-400/25 dark:border-sky-400/25 rounded overflow-hidden">
                <div className="px-5 py-3.5 border-b border-sky-400/20 dark:border-slate-700">
                  <h2 className="font-display text-sm font-bold text-white dark:text-white">
                    Task Submissions
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[#030a17] dark:bg-[#060d1b] text-xs font-semibold text-slate-300 dark:text-slate-400 border-b border-sky-400/20 dark:border-slate-700">
                      <tr>
                        <th className="px-4 py-3">ID</th>
                        <th className="px-4 py-3">Task</th>
                        <th className="px-4 py-3">Proof</th>
                        <th className="px-4 py-3 text-right">Amount</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                      {filteredSubs.map((s) => (
                        <tr key={s.id}>
                          <td className="px-4 py-3 font-mono-nums text-xs">{s.id}</td>
                          <td className="px-4 py-3 font-medium">{s.taskTitle}</td>
                          <td className="px-4 py-3 font-mono-nums text-xs max-w-[220px] truncate">
                            {s.proofSummary}
                          </td>
                          <td className="px-4 py-3 text-right font-mono-nums font-bold">
                            ₹{s.amount.toFixed(2)}
                          </td>
                          <td className="px-4 py-3 text-xs font-semibold">
                            <span
                              className={
                                s.status === 'Approved'
                                  ? 'text-[#059669] dark:text-emerald-400'
                                  : s.status === 'Rejected'
                                  ? 'text-[#DC2626] dark:text-rose-400'
                                  : 'text-[#D97706] dark:text-amber-400'
                              }
                            >
                              {s.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="oe-theme-card bg-[#060d1b] dark:bg-slate-900/80 border border-sky-400/25 dark:border-sky-400/25 rounded overflow-hidden">
                <div className="px-5 py-3.5 border-b border-sky-400/20 dark:border-slate-700">
                  <h2 className="font-display text-sm font-bold text-white dark:text-white">
                    Withdrawal History
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[#030a17] dark:bg-[#060d1b] text-xs font-semibold text-slate-300 dark:text-slate-400 border-b border-sky-400/20 dark:border-slate-700">
                      <tr>
                        <th className="px-4 py-3">ID</th>
                        <th className="px-4 py-3">Method</th>
                        <th className="px-4 py-3">Destination</th>
                        <th className="px-4 py-3 text-right">Amount</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                      {myWds.map((w) => (
                        <tr key={w.id}>
                          <td className="px-4 py-3 font-mono-nums text-xs">{w.id}</td>
                          <td className="px-4 py-3 font-medium">{w.method}</td>
                          <td className="px-4 py-3 font-mono-nums text-xs max-w-[260px] truncate">
                            {w.destination}
                          </td>
                          <td className="px-4 py-3 text-right font-mono-nums font-bold">
                            ₹{w.amount.toFixed(2)}
                          </td>
                          <td className="px-4 py-3 text-xs font-semibold">
                            <span
                              className={
                                w.status === 'Paid'
                                  ? 'text-[#059669] dark:text-emerald-400'
                                  : w.status === 'Rejected'
                                  ? 'text-[#DC2626] dark:text-rose-400'
                                  : 'text-[#D97706] dark:text-amber-400'
                              }
                            >
                              {w.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'buyer_desk' && (
            <BuyerDesk
              user={user}
              buyerProfile={props.buyerProfile ?? null}
              buyerGmails={props.buyerGmails ?? []}
              buyerStoreConfig={props.buyerStoreConfig}
              buyerOrders={props.buyerOrders ?? []}
              buyerFeedbacks={props.buyerFeedbacks ?? []}
              onSubmitBuyerFeedback={props.onSubmitBuyerFeedback}
              onRequestUpgrade={
                props.onRequestBuyerUpgrade || (async () => 'Upgrade handler not ready')
              }
              onSetupPinFirstTime={
                props.onSetupBuyerPinFirstTime || (async () => 'PIN setup handler not ready')
              }
              onSubmitBuyerOrder={props.onSubmitBuyerOrder}
              onRecordPaymentTxn={props.onRecordPaymentTxn}
              onOpenPaymentsTab={() => setTab('payments')}
              onChangePassword={props.onChangePassword}
              onToast={onToast}
            />
          )}

          {tab === 'payments' && (
            <PaymentUserPortal
              user={user}
              buyerProfile={props.buyerProfile ?? null}
              buyerOrders={props.buyerOrders ?? []}
              buyerStoreConfig={props.buyerStoreConfig}
              buyerFeedbacks={props.buyerFeedbacks ?? []}
              paymentTransactions={props.paymentTransactions ?? []}
              complaints={props.complaints}
              onRecordPaymentTxn={props.onRecordPaymentTxn}
              onSubmitBuyerFeedback={props.onSubmitBuyerFeedback}
              onSubmitPaymentComplaint={
                props.onSubmitPaymentComplaint || (async () => {})
              }
              onToast={onToast}
            />
          )}

          {tab === 'refer' && (
            <ReferSection
              user={user}
              settings={settings}
              referrals={props.referrals}
              bonusClaims={props.bonusClaims}
              gatewayUrl={props.buyerStoreConfig?.gatewayUrl}
              onBotDataSynced={props.onBotDataSynced}
              onSubmitTelegramBonus={props.onSubmitTelegramBonus}
              onToast={onToast}
            />
          )}

          {tab === 'affiliate' && (
            <AffiliateSection
              user={user}
              videos={props.affiliateVideos}
              onSubmitVideo={props.onSubmitAffiliateVideo}
              onToast={onToast}
            />
          )}

          {tab === 'support' && (
            <SupportSection
              user={user}
              complaints={props.complaints}
              onSubmitComplaint={props.onSubmitComplaint}
            />
          )}
        </main>
      </div>
    </div>
  );
};
