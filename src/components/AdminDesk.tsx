import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Fingerprint,
  Flag,
  Gift,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  Layers,
  ListChecks,
  Lock,
  LogOut,
  MailSearch,
  Menu,
  MessageSquare,
  Moon,
  Palette,
  Printer,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Star,
  Sun,
  Trash2,
  UserCheck,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { REJECTION_REASONS, SUSPEND_REASON_PRESETS } from '../data/diagnostics';
import {
  adminPushApkVersionsToRtdb,
  adminResetTelegramBindDoc,
  adminSaveSubmissionPhoneDoc,
  subscribeAdminGmailSecurityVault,
  syncBotGmailSubmissionDoc,
} from '../services/firestoreSync';
import { loadAdminSecurityPinState, saveAdmin12DigitPin } from '../services/adminCrypto';
import { evaluatePasswordStrength } from '../utils/gmailSecurityVault';
import { normalizeBankAccountKey } from '../data/indianBanks';
import { compareFaceVectors } from '../services/userFaceService';
import { LEGACY_REMOVED_DEFAULT_TASK_IDS, normalizeTaskDefinition } from '../utils/taskSync';
import type { SiteLookMode } from '../data/themes';
import { PORTAL_CONFIG, formatINR } from '../store/portalStore';
import type {
  AdminBiometricConfig,
  AdminGmailSecurityRecord,
  AdminTab,
  BonusClaimRecord,
  BuyerGmailRecord,
  BuyerOrderRecord,
  BuyerProfile,
  BuyerStatus,
  BuyerStoreConfig,
  ComplaintTicket,
  NoticeCategory,
  PaymentTransactionRecord,
  PortalState,
  RecycleItem,
  ReferralEntry,
  SpecialTaskConfig,
  SpecialTaskRequest,
  TaskDefinition,
  TaskSubmission,
  TelegramSettings,
  UserAccount,
  UserAccountStatus,
  WithdrawalRecord,
  WithdrawalStatus,
  WorkerRecord,
} from '../types';
import { AdminBiometricManager } from './AdminBiometricModal';
import { AdminBuyerPanel } from './AdminBuyerPanel';
import { AdminGmailSecurityModal } from './AdminGmailSecurityModal';
import { AdminTelegramBotTester } from './AdminTelegramBotTester';
import type { BotEmailSubmissionDto } from './TelegramBindCard';
import { BrandMark } from './BrandMark';
import { EmailTesterModal } from './EmailTesterModal';
import { FamAppGatewayTester } from './FamAppGatewayTester';
import { PaymentDashboard } from './PaymentDashboard';
import type { ScreenPreviewMode } from './PortalOverlays';
import type { MethodAvailability } from './WalletSection';

interface AdminDeskProps {
  state: PortalState;
  isDark: boolean;
  siteLook: SiteLookMode;
  onToggleSiteLook: () => void;
  methodAvailability: MethodAvailability;
  onUpdateMethodAvailability: (patch: Partial<MethodAvailability>) => void;
  specialConfig: SpecialTaskConfig;
  specialRequests: SpecialTaskRequest[];
  workers: WorkerRecord[];
  telegramSettings: TelegramSettings;
  recycleItems: RecycleItem[];
  onOpenThemeStudio: () => void;
  onOpenPreview: (mode: ScreenPreviewMode, reason?: string) => void;
  onPreviewUserExperience?: () => void;
  onToggleTheme: () => void;
  onBackToUser: () => void;
  onGoPublic: () => void;
  onApproveSubmission: (id: string, options?: { creditedAmount?: number; adminRemark?: string }) => void;
  onRejectSubmission: (id: string, adminRemark?: string) => void;
  onPayWithdrawal: (id: string, note?: string) => void;
  onRejectWithdrawal: (id: string, note?: string) => void;
  onAddNotice: (payload: { category: NoticeCategory; title?: string; message: string; isNew: boolean }) => void;
  onDeleteNotice: (id: string) => void;
  onResolveComplaint: (id: string, reply: string) => void;
  onApproveAffiliate: (id: string) => void;
  onVerifyReferral?: (entry: ReferralEntry, approve: boolean) => Promise<void> | void;
  onReviewBonusClaim?: (claim: BonusClaimRecord, approve: boolean) => Promise<void> | void;
  onGrantManualBonus?: (payload: { targetUser: UserAccount; amount: number; note: string }) => Promise<void> | void;
  onReviewOrPromoteBuyer?: (payload: {
    targetUser: { uid: string; name: string; email: string; phone: string };
    status: BuyerStatus;
    note?: string;
  }) => Promise<void>;
  onAssignGmailsToBuyer?: (buyer: BuyerProfile, selectedGmails: TaskSubmission[]) => Promise<void>;
  onUnassignBuyerGmail?: (item: BuyerGmailRecord) => Promise<void>;
  onBulkUnassignBuyerGmails?: (items: BuyerGmailRecord[]) => Promise<void>;
  onTransferBuyerGmails?: (items: BuyerGmailRecord[], toBuyer: BuyerProfile) => Promise<void>;
  onUpdateBuyerControls?: (
    uid: string,
    patch: {
      status?: BuyerStatus;
      maxQuota?: number;
      vaultPaused?: boolean;
      adminNote?: string;
      resetPin?: boolean;
      resetFace?: boolean;
    }
  ) => Promise<void>;
  onDeleteBuyerProfile?: (uid: string) => Promise<void>;
  onDeleteAllBuyers?: (targets: BuyerProfile[]) => Promise<void>;
  onSaveBuyerStoreConfig?: (cfg: BuyerStoreConfig) => Promise<void>;
  onApproveBuyerOrder?: (
    order: BuyerOrderRecord,
    buyerObj: BuyerProfile,
    poolToAssign: TaskSubmission[],
    adminRemark?: string
  ) => Promise<void>;
  onCreateGatewayBuyerOrder?: (payload: {
    buyer: BuyerProfile;
    qtyRequested: number;
    unitPriceInr: number;
    utrNumber: string;
    gatewayOrderId: string;
    gatewayTxId?: string;
    note?: string;
  }) => Promise<void>;
  onRejectBuyerOrder?: (orderId: string, remark: string) => Promise<void>;
  onDeleteBuyerOrder?: (orderId: string) => Promise<void>;
  paymentTransactions?: PaymentTransactionRecord[];
  onUpdatePaymentTxn?: (
    userId: string,
    txId: string,
    patch: Partial<
      Pick<
        PaymentTransactionRecord,
        'status' | 'utrNumber' | 'note' | 'paidAt' | 'gatewayTxId' | 'paymentSignature' | 'recheckedAt'
      >
    >
  ) => Promise<void>;
  onReconcileVerifiedPayment?: (
    tx: PaymentTransactionRecord,
    verified: { utr?: string; gatewayTxId?: string; amount: number; paymentSignature?: string }
  ) => Promise<void>;
  onDeletePaymentTxn?: (userId: string, txId: string) => Promise<void>;
  onMovePaymentTxnToBin?: (tx: PaymentTransactionRecord) => Promise<void>;
  onMoveBuyerOrderToBin?: (order: BuyerOrderRecord) => Promise<void>;
  onMovePaymentComplaintToBin?: (ticket: ComplaintTicket) => Promise<void>;
  onEmptyPaymentRecycleBin?: () => Promise<void>;
  onResolvePaymentComplaint?: (
    ticketId: string,
    reply: string,
    resolutionAction?: string
  ) => Promise<void>;
  onUpdateSettings: (patch: Partial<PortalState['settings']>) => void;
  onSaveTask: (task: TaskDefinition) => void;
  onDeleteTask: (task: TaskDefinition) => void;
  onPermanentDeleteTask?: (task: TaskDefinition) => void;
  onSaveWorker: (worker: WorkerRecord) => void;
  onDeleteWorker: (worker: WorkerRecord) => void;
  onSaveSpecialConfig: (cfg: SpecialTaskConfig) => void;
  onUpdateSpecialRequest: (
    uid: string,
    patch: { status: SpecialTaskRequest['status']; assignedPassword?: string; assignedNumbers?: string[] }
  ) => void;
  onSaveTelegramSettings: (cfg: TelegramSettings) => void;
  onWarnUser: (uid: string, warningText: string) => void;
  onUpdateUserStatus: (uid: string, status: UserAccountStatus) => void;
  onRestoreRecycleItem: (item: RecycleItem) => void;
  onDeleteRecycleItem: (id: string) => void;
  onEmptyRecycleBin?: () => void;
  onDeleteSubmission?: (sub: TaskSubmission) => void;
  onBulkDeleteRejectedSubs?: () => void;
  onDeleteWithdrawal?: (wd: WithdrawalRecord) => void;
  onBulkDeleteRejectedWds?: () => void;
  onSyncOldPortalData?: () => Promise<void> | void;
  bioConfig?: AdminBiometricConfig;
  onSaveBioConfig?: (cfg: AdminBiometricConfig) => Promise<void>;
  onLogout: () => void;
  onLockAdmin?: () => void;
  onSeedDefaults: () => void;
  onToast: (msg: string) => void;
}

type AccordionKey =
  | 'tasks'
  | 'submissions'
  | 'withdrawals'
  | 'users'
  | 'workers'
  | null;

type SubCategoryFilter = 'all' | 'smart_gmail' | 'whatsapp_share' | 'survey_link' | 'instagram_video' | 'image_task' | 'special_login';

const EMPTY_TASK: TaskDefinition = {
  id: '',
  code: 'smart_gmail',
  title: '',
  category: 'Gmail Micro-Task',
  rewardLabel: '₹14–₹35',
  minReward: 14,
  maxReward: 35,
  shortDesc: '',
  instructions: '',
  active: true,
  steps: ['Open task instructions', 'Complete required action accurately', 'Submit proof for verification'],
};

export const AdminDesk: React.FC<AdminDeskProps> = (props) => {
  const {
    state,
    isDark,
    siteLook,
    onToggleSiteLook,
    methodAvailability,
    onUpdateMethodAvailability,
    specialConfig,
    specialRequests,
    workers,
    telegramSettings,
    recycleItems,
    onOpenThemeStudio,
    onOpenPreview,
    onPreviewUserExperience,
    onToggleTheme,
    onBackToUser,
    onGoPublic,
    onApproveSubmission,
    onRejectSubmission,
    onPayWithdrawal,
    onRejectWithdrawal,
    onAddNotice,
    onDeleteNotice,
    onResolveComplaint,
    onApproveAffiliate,
    onVerifyReferral,
    onReviewBonusClaim,
    onGrantManualBonus,
    onReviewOrPromoteBuyer,
    onAssignGmailsToBuyer,
    onUnassignBuyerGmail,
    onBulkUnassignBuyerGmails,
    onTransferBuyerGmails,
    onUpdateBuyerControls,
    onDeleteBuyerProfile,
    onDeleteAllBuyers,
    onSaveBuyerStoreConfig,
    onApproveBuyerOrder,
    onCreateGatewayBuyerOrder,
    onRejectBuyerOrder,
    onDeleteBuyerOrder,
    paymentTransactions = [],
    onUpdatePaymentTxn,
    onReconcileVerifiedPayment,
    onDeletePaymentTxn,
    onMovePaymentTxnToBin,
    onMoveBuyerOrderToBin,
    onMovePaymentComplaintToBin,
    onEmptyPaymentRecycleBin,
    onResolvePaymentComplaint,
    onUpdateSettings,
    onSaveTask,
    onDeleteTask,
    onPermanentDeleteTask,
    onSaveWorker,
    onDeleteWorker,
    onSaveSpecialConfig,
    onUpdateSpecialRequest,
    onSaveTelegramSettings,
    onWarnUser,
    onUpdateUserStatus,
    onRestoreRecycleItem,
    onDeleteRecycleItem,
    onEmptyRecycleBin,
    onDeleteSubmission,
    onBulkDeleteRejectedSubs,
    onDeleteWithdrawal,
    onBulkDeleteRejectedWds,
    onSyncOldPortalData,
    bioConfig,
    onSaveBioConfig,
    onLogout,
    onLockAdmin,
    onSeedDefaults,
    onToast,
  } = props;

  const [tab, setTab] = useState<AdminTab>(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('tab');
      const allowed: AdminTab[] = [
        'overview', 'tasks_create', 'tasks_list', 'submissions', 'withdrawals',
        'users', 'complaints', 'affiliate', 'referrals', 'bonuses', 'buyers', 'workers_create', 'workers_roster',
        'telegram', 'finger_setup', 'settings', 'recycle', 'reports', 'special_login', 'flags', 'warnings', 'apk_testing', 'payment_dashboard', 'payment_testing',
      ];
      if (p && allowed.includes(p as AdminTab)) return p as AdminTab;
    } catch {
      // ignore
    }
    return 'overview';
  });

  // Auto-sync BOTH User & Admin live APK release versions & portal appVersion (v1.0.2+) to Firestore & RTDB
  useEffect(() => {
    let active = true;
    const targetUserVer = PORTAL_CONFIG.userApkVersion;
    const targetAdminVer = PORTAL_CONFIG.adminApkVersion;
    const targetBuyerVer = PORTAL_CONFIG.buyerApkVersion;
    const syncKey = `${targetUserVer}__${targetAdminVer}__${targetBuyerVer}__ep${PORTAL_CONFIG.versionEpoch}`;
    if ((state.settings.versionEpoch ?? 0) < PORTAL_CONFIG.versionEpoch || state.settings.appVersion !== PORTAL_CONFIG.appVersion) {
      let alreadySynced = false;
      try {
        const k = `oe_settings_synced_${PORTAL_CONFIG.appVersion}`;
        alreadySynced = sessionStorage.getItem(k) === '1';
        if (!alreadySynced) sessionStorage.setItem(k, '1');
      } catch {
        // ignore
      }
      if (!alreadySynced) {
        onUpdateSettings({
          appVersion: PORTAL_CONFIG.appVersion,
          versionDate: '01 Jan 2027',
          versionEpoch: PORTAL_CONFIG.versionEpoch,
        });
      }
    }
    try {
      if (localStorage.getItem('oe_auto_pushed_apk_pair') === syncKey) {
        return () => {
          active = false;
        };
      }
    } catch {
      // ignore
    }
    Promise.all([
      fetch('https://api.github.com/repos/onlineearningcv/onlineearning/releases/tags/latest-apk')
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch('https://api.github.com/repos/onlineearningcv/onlineearning/releases/tags/latest-admin-apk')
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch('https://api.github.com/repos/onlineearningcv/onlineearning/releases/tags/latest-buyer-apk')
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ])
      .then(async ([userRel, adminRel, buyerRel]: Array<{ body?: string; name?: string } | null>) => {
        if (!active) return;
        const userText = `${userRel?.name || ''} ${userRel?.body || ''}`;
        const adminText = `${adminRel?.name || ''} ${adminRel?.body || ''}`;
        const buyerText = `${buyerRel?.name || ''} ${buyerRel?.body || ''}`;
        const uReady = userText.includes(targetUserVer);
        const aReady = adminText.includes(targetAdminVer);
        const bReady = buyerText.includes(targetBuyerVer);
        if (!uReady && !aReady && !bReady) return;
        await adminPushApkVersionsToRtdb(
          uReady ? targetUserVer : PORTAL_CONFIG.userApkVersion,
          aReady ? targetAdminVer : PORTAL_CONFIG.adminApkVersion,
          bReady ? targetBuyerVer : PORTAL_CONFIG.buyerApkVersion
        );
        try {
          if (uReady && aReady && bReady) {
            localStorage.setItem('oe_auto_pushed_apk_pair', syncKey);
          }
        } catch {
          // ignore
        }
        if (active) {
          onToast(`Live APKs synced (${targetUserVer} / Admin ${targetAdminVer} / Buyer ${targetBuyerVer})!`);
        }
      })
      .catch(() => {
        // ignore background check failure
      });
    return () => {
      active = false;
    };
  }, [onToast]);

  // 1-time Firestore migration (v2.0.2): clean legacy default tasks leaving only Email & WH Share tasks
  useEffect(() => {
    try {
      if (localStorage.getItem('oe_task_catalog_cleaned_v202') === '1') return;
    } catch {
      // ignore
    }
    const toRemove = state.tasks.filter((t) => LEGACY_REMOVED_DEFAULT_TASK_IDS.has(t.id));
    if (state.tasks.length === 0) return;
    try {
      localStorage.setItem('oe_task_catalog_cleaned_v202', '1');
    } catch {
      // ignore
    }
    if (toRemove.length > 0) {
      toRemove.forEach((t) => {
        if (onPermanentDeleteTask) onPermanentDeleteTask(t);
        else onDeleteTask(t);
      });
      onToast(`Cleaned ${toRemove.length} removed task(s); keeping Email & WhatsApp Share tasks.`);
    }
  }, [state.tasks, onDeleteTask, onPermanentDeleteTask, onToast]);

  // Auto-heal Render Telegram Bot webhook on Admin login whenever Render reboot wiped ephemeral disk
  useEffect(() => {
    const cleanToken = telegramSettings.botToken?.trim();
    if (!cleanToken) return;
    let active = true;
    const gwUrl = (state.buyerStoreConfig?.gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
    const apiKey = (() => {
      try {
        return localStorage.getItem('oe_famapp_gateway_key_v1') || 'oe-famapp-test-2026';
      } catch {
        return 'oe-famapp-test-2026';
      }
    })();
    void (async () => {
      try {
        const stRes = await fetch(`${gwUrl}/api/telegram/status?refresh=0`, {
          headers: { 'x-api-key': apiKey },
        });
        if (!stRes.ok || !active) return;
        const stJson = await stRes.json();
        if (stJson?.configured && stJson?.mode === 'webhook') return;
        const cfgRes = await fetch(`${gwUrl}/api/telegram/config`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
          body: JSON.stringify({
            botToken: cleanToken,
            channelUrl: telegramSettings.channelUrl,
            groupUrl: telegramSettings.groupUrl,
            publicUrl: gwUrl,
            mode: 'auto',
          }),
        });
        if (cfgRes.ok && active) {
          onToast('Telegram Bot webhook auto-restored on Render!');
        }
      } catch {
        // ignore network hiccup
      }
    })();
    return () => {
      active = false;
    };
  }, [telegramSettings.botToken, telegramSettings.channelUrl, telegramSettings.groupUrl, state.buyerStoreConfig?.gatewayUrl, onToast]);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastMsg, setBroadcastMsg] = useState('');
  const [userApkVerPush, setUserApkVerPush] = useState<string>(PORTAL_CONFIG.userApkVersion);
  const [adminApkVerPush, setAdminApkVerPush] = useState<string>(PORTAL_CONFIG.adminApkVersion);
  const [buyerApkVerPush, setBuyerApkVerPush] = useState<string>(PORTAL_CONFIG.buyerApkVersion);
  const [apkPushStatus, setApkPushStatus] = useState<string | null>(null);
  const [apkPushBusy, setApkPushBusy] = useState(false);
  const [showSensitiveData, setShowSensitiveData] = useState(false);

  // 3-Level Referral Verification Tree & Bonus Program state
  const [refStatusFilter, setRefStatusFilter] = useState<'all' | 'Pending' | 'Credited' | 'Rejected'>('all');
  const [bonusTargetUid, setBonusTargetUid] = useState('');
  const [bonusAmountStr, setBonusAmountStr] = useState('10');
  const [bonusNote, setBonusNote] = useState('Festival / Performance Bonus');
  const [bonusGrantBusy, setBonusGrantBusy] = useState(false);
  const [spinAppeals, setSpinAppeals] = useState<Array<{
    appealId: string;
    uid: string;
    reason: string;
    contactHint?: string;
    status: string;
    adminNote?: string;
    createdAt?: string;
  }>>([]);
  const [spinAppealsBusy, setSpinAppealsBusy] = useState(false);
  const loadSpinAppeals = async () => {
    setSpinAppealsBusy(true);
    try {
      const gwUrl = (state.buyerStoreConfig?.gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
      const apiKey = (() => {
        try { return localStorage.getItem('oe_famapp_gateway_key_v1') || 'oe-famapp-test-2026'; } catch { return 'oe-famapp-test-2026'; }
      })();
      const res = await fetch(`${gwUrl}/api/admin/spin/appeals`, { headers: { 'x-api-key': apiKey } });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.ok && Array.isArray(json.appeals)) {
        setSpinAppeals(json.appeals);
      }
    } catch {
      // ignore if gateway unreachable
    } finally {
      setSpinAppealsBusy(false);
    }
  };
  const resolveSpinAppealAdmin = async (appealId: string, decision: 'APPROVE' | 'REJECT') => {
    try {
      const gwUrl = (state.buyerStoreConfig?.gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
      const apiKey = (() => {
        try { return localStorage.getItem('oe_famapp_gateway_key_v1') || 'oe-famapp-test-2026'; } catch { return 'oe-famapp-test-2026'; }
      })();
      const res = await fetch(`${gwUrl}/api/admin/spin/appeals/${encodeURIComponent(appealId)}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
        body: JSON.stringify({
          decision,
          adminNote: decision === 'APPROVE' ? 'Verified legitimate account' : 'Confirmed duplicate abuse',
        }),
      });
      if (res.ok) {
        onToast(`Appeal ${appealId} ${decision === 'APPROVE' ? 'Approved ✅' : 'Rejected'}`);
        void loadSpinAppeals();
      }
    } catch {
      onToast('Could not reach gateway to resolve appeal.');
    }
  };
  const [pin12Configured, setPin12Configured] = useState(false);
  const [pin12New, setPin12New] = useState('');
  const [pin12Confirm, setPin12Confirm] = useState('');
  const [pin12Saving, setPin12Saving] = useState(false);

  useEffect(() => {
    loadAdminSecurityPinState()
      .then((s) => setPin12Configured(s.is12DigitConfigured))
      .catch(() => {});
  }, []);

  const pendingReferralCount = useMemo(
    () => state.referrals.filter((r) => r.bonusStatus === 'Pending').length,
    [state.referrals]
  );
  const bonusClaimsList = useMemo(() => state.bonusClaims || [], [state.bonusClaims]);
  const pendingBonusClaimsCount = useMemo(
    () => bonusClaimsList.filter((b) => b.status === 'Pending').length,
    [bonusClaimsList]
  );
  const buyerProfilesList = useMemo(() => state.buyerProfiles || [], [state.buyerProfiles]);
  const buyerGmailsList = useMemo(() => state.buyerGmails || [], [state.buyerGmails]);
  const pendingBuyersCount = useMemo(
    () => buyerProfilesList.filter((b) => b.status === 'Pending').length,
    [buyerProfilesList]
  );

  const maskMoney = (amt: number) => (showSensitiveData ? formatINR(amt) : '₹ XXXXXX');
  const maskCount = (val: number | string) => (showSensitiveData ? String(val) : 'XXXX');
  const maskSensitiveText = (val: string, fallback = 'XXXXXXXXXX') =>
    showSensitiveData ? val : fallback;
  // Bulk Blaster OTP API Settings (stored locally in admin browser — never hardcoded)
  const [bbApiKey, setBbApiKey] = useState<string>(() => {
    try { return localStorage.getItem('oe_bb_apikey') || ''; } catch { return ''; }
  });
  const [bbBrand, setBbBrand] = useState<string>(() => {
    try { return localStorage.getItem('oe_bb_brand') || 'Online Earning'; } catch { return 'Online Earning'; }
  });
  const [bbRoute, setBbRoute] = useState<'CHORHA' | 'SECUREOTP'>(() => {
    try { return localStorage.getItem('oe_bb_route') === 'SECUREOTP' ? 'SECUREOTP' : 'CHORHA'; } catch { return 'CHORHA'; }
  });
  const [bbMode, setBbMode] = useState<'fixed' | 'live'>(() => {
    try { return localStorage.getItem('oe_bb_mode') === 'live' ? 'live' : 'fixed'; } catch { return 'fixed'; }
  });
  const [bbShowKey, setBbShowKey] = useState(false);
  const [bbTestPhone, setBbTestPhone] = useState('');
  const [bbTestLoading, setBbTestLoading] = useState(false);
  const [bbTestResp, setBbTestResp] = useState<string>('');
  const [bbIframeKey, setBbIframeKey] = useState(0);
  const saveBbSettings = () => {
    try {
      localStorage.setItem('oe_bb_apikey', bbApiKey.trim());
      localStorage.setItem('oe_bb_brand', bbBrand.trim() || 'Online Earning');
      localStorage.setItem('oe_bb_route', bbRoute);
      localStorage.setItem('oe_bb_mode', bbMode);
      setBbIframeKey((k) => k + 1);
      onToast(
        bbMode === 'live' && bbApiKey.trim()
          ? `Saved! Live Bulk Blaster OTP (${bbRoute}) active.`
          : 'Saved! Testing fixed OTP (121521) active.'
      );
    } catch {
      onToast('Could not save settings in browser storage.');
    }
  };
  const sendBbTestOtp = async () => {
    const phone = bbTestPhone.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(phone)) {
      setBbTestResp('Error: Enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (bbMode !== 'live' || !bbApiKey.trim()) {
      setBbTestResp(`Testing Mode: Simulated OTP 121521 for ${phone} (no API key needed).`);
      onToast('Testing OTP: 121521');
      return;
    }
    const otp = String(Math.floor(100000 + Math.random() * 900000));
    setBbTestLoading(true);
    setBbTestResp(`Sending OTP via Bulk Blaster (${bbRoute})...`);
    try {
      const res = await fetch('https://bulkblaster-otp-api-ch-290441563653.asia-south1.run.app/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: bbApiKey.trim(),
          phone,
          otp,
          brandName: bbBrand.trim() || 'Online Earning',
          route: bbRoute,
        }),
      });
      const data = await res.json();
      setBbTestResp(JSON.stringify({ status: res.status, otp_generated: otp, response: data }, null, 2));
      if (data.success) onToast(`OTP sent to ${phone} via ${bbRoute}!`);
      else onToast(data.error || 'OTP API returned error.');
    } catch (err) {
      setBbTestResp(`Network Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBbTestLoading(false);
    }
  };
  const [openTree, setOpenTree] = useState<AccordionKey>('submissions');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Filters synced to sidebar accordion trees
  const [subStatusFilter, setSubStatusFilter] = useState<'all' | 'Pending' | 'Approved' | 'Rejected'>('all');
  const [approvedVerifyFilter, setApprovedVerifyFilter] = useState<'all' | 'mobile' | 'web'>('all');
  const [mobileResultFilter, setMobileResultFilter] = useState<'all' | 'success' | 'fail'>('all');
  const [approvedSecFilter, setApprovedSecFilter] = useState<
    'all' | 'pw_updated' | 'auth_verified' | 'needs_security'
  >('all');
  const [gmailSecurityMap, setGmailSecurityMap] = useState<
    Record<string, AdminGmailSecurityRecord>
  >({});
  const [securityModalSub, setSecurityModalSub] = useState<TaskSubmission | null>(null);
  const [revealVaultPwDrawer, setRevealVaultPwDrawer] = useState(false);

  useEffect(() => {
    const unsub = subscribeAdminGmailSecurityVault((map) => {
      setGmailSecurityMap(map);
    });
    return () => unsub();
  }, []);
  const [subCatFilter, setSubCatFilter] = useState<SubCategoryFilter>('all');
  const [subSearch, setSubSearch] = useState('');
  const [wdFilter, setWdFilter] = useState<'all' | WithdrawalStatus>('all');
  const [userFilter, setUserFilter] = useState<'all' | UserAccountStatus>('all');
  const [userSearch, setUserSearch] = useState('');
  const [userSort, setUserSort] = useState<
    'newest' | 'oldest' | 'az' | 'za' | 'earned' | 'balance' | 'withdrawn' | 'tasks'
  >('newest');

  // Verifications Detail Drawer
  const [activeSub, setActiveSub] = useState<TaskSubmission | null>(null);
  const [drawerCredit, setDrawerCredit] = useState<string>('');
  const [drawerRemark, setDrawerRemark] = useState<string>('');
  const [phonePickerOpen, setPhonePickerOpen] = useState(false);
  const [selectedReviewPhone, setSelectedReviewPhone] = useState('Redmi Note 7');
  const [customReviewPhone, setCustomReviewPhone] = useState('');
  const [savingReviewPhone, setSavingReviewPhone] = useState(false);
  const [revealDrawerEmail, setRevealDrawerEmail] = useState(false);
  const [revealDrawerPw, setRevealDrawerPw] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [copiedPw, setCopiedPw] = useState(false);
  const [pendingVerifyMode, setPendingVerifyMode] = useState<'web' | 'phone'>('web');
  const REVIEW_PHONE_PRESETS = [
    'Redmi Note 7',
    'Redmi Note 8',
    'Redmi Note 9',
    'Redmi Note 10',
    'Realme Narzo',
    'Samsung Galaxy',
    'Vivo / Oppo',
    'Other / Custom',
  ];
  const [drawerRejectReason, setDrawerRejectReason] = useState<string>(REJECTION_REASONS[0]);

  // Registered Users Multi-Inspect & Warning modal
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [inspectUid, setInspectUid] = useState<string | null>(null);
  const [multiInspectOpen, setMultiInspectOpen] = useState(false);
  const [warnTarget, setWarnTarget] = useState<{ uid: string; name: string } | null>(null);
  const [warnText, setWarnText] = useState('');

  // Email tester & notice form
  const [emailTesterOpen, setEmailTesterOpen] = useState(false);
  const [emailTesterSeed, setEmailTesterSeed] = useState('');
  const [noticeCategory, setNoticeCategory] = useState<NoticeCategory>('whats_new');
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeMessage, setNoticeMessage] = useState('');
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [wdNotes, setWdNotes] = useState<Record<string, string>>({});
  const [suspendReason, setSuspendReason] = useState<string>(SUSPEND_REASON_PRESETS[0]);

  // Task Editor state
  const [taskDraft, setTaskDraft] = useState<TaskDefinition>({ ...EMPTY_TASK });
  const [stepsText, setStepsText] = useState(EMPTY_TASK.steps.join('\n'));
  const [taskStatusFilter, setTaskStatusFilter] = useState<'all' | 'active' | 'paused'>('all');
  const [confirmPermDeleteTaskId, setConfirmPermDeleteTaskId] = useState<string | null>(null);

  // Worker Create state
  const [workerDraft, setWorkerDraft] = useState<WorkerRecord>({
    uid: '',
    name: '',
    email: '',
    role: 'Junior Verifier',
    status: 'active',
    canFullInspect: false,
    canViewUsers: false,
    createdAt: '',
  });

  // Special Login Config draft
  const [specialDraft, setSpecialDraft] = useState<SpecialTaskConfig>(specialConfig);
  const [assignPassMap, setAssignPassMap] = useState<Record<string, string>>({});
  const [assignNumsMap, setAssignNumsMap] = useState<Record<string, string>>({});

  // Telegram Hub draft
  const [tgDraft, setTgDraft] = useState<TelegramSettings>(telegramSettings);
  const [showBotToken, setShowBotToken] = useState(false);

  // Admin Reports filter state
  const [reportKind, setReportKind] = useState<'submissions' | 'withdrawals' | 'users'>('submissions');
  const [reportStatus, setReportStatus] = useState<'all' | 'Pending' | 'Approved' | 'Rejected' | 'Paid'>('all');
  const [reportMember, setReportMember] = useState<string>('all');

  const toggleTree = (key: Exclude<AccordionKey, null>) => {
    setOpenTree((prev) => (prev === key ? null : key));
  };

  const pendingSubs = state.submissions.filter((s) => s.status === 'Pending');
  const pendingWds = state.withdrawals.filter((w) => w.status === 'Pending');
  const openTickets = state.complaints.filter((c) => c.status === 'Open');

  // 5-Card Category-wise Financial Hisab Strip
  const hisab = useMemo(() => {
    const totalPaidOut = state.withdrawals
      .filter((w) => w.status === 'Paid')
      .reduce((acc, w) => acc + w.amount, 0);
    const gmailPaid = state.submissions
      .filter((s) => s.status === 'Approved' && s.taskCode === 'smart_gmail')
      .reduce((acc, s) => acc + (s.creditedAmount ?? s.amount), 0);
    const waPaid = state.submissions
      .filter((s) => s.status === 'Approved' && s.taskCode === 'whatsapp_share')
      .reduce((acc, s) => acc + (s.creditedAmount ?? s.amount), 0);
    const otherPaid = state.submissions
      .filter(
        (s) =>
          s.status === 'Approved' &&
          s.taskCode !== 'smart_gmail' &&
          s.taskCode !== 'whatsapp_share'
      )
      .reduce((acc, s) => acc + (s.creditedAmount ?? s.amount), 0);
    const pendingTotal = pendingSubs.reduce((acc, s) => acc + s.amount, 0);
    return { totalPaidOut, gmailPaid, waPaid, otherPaid, pendingTotal };
  }, [state.withdrawals, state.submissions, pendingSubs]);

  // Duplicate Email Detector: flag DUP when same submittedEmail submitted by >1 distinct userId
  const dupEmailUserSets = useMemo(() => {
    const map: Record<string, Set<string>> = {};
    for (const s of state.submissions) {
      const candidate = (s.submittedEmail || '').trim().toLowerCase();
      if (!candidate) continue;
      if (!map[candidate]) map[candidate] = new Set();
      map[candidate].add(s.userId);
    }
    return map;
  }, [state.submissions]);

  const isDuplicateSub = (sub: TaskSubmission) => {
    const em = (sub.submittedEmail || '').trim().toLowerCase();
    return Boolean(em && dupEmailUserSets[em] && dupEmailUserSets[em].size > 1);
  };

  // Dedicated Flag & Anti-Fraud Detector
  const flagSummary = useMemo(() => {
    const deviceMap: Record<string, UserAccount[]> = {};
    const ipMap: Record<string, UserAccount[]> = {};
    for (const u of state.users) {
      if (u.deviceId) {
        const key = u.deviceId.trim().toUpperCase();
        if (!deviceMap[key]) deviceMap[key] = [];
        deviceMap[key].push(u);
      }
      if (u.ipAddress) {
        const key = u.ipAddress.trim();
        if (!ipMap[key]) ipMap[key] = [];
        ipMap[key].push(u);
      }
    }
    const dupDevices = Object.entries(deviceMap)
      .filter(([, users]) => users.length >= 2)
      .sort((a, b) => b[1].length - a[1].length);
    const dupIps = Object.entries(ipMap)
      .filter(([, users]) => users.length >= 2)
      .sort((a, b) => b[1].length - a[1].length);
    const dupEmails = Object.entries(dupEmailUserSets)
      .filter(([, set]) => set.size > 1)
      .map(([email, set]) => ({
        email,
        userIds: Array.from(set),
        users: state.users.filter((u) => set.has(u.id)),
      }))
      .sort((a, b) => b.userIds.length - a.userIds.length);
    const warnedUsers = state.users.filter((u) => Boolean(u.adminWarning));
    const suspendedUsers = state.users.filter(
      (u) => u.status === 'pending_review' || u.status === 'suspended'
    );

    // Duplicate Bank Account Detector (>= 2 distinct userId sharing same normalized bank account)
    const bankUsersMap: Record<string, { rawAcct: string; bankName: string; users: Map<string, UserAccount> }> = {};
    for (const w of state.withdrawals) {
      if (w.method !== 'Bank') continue;
      const acctKey = normalizeBankAccountKey(w.bankAccountKey || w.destination.match(/A\/C\s*([A-Z0-9]+)/i)?.[1] || '');
      if (acctKey.length < 8) continue;
      if (!bankUsersMap[acctKey]) {
        bankUsersMap[acctKey] = { rawAcct: acctKey, bankName: w.bankName || 'Bank', users: new Map() };
      }
      const uObj = state.users.find((u) => u.id === w.userId);
      if (uObj) bankUsersMap[acctKey].users.set(uObj.id, uObj);
    }
    const dupBanks = Object.values(bankUsersMap)
      .filter((b) => b.users.size >= 2)
      .map((b) => ({ acctKey: b.rawAcct, bankName: b.bankName, users: Array.from(b.users.values()) }));

    // Duplicate / Multi-Account Face Detector (explicit flags + cross-user cosine face vector check)
    const facePairs: Array<{
      id: string;
      uA: UserAccount;
      uB?: UserAccount;
      pct: number;
      reason: string;
      previewA?: string;
      previewB?: string;
    }> = [];
    const seenPairs = new Set<string>();
    const usersWithFace = state.users.filter((u) => Array.isArray(u.withdrawalFaceSig) && u.withdrawalFaceSig.length >= 16);
    for (let i = 0; i < usersWithFace.length; i++) {
      for (let j = i + 1; j < usersWithFace.length; j++) {
        const a = usersWithFace[i];
        const b = usersWithFace[j];
        const pct = compareFaceVectors(a.withdrawalFaceSig, b.withdrawalFaceSig);
        if (pct >= 84) {
          const pk = [a.id, b.id].sort().join('__');
          seenPairs.add(pk);
          facePairs.push({
            id: pk,
            uA: a,
            uB: b,
            pct,
            reason: `Live faces match ${pct.toFixed(1)}% across separate accounts`,
            previewA: a.withdrawalFacePreview,
            previewB: b.withdrawalFacePreview,
          });
        }
      }
    }
    for (const w of state.withdrawals) {
      if (!w.faceFraudFlag && !w.faceMatchedUid) continue;
      const pk = w.faceMatchedUid ? [w.userId, w.faceMatchedUid].sort().join('__') : `WD_${w.id}`;
      if (seenPairs.has(pk)) continue;
      const uA = state.users.find((u) => u.id === w.userId);
      if (!uA) continue;
      const uB = w.faceMatchedUid ? state.users.find((u) => u.id === w.faceMatchedUid) : undefined;
      seenPairs.add(pk);
      facePairs.push({
        id: pk,
        uA,
        uB,
        pct: w.faceMatchedPct ?? w.faceSelfMatchPct ?? 0,
        reason: w.faceFraudFlag || 'Suspicious withdrawal face audit flag',
        previewA: w.facePreview || uA.withdrawalFacePreview,
        previewB: uB?.withdrawalFacePreview || w.baselineFacePreview,
      });
    }

    const totalFlags =
      dupDevices.length +
      dupIps.length +
      dupEmails.length +
      dupBanks.length +
      facePairs.length +
      suspendedUsers.length;
    return {
      dupDevices,
      dupIps,
      dupEmails,
      dupBanks,
      dupFaces: facePairs,
      warnedUsers,
      suspendedUsers,
      totalFlags,
    };
  }, [state.users, state.withdrawals, dupEmailUserSets]);

  const filteredSubs = useMemo(() => {
    return state.submissions.filter((s) => {
      if (subStatusFilter !== 'all' && s.status !== subStatusFilter) return false;
      if (subStatusFilter === 'Approved' && approvedVerifyFilter === 'mobile') {
        if (!s.reviewPhone) return false;
        if (mobileResultFilter === 'fail' && s.reviewPhoneStatus !== 'fail') return false;
        if (mobileResultFilter === 'success' && s.reviewPhoneStatus === 'fail') return false;
      }
      if (subStatusFilter === 'Approved' && approvedVerifyFilter === 'web' && Boolean(s.reviewPhone)) return false;
      if (subStatusFilter === 'Approved' && approvedSecFilter !== 'all') {
        const sec = gmailSecurityMap[s.id];
        const hasUpdatedPw = Boolean(sec?.currentPassword);
        const hasAuth2fa = Boolean(sec?.authenticatorVerified);
        if (approvedSecFilter === 'pw_updated' && !hasUpdatedPw) return false;
        if (approvedSecFilter === 'auth_verified' && !hasAuth2fa) return false;
        if (approvedSecFilter === 'needs_security' && (!s.submittedEmail || (hasUpdatedPw && hasAuth2fa))) {
          return false;
        }
      }
      if (subCatFilter !== 'all' && s.taskCode !== subCatFilter) return false;
      const q = subSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        s.userName.toLowerCase().includes(q) ||
        (s.submittedEmail || '').toLowerCase().includes(q) ||
        (s.reviewPhone || '').toLowerCase().includes(q) ||
        s.taskTitle.toLowerCase().includes(q) ||
        s.proofSummary.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q)
      );
    });
  }, [
    state.submissions,
    subStatusFilter,
    approvedVerifyFilter,
    mobileResultFilter,
    approvedSecFilter,
    gmailSecurityMap,
    subCatFilter,
    subSearch,
  ]);

  const filteredWds = useMemo(() => {
    return state.withdrawals.filter((w) => wdFilter === 'all' || w.status === wdFilter);
  }, [state.withdrawals, wdFilter]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    const list = state.users.filter((u) => {
      const st = u.status || 'active';
      if (userFilter !== 'all' && st !== userFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q) ||
        u.appId.toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q)
      );
    });
    const parseDate = (s: string) => {
      const t = Date.parse(s);
      return Number.isFinite(t) ? t : 0;
    };
    const wdMap: Record<string, number> = {};
    for (const w of state.withdrawals) {
      if (w.status === 'Paid') wdMap[w.userId] = (wdMap[w.userId] || 0) + w.amount;
    }
    const taskMap: Record<string, number> = {};
    for (const s of state.submissions) {
      taskMap[s.userId] = (taskMap[s.userId] || 0) + 1;
    }
    return [...list].sort((a, b) => {
      switch (userSort) {
        case 'az':
          return a.name.localeCompare(b.name);
        case 'za':
          return b.name.localeCompare(a.name);
        case 'earned':
          return (b.totalEarned || 0) - (a.totalEarned || 0);
        case 'balance':
          return (b.balance || 0) - (a.balance || 0);
        case 'withdrawn':
          return (wdMap[b.id] || 0) - (wdMap[a.id] || 0);
        case 'tasks':
          return (taskMap[b.id] || 0) - (taskMap[a.id] || 0);
        case 'oldest':
          return parseDate(a.joinedAt) - parseDate(b.joinedAt);
        case 'newest':
        default:
          return parseDate(b.joinedAt) - parseDate(a.joinedAt);
      }
    });
  }, [state.users, state.withdrawals, state.submissions, userFilter, userSearch, userSort]);

  const inspectedUser: UserAccount | null = useMemo(() => {
    if (!inspectUid) return null;
    return state.users.find((u) => u.id === inspectUid) || null;
  }, [inspectUid, state.users]);

  const copyText = async (txt: string, label: string): Promise<boolean> => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(txt);
      } else {
        const ta = document.createElement('textarea');
        ta.value = txt;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      onToast(`${label} copied`);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = txt;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        onToast(`${label} copied`);
        return true;
      } catch {
        onToast(`Could not copy ${label}`);
        return false;
      }
    }
  };

  const maskEmail = (raw?: string) => {
    if (!raw) return '—';
    const str = String(raw).trim();
    const atIdx = str.indexOf('@');
    if (atIdx <= 0) {
      return str.length <= 4 ? str : `${str.slice(0, 4)}${'*'.repeat(Math.max(4, str.length - 4))}`;
    }
    const local = str.slice(0, atIdx);
    const domain = str.slice(atIdx);
    if (local.length <= 4) return `${local}${'*'.repeat(4)}${domain}`;
    return `${local.slice(0, 4)}${'*'.repeat(local.length - 4)}${domain}`;
  };

  const openSubDrawer = (sub: TaskSubmission) => {
    setActiveSub(sub);
    setRevealDrawerEmail(false);
    setRevealDrawerPw(false);
    setRevealVaultPwDrawer(false);
    setCopiedEmail(false);
    setCopiedPw(false);
    setPendingVerifyMode(sub.reviewPhone ? 'phone' : 'web');
    // Default Pending Gmail task approval credit to ₹14 minimum (never ₹35 highest or ₹10 below floor)
    if (sub.status === 'Pending' && sub.taskCode === 'smart_gmail') {
      const taskDef = state.tasks.find((t) => t.code === 'smart_gmail');
      const minAmt = Math.max(14, taskDef?.minReward || 14);
      setDrawerCredit(String(minAmt));
    } else {
      setDrawerCredit(String(sub.creditedAmount ?? sub.amount));
    }
    setDrawerRemark(sub.adminRemark || '');
    setPhonePickerOpen(false);
    if (sub.reviewPhone && REVIEW_PHONE_PRESETS.includes(sub.reviewPhone)) {
      setSelectedReviewPhone(sub.reviewPhone);
      setCustomReviewPhone('');
    } else if (sub.reviewPhone) {
      setSelectedReviewPhone('Other / Custom');
      setCustomReviewPhone(sub.reviewPhone);
    } else {
      setSelectedReviewPhone('Redmi Note 7');
      setCustomReviewPhone('');
    }
  };

  const toggleUserSelection = (uid: string) => {
    setSelectedUserIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const navigate = (nextTab: AdminTab) => {
    setTab(nextTab);
    setMobileMenuOpen(false);
    if (nextTab === 'special_login') setSpecialDraft(specialConfig);
    if (nextTab === 'telegram') setTgDraft(telegramSettings);
  };

  const handleSaveTaskForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskDraft.title.trim()) {
      onToast('Task title is required');
      return;
    }
    const normalized = normalizeTaskDefinition(taskDraft, stepsText);
    onSaveTask(normalized);
    setTaskDraft({ ...EMPTY_TASK });
    setStepsText(EMPTY_TASK.steps.join('\n'));
    setTab('tasks_list');
  };

  const handleSaveWorkerForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!workerDraft.name.trim() || !workerDraft.email.trim()) {
      onToast('Worker name and email are required');
      return;
    }
    onSaveWorker({
      ...workerDraft,
      uid: workerDraft.uid || `WRK-${Date.now()}`,
    });
    setWorkerDraft({
      uid: '',
      name: '',
      email: '',
      role: 'Junior Verifier',
      status: 'active',
      canFullInspect: false,
      canViewUsers: false,
      createdAt: '',
    });
    setTab('workers_roster');
  };

  const handleDownloadReportCsv = () => {
    let rows: string[][] = [];
    if (reportKind === 'submissions') {
      rows = [
        ['ID', 'User', 'Task', 'Email', 'Amount', 'Status', 'Submitted At'],
        ...state.submissions
          .filter((s) => (reportStatus === 'all' || s.status === reportStatus) && (reportMember === 'all' || s.userId === reportMember))
          .map((s) => [s.id, s.userName, s.taskTitle, s.submittedEmail || '', String(s.creditedAmount ?? s.amount), s.status, s.submittedAt]),
      ];
    } else if (reportKind === 'withdrawals') {
      rows = [
        ['ID', 'User', 'Method', 'Destination', 'Amount', 'Status', 'Requested At'],
        ...state.withdrawals
          .filter((w) => (reportStatus === 'all' || w.status === reportStatus) && (reportMember === 'all' || w.userId === reportMember))
          .map((w) => [w.id, w.userName, w.method, w.destination, String(w.amount), w.status, w.requestedAt]),
      ];
    } else {
      rows = [
        ['Gmail (User ID)', 'Name', 'Status', 'Balance', 'Total Earned', 'Gmails', 'Joined'],
        ...state.users.map((u) => [u.email || u.phone || u.appId, u.name, u.status || 'active', String(u.balance), String(u.totalEarned), String(u.verifiedGmails), u.joinedAt]),
      ];
    }
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `onlineearning_${reportKind}_report.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Report CSV exported');
  };

  const SidebarContent = (
    <nav className="p-2.5 space-y-1 text-xs">
      <button
        type="button"
        onClick={() => navigate('overview')}
        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'overview'
            ? 'bg-[#0284C7] text-white'
            : 'hover:bg-[#030a17] dark:hover:bg-slate-800'
        }`}
      >
        <LayoutDashboard className="w-4 h-4 shrink-0" />
        Overview
      </button>

      {/* Task Manager Accordion */}
      <div>
        <button
          type="button"
          onClick={() => toggleTree('tasks')}
          className="w-full flex items-center justify-between px-3 py-2 rounded font-semibold hover:bg-[#030a17] dark:hover:bg-slate-800 cursor-pointer"
        >
          <span className="flex items-center gap-2.5">
            <Layers className="w-4 h-4 shrink-0" /> Task Manager
          </span>
          {openTree === 'tasks' ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>
        {openTree === 'tasks' && (
          <div className="pl-7 pr-1 py-1 space-y-0.5">
            <button
              type="button"
              onClick={() => navigate('tasks_create')}
              className={`w-full text-left px-2.5 py-1.5 rounded cursor-pointer ${
                tab === 'tasks_create'
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-300 font-bold'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-[#030a17] dark:hover:bg-slate-800'
              }`}
            >
              Create / Edit Task
            </button>
            <button
              type="button"
              onClick={() => navigate('tasks_list')}
              className={`w-full text-left px-2.5 py-1.5 rounded cursor-pointer ${
                tab === 'tasks_list'
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-300 font-bold'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-[#030a17] dark:hover:bg-slate-800'
              }`}
            >
              Active &amp; Inactive Tasks ({state.tasks.length})
            </button>
          </div>
        )}
      </div>

      {/* Verifications Accordion (Status + Category Tree) */}
      <div>
        <button
          type="button"
          onClick={() => toggleTree('submissions')}
          className="w-full flex items-center justify-between px-3 py-2 rounded font-semibold hover:bg-[#030a17] dark:hover:bg-slate-800 cursor-pointer"
        >
          <span className="flex items-center gap-2.5">
            <ClipboardCheck className="w-4 h-4 shrink-0" /> Verifications
            {pendingSubs.length > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-bold tabular-nums">
                {pendingSubs.length}
              </span>
            )}
          </span>
          {openTree === 'submissions' ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>
        {openTree === 'submissions' && (
          <div className="pl-7 pr-1 py-1 space-y-1">
            <div className="text-[10px] uppercase tracking-wider text-slate-400 px-2 pt-0.5">Status</div>
            {(['all', 'Pending', 'Approved', 'Rejected'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setSubStatusFilter(st);
                  navigate('submissions');
                }}
                className={`w-full text-left px-2.5 py-1 rounded cursor-pointer ${
                  tab === 'submissions' && subStatusFilter === st
                    ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-300 font-bold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-[#030a17] dark:hover:bg-slate-800'
                }`}
              >
                {st === 'all' ? 'All Statuses' : st}
              </button>
            ))}
            <div className="text-[10px] uppercase tracking-wider text-slate-400 px-2 pt-1.5">Category</div>
            {(
              [
                ['all', 'All Categories'],
                ['smart_gmail', 'Gmail'],
                ['whatsapp_share', 'WhatsApp'],
                ['survey_link', 'Earn More'],
                ['instagram_video', 'Instagram/Video'],
                ['image_task', 'Image Tasks'],
                ['special_login', 'Special Login'],
              ] as const
            ).map(([catKey, label]) => (
              <button
                key={catKey}
                type="button"
                onClick={() => {
                  setSubCatFilter(catKey);
                  navigate('submissions');
                }}
                className={`w-full text-left px-2.5 py-1 rounded cursor-pointer ${
                  tab === 'submissions' && subCatFilter === catKey
                    ? 'bg-[#0D9488]/15 text-[#0D9488] dark:text-teal-300 font-bold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-[#030a17] dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Withdrawals Accordion */}
      <div>
        <button
          type="button"
          onClick={() => toggleTree('withdrawals')}
          className="w-full flex items-center justify-between px-3 py-2 rounded font-semibold hover:bg-[#030a17] dark:hover:bg-slate-800 cursor-pointer"
        >
          <span className="flex items-center gap-2.5">
            <Wallet className="w-4 h-4 shrink-0" /> Withdrawals
            {pendingWds.length > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-rose-500 text-white text-[10px] font-bold tabular-nums">
                {pendingWds.length}
              </span>
            )}
          </span>
          {openTree === 'withdrawals' ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>
        {openTree === 'withdrawals' && (
          <div className="pl-7 pr-1 py-1 space-y-0.5">
            {(
              [
                ['Pending', 'Pending'],
                ['Paid', 'Approved / Paid'],
                ['Rejected', 'Rejected'],
                ['all', 'All Requests'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setWdFilter(k);
                  navigate('withdrawals');
                }}
                className={`w-full text-left px-2.5 py-1.5 rounded cursor-pointer ${
                  tab === 'withdrawals' && wdFilter === k
                    ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-300 font-bold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-[#030a17] dark:hover:bg-slate-800'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Registered Users Accordion */}
      <div>
        <button
          type="button"
          onClick={() => toggleTree('users')}
          className="w-full flex items-center justify-between px-3 py-2 rounded font-semibold hover:bg-[#030a17] dark:hover:bg-slate-800 cursor-pointer"
        >
          <span className="flex items-center gap-2.5">
            <Users className="w-4 h-4 shrink-0" /> Registered Users
          </span>
          {openTree === 'users' ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>
        {openTree === 'users' && (
          <div className="pl-7 pr-1 py-1 space-y-0.5">
            {(
              [
                ['all', 'All Members'],
                ['active', 'Active'],
                ['pending_review', 'Pending Review'],
                ['suspended', 'Suspended'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setUserFilter(k);
                  navigate('users');
                }}
                className={`w-full text-left px-2.5 py-1.5 rounded cursor-pointer ${
                  tab === 'users' && userFilter === k
                    ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-300 font-bold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-[#030a17] dark:hover:bg-slate-800'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => navigate('complaints')}
        className={`w-full flex items-center justify-between px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'complaints'
            ? 'bg-[#0284C7] text-white'
            : 'hover:bg-[#030a17] dark:hover:bg-slate-800'
        }`}
      >
        <span className="flex items-center gap-2.5">
          <MessageSquare className="w-4 h-4 shrink-0" /> Complaints &amp; Notices
        </span>
        {openTickets.length > 0 && (
          <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-bold">
            {openTickets.length}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => navigate('affiliate')}
        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'affiliate'
            ? 'bg-[#0284C7] text-white'
            : 'hover:bg-[#030a17] dark:hover:bg-slate-800'
        }`}
      >
        <Video className="w-4 h-4 shrink-0" /> Affiliate
      </button>

      <button
        type="button"
        onClick={() => navigate('referrals')}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'referrals'
            ? 'bg-emerald-600 text-white'
            : 'text-emerald-300 hover:bg-emerald-500/15'
        }`}
      >
        <span className="inline-flex items-center gap-2.5">
          <GitBranch className="w-4 h-4 shrink-0" /> Referral Tree (3-Lvl)
        </span>
        {pendingReferralCount > 0 && (
          <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-bold">
            {pendingReferralCount}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => navigate('bonuses')}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'bonuses'
            ? 'bg-indigo-600 text-white'
            : 'text-indigo-300 hover:bg-indigo-500/15'
        }`}
      >
        <span className="inline-flex items-center gap-2.5">
          <Gift className="w-4 h-4 shrink-0" /> Bonus Program
        </span>
        {pendingBonusClaimsCount > 0 && (
          <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-bold">
            {pendingBonusClaimsCount}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => navigate('buyers')}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'buyers'
            ? 'bg-emerald-600 text-white'
            : 'text-emerald-300 hover:bg-emerald-500/15'
        }`}
      >
        <span className="inline-flex items-center gap-2.5">
          <ShoppingBag className="w-4 h-4 shrink-0" /> Gmail Buyers
        </span>
        {pendingBuyersCount > 0 && (
          <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-bold">
            {pendingBuyersCount}
          </span>
        )}
      </button>

      {/* Staff / Workers Accordion */}
      <div>
        <button
          type="button"
          onClick={() => toggleTree('workers')}
          className="w-full flex items-center justify-between px-3 py-2 rounded font-semibold hover:bg-[#030a17] dark:hover:bg-slate-800 cursor-pointer"
        >
          <span className="flex items-center gap-2.5">
            <UserCheck className="w-4 h-4 shrink-0" /> Staff / Workers
          </span>
          {openTree === 'workers' ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>
        {openTree === 'workers' && (
          <div className="pl-7 pr-1 py-1 space-y-0.5">
            <button
              type="button"
              onClick={() => navigate('workers_create')}
              className={`w-full text-left px-2.5 py-1.5 rounded cursor-pointer ${
                tab === 'workers_create'
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-300 font-bold'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-[#030a17] dark:hover:bg-slate-800'
              }`}
            >
              Create Staff
            </button>
            <button
              type="button"
              onClick={() => navigate('workers_roster')}
              className={`w-full text-left px-2.5 py-1.5 rounded cursor-pointer ${
                tab === 'workers_roster'
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-300 font-bold'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-[#030a17] dark:hover:bg-slate-800'
              }`}
            >
              Staff Roster ({workers.length})
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => navigate('telegram')}
        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'telegram'
            ? 'bg-[#0284C7] text-white'
            : 'hover:bg-[#030a17] dark:hover:bg-slate-800'
        }`}
      >
        <Bot className="w-4 h-4 shrink-0" /> Telegram Hub
      </button>

      <button
        type="button"
        onClick={() => navigate('special_login')}
        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'special_login'
            ? 'bg-[#0284C7] text-white'
            : 'hover:bg-[#030a17] dark:hover:bg-slate-800 text-amber-700 dark:text-amber-300'
        }`}
      >
        <Star className="w-4 h-4 shrink-0" /> Special Login Task
      </button>

      <button
        type="button"
        onClick={() => navigate('settings')}
        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'settings'
            ? 'bg-[#0284C7] text-white'
            : 'hover:bg-[#030a17] dark:hover:bg-slate-800'
        }`}
      >
        <Settings className="w-4 h-4 shrink-0" /> Settings
      </button>

      <button
        type="button"
        onClick={() => navigate('flags')}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'flags'
            ? 'bg-[#0284C7] text-white'
            : 'hover:bg-[#030a17] dark:hover:bg-slate-800'
        }`}
      >
        <span className="inline-flex items-center gap-2.5">
          <ShieldAlert className="w-4 h-4 shrink-0 text-rose-400" /> Flags &amp; Alerts
        </span>
        {flagSummary.totalFlags > 0 && (
          <span className="px-1.5 py-0.5 rounded bg-rose-500 text-white text-[10px] font-bold">
            {flagSummary.totalFlags}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => navigate('warnings')}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'warnings'
            ? 'bg-[#0284C7] text-white'
            : 'hover:bg-[#030a17] dark:hover:bg-slate-800'
        }`}
      >
        <span className="inline-flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" /> Warnings
        </span>
        {flagSummary.warnedUsers.length > 0 && (
          <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-bold">
            {flagSummary.warnedUsers.length}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => navigate('recycle')}
        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'recycle'
            ? 'bg-[#0284C7] text-white'
            : 'hover:bg-[#030a17] dark:hover:bg-slate-800'
        }`}
      >
        <Trash2 className="w-4 h-4 shrink-0" /> Recycle ({recycleItems.length})
      </button>

      <button
        type="button"
        onClick={() => navigate('reports')}
        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'reports'
            ? 'bg-[#0284C7] text-white'
            : 'hover:bg-[#030a17] dark:hover:bg-slate-800'
        }`}
      >
        <FileText className="w-4 h-4 shrink-0" /> Admin Reports
      </button>

      <button
        type="button"
        onClick={() => navigate('apk_testing')}
        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'apk_testing'
            ? 'bg-emerald-600 text-white'
            : 'text-emerald-300 hover:bg-emerald-500/15'
        }`}
      >
        <Smartphone className="w-4 h-4 shrink-0" /> APK &amp; Testing
      </button>

      <button
        type="button"
        onClick={() => navigate('payment_dashboard')}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'payment_dashboard'
            ? 'bg-emerald-600 text-white'
            : 'text-emerald-300 hover:bg-emerald-500/15'
        }`}
      >
        <span className="inline-flex items-center gap-2.5">
          <Wallet className="w-4 h-4 shrink-0" /> Payments Dashboard
        </span>
        {(state.buyerOrders || []).filter((o) => o.status === 'Pending').length > 0 && (
          <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-bold">
            {(state.buyerOrders || []).filter((o) => o.status === 'Pending').length}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => navigate('payment_testing')}
        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'payment_testing'
            ? 'bg-indigo-600 text-white'
            : 'text-indigo-300 hover:bg-indigo-500/15'
        }`}
      >
        <Wallet className="w-4 h-4 shrink-0" /> Payment Gateway Testing
      </button>

      <button
        type="button"
        onClick={() => navigate('finger_setup')}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded font-semibold cursor-pointer ${
          tab === 'finger_setup'
            ? 'bg-emerald-600 text-white'
            : 'text-emerald-300 hover:bg-emerald-500/15'
        }`}
      >
        <span className="inline-flex items-center gap-2.5">
          <Fingerprint className="w-4 h-4 shrink-0" /> Finger Verification Setup
        </span>
        {bioConfig?.enforceOnLogin && (
          <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-200 text-[10px] font-bold">
            ON
          </span>
        )}
      </button>

      {/* Quick Tools & Downloads (Moved from Header into 3-Line Menu) */}
      <div className="pt-3 mt-3 border-t border-sky-400/20 space-y-1.5">
        <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-sky-400/80">
          Quick Tools &amp; APKs
        </div>

        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setEmailTesterSeed('');
            setEmailTesterOpen(true);
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded font-semibold text-slate-200 hover:bg-[#030a17] dark:hover:bg-slate-800 border border-sky-400/20 cursor-pointer transition-colors"
          title="Email Format Tester"
        >
          <MailSearch className="w-4 h-4 shrink-0 text-sky-300" /> Email Tester
        </button>

        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setBroadcastOpen(true);
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded font-semibold text-purple-200 bg-purple-600/15 hover:bg-purple-600/30 border border-purple-400/30 cursor-pointer transition-colors"
          title="Broadcast instant announcement to all users"
        >
          <Bell className="w-4 h-4 shrink-0 text-purple-300" /> Broadcast Notice
        </button>

        <a
          href="https://onlineearning-portal.onrender.com"
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setMobileMenuOpen(false)}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded font-bold text-teal-200 bg-teal-600/15 hover:bg-teal-600/30 border border-teal-400/35 transition-colors"
          title="Open Live Render Web Portal"
        >
          <ExternalLink className="w-4 h-4 shrink-0 text-teal-300" /> Render Web Portal
        </a>

        <a
          href="https://onlineearning-portal.onrender.com/admin"
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setMobileMenuOpen(false)}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded font-bold text-cyan-200 bg-cyan-600/15 hover:bg-cyan-600/30 border border-cyan-400/35 transition-colors"
          title="Open Live Render Admin Portal"
        >
          <ExternalLink className="w-4 h-4 shrink-0 text-cyan-300" /> Render Admin Portal
        </a>

        <a
          href={`https://github.com/onlineearningcv/onlineearning/releases/download/latest-apk/OnlineEarning_${PORTAL_CONFIG.userApkVersion}.apk`}
          download={`OnlineEarning_${PORTAL_CONFIG.userApkVersion}.apk`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setMobileMenuOpen(false)}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded font-bold text-emerald-200 bg-emerald-600/15 hover:bg-emerald-600/30 border border-emerald-400/35 transition-colors"
          title={`Download User Android APK (${PORTAL_CONFIG.userApkVersion})`}
        >
          <Download className="w-4 h-4 shrink-0 text-emerald-300" /> User APK ({PORTAL_CONFIG.userApkVersion})
        </a>

        <a
          href={`https://github.com/onlineearningcv/onlineearning/releases/download/latest-admin-apk/OnlineEarningAdmin_${PORTAL_CONFIG.adminApkVersion}.apk`}
          download={`OnlineEarningAdmin_${PORTAL_CONFIG.adminApkVersion}.apk`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setMobileMenuOpen(false)}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded font-bold text-sky-200 bg-sky-600/15 hover:bg-sky-600/30 border border-sky-400/35 transition-colors"
          title={`Download Admin Android APK (${PORTAL_CONFIG.adminApkVersion})`}
        >
          <Download className="w-4 h-4 shrink-0 text-sky-300" /> Admin APK ({PORTAL_CONFIG.adminApkVersion})
        </a>

        <a
          href={`https://github.com/onlineearningcv/onlineearning/releases/download/latest-buyer-apk/OnlineEarningBuyer_${PORTAL_CONFIG.buyerApkVersion}.apk`}
          download={`OnlineEarningBuyer_${PORTAL_CONFIG.buyerApkVersion}.apk`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setMobileMenuOpen(false)}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded font-bold text-indigo-200 bg-indigo-600/15 hover:bg-indigo-600/30 border border-indigo-400/35 transition-colors"
          title={`Download Buyer Android APK (${PORTAL_CONFIG.buyerApkVersion})`}
        >
          <Download className="w-4 h-4 shrink-0 text-indigo-300" /> Buyer APK ({PORTAL_CONFIG.buyerApkVersion})
        </a>

        <button
          type="button"
          onClick={() => navigate('reports')}
          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded font-semibold cursor-pointer border transition-colors ${
            tab === 'reports'
              ? 'bg-[#0284C7] text-white border-sky-400'
              : 'text-slate-200 hover:bg-[#030a17] dark:hover:bg-slate-800 border-sky-400/20'
          }`}
          title="Admin Reports & PDF Export"
        >
          <Printer className="w-4 h-4 shrink-0 text-sky-300" /> PDF Reports
        </button>
      </div>

      <div className="pt-3 mt-3 border-t border-sky-400/15 space-y-1.5">
        {onPreviewUserExperience && (
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onPreviewUserExperience();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded font-bold text-indigo-200 bg-indigo-600/20 hover:bg-indigo-600 hover:text-white border border-indigo-400/40 cursor-pointer transition-colors"
            title="Inspect live User Experience without leaving Admin session"
          >
            <Eye className="w-4 h-4 shrink-0" /> Preview User App UI
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            onBackToUser();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded font-semibold text-slate-200 hover:bg-[#030a17] border border-sky-400/20 cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" /> Switch to User Desk
        </button>
        {bioConfig?.enforceOnLogin && onLockAdmin && (
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onLockAdmin();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded font-bold text-amber-300 bg-amber-500/15 hover:bg-amber-600 hover:text-white border border-amber-400/35 cursor-pointer transition-colors"
          >
            <Lock className="w-4 h-4 shrink-0" /> Lock App (Finger)
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            onLogout();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded font-bold text-rose-300 bg-rose-600/15 hover:bg-rose-600 hover:text-white border border-rose-500/35 cursor-pointer transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0" /> Admin Logout
        </button>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#030a17] dark:bg-[#060d1b] text-white dark:text-slate-100 flex flex-col">
      {/* Sticky Command Center Header */}
      <header className="sticky top-0 z-30 h-14 bg-[#060d1b] dark:bg-slate-950/95 border-b border-sky-400/25 dark:border-sky-400/20 px-3 sm:px-5 flex items-center justify-between gap-3 backdrop-blur-md">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="lg:hidden p-2 rounded border border-sky-400/30 bg-[#0b182f] hover:bg-sky-500/20 text-sky-200 cursor-pointer shrink-0"
            aria-label="Open admin 3-line menu"
            title="Open Admin Menu (Tester, Broadcast, APKs, PDF)"
          >
            <Menu className="w-4 h-4" />
          </button>
          <div className="gpe-brand-logo-slot shrink-0">
            <BrandMark className="h-9 w-auto" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm text-white leading-tight truncate">OnlineEarning Admin</div>
            <div className="text-[10px] text-slate-400 truncate mt-0.5">
              Command Center • {state.settings.appVersion}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSensitiveData((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded border text-xs font-bold cursor-pointer transition-colors ${
              showSensitiveData
                ? 'border-emerald-400/50 bg-emerald-600/20 text-emerald-200 hover:bg-emerald-600/35'
                : 'border-amber-400/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/35'
            }`}
            title={showSensitiveData ? 'Hide Money & Sensitive Details (XXXXXX)' : 'View Money & Sensitive Details'}
          >
            {showSensitiveData ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{showSensitiveData ? 'Hide Data' : 'View Data'}</span>
          </button>

          {onPreviewUserExperience && (
            <button
              type="button"
              onClick={onPreviewUserExperience}
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-indigo-400/45 bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-200 text-xs font-bold cursor-pointer"
              title="Preview live User Experience without installing user APK"
            >
              <Eye className="w-3.5 h-3.5" /> Preview User UI
            </button>
          )}

          <button
            type="button"
            onClick={onBackToUser}
            className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 text-xs font-semibold hover:bg-[#030a17] dark:hover:bg-slate-800 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> User Desk
          </button>

          <a
            href="https://onlineearning-portal.onrender.com"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-teal-400/40 bg-teal-600/20 hover:bg-teal-600/35 text-teal-200 text-xs font-bold"
            title="Open Render Web Portal (https://onlineearning-portal.onrender.com)"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Render Web
          </a>

          <a
            href="https://onlineearning-portal.onrender.com/admin"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-cyan-400/40 bg-cyan-600/20 hover:bg-cyan-600/35 text-cyan-200 text-xs font-bold"
            title="Open Render Admin Portal (https://onlineearning-portal.onrender.com/admin)"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Render Admin
          </a>

          <button
            type="button"
            onClick={onGoPublic}
            className="hidden md:inline-flex items-center px-2.5 py-1.5 rounded bg-[#0284C7] text-white text-xs font-bold cursor-pointer"
          >
            Site
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-rose-500/50 bg-rose-600/20 hover:bg-rose-600 text-rose-200 hover:text-white text-xs font-bold cursor-pointer transition-colors"
            title="Logout Admin & open Admin Login Portal"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Logout</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* Desktop Accordion Sidebar */}
        <aside className="hidden lg:block w-60 shrink-0 bg-[#060d1b] dark:bg-slate-950/70 border-r border-sky-400/25 dark:border-sky-400/15 overflow-y-auto">
          {SidebarContent}
        </aside>

        {/* Mobile Drawer Sidebar */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 lg:hidden flex">
            <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
            <aside className="relative w-64 max-w-[85vw] bg-[#060d1b] dark:bg-slate-950 h-full overflow-y-auto border-r border-sky-400/25 dark:border-slate-800">
              <div className="p-3 border-b border-sky-400/25 dark:border-slate-800 flex items-center justify-between">
                <span className="font-bold text-sm">Admin Menu</span>
                <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              {SidebarContent}
            </aside>
          </div>
        )}

        {/* Main Content Panel */}
        <main className="flex-1 p-4 sm:p-6 overflow-y-auto pb-24 space-y-5">
          {/* 1. OVERVIEW */}
          {tab === 'overview' && (
            <div className="space-y-5">
              {/* Platform Statistics Header */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl sm:text-2xl font-extrabold text-white">
                    Platform Statistics
                  </h1>
                  <p className="text-xs text-slate-300">
                    Realtime system overview, financial accounting &amp; member activity.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSensitiveData((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                      showSensitiveData
                        ? 'border-emerald-400/45 bg-emerald-600/20 text-emerald-200'
                        : 'border-amber-400/45 bg-amber-500/20 text-amber-200'
                    }`}
                  >
                    {showSensitiveData ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    <span>{showSensitiveData ? 'Hide Money & Details' : 'View Money & Details'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onSeedDefaults}
                    className="px-3 py-2 rounded-lg border border-sky-400/30 bg-[#060d1b] text-xs font-semibold hover:bg-sky-950/40 cursor-pointer"
                  >
                    Seed Defaults
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('submissions')}
                    className="px-4 py-2 rounded-lg bg-[#0284C7] hover:bg-sky-500 text-white text-xs font-bold cursor-pointer shadow-md"
                  >
                    Review Task Submissions →
                  </button>
                </div>
              </div>

              {/* 5-Card Category-wise Payment & Task Hisab */}
              <section className="rounded-xl border border-sky-400/25 bg-[#060d1b] p-4 sm:p-5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                    Category-Wise Payment &amp; Task Hisab
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[10px] font-bold uppercase tracking-wider">
                    Live Synchronized
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  {[
                    {
                      lbl: 'TOTAL PAID OUT',
                      val: maskMoney(hisab.totalPaidOut),
                      sub: `${maskCount(state.withdrawals.filter((w) => w.status === 'Paid').length)} payouts settled`,
                      dot: 'bg-emerald-400',
                      border: 'border-t-emerald-400',
                    },
                    {
                      lbl: 'GMAIL PAID',
                      val: maskMoney(hisab.gmailPaid),
                      sub: `${maskCount(state.submissions.filter((s) => s.status === 'Approved' && s.taskCode === 'smart_gmail').length)} tasks`,
                      dot: 'bg-sky-400',
                      border: 'border-t-sky-400',
                    },
                    {
                      lbl: 'WHATSAPP PAID',
                      val: maskMoney(hisab.waPaid),
                      sub: `${maskCount(state.submissions.filter((s) => s.status === 'Approved' && s.taskCode === 'whatsapp_share').length)} tasks`,
                      dot: 'bg-teal-400',
                      border: 'border-t-teal-400',
                    },
                    {
                      lbl: 'OTHER / VIDEO PAID',
                      val: maskMoney(hisab.otherPaid),
                      sub: `${maskCount(state.submissions.filter((s) => s.status === 'Approved' && s.taskCode !== 'smart_gmail' && s.taskCode !== 'whatsapp_share').length)} tasks`,
                      dot: 'bg-purple-400',
                      border: 'border-t-purple-400',
                    },
                    {
                      lbl: 'PENDING QUEUE',
                      val: maskMoney(hisab.pendingTotal),
                      sub: `${maskCount(pendingSubs.length)} tasks to review`,
                      dot: 'bg-amber-400',
                      border: 'border-t-amber-400',
                    },
                  ].map((card) => (
                    <div
                      key={card.lbl}
                      className={`rounded-lg border border-sky-400/20 border-t-2 ${card.border} bg-[#030a17] p-3.5 space-y-1.5`}
                    >
                      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-300">
                        <span className={`w-2 h-2 rounded-full ${card.dot}`} />
                        <span>{card.lbl}</span>
                      </div>
                      <div className="text-xl font-extrabold text-white tabular-nums">{card.val}</div>
                      <div className="text-[11px] text-slate-300">{card.sub}</div>
                    </div>
                  ))}
                </div>
              </section>

              {/* 4 Centered KPI Stat Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                {[
                  { label: 'Registered Users', val: maskCount(state.users.length), cls: 'text-sky-400' },
                  { label: 'Pending Submissions', val: maskCount(pendingSubs.length), cls: 'text-amber-400' },
                  { label: 'Pending Withdrawals', val: maskCount(pendingWds.length), cls: 'text-rose-400' },
                  { label: 'Total Paid Out', val: maskMoney(hisab.totalPaidOut), cls: 'text-emerald-400' },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="rounded-xl border border-sky-400/25 border-t-2 border-t-amber-400/80 bg-[#060d1b] p-5 text-center space-y-1"
                  >
                    <div className={`text-3xl font-extrabold tabular-nums ${kpi.cls}`}>{kpi.val}</div>
                    <div className="text-xs font-semibold text-slate-300">{kpi.label}</div>
                  </div>
                ))}
              </div>

              {/* Quick Navigation Control Panel */}
              <section className="rounded-xl border border-sky-400/25 bg-[#060d1b] p-4 sm:p-5 space-y-3">
                <h2 className="text-sm font-bold text-white">Quick Navigation</h2>
                <div className="flex flex-wrap gap-2.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => navigate('tasks_create')}
                    className="px-4 py-2 rounded-lg bg-[#0284C7] hover:bg-sky-500 text-white cursor-pointer"
                  >
                    + Create / Edit Tasks
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('telegram')}
                    className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-600 text-white cursor-pointer"
                  >
                    Telegram Bot &amp; Community
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('flags')}
                    className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
                  >
                    Flags &amp; Alerts ({flagSummary.totalFlags})
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('warnings')}
                    className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer"
                  >
                    Warnings ({flagSummary.warnedUsers.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('submissions')}
                    className="px-4 py-2 rounded-lg border border-sky-400/30 bg-[#030a17] hover:bg-sky-950/50 text-white cursor-pointer"
                  >
                    Review Task Submissions
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('withdrawals')}
                    className="px-4 py-2 rounded-lg border border-sky-400/30 bg-[#030a17] hover:bg-sky-950/50 text-white cursor-pointer"
                  >
                    Process UPI Withdrawals
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('complaints')}
                    className="px-4 py-2 rounded-lg border border-sky-400/30 bg-[#030a17] hover:bg-sky-950/50 text-white cursor-pointer"
                  >
                    Review User Complaints ({openTickets.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('users')}
                    className="px-4 py-2 rounded-lg border border-sky-400/30 bg-[#030a17] hover:bg-sky-950/50 text-white cursor-pointer"
                  >
                    Inspect All Users ({state.users.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !state.settings.maintenanceMode;
                      onUpdateSettings({ maintenanceMode: next });
                      onToast(next ? 'Hosting Maintenance: ON (Users paused)' : 'Hosting Status: ON (Live)');
                    }}
                    className={`px-4 py-2 rounded-lg font-bold cursor-pointer ${
                      state.settings.maintenanceMode
                        ? 'bg-rose-600 hover:bg-rose-500 text-white'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    }`}
                  >
                    Hosting: {state.settings.maintenanceMode ? 'OFF (Maintenance)' : 'ON (Live)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBroadcastOpen(true)}
                    className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white cursor-pointer"
                  >
                    Broadcast Notice
                  </button>
                  <a
                    href={`https://github.com/onlineearningcv/onlineearning/releases/download/latest-apk/OnlineEarning_${PORTAL_CONFIG.userApkVersion}.apk`}
                  download={`OnlineEarning_${PORTAL_CONFIG.userApkVersion}.apk`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center gap-1.5"
                  >
                    Download Android APK
                  </a>
                </div>
              </section>
            </div>
          )}

          {/* 2. TASK MANAGER: CREATE / EDIT */}
          {tab === 'tasks_create' && (
            <div className="max-w-2xl oe-theme-card rounded border border-sky-400/25 dark:border-sky-400/20 bg-[#060d1b] dark:bg-slate-900/70 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h1 className="text-lg font-bold">{taskDraft.id ? 'Edit Task' : 'Create New Task'}</h1>
                {taskDraft.id && (
                  <button
                    type="button"
                    onClick={() => {
                      setTaskDraft({ ...EMPTY_TASK });
                      setStepsText(EMPTY_TASK.steps.join('\n'));
                    }}
                    className="text-xs underline cursor-pointer"
                  >
                    New blank task
                  </button>
                )}
              </div>
              <form onSubmit={handleSaveTaskForm} className="space-y-3 text-xs">
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="font-semibold">Task Title</span>
                    <input
                      value={taskDraft.title}
                      onChange={(e) => setTaskDraft((p) => ({ ...p, title: e.target.value }))}
                      placeholder="e.g. Fresh Gmail Micro-Task"
                      className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                      required
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-semibold">Task Code / Category</span>
                    <select
                      value={taskDraft.code}
                      onChange={(e) =>
                        setTaskDraft((p) => ({ ...p, code: e.target.value as TaskDefinition['code'] }))
                      }
                      className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-[#060d1b] dark:bg-slate-900"
                    >
                      <option value="smart_gmail">Gmail (smart_gmail)</option>
                      <option value="special_login">Special Login (special_login)</option>
                      <option value="whatsapp_share">WhatsApp (whatsapp_share)</option>
                      <option value="telegram_join">Telegram Join (telegram_join)</option>
                      <option value="survey_link">Survey / Custom Task (survey_link)</option>
                      <option value="image_task">Image / Screenshot Task (image_task)</option>
                      <option value="instagram_video">Instagram / Video (instagram_video)</option>
                    </select>
                  </label>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="font-semibold">Category Badge Label</span>
                    <input
                      value={taskDraft.category}
                      onChange={(e) => setTaskDraft((p) => ({ ...p, category: e.target.value }))}
                      placeholder="e.g. Daily Survey · Paid Offer"
                      className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-semibold">External / Survey URL (Optional)</span>
                    <input
                      type="url"
                      value={taskDraft.actionUrl || ''}
                      onChange={(e) => setTaskDraft((p) => ({ ...p, actionUrl: e.target.value }))}
                      placeholder="https://example.com/survey"
                      className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <label className="block space-y-1">
                    <span className="font-semibold">Min Reward (₹)</span>
                    <input
                      type="number"
                      value={taskDraft.minReward}
                      onChange={(e) => setTaskDraft((p) => ({ ...p, minReward: Number(e.target.value) }))}
                      className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-semibold">Max Reward (₹)</span>
                    <input
                      type="number"
                      value={taskDraft.maxReward}
                      onChange={(e) => setTaskDraft((p) => ({ ...p, maxReward: Number(e.target.value) }))}
                      className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-semibold">Display Label</span>
                    <input
                      value={taskDraft.rewardLabel}
                      onChange={(e) => setTaskDraft((p) => ({ ...p, rewardLabel: e.target.value }))}
                      placeholder="₹14–₹35"
                      className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="font-semibold">Short Description</span>
                  <input
                    value={taskDraft.shortDesc}
                    onChange={(e) => setTaskDraft((p) => ({ ...p, shortDesc: e.target.value }))}
                    className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-semibold">Instructions</span>
                  <textarea
                    rows={3}
                    value={taskDraft.instructions || ''}
                    onChange={(e) => setTaskDraft((p) => ({ ...p, instructions: e.target.value }))}
                    className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-semibold">Steps (one per line)</span>
                  <textarea
                    rows={3}
                    value={stepsText}
                    onChange={(e) => setStepsText(e.target.value)}
                    className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-semibold">Proof Input Prompt (Optional)</span>
                  <input
                    value={taskDraft.proofLabel || ''}
                    onChange={(e) => setTaskDraft((p) => ({ ...p, proofLabel: e.target.value }))}
                    placeholder="e.g. Survey Completion Code or Screenshot Caption"
                    className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                  />
                </label>

                <div className="flex flex-wrap items-center gap-5">
                  <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={taskDraft.active}
                      onChange={(e) => setTaskDraft((p) => ({ ...p, active: e.target.checked }))}
                    />
                    Publish Active (visible to users)
                  </label>
                  <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(taskDraft.requiresScreenshot)}
                      onChange={(e) =>
                        setTaskDraft((p) => ({ ...p, requiresScreenshot: e.target.checked }))
                      }
                    />
                    Require Screenshot Proof
                  </label>
                </div>

                <div className="pt-2 flex gap-2">
                  <button
                    type="submit"
                    className="px-4 py-2 rounded bg-[#0284C7] text-white font-bold cursor-pointer"
                  >
                    {taskDraft.active ? 'Publish / Save Task' : 'Save as Paused'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* 3. TASK MANAGER: ACTIVE & PAUSED LIST */}
          {tab === 'tasks_list' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="text-lg font-bold flex items-center gap-2">
                  <ListChecks className="w-5 h-5" /> Active &amp; Paused Tasks ({state.tasks.length})
                </h1>
                <div className="flex flex-wrap items-center gap-2">
                  {(['all', 'active', 'paused'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setTaskStatusFilter(f)}
                      className={`px-2.5 py-1 rounded text-xs font-bold capitalize cursor-pointer border ${
                        taskStatusFilter === f
                          ? 'bg-[#0284C7] text-white border-sky-400'
                          : 'border-sky-400/25 text-slate-300'
                      }`}
                    >
                      {f} (
                      {f === 'all'
                        ? state.tasks.length
                        : f === 'active'
                        ? state.tasks.filter((x) => x.active).length
                        : state.tasks.filter((x) => !x.active).length}
                      )
                    </button>
                  ))}
                  {onPreviewUserExperience && (
                    <button
                      type="button"
                      onClick={onPreviewUserExperience}
                      className="px-3 py-1.5 rounded border border-indigo-400/45 bg-indigo-600/20 text-indigo-200 text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" /> Inspect User View
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setTaskDraft({ ...EMPTY_TASK });
                      setStepsText(EMPTY_TASK.steps.join('\n'));
                      setTab('tasks_create');
                    }}
                    className="px-3 py-1.5 rounded bg-[#0284C7] text-white text-xs font-bold cursor-pointer"
                  >
                    + Create Task
                  </button>
                </div>
              </div>
              <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
                {state.tasks
                  .filter((t) =>
                    taskStatusFilter === 'all'
                      ? true
                      : taskStatusFilter === 'active'
                      ? t.active
                      : !t.active
                  )
                  .map((t) => (
                    <div
                      key={t.id}
                      className="oe-theme-card rounded border border-sky-400/25 dark:border-sky-400/20 bg-[#060d1b] dark:bg-slate-900/70 p-4 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-sm">{t.title}</span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              t.active
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                : 'bg-amber-900/40 text-amber-200 border border-amber-400/35'
                            }`}
                          >
                            {t.active ? 'Published' : 'Paused'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1">
                          {t.category} • {t.code} • {t.rewardLabel}
                        </div>
                        <p className="text-xs text-slate-300 mt-2">{t.shortDesc}</p>
                        {t.instructions && (
                          <p className="text-[11px] text-sky-300/90 mt-1.5 line-clamp-2">
                            Details: {t.instructions}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-800 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setTaskDraft(t);
                            setStepsText(t.steps.join('\n'));
                            setTab('tasks_create');
                          }}
                          className="px-2.5 py-1 rounded border border-sky-400/25 font-semibold cursor-pointer hover:bg-sky-950/40"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onSaveTask({ ...t, active: !t.active })}
                          className={`px-2.5 py-1 rounded border font-semibold cursor-pointer ${
                            t.active
                              ? 'border-amber-400/40 text-amber-200 hover:bg-amber-950/40'
                              : 'border-emerald-400/40 text-emerald-200 hover:bg-emerald-950/40'
                          }`}
                        >
                          {t.active ? 'Pause' : 'Publish'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTaskDraft({
                              ...t,
                              id: '',
                              title: `${t.title} (Copy)`,
                            });
                            setStepsText(t.steps.join('\n'));
                            setTab('tasks_create');
                          }}
                          className="px-2.5 py-1 rounded border border-sky-400/25 text-sky-200 font-semibold cursor-pointer hover:bg-sky-950/40"
                          title="Duplicate this task (useful for multiple surveys)"
                        >
                          Copy
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTask(t)}
                          className="px-2.5 py-1 rounded text-amber-300 border border-amber-500/35 font-semibold cursor-pointer ml-auto hover:bg-amber-950/40"
                        >
                          Recycle
                        </button>
                        {onPermanentDeleteTask &&
                          (confirmPermDeleteTaskId === t.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                onPermanentDeleteTask(t);
                                setConfirmPermDeleteTaskId(null);
                              }}
                              className="px-2.5 py-1 rounded bg-rose-600 text-white font-bold cursor-pointer"
                            >
                              Confirm Remove
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmPermDeleteTaskId(t.id)}
                              className="px-2.5 py-1 rounded text-rose-400 border border-rose-500/35 font-semibold cursor-pointer hover:bg-rose-950/40"
                            >
                              Remove
                            </button>
                          ))}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* 4. VERIFICATIONS — 4-COLUMN MINI-BOX GRID + RIGHT DRAWER */}
          {tab === 'submissions' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-lg font-bold">
                    Task Verifications ({filteredSubs.length})
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Filter: {subStatusFilter} • Category: {subCatFilter} — Click any mini-box to open the Review Drawer.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onSyncOldPortalData && (
                    <button
                      type="button"
                      onClick={() => onSyncOldPortalData()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-sky-400/35 bg-[#0284C7]/20 hover:bg-[#0284C7]/35 text-xs font-semibold text-sky-200 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Sync Cloud Pending (RTDB)
                    </button>
                  )}
                  <input
                    value={subSearch}
                    onChange={(e) => setSubSearch(e.target.value)}
                    placeholder="Search email, user, ID..."
                    className="px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-[#060d1b] dark:bg-slate-900 text-xs w-60"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { key: 'all', label: 'All', count: state.submissions.length },
                      { key: 'Pending', label: 'Pending', count: state.submissions.filter((s) => s.status === 'Pending').length },
                      { key: 'Approved', label: 'Approved', count: state.submissions.filter((s) => s.status === 'Approved').length },
                      { key: 'Rejected', label: 'Rejected', count: state.submissions.filter((s) => s.status === 'Rejected').length },
                    ] as const
                  ).map((item) => (
                    <label
                      key={item.key}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border cursor-pointer font-semibold transition-colors ${
                        subStatusFilter === item.key
                          ? 'border-[#0284C7] bg-[#0284C7]/20 text-white'
                          : 'border-sky-400/25 bg-[#060d1b] text-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={subStatusFilter === item.key}
                        onChange={() => {
                          setSubStatusFilter(item.key);
                          if (item.key !== 'Approved') {
                            setApprovedVerifyFilter('all');
                            setApprovedSecFilter('all');
                          }
                        }}
                        className="accent-[#0284C7] cursor-pointer"
                      />
                      <span>{item.label}</span>
                      <span className="text-[10px] font-mono text-sky-300">({item.count})</span>
                    </label>
                  ))}
                </div>
                {state.submissions.some((s) => s.status.toLowerCase() === 'rejected') &&
                  subStatusFilter === 'Rejected' &&
                  onBulkDeleteRejectedSubs && (
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm('Move ALL rejected submissions to Recycle Bin?')) {
                          onBulkDeleteRejectedSubs();
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Move All Rejected to Recycle Bin
                    </button>
                  )}
              </div>

              {subStatusFilter === 'Approved' && (() => {
                const approvedAll = state.submissions.filter((s) => s.status === 'Approved');
                const mobileAll = approvedAll.filter((s) => Boolean(s.reviewPhone));
                const mobileCount = mobileAll.length;
                const webCount = approvedAll.filter((s) => !s.reviewPhone).length;
                const mobileSuccessCount = mobileAll.filter((s) => s.reviewPhoneStatus !== 'fail').length;
                const mobileFailCount = mobileAll.filter((s) => s.reviewPhoneStatus === 'fail').length;
                return (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-[11px] font-semibold text-emerald-300 mr-1">
                        Approved List:
                      </span>
                      {(
                        [
                          { key: 'all', label: 'All Approved', count: approvedAll.length },
                          { key: 'mobile', label: '📱 Mobile Verified', count: mobileCount },
                          { key: 'web', label: '💻 Web Verified', count: webCount },
                        ] as const
                      ).map((opt) => (
                        <label
                          key={opt.key}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border cursor-pointer font-semibold transition-colors ${
                            approvedVerifyFilter === opt.key
                              ? 'border-emerald-400 bg-emerald-600/25 text-emerald-100'
                              : 'border-emerald-500/25 bg-[#060d1b] text-slate-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={approvedVerifyFilter === opt.key}
                            onChange={() => {
                              setApprovedVerifyFilter(opt.key);
                              if (opt.key !== 'mobile') setMobileResultFilter('all');
                            }}
                            className="accent-emerald-500 cursor-pointer"
                          />
                          <span>{opt.label}</span>
                          <span className="text-[10px] font-mono text-emerald-300">({opt.count})</span>
                        </label>
                      ))}
                    </div>

                    {approvedVerifyFilter === 'mobile' && (
                      <div className="flex flex-wrap items-center gap-2 text-xs pl-2 border-l-2 border-emerald-500/40">
                        <span className="text-[11px] font-semibold text-sky-300 mr-1">
                          Mobile Verified:
                        </span>
                        {(
                          [
                            { key: 'all', label: 'All Mobile', count: mobileCount, cls: 'border-sky-400 bg-sky-600/25 text-sky-100' },
                            { key: 'success', label: '✅ Success List', count: mobileSuccessCount, cls: 'border-emerald-400 bg-emerald-600/25 text-emerald-100' },
                            { key: 'fail', label: '❌ Fail List', count: mobileFailCount, cls: 'border-rose-400 bg-rose-600/25 text-rose-100' },
                          ] as const
                        ).map((m) => (
                          <label
                            key={m.key}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border cursor-pointer font-semibold transition-colors ${
                              mobileResultFilter === m.key
                                ? m.cls
                                : 'border-slate-700 bg-[#060d1b] text-slate-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={mobileResultFilter === m.key}
                              onChange={() => setMobileResultFilter(m.key)}
                              className={m.key === 'fail' ? 'accent-rose-500 cursor-pointer' : 'accent-emerald-500 cursor-pointer'}
                            />
                            <span>{m.label}</span>
                            <span className="text-[10px] font-mono">({m.count})</span>
                          </label>
                        ))}
                      </div>
                    )}

                    {/* Admin-Only Approved Gmail Security & 2FA Filters */}
                    {(() => {
                      const approvedWithEmail = approvedAll.filter((s) => Boolean(s.submittedEmail));
                      const pwUpdatedCount = approvedWithEmail.filter(
                        (s) => Boolean(gmailSecurityMap[s.id]?.currentPassword)
                      ).length;
                      const authVerifiedCount = approvedWithEmail.filter(
                        (s) => Boolean(gmailSecurityMap[s.id]?.authenticatorVerified)
                      ).length;
                      const needsSecCount = approvedWithEmail.filter(
                        (s) =>
                          !gmailSecurityMap[s.id]?.currentPassword ||
                          !gmailSecurityMap[s.id]?.authenticatorVerified
                      ).length;
                      return (
                        <div className="flex flex-wrap items-center gap-2 text-xs pl-2 border-l-2 border-indigo-500/40">
                          <span className="text-[11px] font-semibold text-indigo-300 mr-1">
                            Gmail Vault Security:
                          </span>
                          {(
                            [
                              { key: 'all', label: 'All', count: approvedAll.length, cls: 'border-indigo-400 bg-indigo-600/25 text-indigo-100' },
                              { key: 'pw_updated', label: '🔐 Pass Changed', count: pwUpdatedCount, cls: 'border-sky-400 bg-sky-600/25 text-sky-100' },
                              { key: 'auth_verified', label: '🛡️ Authenticator Verified', count: authVerifiedCount, cls: 'border-emerald-400 bg-emerald-600/25 text-emerald-100' },
                              { key: 'needs_security', label: '⚠️ Needs Pass / 2FA', count: needsSecCount, cls: 'border-amber-400 bg-amber-600/25 text-amber-100' },
                            ] as const
                          ).map((secOpt) => (
                            <button
                              key={secOpt.key}
                              type="button"
                              onClick={() => setApprovedSecFilter(secOpt.key)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border cursor-pointer font-semibold transition-colors ${
                                approvedSecFilter === secOpt.key
                                  ? secOpt.cls
                                  : 'border-slate-700 bg-[#060d1b] text-slate-300'
                              }`}
                            >
                              <span>{secOpt.label}</span>
                              <span className="text-[10px] font-mono">({secOpt.count})</span>
                            </button>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                );
              })()}

              {filteredSubs.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-sky-400/25 dark:border-slate-700 rounded">
                  No submissions match the current filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                  {filteredSubs.map((sub, idx) => {
                    const isDup = isDuplicateSub(sub);
                    const statusBadge =
                      sub.status === 'Approved'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                        : sub.status === 'Rejected'
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300';
                    return (
                      <div
                        key={sub.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => openSubDrawer(sub)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openSubDrawer(sub);
                          }
                        }}
                        className={`text-left oe-theme-card rounded border p-3 transition cursor-pointer hover:border-[#2563EB] dark:hover:border-cyan-400 ${
                          isDup
                            ? 'border-rose-400 bg-rose-50/40 dark:bg-rose-950/20'
                            : 'border-sky-400/25 dark:border-sky-400/20 bg-[#060d1b] dark:bg-slate-900/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
                          <span className="tabular-nums text-slate-500">#{idx + 1} • {sub.id.slice(-6)}</span>
                          <div className="flex items-center gap-1">
                            {isDup && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-600 text-white">
                                <Flag className="w-2.5 h-2.5" /> DUP
                              </span>
                            )}
                            <span className={`px-1.5 py-0.5 rounded uppercase ${statusBadge}`}>
                              {sub.status}
                            </span>
                            {sub.status === 'Rejected' && onDeleteSubmission && (
                              <button
                                type="button"
                                title="Move Rejected to Recycle Bin"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteSubmission(sub);
                                }}
                                className="p-1 rounded bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="mt-2 font-bold text-xs truncate">{sub.userName}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5 font-mono">
                          {sub.submittedEmail ? maskEmail(sub.submittedEmail) : sub.proofSummary}
                        </div>
                        {sub.proofImage && (
                          <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-teal-500/20 border border-teal-400/35 text-teal-300 text-[10px] font-bold">
                            🖼️ Image Attached
                          </div>
                        )}
                        {sub.submittedPassword && (
                          <div className="text-[10px] text-slate-500 font-mono truncate mt-0.5">
                            Pass: ••••••••
                          </div>
                        )}
                        {(sub.submittedIp || sub.submittedDeviceId || sub.submittedVpnDetected) && (
                          <div className="text-[10px] text-amber-300/90 font-mono truncate mt-0.5">
                            {sub.submittedVpnDetected ? '⚠️ VPN • ' : ''}
                            {sub.submittedIp ? `IP: ${sub.submittedIp}` : ''}
                            {sub.submittedIp && sub.submittedDeviceId ? ' • ' : ''}
                            {sub.submittedDeviceId || ''}
                          </div>
                        )}
                        {sub.reviewPhone && (sub.status === 'Approved' || sub.status === 'Pending') && (
                          <div
                            className={`mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                              sub.reviewPhoneStatus === 'fail'
                                ? 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                                : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                            }`}
                          >
                            {sub.reviewPhoneStatus === 'fail'
                              ? `❌ Phone Fail • ${sub.reviewPhone}`
                              : sub.status === 'Approved'
                                ? `✅ Mobile Verified • ${sub.reviewPhone}`
                                : `📱 ${sub.reviewPhone}`}
                          </div>
                        )}
                        {!sub.reviewPhone && sub.status === 'Approved' && (
                          <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/35 text-sky-300 text-[10px] font-bold">
                            💻 Web Verified
                          </div>
                        )}
                        {sub.status === 'Approved' && sub.submittedEmail && (() => {
                          const sec = gmailSecurityMap[sub.id];
                          const effPw = sec?.currentPassword || sub.submittedPassword || '';
                          const isWeak = evaluatePasswordStrength(effPw).isWeak;
                          return (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1">
                              {sec?.currentPassword ? (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/40 text-sky-200 text-[9px] font-bold">
                                  🔐 Strong Pass ({sec.passwordBackups.length} bak)
                                </span>
                              ) : isWeak ? (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-400/40 text-rose-200 text-[9px] font-bold">
                                  ⚠️ Weak Pass
                                </span>
                              ) : null}
                              {sec?.authenticatorVerified ? (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[9px] font-bold">
                                  🛡️ Authenticator Verified
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[9px] font-bold">
                                  ⏳ 2FA Pending
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSecurityModalSub(sub);
                                }}
                                className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[9px] font-bold cursor-pointer"
                              >
                                🔐 Pass &amp; 2FA
                              </button>
                            </div>
                          );
                        })()}
                        <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                          <span className="truncate text-slate-500">{sub.taskCode}</span>
                          <span className="font-bold tabular-nums">{maskMoney(sub.creditedAmount ?? sub.amount)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 5. WITHDRAWALS */}
          {tab === 'withdrawals' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-lg font-bold">Withdrawals ({filteredWds.length})</h1>
                <div className="flex flex-wrap gap-2 text-xs">
                  {(['UPI', 'Bank', 'Voucher', 'Recharge'] as const).map((m) => (
                    <label
                      key={m}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-sky-400/25 dark:border-slate-700 bg-[#060d1b] dark:bg-slate-900 cursor-pointer font-semibold"
                    >
                      <input
                        type="checkbox"
                        checked={methodAvailability[m]}
                        onChange={(e) => onUpdateMethodAvailability({ [m]: e.target.checked })}
                      />
                      {m}
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { key: 'all', label: 'All Withdrawals', count: state.withdrawals.length },
                      { key: 'Pending', label: 'Pending', count: state.withdrawals.filter((w) => w.status === 'Pending').length },
                      { key: 'Paid', label: 'Successful', count: state.withdrawals.filter((w) => w.status === 'Paid').length },
                      { key: 'Rejected', label: 'Unsuccessful', count: state.withdrawals.filter((w) => w.status === 'Rejected').length },
                    ] as const
                  ).map((item) => (
                    <label
                      key={item.key}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border cursor-pointer font-semibold transition-colors ${
                        wdFilter === item.key
                          ? 'border-[#0284C7] bg-[#0284C7]/20 text-white'
                          : 'border-sky-400/25 bg-[#060d1b] text-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={wdFilter === item.key}
                        onChange={() => setWdFilter(item.key)}
                        className="accent-[#0284C7] cursor-pointer"
                      />
                      <span>{item.label}</span>
                      <span className="text-[10px] font-mono text-sky-300">({item.count})</span>
                    </label>
                  ))}
                </div>
                {state.withdrawals.some((w) => w.status.toLowerCase() === 'rejected') &&
                  wdFilter === 'Rejected' &&
                  onBulkDeleteRejectedWds && (
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm('Move ALL rejected withdrawals to Recycle Bin?')) {
                          onBulkDeleteRejectedWds();
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Move All Rejected to Recycle Bin
                    </button>
                  )}
              </div>

              <div className="oe-theme-card rounded border border-sky-400/25 dark:border-sky-400/20 bg-[#060d1b] dark:bg-slate-900/70 overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#030a17] dark:bg-slate-950 border-b border-sky-400/25 dark:border-slate-800 uppercase text-[10px] tracking-wider">
                    <tr>
                      <th className="p-3">ID / Date</th>
                      <th className="p-3">Member</th>
                      <th className="p-3">Bank &amp; IFSC Details</th>
                      <th className="p-3">Payout &amp; 25% Tax</th>
                      <th className="p-3">Face Compare (Audit)</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Action / UTR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredWds.map((w) => {
                      const member = state.users.find((u) => u.id === w.userId);
                      const baselineImg = w.baselineFacePreview || member?.withdrawalFacePreview || '';
                      const liveImg = w.facePreview || '';
                      const hasMismatch =
                        (w.faceSelfMatchPct !== undefined && w.faceSelfMatchPct < 78) || Boolean(w.faceFraudFlag);
                      return (
                      <tr key={w.id}>
                        <td className="p-3 tabular-nums">
                          <div className="font-bold">{w.id}</div>
                          <div className="text-[10px] text-slate-500">{w.requestedAt}</div>
                        </td>
                        <td className="p-3 font-semibold">
                          <div>{w.userName}</div>
                          {w.faceMatchedUid && (
                            <button
                              type="button"
                              onClick={() => setInspectUid(w.faceMatchedUid!)}
                              className="mt-0.5 text-[10px] text-rose-400 underline cursor-pointer"
                            >
                              Matched User →
                            </button>
                          )}
                        </td>
                        <td className="p-3">
                          <div className="font-bold text-emerald-300">
                            {w.bankName || w.method}
                            {w.bankIfsc ? ` • ${w.bankIfsc}` : ''}
                          </div>
                          <div className="text-[11px] font-mono break-all text-slate-400">{maskSensitiveText(w.destination, 'XXXXXXXXXXXX')}</div>
                        </td>
                        <td className="p-3 font-bold tabular-nums">
                          <div>{maskMoney(w.amount)}</div>
                          {w.taxAmount !== undefined && (
                            <div className="text-[10px] text-amber-300 font-normal">
                              + {maskMoney(w.taxAmount)} (25% tax) = {maskMoney(w.totalDeducted ?? w.amount)}
                            </div>
                          )}
                        </td>
                        <td className="p-3">
                          {(liveImg || baselineImg) ? (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5">
                                {baselineImg && (
                                  <img
                                    src={baselineImg}
                                    alt="Baseline Face"
                                    title="Registered User Face"
                                    className="w-9 h-9 rounded-full object-cover border border-sky-400"
                                  />
                                )}
                                {liveImg && (
                                  <img
                                    src={liveImg}
                                    alt="Live Withdrawal Face"
                                    title="This Withdrawal Live Face"
                                    className={`w-9 h-9 rounded-full object-cover border-2 ${hasMismatch ? 'border-rose-500' : 'border-emerald-400'}`}
                                  />
                                )}
                              </div>
                              {w.faceSelfMatchPct !== undefined && (
                                <div className={`text-[10px] font-bold ${w.faceSelfMatchPct < 78 ? 'text-rose-400' : 'text-emerald-400'}`}>
                                  Same User: {w.faceSelfMatchPct.toFixed(1)}%
                                </div>
                              )}
                              {w.faceFraudFlag && (
                                <div className="text-[10px] font-bold text-rose-300 bg-rose-500/20 px-1.5 py-0.5 rounded max-w-[180px]">
                                  ⚠️ {w.faceFraudFlag}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-500">Legacy / No Face</span>
                          )}
                        </td>
                        <td className="p-3 font-bold">{w.status}</td>
                        <td className="p-3">
                          {w.status === 'Pending' ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <input
                                value={wdNotes[w.id] || ''}
                                onChange={(e) => setWdNotes((p) => ({ ...p, [w.id]: e.target.value }))}
                                placeholder="UTR / Code"
                                className="px-2 py-1 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent text-[11px] w-28"
                              />
                              <button
                                type="button"
                                onClick={() => onPayWithdrawal(w.id, wdNotes[w.id])}
                                className="px-2 py-1 rounded bg-emerald-600 text-white font-bold cursor-pointer"
                              >
                                Paid
                              </button>
                              <button
                                type="button"
                                onClick={() => onRejectWithdrawal(w.id, wdNotes[w.id])}
                                className="px-2 py-1 rounded bg-rose-600 text-white font-bold cursor-pointer"
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[11px] text-slate-500">{w.note || '—'}</span>
                              {w.status === 'Rejected' && onDeleteWithdrawal && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteWithdrawal(w)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white font-bold transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" /> Delete to Bin
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );})}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 6. REGISTERED USERS — MULTI-ID CHECKBOXES + GMAIL/PHONE + SUSPEND + WARN USER */}
          {tab === 'users' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-bold">Registered Users ({filteredUsers.length})</h1>
                  {selectedUserIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setMultiInspectOpen(true)}
                      className="px-3 py-1 rounded bg-[#0284C7] hover:bg-sky-500 text-white text-xs font-bold cursor-pointer"
                    >
                      Inspect Selected ({selectedUserIds.length})
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <input
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search name, Gmail, phone, App ID..."
                    className="px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-[#060d1b] dark:bg-slate-900"
                  />
                  <select
                    value={userSort}
                    onChange={(e) => setUserSort(e.target.value as typeof userSort)}
                    title="Sort users"
                    className="px-2.5 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-[#060d1b] dark:bg-slate-900 font-semibold text-sky-300"
                  >
                    <option value="newest">Sort: Newest First</option>
                    <option value="oldest">Sort: Oldest First</option>
                    <option value="az">Sort: A to Z</option>
                    <option value="za">Sort: Z to A</option>
                    <option value="earned">Sort: Highest Earner</option>
                    <option value="balance">Sort: Highest Balance</option>
                    <option value="withdrawn">Sort: Highest Withdrawn</option>
                    <option value="tasks">Sort: Most Tasks</option>
                  </select>
                  <select
                    value={suspendReason}
                    onChange={(e) => setSuspendReason(e.target.value)}
                    className="px-2 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-[#060d1b] dark:bg-slate-900"
                  >
                    {SUSPEND_REASON_PRESETS.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="oe-theme-card rounded border border-sky-400/25 dark:border-sky-400/20 bg-[#060d1b] dark:bg-slate-900/70 overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#030a17] dark:bg-slate-950 border-b border-sky-400/25 dark:border-slate-800 uppercase text-[10px]">
                    <tr>
                      <th className="p-3 w-8">
                        <input
                          type="checkbox"
                          checked={
                            filteredUsers.length > 0 &&
                            filteredUsers.every((u) => selectedUserIds.includes(u.id))
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedUserIds(filteredUsers.map((u) => u.id));
                            } else {
                              setSelectedUserIds([]);
                            }
                          }}
                          title="Select all visible users"
                        />
                      </th>
                      <th className="p-3">Member / Gmail / Phone</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Balance</th>
                      <th className="p-3">Earned</th>
                      <th className="p-3">Withdrawn</th>
                      <th className="p-3">Tasks (A/P/R)</th>
                      <th className="p-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {filteredUsers.map((u) => {
                      const st = u.status || 'active';
                      const userSubs = state.submissions.filter((s) => s.userId === u.id);
                      const appCount = userSubs.filter((s) => s.status === 'Approved').length;
                      const penCount = userSubs.filter((s) => s.status === 'Pending').length;
                      const rejCount = userSubs.filter((s) => s.status === 'Rejected').length;
                      const wdTotal = state.withdrawals
                        .filter((w) => w.userId === u.id && w.status === 'Paid')
                        .reduce((acc, w) => acc + w.amount, 0);
                      return (
                        <tr key={u.id} className="hover:bg-sky-950/20">
                          <td className="p-3">
                            <input
                              type="checkbox"
                              checked={selectedUserIds.includes(u.id)}
                              onChange={() => toggleUserSelection(u.id)}
                            />
                          </td>
                          <td className="p-3">
                            <div className="font-bold text-white">{u.name}</div>
                            <div className="text-[11px] text-sky-300 truncate max-w-[220px]">
                              {u.email ? (showSensitiveData ? u.email : maskEmail(u.email)) : 'No Gmail'}
                            </div>
                            <div className="text-[10px] text-emerald-300 font-mono">
                              {u.phone ? maskSensitiveText(u.phone, 'XXXXXXXXXX') : 'No Phone'}
                              {u.joinedAt ? <span className="text-slate-400"> • Joined {u.joinedAt}</span> : null}
                            </div>
                            {st === 'suspended' && u.suspendedAt && (
                              <div className="text-[10px] text-rose-300 font-mono">
                                Suspended: {u.suspendedAt}
                              </div>
                            )}
                          </td>
                          <td className="p-3">
                            <select
                              value={st}
                              onChange={(e) => onUpdateUserStatus(u.id, e.target.value as UserAccountStatus)}
                              className={`px-2 py-1 rounded border text-[11px] font-semibold bg-[#030a17] ${
                                st === 'suspended'
                                  ? 'border-rose-500/60 text-rose-400'
                                  : st === 'pending_review'
                                  ? 'border-amber-500/60 text-amber-400'
                                  : 'border-emerald-500/40 text-emerald-300'
                              }`}
                            >
                              <option value="active">Active</option>
                              <option value="pending_review">Pending Review</option>
                              <option value="suspended">Suspended</option>
                            </select>
                          </td>
                          <td className="p-3 font-bold tabular-nums text-white">{maskMoney(u.balance)}</td>
                          <td className="p-3 tabular-nums text-emerald-300">{maskMoney(u.totalEarned)}</td>
                          <td className="p-3 tabular-nums text-amber-300">{maskMoney(wdTotal)}</td>
                          <td className="p-3 font-mono text-[11px] whitespace-nowrap">
                            <span className="text-emerald-400">{appCount}</span>
                            <span className="text-slate-500"> / </span>
                            <span className="text-amber-400">{penCount}</span>
                            <span className="text-slate-500"> / </span>
                            <span className="text-rose-400">{rejCount}</span>
                          </td>
                          <td className="p-3">
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => setInspectUid(u.id)}
                                className="px-2 py-1 rounded border border-sky-400/40 bg-[#030a17] hover:bg-sky-950/50 text-sky-300 font-semibold cursor-pointer"
                              >
                                Inspect
                              </button>
                              <button
                                type="button"
                                onClick={() => setInspectUid(u.id)}
                                className="px-2 py-1 rounded bg-[#0284C7] hover:bg-sky-500 text-white font-semibold cursor-pointer"
                              >
                                Full Inspect
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const next: UserAccountStatus = st === 'suspended' ? 'active' : 'suspended';
                                  onUpdateUserStatus(u.id, next);
                                }}
                                className={`px-2 py-1 rounded font-bold cursor-pointer ${
                                  st === 'suspended'
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-rose-600/90 text-white'
                                }`}
                              >
                                {st === 'suspended' ? 'Activate' : 'Suspend'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setWarnTarget({ uid: u.id, name: u.name });
                                  setWarnText(suspendReason);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500 text-slate-950 font-bold cursor-pointer"
                              >
                                <AlertTriangle className="w-3 h-3" /> Warn
                              </button>
                              {u.role !== 'admin' && onReviewOrPromoteBuyer && (() => {
                                const bp = buyerProfilesList.find((b) => b.uid === u.id);
                                if (bp?.status === 'Approved') {
                                  return (
                                    <button
                                      type="button"
                                      onClick={() => navigate('buyers')}
                                      className="px-2 py-1 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-bold cursor-pointer"
                                    >
                                      Buyer ✓
                                    </button>
                                  );
                                }
                                return (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onReviewOrPromoteBuyer({
                                        targetUser: {
                                          uid: u.id,
                                          name: u.name,
                                          email: u.email,
                                          phone: u.phone,
                                        },
                                        status: 'Approved',
                                        note: 'Promoted to Buyer from Users directory',
                                      })
                                    }
                                    className="px-2 py-1 rounded bg-teal-600 hover:bg-teal-500 text-white font-bold cursor-pointer"
                                  >
                                    Make Buyer
                                  </button>
                                );
                              })()}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 7. COMPLAINTS & NOTICE BOARD */}
          {tab === 'complaints' && (
            <div className="grid xl:grid-cols-2 gap-5">
              <div className="space-y-3">
                <h1 className="text-lg font-bold">Support Complaints ({state.complaints.length})</h1>
                {state.complaints.map((c) => (
                  <div key={c.id} className="oe-theme-card rounded border border-sky-400/25 dark:border-sky-400/20 bg-[#060d1b] dark:bg-slate-900/70 p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">{c.subject}</span>
                      <span className="font-bold uppercase text-[10px]">{c.status}</span>
                    </div>
                    <div className="text-slate-500">{c.userName} • {c.category} • {c.createdAt}</div>
                    <p>{c.message}</p>
                    {c.status === 'Open' ? (
                      <div className="flex gap-2 pt-1">
                        <input
                          value={replies[c.id] || ''}
                          onChange={(e) => setReplies((p) => ({ ...p, [c.id]: e.target.value }))}
                          placeholder="Write official reply..."
                          className="flex-1 px-2.5 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                        />
                        <button
                          type="button"
                          onClick={() => onResolveComplaint(c.id, replies[c.id] || 'Resolved by support desk.')}
                          className="px-3 py-1.5 rounded bg-emerald-600 text-white font-bold cursor-pointer"
                        >
                          Resolve
                        </button>
                      </div>
                    ) : (
                      <div className="p-2 rounded bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300">
                        Reply: {c.reply}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="space-y-3">
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <Bell className="w-5 h-5" /> Official Notice Board
                </h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!noticeMessage.trim()) return;
                    onAddNotice({
                      category: noticeCategory,
                      title: noticeTitle.trim() || undefined,
                      message: noticeMessage.trim(),
                      isNew: true,
                    });
                    setNoticeTitle('');
                    setNoticeMessage('');
                  }}
                  className="oe-theme-card rounded border border-sky-400/25 dark:border-sky-400/20 bg-[#060d1b] dark:bg-slate-900/70 p-4 space-y-2.5 text-xs"
                >
                  <select
                    value={noticeCategory}
                    onChange={(e) => setNoticeCategory(e.target.value as NoticeCategory)}
                    className="w-full px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-[#060d1b] dark:bg-slate-900"
                  >
                    <option value="whats_new">What&apos;s New (Blue)</option>
                    <option value="notification">Notifications (Teal)</option>
                    <option value="app_update">Latest App Updates (Amber)</option>
                  </select>
                  <input
                    value={noticeTitle}
                    onChange={(e) => setNoticeTitle(e.target.value)}
                    placeholder="Optional headline"
                    className="w-full px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                  />
                  <textarea
                    rows={2}
                    value={noticeMessage}
                    onChange={(e) => setNoticeMessage(e.target.value)}
                    placeholder="Notice message..."
                    className="w-full px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                    required
                  />
                  <button type="submit" className="px-3 py-1.5 rounded bg-[#0284C7] text-white font-bold cursor-pointer">
                    Publish Notice
                  </button>
                </form>

                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {state.notices.map((n) => (
                    <div key={n.id} className="oe-theme-card rounded border border-sky-400/25 dark:border-slate-800 bg-[#060d1b] dark:bg-slate-900/70 p-3 flex items-start justify-between gap-2 text-xs">
                      <div>
                        <div className="font-bold">{n.title || n.category} <span className="font-normal text-slate-500">• {n.date}</span></div>
                        <div className="text-slate-600 dark:text-slate-300 mt-0.5">{n.message}</div>
                      </div>
                      <button type="button" onClick={() => onDeleteNotice(n.id)} className="text-rose-600 p-1 cursor-pointer">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 8. AFFILIATE */}
          {tab === 'affiliate' && (
            <div className="space-y-3">
              <h1 className="text-lg font-bold">Creator Affiliate Videos ({state.affiliateVideos.length})</h1>
              <div className="grid md:grid-cols-2 gap-3">
                {state.affiliateVideos.map((v) => (
                  <div key={v.id} className="oe-theme-card rounded border border-sky-400/25 dark:border-sky-400/20 bg-[#060d1b] dark:bg-slate-900/70 p-4 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold">{v.userName} • {v.platform}</span>
                      <span className="font-bold uppercase">{v.status}</span>
                    </div>
                    <a href={v.url} target="_blank" rel="noreferrer" className="text-[#2563EB] dark:text-cyan-400 underline break-all block">
                      {v.url}
                    </a>
                    <div className="flex items-center justify-between">
                      <span className="tabular-nums">Views: {v.views.toLocaleString('en-IN')} • Payout: {formatINR(v.payout)}</span>
                      {v.status === 'Pending' && (
                        <button
                          type="button"
                          onClick={() => onApproveAffiliate(v.id)}
                          className="px-2.5 py-1 rounded bg-emerald-600 text-white font-bold cursor-pointer"
                        >
                          Approve
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 8B. 3-LEVEL REFERRAL VERIFICATION TREE */}
          {tab === 'referrals' && (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-lg font-bold text-white flex items-center gap-2">
                    <GitBranch className="w-5 h-5 text-emerald-400" />
                    3-Level Referral Verification Tree (₹{state.settings.referralBonus} / Login)
                  </h1>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Har referral friend ke login ke baad ₹{state.settings.referralBonus} Pending Verification mein aata hai. Admin verify karte hi Referrer ke withdrawable wallet mein unlock ho jata hai.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(['all', 'Pending', 'Credited', 'Rejected'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setRefStatusFilter(st)}
                      className={`px-3 py-1.5 rounded font-bold cursor-pointer ${
                        refStatusFilter === st
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[#060d1b] border border-sky-400/25 text-slate-300'
                      }`}
                    >
                      {st === 'all' ? `All (${state.referrals.length})` : st}
                    </button>
                  ))}
                </div>
              </div>

              {(() => {
                const userMap = new Map(state.users.map((u) => [u.id, u]));
                const filtered = state.referrals.filter(
                  (r) => refStatusFilter === 'all' || r.bonusStatus === refStatusFilter
                );
                if (filtered.length === 0) {
                  return (
                    <div className="oe-theme-card rounded border border-sky-400/25 bg-[#060d1b] p-8 text-center text-slate-400">
                      Is filter ke liye koi referral entry nahi hai.
                    </div>
                  );
                }

                // Group by Level 1 Referrer UID
                const byRoot = new Map<string, ReferralEntry[]>();
                for (const r of filtered) {
                  const l1 = r.level1Uid || r.referrerId || 'unknown';
                  const list = byRoot.get(l1) || [];
                  list.push(r);
                  byRoot.set(l1, list);
                }

                return Array.from(byRoot.entries()).map(([l1Uid, lvl1List]) => {
                  const l1Owner = userMap.get(l1Uid);
                  return (
                    <div
                      key={l1Uid}
                      className="oe-theme-card rounded-lg border border-emerald-400/30 bg-[#060d1b] p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-sky-400/20">
                        <div>
                          <div className="text-[10px] font-bold uppercase text-emerald-400">
                            Tree Root (Sponsor)
                          </div>
                          <div className="font-bold text-sm text-white">
                            {l1Owner?.name || 'Sponsor'}{' '}
                            <span className="font-mono text-xs text-sky-300">
                              ({l1Owner?.email || l1Uid.slice(0, 8)})
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            Code: <span className="font-mono text-amber-300">{l1Owner?.referralCode || 'N/A'}</span> •
                            Phone: <span className="font-mono text-emerald-300">{l1Owner?.phone || 'N/A'}</span>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 font-bold">
                          {lvl1List.length} Direct Node(s)
                        </span>
                      </div>

                      <div className="space-y-2.5 pl-3 border-l-2 border-emerald-500/40">
                        {lvl1List.map((r1) => {
                          const lvl2Kids = state.referrals.filter(
                            (x) =>
                              (x.level1Uid || x.referrerId) &&
                              (x.level1Uid || x.referrerId) === (r1.referredUid || '')
                          );
                          return (
                            <div key={r1.id} className="space-y-2">
                              <div className="p-3 rounded-md bg-[#030a17] border border-sky-400/25 flex flex-wrap items-center justify-between gap-3">
                                <div className="space-y-0.5 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                                      LVL 1
                                    </span>
                                    <span className="font-bold text-white">{r1.name}</span>
                                    <span className="font-mono text-[11px] text-sky-300">
                                      {r1.email || 'No Email'}
                                    </span>
                                    <span className="font-mono text-[11px] text-emerald-300">
                                      {r1.phone || 'No Phone'}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-400">
                                    Logged In: {r1.loggedIn === false ? 'Pending' : 'Yes ✅'} ({r1.loggedInAt || r1.joinedAt}) • Bonus:{' '}
                                    <strong className="text-amber-300">₹{r1.bonusAmount.toFixed(2)}</strong> • Status:{' '}
                                    <strong
                                      className={
                                        r1.bonusStatus === 'Credited'
                                          ? 'text-emerald-400'
                                          : r1.bonusStatus === 'Rejected'
                                          ? 'text-rose-400'
                                          : 'text-amber-400'
                                      }
                                    >
                                      {r1.bonusStatus}
                                    </strong>
                                  </div>
                                </div>
                                {r1.bonusStatus === 'Pending' && onVerifyReferral && (
                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => onVerifyReferral(r1, true)}
                                      className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                                    >
                                      Verify &amp; Release ₹{r1.bonusAmount}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onVerifyReferral(r1, false)}
                                      className="px-2.5 py-1.5 rounded bg-rose-600/90 hover:bg-rose-500 text-white font-bold cursor-pointer"
                                    >
                                      Reject
                                    </button>
                                  </div>
                                )}
                              </div>

                              {/* Level 2 Children */}
                              {lvl2Kids.length > 0 && (
                                <div className="pl-4 border-l-2 border-sky-500/40 space-y-1.5">
                                  {lvl2Kids.map((r2) => {
                                    const lvl3Kids = state.referrals.filter(
                                      (x) =>
                                        (x.level1Uid || x.referrerId) &&
                                        (x.level1Uid || x.referrerId) === (r2.referredUid || '')
                                    );
                                    return (
                                      <div key={r2.id} className="space-y-1.5">
                                        <div className="p-2.5 rounded bg-[#020817] border border-sky-400/20 flex flex-wrap items-center justify-between gap-2">
                                          <div className="flex items-center gap-2 flex-wrap">
                                            <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[10px] font-bold">
                                              LVL 2
                                            </span>
                                            <span className="font-semibold text-white">{r2.name}</span>
                                            <span className="font-mono text-[10px] text-slate-300">{r2.email || ''} {r2.phone || ''}</span>
                                            <span className="text-[10px] text-amber-300">
                                              ₹{r2.bonusAmount} ({r2.bonusStatus})
                                            </span>
                                          </div>
                                          {r2.bonusStatus === 'Pending' && onVerifyReferral && (
                                            <div className="flex gap-1.5">
                                              <button
                                                type="button"
                                                onClick={() => onVerifyReferral(r2, true)}
                                                className="px-2 py-1 rounded bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                                              >
                                                Verify ₹{r2.bonusAmount}
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => onVerifyReferral(r2, false)}
                                                className="px-2 py-1 rounded bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                                              >
                                                Reject
                                              </button>
                                            </div>
                                          )}
                                        </div>

                                        {/* Level 3 Children */}
                                        {lvl3Kids.length > 0 && (
                                          <div className="pl-4 border-l-2 border-purple-500/40 space-y-1">
                                            {lvl3Kids.map((r3) => (
                                              <div
                                                key={r3.id}
                                                className="p-2 rounded bg-[#020817] border border-purple-400/20 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                                              >
                                                <div className="flex items-center gap-2 flex-wrap">
                                                  <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 text-[10px] font-bold">
                                                    LVL 3
                                                  </span>
                                                  <span className="font-semibold text-white">{r3.name}</span>
                                                  <span className="font-mono text-[10px] text-slate-300">{r3.email || ''} {r3.phone || ''}</span>
                                                  <span className="text-[10px] text-amber-300">
                                                    ₹{r3.bonusAmount} ({r3.bonusStatus})
                                                  </span>
                                                </div>
                                                {r3.bonusStatus === 'Pending' && onVerifyReferral && (
                                                  <div className="flex gap-1.5">
                                                    <button
                                                      type="button"
                                                      onClick={() => onVerifyReferral(r3, true)}
                                                      className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                                                    >
                                                      Verify ₹{r3.bonusAmount}
                                                    </button>
                                                    <button
                                                      type="button"
                                                      onClick={() => onVerifyReferral(r3, false)}
                                                      className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                                                    >
                                                      Reject
                                                    </button>
                                                  </div>
                                                )}
                                              </div>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          )}

          {/* 8C. BONUS PROGRAM, TELEGRAM JOIN BONUS & MANUAL USER BONUS */}
          {tab === 'bonuses' && (
            <div className="space-y-5 text-xs">
              <div className="oe-theme-card rounded-lg border border-indigo-400/30 bg-[#060d1b] p-5 space-y-4">
                <h1 className="text-lg font-bold text-white flex items-center gap-2">
                  <Gift className="w-5 h-5 text-indigo-400" />
                  Bonus Program Configuration &amp; Direct Rewards
                </h1>
                <div className="grid sm:grid-cols-3 gap-3">
                  <label className="block space-y-1">
                    <span className="font-semibold text-slate-200">New User Signup Bonus (₹)</span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={state.settings.signupBonus ?? 5}
                      onChange={(e) => onUpdateSettings({ signupBonus: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded border border-sky-400/25 bg-[#030a17] text-white font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-semibold text-slate-200">Refer Friend Login Bonus (₹)</span>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      value={state.settings.referralBonus}
                      onChange={(e) => onUpdateSettings({ referralBonus: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded border border-sky-400/25 bg-[#030a17] text-white font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-semibold text-slate-200">Telegram Joining Bonus (₹)</span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={state.settings.telegramBonus ?? 3}
                      onChange={(e) => onUpdateSettings({ telegramBonus: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded border border-sky-400/25 bg-[#030a17] text-white font-mono"
                    />
                  </label>
                </div>
              </div>

              {/* Give Bonus to Any User */}
              <div className="oe-theme-card rounded-lg border border-emerald-400/30 bg-[#060d1b] p-5 space-y-3">
                <h2 className="text-sm font-bold text-emerald-300 flex items-center gap-2">
                  <Gift className="w-4 h-4" /> Send Bonus to Any User (Admin Gift Credit)
                </h2>
                <div className="grid sm:grid-cols-3 gap-3">
                  <select
                    value={bonusTargetUid}
                    onChange={(e) => setBonusTargetUid(e.target.value)}
                    className="px-3 py-2 rounded border border-sky-400/25 bg-[#030a17] text-white"
                  >
                    <option value="">-- Select Member --</option>
                    {state.users
                      .filter((u) => u.role !== 'admin')
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.email || u.phone || u.appId})
                        </option>
                      ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={bonusAmountStr}
                    onChange={(e) => setBonusAmountStr(e.target.value)}
                    placeholder="Amount ₹"
                    className="px-3 py-2 rounded border border-sky-400/25 bg-[#030a17] text-white font-mono"
                  />
                  <input
                    type="text"
                    value={bonusNote}
                    onChange={(e) => setBonusNote(e.target.value)}
                    placeholder="Bonus reason / note"
                    className="px-3 py-2 rounded border border-sky-400/25 bg-[#030a17] text-white"
                  />
                </div>
                <button
                  type="button"
                  disabled={bonusGrantBusy || !bonusTargetUid || !onGrantManualBonus}
                  onClick={async () => {
                    const target = state.users.find((u) => u.id === bonusTargetUid);
                    const amt = Number(bonusAmountStr);
                    if (!target || !amt || amt <= 0) {
                      onToast('Select user & valid amount > 0');
                      return;
                    }
                    setBonusGrantBusy(true);
                    try {
                      await onGrantManualBonus?.({
                        targetUser: target,
                        amount: amt,
                        note: bonusNote.trim() || 'Admin Bonus Credit',
                      });
                      setBonusTargetUid('');
                    } finally {
                      setBonusGrantBusy(false);
                    }
                  }}
                  className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold cursor-pointer"
                >
                  {bonusGrantBusy ? 'Crediting...' : 'Credit Bonus ₹ Now'}
                </button>
              </div>

              {/* Telegram Bonus Claims & History */}
              <div className="oe-theme-card rounded-lg border border-sky-400/25 bg-[#060d1b] overflow-hidden">
                <div className="px-4 py-3 border-b border-sky-400/20 flex items-center justify-between">
                  <h2 className="font-bold text-sm text-white">
                    Telegram Joining Bonus &amp; Bonus Claims ({bonusClaimsList.length})
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#030a17] text-slate-300 border-b border-sky-400/20">
                      <tr>
                        <th className="p-3">User</th>
                        <th className="p-3">Type</th>
                        <th className="p-3">Telegram / Note</th>
                        <th className="p-3 text-right">Amount</th>
                        <th className="p-3">Status</th>
                        <th className="p-3">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {bonusClaimsList.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="p-6 text-center text-slate-400">
                            Koi bonus claim/history abhi nahi hai.
                          </td>
                        </tr>
                      ) : (
                        bonusClaimsList.map((c) => (
                          <tr key={c.id}>
                            <td className="p-3">
                              <div className="font-bold text-white">{c.userName}</div>
                              <div className="text-[10px] text-sky-300">{c.userEmail || c.userId.slice(0, 8)}</div>
                            </td>
                            <td className="p-3 uppercase font-mono text-sky-300">{c.type.replace('_', ' ')}</td>
                            <td className="p-3 text-slate-200">{c.telegramHandle || c.note || '—'}</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-400">₹{c.amount.toFixed(2)}</td>
                            <td className="p-3 font-bold">
                              <span
                                className={
                                  c.status === 'Credited'
                                    ? 'text-emerald-400'
                                    : c.status === 'Rejected'
                                    ? 'text-rose-400'
                                    : 'text-amber-400'
                                }
                              >
                                {c.status}
                              </span>
                            </td>
                            <td className="p-3">
                              {c.status === 'Pending' && onReviewBonusClaim ? (
                                <div className="flex gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => onReviewBonusClaim(c, true)}
                                    className="px-2.5 py-1 rounded bg-emerald-600 text-white font-bold cursor-pointer"
                                  >
                                    Verify &amp; Pay
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onReviewBonusClaim(c, false)}
                                    className="px-2.5 py-1 rounded bg-rose-600 text-white font-bold cursor-pointer"
                                  >
                                    Reject
                                  </button>
                                </div>
                              ) : (
                                <span className="text-slate-500">{c.reviewedAt || c.createdAt}</span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Spin & Anti-Abuse False-Positive Appeals Review */}
              <div className="oe-theme-card rounded-lg border border-indigo-400/35 bg-[#060d1b] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-bold text-sm text-white">
                      Spin &amp; Win Fairness Appeals ({spinAppeals.length})
                    </h2>
                    <p className="text-[11px] text-slate-300">
                      Review users flagged for shared IP/device signals so false positives are unblocked safely.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={spinAppealsBusy}
                    onClick={() => void loadSpinAppeals()}
                    className="px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${spinAppealsBusy ? 'animate-spin' : ''}`} />
                    {spinAppealsBusy ? 'Loading...' : 'Refresh Spin Appeals'}
                  </button>
                </div>

                {spinAppeals.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3">
                    No appeals loaded yet. Click &ldquo;Refresh Spin Appeals&rdquo; to sync pending reviews from gateway.
                  </p>
                ) : (
                  <div className="space-y-2 text-xs">
                    {spinAppeals.map((ap) => (
                      <div
                        key={ap.appealId}
                        className="p-3 rounded-lg bg-[#030a17] border border-indigo-400/25 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5">
                          <div className="font-bold text-white">
                            {ap.appealId} · UID: <span className="font-mono text-sky-300">{ap.uid}</span>
                            {ap.contactHint ? ` · ${ap.contactHint}` : ''}
                          </div>
                          <p className="text-slate-200">{ap.reason}</p>
                        </div>
                        {ap.status === 'PENDING' ? (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => void resolveSpinAppealAdmin(ap.appealId, 'APPROVE')}
                              className="px-2.5 py-1 rounded bg-emerald-600 text-white font-bold cursor-pointer"
                            >
                              Approve &amp; Clear Flag
                            </button>
                            <button
                              type="button"
                              onClick={() => void resolveSpinAppealAdmin(ap.appealId, 'REJECT')}
                              className="px-2.5 py-1 rounded bg-rose-600 text-white font-bold cursor-pointer"
                            >
                              Keep Hold
                            </button>
                          </div>
                        ) : (
                          <span className="font-bold text-emerald-300">{ap.status}</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 8D. GMAIL BUYER SYSTEM (WEB ONLY) */}
          {tab === 'buyers' && (
            <AdminBuyerPanel
              users={state.users}
              submissions={state.submissions}
              buyerProfiles={buyerProfilesList}
              buyerGmails={buyerGmailsList}
              buyerStoreConfig={state.buyerStoreConfig}
              buyerOrders={state.buyerOrders || []}
              paymentTransactions={paymentTransactions}
              onSaveBuyerStoreConfig={onSaveBuyerStoreConfig || (async () => {})}
              onApproveBuyerOrder={onApproveBuyerOrder || (async () => {})}
              onRejectBuyerOrder={onRejectBuyerOrder || (async () => {})}
              onDeleteBuyerOrder={onDeleteBuyerOrder || (async () => {})}
              onReviewOrPromoteBuyer={
                onReviewOrPromoteBuyer || (async () => {})
              }
              onAssignGmailsToBuyer={
                onAssignGmailsToBuyer || (async () => {})
              }
              onUnassignBuyerGmail={
                onUnassignBuyerGmail || (async () => {})
              }
              onBulkUnassignBuyerGmails={
                onBulkUnassignBuyerGmails || (async () => {})
              }
              onTransferBuyerGmails={
                onTransferBuyerGmails || (async () => {})
              }
              onUpdateBuyerControls={
                onUpdateBuyerControls || (async () => {})
              }
              onDeleteBuyerProfile={
                onDeleteBuyerProfile || (async () => {})
              }
              onDeleteAllBuyers={
                onDeleteAllBuyers || (async () => {})
              }
              onToast={onToast}
            />
          )}

          {tab === 'workers_create' && (
            <div className="max-w-lg oe-theme-card rounded border border-sky-400/25 dark:border-sky-400/20 bg-[#060d1b] dark:bg-slate-900/70 p-5 space-y-4 text-xs">
              <h1 className="text-lg font-bold">Create Staff / Worker Account</h1>
              <form onSubmit={handleSaveWorkerForm} className="space-y-3">
                <label className="block space-y-1">
                  <span className="font-semibold">Full Name</span>
                  <input
                    value={workerDraft.name}
                    onChange={(e) => setWorkerDraft((p) => ({ ...p, name: e.target.value }))}
                    className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                    required
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold">Email Address</span>
                  <input
                    type="email"
                    value={workerDraft.email}
                    onChange={(e) => setWorkerDraft((p) => ({ ...p, email: e.target.value }))}
                    className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                    required
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold">Role</span>
                  <select
                    value={workerDraft.role}
                    onChange={(e) => setWorkerDraft((p) => ({ ...p, role: e.target.value }))}
                    className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-[#060d1b] dark:bg-slate-900"
                  >
                    <option value="Junior Verifier">Junior Verifier</option>
                    <option value="Senior Verifier">Senior Verifier</option>
                    <option value="Payout Operator">Payout Operator</option>
                    <option value="Support Agent">Support Agent</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={workerDraft.canFullInspect}
                    onChange={(e) => setWorkerDraft((p) => ({ ...p, canFullInspect: e.target.checked }))}
                  />
                  Allow Full Inspect permission
                </label>
                <label className="flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={workerDraft.canViewUsers}
                    onChange={(e) => setWorkerDraft((p) => ({ ...p, canViewUsers: e.target.checked }))}
                  />
                  Allow Registered Users directory access
                </label>
                <button type="submit" className="px-4 py-2 rounded bg-[#0284C7] text-white font-bold cursor-pointer">
                  Save Staff Record
                </button>
              </form>
            </div>
          )}

          {/* 10. STAFF / WORKERS ROSTER */}
          {tab === 'workers_roster' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h1 className="text-lg font-bold">Staff Roster ({workers.length})</h1>
                <button
                  type="button"
                  onClick={() => setTab('workers_create')}
                  className="px-3 py-1.5 rounded bg-[#0284C7] text-white text-xs font-bold cursor-pointer"
                >
                  + Add Staff
                </button>
              </div>
              <div className="grid md:grid-cols-2 gap-3 text-xs">
                {workers.map((w) => (
                  <div key={w.uid} className="oe-theme-card rounded border border-sky-400/25 dark:border-sky-400/20 bg-[#060d1b] dark:bg-slate-900/70 p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm">{w.name}</span>
                      <span className="uppercase text-[10px] font-bold">{w.status}</span>
                    </div>
                    <div className="text-slate-500">{w.email} • {w.role}</div>
                    <div className="flex flex-wrap gap-3 pt-1">
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={w.canFullInspect}
                          onChange={(e) => onSaveWorker({ ...w, canFullInspect: e.target.checked })}
                        />
                        Full Inspect
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={w.canViewUsers}
                          onChange={(e) => onSaveWorker({ ...w, canViewUsers: e.target.checked })}
                        />
                        View Users
                      </label>
                      <button
                        type="button"
                        onClick={() => onDeleteWorker(w)}
                        className="ml-auto text-rose-600 font-semibold cursor-pointer"
                      >
                        Recycle
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 11. TELEGRAM HUB */}
          {tab === 'telegram' && (
            <div className="grid lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-5 oe-theme-card rounded border border-sky-400/25 dark:border-sky-400/20 bg-[#060d1b] dark:bg-slate-900/70 p-5 space-y-4 text-xs">
                <h1 className="text-lg font-bold flex items-center gap-2">
                  <Bot className="w-5 h-5" /> Telegram Hub Settings
                </h1>
                <p className="text-slate-400">
                  Bot token is strictly admin-only and never exposed to users or public endpoints.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    onSaveTelegramSettings(tgDraft);
                    const tok = tgDraft.botToken.trim();
                    if (tok) {
                      const gwUrl = (state.buyerStoreConfig?.gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
                      const apiKey = (() => {
                        try {
                          return localStorage.getItem('oe_famapp_gateway_key_v1') || 'oe-famapp-test-2026';
                        } catch {
                          return 'oe-famapp-test-2026';
                        }
                      })();
                      void fetch(`${gwUrl}/api/telegram/config`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
                        body: JSON.stringify({
                          botToken: tok,
                          channelUrl: tgDraft.channelUrl.trim(),
                          groupUrl: tgDraft.groupUrl.trim(),
                          publicUrl: gwUrl,
                          mode: 'auto',
                        }),
                      })
                        .then((r) => (r.ok ? onToast('Telegram Bot synced live to Render!') : null))
                        .catch(() => {});
                    }
                  }}
                  className="space-y-3"
                >
                  <label className="block space-y-1">
                    <span className="font-semibold">Telegram Bot API Token</span>
                    <div className="flex gap-2">
                      <input
                        type={showBotToken ? 'text' : 'password'}
                        value={tgDraft.botToken}
                        onChange={(e) => setTgDraft((p) => ({ ...p, botToken: e.target.value }))}
                        placeholder="123456:ABC-DEF..."
                        autoComplete="off"
                        className="flex-1 px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowBotToken((v) => !v)}
                        className="px-3 rounded border border-sky-400/25 dark:border-slate-700 cursor-pointer"
                        aria-label="Toggle token visibility"
                      >
                        {showBotToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </label>
                  <label className="block space-y-1">
                    <span className="font-semibold">Channel URL / @username</span>
                    <input
                      value={tgDraft.channelUrl}
                      onChange={(e) => setTgDraft((p) => ({ ...p, channelUrl: e.target.value }))}
                      className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-semibold">Support Group URL / @username</span>
                    <input
                      value={tgDraft.groupUrl}
                      onChange={(e) => setTgDraft((p) => ({ ...p, groupUrl: e.target.value }))}
                      className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                    />
                  </label>
                  <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tgDraft.forceJoin}
                      onChange={(e) => setTgDraft((p) => ({ ...p, forceJoin: e.target.checked }))}
                    />
                    Require channel join verification
                  </label>
                  <div>
                    <button type="submit" className="px-4 py-2 rounded bg-[#0284C7] text-white font-bold cursor-pointer">
                      Save Telegram Settings
                    </button>
                  </div>
                </form>
              </div>
              <div className="lg:col-span-7">
                <AdminTelegramBotTester
                  tgDraft={tgDraft}
                  gatewayUrl={state.buyerStoreConfig?.gatewayUrl || 'https://onlineearning-portal.onrender.com'}
                  onImportBotSubmission={async (sub: BotEmailSubmissionDto) => {
                    const ok = await syncBotGmailSubmissionDoc({
                      id: sub.id,
                      userId: sub.uid,
                      userName: sub.userName,
                      userEmail: sub.userEmail,
                      submittedEmail: sub.submittedEmail,
                      submittedPassword: sub.submittedPassword,
                      amount: sub.amount,
                      telegramUserId: sub.telegramUserId,
                    });
                    onToast(ok ? `Imported ${sub.submittedEmail} to Submissions review queue!` : 'Import failed or already exists');
                    return ok;
                  }}
                  onAdminResetUserBind={async (targetUid: string) => {
                    return adminResetTelegramBindDoc(targetUid);
                  }}
                  onToast={onToast}
                />
              </div>
            </div>
          )}

          {/* 12. SPECIAL LOGIN TASK STANDALONE PANEL */}
          {tab === 'special_login' && (
            <div className="space-y-5 text-xs">
              <div className="oe-theme-card rounded border border-amber-300 dark:border-amber-500/40 bg-[#060d1b] dark:bg-slate-900/70 p-5 space-y-3">
                <h1 className="text-lg font-bold flex items-center gap-2">
                  <Star className="w-5 h-5 text-amber-500" /> Special Login Task Config (Daily ₹200)
                </h1>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {(
                    [
                      ['app1', 'App 1 Download Link'],
                      ['app2', 'App 2 Download Link'],
                      ['tutorial', 'Tutorial Video Link'],
                      ['adminPass', 'Shared Admin Password'],
                      ['tgChannel', 'Telegram Channel'],
                      ['tgGroup', 'Help Telegram Group'],
                    ] as const
                  ).map(([field, label]) => (
                    <label key={field} className="block space-y-1">
                      <span className="font-semibold">{label}</span>
                      <input
                        value={specialDraft[field]}
                        onChange={(e) => setSpecialDraft((p) => ({ ...p, [field]: e.target.value }))}
                        className="w-full px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                      />
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => onSaveSpecialConfig(specialDraft)}
                  className="px-4 py-2 rounded bg-amber-500 text-slate-950 font-bold cursor-pointer"
                >
                  Save Special Task Config
                </button>
              </div>

              <div className="space-y-3">
                <h2 className="text-sm font-bold">Member Special Login Requests ({specialRequests.length})</h2>
                <div className="grid md:grid-cols-2 gap-3">
                  {specialRequests.map((req) => (
                    <div key={req.uid} className="oe-theme-card rounded border border-sky-400/25 dark:border-sky-400/20 bg-[#060d1b] dark:bg-slate-900/70 p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-sm">{req.name}</div>
                          <div className="text-slate-500">{req.mobile} • {req.email}</div>
                          <div className="text-[10px] text-slate-400 font-mono">Device: {req.deviceId} • GPS: {req.location}</div>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 uppercase text-[10px] font-bold">
                          {req.status}
                        </span>
                      </div>
                      {req.faceImage && (
                        <img
                          src={req.faceImage}
                          alt={`${req.name} verification`}
                          className="w-20 h-20 object-cover rounded border border-sky-400/25 dark:border-slate-700"
                        />
                      )}
                      <input
                        value={assignPassMap[req.uid] ?? (req.assignedPassword || specialConfig.adminPass)}
                        onChange={(e) => setAssignPassMap((p) => ({ ...p, [req.uid]: e.target.value }))}
                        placeholder="Assigned Shared Password"
                        className="w-full px-2.5 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                      />
                      <textarea
                        rows={2}
                        value={assignNumsMap[req.uid] ?? req.assignedNumbers.join(', ')}
                        onChange={(e) => setAssignNumsMap((p) => ({ ...p, [req.uid]: e.target.value }))}
                        placeholder="100 Mobile Numbers (comma or newline separated)"
                        className="w-full px-2.5 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent font-mono"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const rawNums = assignNumsMap[req.uid] ?? req.assignedNumbers.join(', ');
                            const parsed = rawNums
                              .split(/[,\n]+/)
                              .map((x) => x.trim())
                              .filter(Boolean)
                              .slice(0, 100);
                            onUpdateSpecialRequest(req.uid, {
                              status: 'approved',
                              assignedPassword: assignPassMap[req.uid] ?? specialConfig.adminPass,
                              assignedNumbers: parsed,
                            });
                          }}
                          className="px-3 py-1.5 rounded bg-emerald-600 text-white font-bold cursor-pointer"
                        >
                          Approve &amp; Assign 100-Box Table
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateSpecialRequest(req.uid, { status: 'rejected' })}
                          className="px-3 py-1.5 rounded bg-rose-600 text-white font-bold cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 12B. MANTRA MFS100 3-SHOT FINGER SETUP & BIOMETRIC LOCK */}
          {tab === 'finger_setup' && (
            <div className="max-w-3xl oe-theme-card rounded border border-emerald-400/30 bg-[#060d1b] p-5 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h1 className="text-lg font-bold text-white flex items-center gap-2">
                    <Fingerprint className="w-5 h-5 text-emerald-400" /> MFS100 3-Shot Finger Setup &amp; Image Lock
                  </h1>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Morpho/L1 setup hata diya gaya hai. MFS100 se ek finger 3 baar scan karein (BG Removed + Auto-Aligned • 2/3 Match Rule).
                  </p>
                </div>
                {bioConfig?.enforceOnLogin && onLockAdmin && (
                  <button
                    type="button"
                    onClick={onLockAdmin}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-bold cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" /> Test Lock Now
                  </button>
                )}
              </div>
              {bioConfig && onSaveBioConfig ? (
                <AdminBiometricManager
                  config={bioConfig}
                  onSaveConfig={onSaveBioConfig}
                  onToast={onToast}
                />
              ) : (
                <div className="p-4 rounded border border-sky-400/25 bg-[#030a17] text-slate-300">
                  MFS100 configuration loading...
                </div>
              )}
            </div>
          )}

          {/* 13. SETTINGS */}
          {tab === 'settings' && (
            <div className="max-w-2xl oe-theme-card rounded border border-sky-400/25 dark:border-sky-400/20 bg-[#060d1b] dark:bg-slate-900/70 p-5 space-y-4 text-xs">
              <h1 className="text-lg font-bold">Portal &amp; System Settings</h1>
              <div className="p-3.5 rounded-lg border border-emerald-400/35 bg-emerald-950/20 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                    <Fingerprint className="w-4 h-4" /> Finger Verification 3-Shot Admin Lock (AES-256-GCM Encrypted)
                  </div>
                  <div className="text-[11px] text-slate-300 mt-0.5">
                    Status: <strong>{bioConfig?.enforceOnLogin ? 'Enabled ✅' : 'Disabled'}</strong> • Enrolled Fingers:{' '}
                    <strong>{bioConfig?.mfs100Fingers?.length || 0}</strong> (BG Removed + 2/3 Image Match + Encrypted Vault)
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('finger_setup')}
                  className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                >
                  Open Finger Setup →
                </button>
              </div>
              <div className="p-4 rounded-lg border border-indigo-400/35 bg-indigo-950/25 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-indigo-300 flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4" /> 12-Digit Admin Desk Security Code
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      pin12Configured ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {pin12Configured ? '12-Digit Code Active (Salted SHA-256)' : 'Default Initial Code (121521)'}
                  </span>
                </div>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={12}
                    value={pin12New}
                    onChange={(e) => setPin12New(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    placeholder="New 12-digit numeric code"
                    className="px-3 py-1.5 rounded border border-indigo-400/30 bg-[#030a17] text-white font-mono"
                  />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={12}
                    value={pin12Confirm}
                    onChange={(e) => setPin12Confirm(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    placeholder="Confirm 12-digit code"
                    className="px-3 py-1.5 rounded border border-indigo-400/30 bg-[#030a17] text-white font-mono"
                  />
                </div>
                <button
                  type="button"
                  disabled={pin12Saving}
                  onClick={async () => {
                    if (!/^\d{12}$/.test(pin12New) || pin12New !== pin12Confirm) {
                      onToast('Dono inputs me exact matching 12 digits dalein.');
                      return;
                    }
                    setPin12Saving(true);
                    try {
                      await saveAdmin12DigitPin(pin12New);
                      setPin12Configured(true);
                      setPin12New('');
                      setPin12Confirm('');
                      onToast('🔐 Permanent 12-Digit Admin Vault Code saved (SHA-256 Encrypted)!');
                    } finally {
                      setPin12Saving(false);
                    }
                  }}
                  className="px-3.5 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer"
                >
                  {pin12Saving ? 'Saving...' : pin12Configured ? 'Rotate 12-Digit Code' : 'Save 12-Digit Code'}
                </button>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-semibold">App Version</span>
                  <input
                    value={state.settings.appVersion}
                    onChange={(e) => onUpdateSettings({ appVersion: e.target.value })}
                    className="w-full px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold">Min Withdrawal (₹)</span>
                  <input
                    type="number"
                    value={state.settings.minWithdrawal}
                    onChange={(e) => onUpdateSettings({ minWithdrawal: Number(e.target.value) })}
                    className="w-full px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent tabular-nums"
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-4 pt-1">
                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={state.settings.withdrawalsEnabled}
                    onChange={(e) => onUpdateSettings({ withdrawalsEnabled: e.target.checked })}
                  />
                  Withdrawals Enabled
                </label>
                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={state.settings.maintenanceMode}
                    onChange={(e) => onUpdateSettings({ maintenanceMode: e.target.checked })}
                  />
                  Maintenance Mode Banner
                </label>
              </div>
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div className="font-bold text-emerald-300">Push Live APK Versions (Auto-Update Sync)</div>
                <div className="grid sm:grid-cols-3 gap-3">
                  <label className="block space-y-1">
                    <span className="font-semibold">Required User APK Version</span>
                    <input
                      value={userApkVerPush}
                      onChange={(e) => setUserApkVerPush(e.target.value)}
                      placeholder={PORTAL_CONFIG.userApkVersion}
                      className="w-full px-3 py-1.5 rounded border border-emerald-400/30 bg-transparent font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-semibold">Required Admin APK Version</span>
                    <input
                      value={adminApkVerPush}
                      onChange={(e) => setAdminApkVerPush(e.target.value)}
                      placeholder={PORTAL_CONFIG.adminApkVersion}
                      className="w-full px-3 py-1.5 rounded border border-sky-400/30 bg-transparent font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-semibold">Required Buyer APK Version</span>
                    <input
                      value={buyerApkVerPush}
                      onChange={(e) => setBuyerApkVerPush(e.target.value)}
                      placeholder={PORTAL_CONFIG.buyerApkVersion}
                      className="w-full px-3 py-1.5 rounded border border-indigo-400/30 bg-transparent font-mono"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={apkPushBusy}
                    onClick={async () => {
                      setApkPushBusy(true);
                      try {
                        const res = await adminPushApkVersionsToRtdb(userApkVerPush.trim(), adminApkVerPush.trim(), buyerApkVerPush.trim());
                        if (res.rtdbOk) {
                          setApkPushStatus(`Firestore & RTDB updated (${userApkVerPush} / ${adminApkVerPush} / Buyer ${buyerApkVerPush}).`);
                          onToast(`Pushed ${userApkVerPush}, ${adminApkVerPush} & Buyer ${buyerApkVerPush}!`);
                        } else {
                          setApkPushStatus(`Firestore updated (${userApkVerPush} / ${adminApkVerPush} / Buyer ${buyerApkVerPush}) — RTDB HTTP ${res.rtdbStatus}.`);
                          onToast(`Firestore updated; RTDB returned ${res.rtdbStatus}`);
                        }
                      } catch (err) {
                        onToast(err instanceof Error ? err.message : 'Failed to push APK versions');
                      } finally {
                        setApkPushBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {apkPushBusy ? 'Pushing Versions...' : 'Push Live APK Versions Now'}
                  </button>
                </div>
                {apkPushStatus && (
                  <div className="p-2.5 rounded border border-sky-400/30 bg-[#030a17] text-[11px] text-sky-200 leading-relaxed">
                    {apkPushStatus}
                  </div>
                )}
              </div>
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <div className="font-bold">Full-Screen Kill-Switch &amp; Overlay Previews</div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenPreview('maintenance', 'Scheduled database maintenance')}
                    className="px-3 py-1.5 rounded bg-amber-500 text-slate-950 font-bold cursor-pointer"
                  >
                    Preview Maintenance
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenPreview('hosting_off', 'Hosting temporarily offline')}
                    className="px-3 py-1.5 rounded bg-rose-600 text-white font-bold cursor-pointer"
                  >
                    Preview Hosting Off
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenPreview('suspended', suspendReason)}
                    className="px-3 py-1.5 rounded bg-[#09090B] text-white dark:bg-slate-700 font-bold cursor-pointer"
                  >
                    Preview Suspension Screen
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 14. RECYCLE BIN */}
          {tab === 'recycle' && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="text-lg font-bold">Recycle Bin ({recycleItems.length})</h1>
                {recycleItems.length > 0 && onEmptyRecycleBin && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm('Permanently delete ALL items in Recycle Bin?')) {
                        onEmptyRecycleBin();
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Empty Recycle Bin
                  </button>
                )}
              </div>
              {recycleItems.length === 0 ? (
                <div className="p-8 text-center text-slate-500 border border-dashed border-sky-400/25 dark:border-slate-700 rounded">
                  Recycle bin is empty.
                </div>
              ) : (
                <div className="space-y-2">
                  {recycleItems.map((item) => (
                    <div key={item.id} className="oe-theme-card rounded border border-sky-400/25 dark:border-slate-800 bg-[#060d1b] dark:bg-slate-900/70 p-3 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold">{item.label}</div>
                        <div className="text-[10px] text-slate-500 uppercase">{item.kind} • {item.deletedAt}</div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => onRestoreRecycleItem(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-sky-400/25 dark:border-slate-700 font-semibold cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRecycleItem(item.id)}
                          className="px-2.5 py-1 rounded bg-rose-600 text-white font-semibold cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 14B. FLAGS & ALERTS (DUPLICATE MAC/DEVICE, IP, GMAIL, UNUSUAL ACTIVITY) */}
          {tab === 'flags' && (
            <div className="space-y-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-lg font-bold flex items-center gap-2 text-white">
                    <ShieldAlert className="w-5 h-5 text-rose-400" /> Flags &amp; Anti-Fraud Alerts ({flagSummary.totalFlags})
                  </h1>
                  <p className="text-slate-400">
                    Auto-detects 2+ accounts from the same Device ID (MAC), same IP address, duplicate submitted Gmails, and unusual/warned accounts.
                  </p>
                </div>
                {flagSummary.dupDevices.some(([, list]) => list.length >= 3 && list.some((u) => (u.status || 'active') === 'active')) && (
                  <button
                    type="button"
                    onClick={() => {
                      let count = 0;
                      flagSummary.dupDevices.forEach(([, list]) => {
                        if (list.length >= 3) {
                          list.forEach((u) => {
                            if ((u.status || 'active') === 'active') {
                              onUpdateUserStatus(u.id, 'suspended');
                              count++;
                            }
                          });
                        }
                      });
                      onToast(`Auto-blocked ${count} suspicious multi-device accounts`);
                    }}
                    className="px-3.5 py-2 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                  >
                    Block All Critical Suspicious (3+ MAC)
                  </button>
                )}
              </div>

              {/* 4 Summary Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded border border-rose-500/30 bg-[#060d1b]">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Duplicate Device / MAC</div>
                  <div className="text-2xl font-extrabold text-rose-400 tabular-nums mt-1">{flagSummary.dupDevices.length}</div>
                </div>
                <div className="p-3.5 rounded border border-amber-500/30 bg-[#060d1b]">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Same IP Address</div>
                  <div className="text-2xl font-extrabold text-amber-400 tabular-nums mt-1">{flagSummary.dupIps.length}</div>
                </div>
                <div className="p-3.5 rounded border border-sky-500/30 bg-[#060d1b]">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Duplicate Gmails</div>
                  <div className="text-2xl font-extrabold text-sky-400 tabular-nums mt-1">{flagSummary.dupEmails.length}</div>
                </div>
                <div className="p-3.5 rounded border border-purple-500/30 bg-[#060d1b]">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Suspended / Pending Review</div>
                  <div className="text-2xl font-extrabold text-purple-300 tabular-nums mt-1">{flagSummary.suspendedUsers.length}</div>
                </div>
              </div>

              {/* Duplicate / Multi-Account Faces & Bank Accounts */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                <div className="rounded border border-rose-500/40 bg-[#060d1b] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-rose-300">
                      Duplicate / Multi-Account Faces ({flagSummary.dupFaces.length})
                    </h2>
                    <span className="text-[10px] text-rose-200/80">Auto Face Verification Tree</span>
                  </div>
                  {flagSummary.dupFaces.length === 0 ? (
                    <p className="text-slate-400">No duplicate withdrawal faces detected.</p>
                  ) : (
                    <div className="space-y-3">
                      {flagSummary.dupFaces.map((fp) => (
                        <div key={fp.id} className="p-3 rounded border border-rose-500/35 bg-[#030a17] space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-rose-300">{fp.reason}</span>
                            {fp.pct > 0 && (
                              <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                                {fp.pct.toFixed(1)}% Match
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-3">
                            {fp.previewA && (
                              <img src={fp.previewA} alt="Face A" className="w-12 h-12 rounded-full object-cover border-2 border-rose-400" />
                            )}
                            {fp.previewB && (
                              <img src={fp.previewB} alt="Face B" className="w-12 h-12 rounded-full object-cover border-2 border-amber-400" />
                            )}
                            <div className="text-xs space-y-0.5">
                              <div className="font-bold text-white">
                                User A: {fp.uA.name} ({fp.uA.email || fp.uA.id})
                              </div>
                              {fp.uB && (
                                <div className="font-bold text-amber-300">
                                  User B: {fp.uB.name} ({fp.uB.email || fp.uB.id})
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => setInspectUid(fp.uA.id)}
                              className="px-2.5 py-1 rounded bg-[#0284C7] text-white text-[11px] font-bold cursor-pointer"
                            >
                              Inspect User A
                            </button>
                            <button
                              type="button"
                              onClick={() => onUpdateUserStatus(fp.uA.id, 'suspended')}
                              className="px-2.5 py-1 rounded bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                            >
                              Suspend User A
                            </button>
                            {fp.uB && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setInspectUid(fp.uB!.id)}
                                  className="px-2.5 py-1 rounded bg-sky-700 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  Inspect User B
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onUpdateUserStatus(fp.uB!.id, 'suspended')}
                                  className="px-2.5 py-1 rounded bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  Suspend User B
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded border border-amber-500/40 bg-[#060d1b] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-amber-300">
                      Shared Bank Accounts ({flagSummary.dupBanks.length})
                    </h2>
                    <span className="text-[10px] text-amber-200/80">1 Bank Per Account Guard</span>
                  </div>
                  {flagSummary.dupBanks.length === 0 ? (
                    <p className="text-slate-400">No shared bank accounts detected.</p>
                  ) : (
                    <div className="space-y-3">
                      {flagSummary.dupBanks.map((b) => (
                        <div key={b.acctKey} className="p-3 rounded border border-amber-500/35 bg-[#030a17] space-y-2">
                          <div className="font-mono text-xs font-bold text-amber-300">
                            {b.bankName} • A/C {b.acctKey} ({b.users.length} Users)
                          </div>
                          {b.users.map((u) => (
                            <div key={u.id} className="flex items-center justify-between gap-2 text-xs">
                              <span className="text-white truncate">{u.name} ({u.email || u.id})</span>
                              <button
                                type="button"
                                onClick={() => setInspectUid(u.id)}
                                className="px-2 py-0.5 rounded bg-[#0284C7] text-white text-[10px] font-bold cursor-pointer"
                              >
                                Inspect
                              </button>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Duplicate Device ID / MAC Section (Tree View) */}
              <div className="rounded border border-rose-500/30 bg-[#060d1b] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-rose-300">
                    Same Device ID / MAC Address — Tree View ({flagSummary.dupDevices.length})
                  </h2>
                  <span className="text-[10px] text-slate-400">2+ accounts flagged • 3+ CRITICAL</span>
                </div>
                {flagSummary.dupDevices.length === 0 ? (
                  <p className="text-slate-400">No duplicate Device ID / MAC addresses detected yet.</p>
                ) : (
                  <div className="space-y-4">
                    {flagSummary.dupDevices.map(([deviceId, users]) => (
                      <div key={deviceId} className="p-3 rounded border border-rose-500/30 bg-[#030a17] space-y-2">
                        {/* Root Node */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                          <div className="font-mono font-bold text-rose-300 flex items-center gap-2 flex-wrap">
                            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" />
                            <span>{deviceId}</span>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              users.length > 2 ? 'bg-rose-600 text-white' : 'bg-amber-500 text-slate-950'
                            }`}>
                              {users.length} Accounts {users.length > 2 ? '• CRITICAL' : '• WARNING'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedUserIds(users.map((u) => u.id));
                              setMultiInspectOpen(true);
                            }}
                            className="px-2.5 py-1 rounded bg-[#0284C7] text-white font-bold cursor-pointer"
                          >
                            Inspect All ({users.length})
                          </button>
                        </div>
                        {/* Tree Branches */}
                        <div className="ml-2 pl-4 border-l-2 border-rose-500/40 space-y-2">
                          {users.map((u) => {
                            const st = u.status || 'active';
                            return (
                              <div key={u.id} className="relative">
                                <span className="absolute -left-4 top-4 w-4 h-0.5 bg-rose-500/40" />
                                <div className="p-2.5 rounded border border-slate-800 bg-[#060d1b] flex flex-wrap items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="font-bold text-white truncate">{u.name}</div>
                                    <div className="text-[11px] text-sky-300 truncate">{u.email || 'No Gmail'}</div>
                                    <div className="text-[10px] text-emerald-300 font-mono">
                                      {u.phone || 'No Phone'} • IP: {u.ipAddress || '—'} • Loc: {u.location || '—'}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <span className="font-bold text-white tabular-nums">{formatINR(u.balance)}</span>
                                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                      st === 'suspended' ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'
                                    }`}>{st}</span>
                                    <button
                                      type="button"
                                      onClick={() => setInspectUid(u.id)}
                                      className="px-2 py-0.5 rounded bg-[#0284C7] text-white text-[10px] font-bold cursor-pointer"
                                    >
                                      Full Inspect
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onUpdateUserStatus(u.id, st === 'suspended' ? 'active' : 'suspended')}
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                        st === 'suspended' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                                      }`}
                                    >
                                      {st === 'suspended' ? 'Activate' : 'Suspend'}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Same IP Address Section (Tree View) */}
              <div className="rounded border border-amber-500/30 bg-[#060d1b] p-4 space-y-3">
                <h2 className="text-sm font-bold text-amber-300">
                  Same IP Address — Tree View ({flagSummary.dupIps.length})
                </h2>
                {flagSummary.dupIps.length === 0 ? (
                  <p className="text-slate-400">No duplicate IP addresses detected yet.</p>
                ) : (
                  <div className="space-y-4">
                    {flagSummary.dupIps.map(([ip, users]) => (
                      <div key={ip} className="p-3 rounded border border-amber-500/30 bg-[#030a17] space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                          <div className="font-mono font-bold text-amber-300 flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                            <span>IP: {ip}</span>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold">
                              {users.length} Accounts
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedUserIds(users.map((u) => u.id));
                              setMultiInspectOpen(true);
                            }}
                            className="px-2.5 py-1 rounded bg-[#0284C7] text-white font-bold cursor-pointer"
                          >
                            Inspect All ({users.length})
                          </button>
                        </div>
                        <div className="ml-2 pl-4 border-l-2 border-amber-500/40 space-y-2">
                          {users.map((u) => {
                            const st = u.status || 'active';
                            return (
                              <div key={u.id} className="relative">
                                <span className="absolute -left-4 top-4 w-4 h-0.5 bg-amber-500/40" />
                                <div className="p-2.5 rounded border border-slate-800 bg-[#060d1b] flex flex-wrap items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="font-bold text-white truncate">{u.name}</div>
                                    <div className="text-[11px] text-sky-300 truncate">{u.email || 'No Gmail'}</div>
                                    <div className="text-[10px] text-amber-300 font-mono">
                                      {u.phone || 'No Phone'} • Dev: {u.deviceId || '—'}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <span className="font-bold text-white tabular-nums">{formatINR(u.balance)}</span>
                                    <button
                                      type="button"
                                      onClick={() => setInspectUid(u.id)}
                                      className="px-2 py-0.5 rounded bg-[#0284C7] text-white text-[10px] font-bold cursor-pointer"
                                    >
                                      Full Inspect
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onUpdateUserStatus(u.id, st === 'suspended' ? 'active' : 'suspended')}
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                        st === 'suspended' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                                      }`}
                                    >
                                      {st === 'suspended' ? 'Activate' : 'Suspend'}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Duplicate Submitted Gmails (Tree View) */}
              <div className="rounded border border-sky-500/30 bg-[#060d1b] p-4 space-y-3">
                <h2 className="text-sm font-bold text-sky-300">
                  Duplicate Submitted Gmails — Tree View ({flagSummary.dupEmails.length})
                </h2>
                {flagSummary.dupEmails.length === 0 ? (
                  <p className="text-slate-400">No duplicate submitted Gmails found.</p>
                ) : (
                  <div className="space-y-4">
                    {flagSummary.dupEmails.map(({ email, users, userIds }) => (
                      <div key={email} className="p-3 rounded border border-sky-500/30 bg-[#030a17] space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                          <div className="font-mono font-bold text-sky-300 flex items-center gap-2 flex-wrap">
                            <span className="w-2.5 h-2.5 rounded-full bg-sky-400 inline-block" />
                            <span>{email}</span>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 font-bold">
                              {userIds.length} Accounts Linked
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedUserIds(userIds);
                              setMultiInspectOpen(true);
                            }}
                            className="px-2.5 py-1 rounded bg-[#0284C7] text-white font-bold cursor-pointer"
                          >
                            Inspect Linked ({userIds.length})
                          </button>
                        </div>
                        <div className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded px-2.5 py-1.5">
                          <span className="font-bold">Reason Flagged:</span> Same Gmail ID (<span className="font-mono text-sky-300">{email}</span>) was submitted by {userIds.length} different accounts (duplicate task payout risk).
                        </div>
                        <div className="ml-2 pl-4 border-l-2 border-sky-500/40 space-y-2.5">
                          {userIds.map((uid) => {
                            const u = users.find((x) => x.id === uid);
                            const st = u?.status || 'active';
                            const matchingSubs = state.submissions.filter(
                              (s) => s.userId === uid && (s.submittedEmail || '').trim().toLowerCase() === email
                            );
                            return (
                              <div key={uid} className="relative">
                                <span className="absolute -left-4 top-4 w-4 h-0.5 bg-sky-500/40" />
                                <div className="p-3 rounded border border-slate-800 bg-[#060d1b] space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="font-bold text-white truncate">{u ? u.name : 'Unknown Member'}</div>
                                      <div className="text-xs text-sky-300 truncate">{u?.email || 'No Gmail'}</div>
                                      <div className="text-xs text-emerald-300 font-mono">
                                        {u?.phone || 'No Phone'} • Dev: {u?.deviceId || '—'} • IP: {u?.ipAddress || '—'}
                                      </div>
                                    </div>
                                    {u && (
                                      <div className="flex items-center gap-2 shrink-0">
                                        <span className="font-bold text-white tabular-nums">{formatINR(u.balance)}</span>
                                        <button
                                          type="button"
                                          onClick={() => setInspectUid(u.id)}
                                          className="px-2.5 py-1 rounded bg-[#0284C7] text-white text-xs font-bold cursor-pointer"
                                        >
                                          Full Inspect
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => onUpdateUserStatus(u.id, st === 'suspended' ? 'active' : 'suspended')}
                                          className={`px-2.5 py-1 rounded text-xs font-bold cursor-pointer ${
                                            st === 'suspended' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                                          }`}
                                        >
                                          {st === 'suspended' ? 'Activate' : 'Suspend'}
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                  {/* Flagged Tasks for this account */}
                                  {matchingSubs.length > 0 && (
                                    <div className="pl-3 border-l-2 border-sky-400/30 space-y-1.5 pt-1">
                                      <div className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                                        Flagged Tasks ({matchingSubs.length}):
                                      </div>
                                      {matchingSubs.map((sub) => (
                                        <div
                                          key={sub.id}
                                          className="p-2 rounded bg-[#030a17] border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                                        >
                                          <div className="min-w-0">
                                            <div className="font-semibold text-white truncate">
                                              {sub.taskTitle || sub.taskCode}
                                            </div>
                                            <div className="text-[11px] text-slate-300 font-mono truncate">
                                              Submitted: {maskEmail(sub.submittedEmail)} • {sub.submittedAt || '—'}
                                            </div>
                                          </div>
                                          <div className="flex items-center gap-2 shrink-0">
                                            <span className="font-bold text-emerald-300 tabular-nums">
                                              {formatINR(sub.creditedAmount ?? sub.amount)}
                                            </span>
                                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                              sub.status === 'Approved'
                                                ? 'bg-emerald-500/20 text-emerald-300'
                                                : sub.status === 'Rejected'
                                                ? 'bg-rose-500/20 text-rose-300'
                                                : 'bg-amber-500/20 text-amber-300'
                                            }`}>
                                              {sub.status}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => openSubDrawer(sub)}
                                              className="px-2 py-0.5 rounded bg-[#0284C7] hover:bg-sky-500 text-white text-xs font-bold cursor-pointer"
                                            >
                                              Review Task
                                            </button>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Suspended / Pending Review Users (Warned Users moved to dedicated Warnings tab) */}
              <div className="rounded border border-purple-500/30 bg-[#060d1b] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-purple-300">
                    Suspended &amp; Pending Review Users ({flagSummary.suspendedUsers.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => navigate('warnings')}
                    className="px-2.5 py-1 rounded bg-amber-500 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    Open Warnings Tab ({flagSummary.warnedUsers.length})
                  </button>
                </div>
                {flagSummary.suspendedUsers.length === 0 ? (
                  <p className="text-slate-300 text-sm">No suspended or pending review accounts right now.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {flagSummary.suspendedUsers.map((u) => {
                      const st = u.status || 'active';
                      return (
                        <div key={u.id} className="p-3.5 rounded border border-purple-500/25 bg-[#030a17] space-y-2 text-sm">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-white truncate">{u.name}</div>
                              <div className="text-xs text-sky-300 truncate">{u.email || 'No Gmail'}</div>
                              <div className="text-xs text-emerald-300 font-mono">{u.phone || 'No Phone'}</div>
                              {st === 'suspended' && u.suspendedAt && (
                                <div className="text-xs text-rose-300 font-mono mt-0.5">
                                  Suspended: {u.suspendedAt}
                                </div>
                              )}
                            </div>
                            <span className={`px-2 py-0.5 rounded text-xs font-bold uppercase shrink-0 ${
                              st === 'suspended' ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-300'
                            }`}>
                              {st}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setInspectUid(u.id)}
                              className="px-3 py-1 rounded bg-[#0284C7] text-white text-xs font-bold cursor-pointer"
                            >
                              Full Inspect
                            </button>
                            <button
                              type="button"
                              onClick={() => onUpdateUserStatus(u.id, st === 'suspended' ? 'active' : 'suspended')}
                              className={`px-3 py-1 rounded text-xs font-bold cursor-pointer ${
                                st === 'suspended' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                              }`}
                            >
                              {st === 'suspended' ? 'Activate' : 'Suspend'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 14C. DEDICATED WARNINGS TAB */}
          {tab === 'warnings' && (
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold flex items-center gap-2 text-white">
                    <AlertTriangle className="w-5 h-5 text-amber-400" /> Issued Warnings ({flagSummary.warnedUsers.length})
                  </h1>
                  <p className="text-slate-300 text-xs mt-0.5">
                    All users who have received an official warning from Admin.
                  </p>
                </div>
              </div>
              {flagSummary.warnedUsers.length === 0 ? (
                <div className="p-8 rounded border border-amber-500/25 bg-[#060d1b] text-center text-slate-300">
                  No users have active warnings right now.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {flagSummary.warnedUsers.map((u) => {
                    const st = u.status || 'active';
                    return (
                      <div key={u.id} className="p-4 rounded border border-amber-500/35 bg-[#060d1b] space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-base text-white truncate">{u.name}</div>
                            <div className="text-xs text-sky-300 truncate">{u.email || 'No Gmail'}</div>
                            <div className="text-xs text-emerald-300 font-mono">{u.phone || 'No Phone'}</div>
                          </div>
                          <span className={`px-2 py-0.5 rounded text-xs font-bold uppercase shrink-0 ${
                            st === 'suspended' ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'
                          }`}>
                            {st}
                          </span>
                        </div>
                        <div className="text-xs text-amber-200 bg-amber-500/15 border border-amber-500/30 rounded p-2.5 leading-relaxed">
                          {u.adminWarning}
                        </div>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setInspectUid(u.id)}
                            className="px-3 py-1.5 rounded bg-[#0284C7] text-white text-xs font-bold cursor-pointer"
                          >
                            Full Inspect
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setWarnTarget({ uid: u.id, name: u.name });
                              setWarnText(u.adminWarning || suspendReason);
                            }}
                            className="px-3 py-1.5 rounded bg-amber-500 text-slate-950 text-xs font-bold cursor-pointer"
                          >
                            Edit Warning
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateUserStatus(u.id, st === 'suspended' ? 'active' : 'suspended')}
                            className={`px-3 py-1.5 rounded text-xs font-bold cursor-pointer ${
                              st === 'suspended' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                            }`}
                          >
                            {st === 'suspended' ? 'Activate' : 'Suspend'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 15. ADMIN REPORTS (PDF & PRINT — HIDDEN FROM USERS) */}
          {tab === 'reports' && (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-lg font-bold">Admin Reports (PDF / Print / CSV)</h1>
                  <p className="text-slate-500">Exclusive admin ledger export view. Hidden from standard user accounts.</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadReportCsv}
                    className="px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-[#060d1b] dark:bg-slate-900 font-bold cursor-pointer"
                  >
                    Download CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#0284C7] text-white font-bold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print / Save PDF
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                <select
                  value={reportKind}
                  onChange={(e) => setReportKind(e.target.value as 'submissions' | 'withdrawals' | 'users')}
                  className="px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-[#060d1b] dark:bg-slate-900"
                >
                  <option value="submissions">Task Submissions Report</option>
                  <option value="withdrawals">Withdrawals Report</option>
                  <option value="users">Members Summary Report</option>
                </select>
                <select
                  value={reportStatus}
                  onChange={(e) => setReportStatus(e.target.value as typeof reportStatus)}
                  className="px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-[#060d1b] dark:bg-slate-900"
                >
                  <option value="all">All Statuses</option>
                  <option value="Pending">Pending</option>
                  <option value="Approved">Approved</option>
                  <option value="Paid">Paid</option>
                  <option value="Rejected">Rejected</option>
                </select>
                <select
                  value={reportMember}
                  onChange={(e) => setReportMember(e.target.value)}
                  className="px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-[#060d1b] dark:bg-slate-900"
                >
                  <option value="all">All Members</option>
                  {state.users.map((u) => (
                    <option key={u.id} value={u.id}>{u.name} ({u.email || u.phone || u.appId})</option>
                  ))}
                </select>
              </div>

              <div className="oe-theme-card rounded border border-sky-400/25 dark:border-sky-400/20 bg-[#060d1b] dark:bg-slate-900/70 p-4 overflow-x-auto">
                <div className="text-sm font-bold mb-2">
                  OnlineEarning Official {reportKind.toUpperCase()} Report — {new Date().toLocaleDateString('en-IN')}
                </div>
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-sky-400/25 dark:border-slate-800 uppercase">
                    <tr>
                      <th className="py-2 pr-3">{reportKind === 'users' ? 'Gmail (User ID)' : 'ID'}</th>
                      <th className="py-2 pr-3">Member</th>
                      <th className="py-2 pr-3">Detail</th>
                      <th className="py-2 pr-3">Amount</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {reportKind === 'submissions' &&
                      state.submissions
                        .filter((s) => (reportStatus === 'all' || s.status === reportStatus) && (reportMember === 'all' || s.userId === reportMember))
                        .map((s) => (
                          <tr key={s.id}>
                            <td className="py-2 pr-3 font-mono">{s.id}</td>
                            <td className="py-2 pr-3">{s.userName}</td>
                            <td className="py-2 pr-3">{s.submittedEmail ? maskEmail(s.submittedEmail) : s.taskTitle}</td>
                            <td className="py-2 pr-3 tabular-nums font-bold">{formatINR(s.creditedAmount ?? s.amount)}</td>
                            <td className="py-2 font-bold">{s.status}</td>
                          </tr>
                        ))}
                    {reportKind === 'withdrawals' &&
                      state.withdrawals
                        .filter((w) => (reportStatus === 'all' || w.status === reportStatus) && (reportMember === 'all' || w.userId === reportMember))
                        .map((w) => (
                          <tr key={w.id}>
                            <td className="py-2 pr-3 font-mono">{w.id}</td>
                            <td className="py-2 pr-3">{w.userName}</td>
                            <td className="py-2 pr-3">{w.method} — {w.destination}</td>
                            <td className="py-2 pr-3 tabular-nums font-bold">{formatINR(w.amount)}</td>
                            <td className="py-2 font-bold">{w.status}</td>
                          </tr>
                        ))}
                    {reportKind === 'users' &&
                      state.users.map((u) => (
                        <tr key={u.id}>
                          <td className="py-2 pr-3 font-mono">{u.email || u.phone || u.appId}</td>
                          <td className="py-2 pr-3">{u.name}</td>
                          <td className="py-2 pr-3">Gmails: {u.verifiedGmails} • Joined: {u.joinedAt}</td>
                          <td className="py-2 pr-3 tabular-nums font-bold">{formatINR(u.balance)}</td>
                          <td className="py-2 font-bold uppercase">{u.status || 'active'}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 16. APK & TESTING HUB */}
          {tab === 'apk_testing' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-lg font-bold flex items-center gap-2 text-emerald-300">
                    <Smartphone className="w-5 h-5" /> Android APK &amp; Testing Hub
                  </h1>
                  <p className="text-xs text-slate-300">
                    Manage your Android app release, build info, and standalone mobile register UI preview.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`https://github.com/onlineearningcv/onlineearning/releases/download/latest-apk/OnlineEarning_${PORTAL_CONFIG.userApkVersion}.apk`}
                    download={`OnlineEarning_${PORTAL_CONFIG.userApkVersion}.apk`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow"
                  >
                    <Download className="w-4 h-4" /> Download User APK ({PORTAL_CONFIG.userApkVersion})
                  </a>
                  <a
                    href={`https://github.com/onlineearningcv/onlineearning/releases/download/latest-admin-apk/OnlineEarningAdmin_${PORTAL_CONFIG.adminApkVersion}.apk`}
                    download={`OnlineEarningAdmin_${PORTAL_CONFIG.adminApkVersion}.apk`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow"
                  >
                    <Download className="w-4 h-4" /> Download Admin APK ({PORTAL_CONFIG.adminApkVersion})
                  </a>
                  <a
                    href="/apk-register-preview.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shadow"
                  >
                    <ExternalLink className="w-4 h-4" /> Open Full Mobile Preview
                  </a>
                  <a
                    href="https://github.com/onlineearningcv/onlineearning/actions"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 text-xs font-semibold"
                  >
                    <ExternalLink className="w-4 h-4" /> GitHub APK Builds
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl bg-[#071528] border border-emerald-500/30 p-4">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">App Name</div>
                  <div className="text-lg font-extrabold text-white mt-1">Online Earning</div>
                  <div className="text-xs text-emerald-300 mt-0.5">No domain shown in app</div>
                </div>
                <div className="rounded-xl bg-[#071528] border border-sky-500/30 p-4">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">Package ID</div>
                  <div className="text-base font-extrabold font-mono text-sky-300 mt-1">cv.onlineearning.app</div>
                  <div className="text-xs text-slate-300 mt-0.5">Capacitor Android Build</div>
                </div>
                <div className="rounded-xl bg-[#071528] border border-amber-500/30 p-4">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">Current Version</div>
                  <div className="text-lg font-extrabold text-amber-300 mt-1">{state.settings.appVersion || PORTAL_CONFIG.appVersion}</div>
                  <div className="text-xs text-slate-300 mt-0.5">In-App Update Sync: Active</div>
                </div>
                <div className="rounded-xl bg-[#071528] border border-purple-500/30 p-4">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">UI Mode</div>
                  <div className="text-lg font-extrabold text-purple-300 mt-1">Offline Bundle</div>
                  <div className="text-xs text-slate-300 mt-0.5">Only data uses internet</div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-5 space-y-4">
                  <div className="rounded-xl bg-[#071528] border border-sky-400/25 p-4 space-y-3">
                    <h2 className="text-sm font-bold text-white">APK Testing Checklist &amp; Details</h2>
                    <ul className="text-xs text-slate-200 space-y-2 list-disc list-inside leading-relaxed">
                      <li>Direct APK Release URL: <span className="font-mono text-emerald-300 break-all">{`releases/download/latest-apk/OnlineEarning_${PORTAL_CONFIG.userApkVersion}.apk`}</span></li>
                      <li>Design &amp; screens are bundled inside the APK (offline UI) — Firebase data loads over internet.</li>
                      <li>OTA Auto-Update checks GitHub Releases &amp; Firebase versions inside installed User &amp; Admin APKs automatically.</li>
                      <li>Dedicated mobile app Register UI preview is shown on the right — exact PDF-style layout rebranded to <strong>Online Earning</strong> with fixed testing OTP <strong className="text-emerald-300 font-mono">121521</strong>, 60s countdown, Show/Hide password, and Download APK link.</li>
                    </ul>
                    <div className="pt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            navigator.clipboard?.writeText(`https://github.com/onlineearningcv/onlineearning/releases/download/latest-apk/OnlineEarning_${PORTAL_CONFIG.userApkVersion}.apk`);
                            onToast('APK download link copied!');
                          } catch {
                            onToast('Copy failed — please copy link manually.');
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-white cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copy APK Link
                      </button>
                      <a
                        href="/apk-register-preview.html"
                        download="online-earning-app-register-preview.html"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-900/60 hover:bg-emerald-800/70 border border-emerald-500/40 text-xs font-semibold text-emerald-200"
                      >
                        <Download className="w-3.5 h-3.5" /> Download Preview HTML
                      </a>
                    </div>
                  </div>

                  {/* Bulk Blaster Brand Name OTP API Card */}
                  <div className="rounded-xl bg-[#071528] border border-purple-400/30 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h2 className="text-sm font-bold text-white flex items-center gap-2">
                        Bulk Blaster OTP API
                      </h2>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          bbMode === 'live' && bbApiKey.trim()
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                            : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                        }`}
                      >
                        {bbMode === 'live' && bbApiKey.trim() ? `LIVE • ${bbRoute}` : 'FIXED OTP • 121521'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      Endpoint: <span className="font-mono text-sky-300 break-all">bulkblaster-otp-api-ch-290441563653.asia-south1.run.app/send-otp</span>
                    </p>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setBbMode('fixed')}
                        className={`py-2 px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                          bbMode === 'fixed'
                            ? 'bg-amber-600/30 border-amber-400 text-amber-200'
                            : 'bg-slate-900 border-slate-700 text-slate-300'
                        }`}
                      >
                        Fixed OTP (121521)
                      </button>
                      <button
                        type="button"
                        onClick={() => setBbMode('live')}
                        className={`py-2 px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                          bbMode === 'live'
                            ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200'
                            : 'bg-slate-900 border-slate-700 text-slate-300'
                        }`}
                      >
                        Live Bulk Blaster
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      <div>
                        <label className="block text-[11px] text-slate-300 font-semibold mb-1">
                          Bulk Blaster API Key (saved locally in browser)
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            type={bbShowKey ? 'text' : 'password'}
                            value={bbApiKey}
                            onChange={(e) => setBbApiKey(e.target.value)}
                            placeholder="Paste your apiKey from Bulk Blaster dashboard"
                            className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-sky-400"
                          />
                          <button
                            type="button"
                            onClick={() => setBbShowKey((v) => !v)}
                            className="p-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
                            title={bbShowKey ? 'Hide key' : 'Show key'}
                          >
                            {bbShowKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] text-slate-300 font-semibold mb-1">Brand Name</label>
                          <input
                            type="text"
                            value={bbBrand}
                            onChange={(e) => setBbBrand(e.target.value)}
                            maxLength={30}
                            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-sky-400"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-300 font-semibold mb-1">Sender Route</label>
                          <select
                            value={bbRoute}
                            onChange={(e) => setBbRoute(e.target.value === 'SECUREOTP' ? 'SECUREOTP' : 'CHORHA')}
                            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-sky-400"
                          >
                            <option value="CHORHA">CHORHA (DLT Primary)</option>
                            <option value="SECUREOTP">SecureOTP (Route 2)</option>
                          </select>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={saveBbSettings}
                        className="w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold cursor-pointer"
                      >
                        Save OTP Settings &amp; Sync Preview
                      </button>

                      <div className="pt-2 border-t border-slate-800 space-y-2">
                        <div className="flex gap-2">
                          <input
                            type="tel"
                            value={bbTestPhone}
                            onChange={(e) => setBbTestPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                            placeholder="10-digit test mobile no."
                            maxLength={10}
                            className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-emerald-400"
                          />
                          <button
                            type="button"
                            disabled={bbTestLoading}
                            onClick={sendBbTestOtp}
                            className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                          >
                            {bbTestLoading ? 'Sending...' : 'Test OTP'}
                          </button>
                        </div>
                        {bbTestResp && (
                          <pre className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-emerald-300 font-mono whitespace-pre-wrap break-all max-h-40 overflow-auto">
                            {bbTestResp}
                          </pre>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-7 flex flex-col items-center">
                  <div className="w-full max-w-[430px] rounded-[28px] border-4 border-slate-700 bg-slate-900 p-2 shadow-2xl">
                    <div className="flex items-center justify-between px-4 py-1.5 text-[11px] font-semibold text-slate-300">
                      <span>Mobile App Register Preview</span>
                      <a
                        href="/apk-register-preview.html"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sky-300 hover:underline inline-flex items-center gap-1"
                      >
                        Full Screen <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    <iframe
                      key={bbIframeKey}
                      title="Online Earning Mobile App Register UI Preview"
                      src="/apk-register-preview.html"
                      className="w-full h-[680px] rounded-[20px] bg-white border-0"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 17. PAYMENT & BUYER REVENUE DASHBOARD */}
          {tab === 'payment_dashboard' && (() => {
            const soldIds = new Set(buyerGmailsList.map((g) => g.submissionId).filter(Boolean));
            const availPool = state.submissions.filter(
              (s) =>
                s.status === 'Approved' &&
                String(s.taskCode || '').toLowerCase().includes('gmail') &&
                Boolean(s.submittedEmail) &&
                !soldIds.has(s.id)
            );
            return (
              <PaymentDashboard
                users={state.users}
                buyerProfiles={buyerProfilesList}
                buyerOrders={state.buyerOrders || []}
                availableApprovedGmails={availPool}
                paymentTransactions={paymentTransactions}
                complaints={state.complaints}
                paymentRecycleItems={recycleItems.filter(
                  (r) => r.kind === 'payment_txn' || r.kind === 'buyer_order' || r.kind === 'payment_complaint'
                )}
                buyerStoreConfig={state.buyerStoreConfig}
                onSaveBuyerStoreConfig={onSaveBuyerStoreConfig || (async () => {})}
                onCreateGatewayBuyerOrder={onCreateGatewayBuyerOrder || (async () => {})}
                onApproveBuyerOrder={onApproveBuyerOrder || (async () => {})}
                onRejectBuyerOrder={onRejectBuyerOrder || (async () => {})}
                onUpdatePaymentTxn={onUpdatePaymentTxn}
                onReconcileVerifiedPayment={onReconcileVerifiedPayment}
                onDeletePaymentTxn={onDeletePaymentTxn}
                onMovePaymentTxnToBin={onMovePaymentTxnToBin}
                onMoveBuyerOrderToBin={onMoveBuyerOrderToBin}
                onMovePaymentComplaintToBin={onMovePaymentComplaintToBin}
                onRestoreRecycleItem={onRestoreRecycleItem}
                onDeleteRecycleItem={onDeleteRecycleItem}
                onEmptyPaymentRecycleBin={onEmptyPaymentRecycleBin}
                onResolvePaymentComplaint={onResolvePaymentComplaint}
                onOpenGatewayLab={() => navigate('payment_testing')}
                onToast={onToast}
              />
            );
          })()}

          {/* 18. FAMAPP PAYMENT GATEWAY TESTING */}
          {tab === 'payment_testing' && <FamAppGatewayTester onToast={onToast} />}
        </main>
      </div>

      {/* Floating Multi-Inspect Switcher Bar */}
      {selectedUserIds.length > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-[94vw] rounded bg-[#09090B] text-white dark:bg-slate-900 border border-slate-700 dark:border-cyan-400/50 shadow-2xl px-3 py-2 flex items-center gap-2 overflow-x-auto text-xs">
          <span className="font-bold whitespace-nowrap text-amber-400">
            Inspect Queue ({selectedUserIds.length}):
          </span>
          {selectedUserIds.map((id) => {
            const u = state.users.find((x) => x.id === id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => setInspectUid(id)}
                className={`px-2 py-1 rounded whitespace-nowrap cursor-pointer font-semibold ${
                  inspectUid === id ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 hover:bg-slate-700'
                }`}
              >
                {u ? u.name : id.slice(0, 8)}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMultiInspectOpen(true)}
            className="px-2.5 py-1 rounded bg-[#0284C7] hover:bg-sky-500 text-white font-bold cursor-pointer shrink-0 whitespace-nowrap"
          >
            Compare All ({selectedUserIds.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedUserIds([]);
              setInspectUid(null);
              setMultiInspectOpen(false);
            }}
            className="px-2 py-1 rounded bg-rose-600 text-white font-bold cursor-pointer shrink-0"
          >
            Clear
          </button>
        </div>
      )}

      {/* Right-Side Verification Detail Drawer */}
      {activeSub && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setActiveSub(null)} />
          <div className="relative w-full max-w-md bg-[#060d1b] dark:bg-slate-950 h-full overflow-y-auto border-l border-sky-400/25 dark:border-sky-400/20 p-5 space-y-4 text-xs shadow-2xl">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-sky-400/25 dark:border-slate-800">
              <div>
                <div className="font-bold text-sm">{activeSub.taskTitle}</div>
                <div className="text-[11px] text-slate-500 font-mono">{activeSub.id} • {activeSub.status}</div>
              </div>
              <button type="button" onClick={() => setActiveSub(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {isDuplicateSub(activeSub) && (
              <div className="p-2.5 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 font-bold flex items-center gap-1.5">
                <Flag className="w-4 h-4" /> Duplicate Flag: Email submitted by multiple user IDs!
              </div>
            )}

            <div className="space-y-2 p-3 rounded border border-sky-400/25 dark:border-slate-800 bg-[#030a17] dark:bg-slate-900/60">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Member:</span>
                <span className="font-bold">{activeSub.userName}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400 shrink-0">Submitted Email:</span>
                <span className="flex items-center gap-2 font-mono font-semibold min-w-0">
                  <span className="truncate">
                    {activeSub.submittedEmail
                      ? revealDrawerEmail
                        ? activeSub.submittedEmail
                        : maskEmail(activeSub.submittedEmail)
                      : '—'}
                  </span>
                  {activeSub.submittedEmail && (
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyText(activeSub.submittedEmail || '', 'Email');
                        if (ok) setCopiedEmail(true);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-md border text-[11px] font-bold shrink-0 cursor-pointer transition-colors ${
                        copiedEmail
                          ? 'bg-emerald-600/25 border-emerald-400 text-emerald-300'
                          : 'bg-sky-600/20 border-sky-400/50 text-sky-200 hover:bg-sky-600/35'
                      }`}
                    >
                      {copiedEmail ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" /> Copy
                        </>
                      )}
                    </button>
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400 shrink-0">Submitted Password:</span>
                <span className="flex items-center gap-2 font-mono font-semibold min-w-0">
                  <span className="truncate">
                    {activeSub.submittedPassword
                      ? revealDrawerPw
                        ? activeSub.submittedPassword
                        : '••••••••'
                      : '—'}
                  </span>
                  {activeSub.submittedPassword && (
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyText(activeSub.submittedPassword || '', 'Password');
                        if (ok) setCopiedPw(true);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-md border text-[11px] font-bold shrink-0 cursor-pointer transition-colors ${
                        copiedPw
                          ? 'bg-emerald-600/25 border-emerald-400 text-emerald-300'
                          : 'bg-sky-600/20 border-sky-400/50 text-sky-200 hover:bg-sky-600/35'
                      }`}
                    >
                      {copiedPw ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" /> Copy
                        </>
                      )}
                    </button>
                  )}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Proof Summary:</span>
                <div className="font-mono mt-0.5 break-all">{activeSub.proofSummary}</div>
              </div>
              {activeSub.status === 'Approved' && activeSub.submittedEmail && (() => {
                const sec = gmailSecurityMap[activeSub.id];
                const effPw = sec?.currentPassword || activeSub.submittedPassword || '';
                const strength = evaluatePasswordStrength(effPw);
                return (
                  <div className="rounded-lg border border-indigo-400/40 bg-indigo-950/30 p-3 space-y-2 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-extrabold text-indigo-200 flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-indigo-300" /> Admin Gmail Security Vault
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {sec?.authenticatorVerified ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/45 text-emerald-200 font-bold text-[10px]">
                            <ShieldCheck className="w-3 h-3" /> Authenticator Verified
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/45 text-amber-200 font-bold text-[10px]">
                            ⏳ 2FA Not Verified
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold text-[10px] border ${
                            strength.isWeak
                              ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                              : 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                          }`}
                        >
                          {strength.label}
                        </span>
                      </div>
                    </div>

                    {sec?.currentPassword && (
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#040914] rounded px-2.5 py-1.5 border border-slate-800">
                        <div className="min-w-0">
                          <div className="text-[10px] text-sky-300 font-semibold">
                            Updated Vault Password ({sec.passwordBackups.length} old backup
                            {sec.passwordBackups.length === 1 ? '' : 's'}):
                          </div>
                          <div className="font-mono font-bold text-emerald-300 break-all">
                            {revealVaultPwDrawer ? sec.currentPassword : '••••••••••••••••'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setRevealVaultPwDrawer((v) => !v)}
                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-bold cursor-pointer"
                          >
                            {revealVaultPwDrawer ? 'Hide' : 'Show'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void copyText(sec.currentPassword || '', 'Updated Vault Password')
                            }
                            className="px-2 py-1 rounded bg-sky-600/25 hover:bg-sky-600/40 border border-sky-400/40 text-sky-200 text-[10px] font-bold cursor-pointer"
                          >
                            Copy New
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSecurityModalSub(activeSub)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer shadow"
                      >
                        <KeyRound className="w-3.5 h-3.5" /> Change Password &amp; Authenticator (2FA)
                      </button>
                      <span className="text-[10px] text-slate-400">
                        Strong password suggester + auto old-password backup + 2FA Verified badge
                      </span>
                    </div>
                  </div>
                );
              })()}
              {activeSub.proofImage && (
                <div className="rounded bg-[#030a17] border border-teal-400/30 p-2 space-y-1.5">
                  <div className="text-[11px] font-bold text-teal-300">Uploaded Image / Screenshot Proof:</div>
                  <a href={activeSub.proofImage} target="_blank" rel="noopener noreferrer">
                    <img
                      src={activeSub.proofImage}
                      alt="Submitted Task Proof"
                      className="max-h-56 w-full object-contain rounded border border-slate-700"
                    />
                  </a>
                </div>
              )}
              {(activeSub.submittedIp || activeSub.submittedDeviceId || activeSub.submittedLocation || activeSub.submittedVpnDetected) && (
                <div className="rounded bg-[#030a17] border border-amber-400/25 px-2.5 py-2 space-y-1 text-[11px]">
                  <div className="text-amber-300 font-bold">Submitter Security Audit (At Submission):</div>
                  {activeSub.submittedVpnDetected && (
                    <div className="flex justify-between gap-2 text-rose-300 font-bold">
                      <span>VPN / Proxy Check:</span>
                      <span>⚠️ {activeSub.submittedVpnInfo || 'Detected'}</span>
                    </div>
                  )}
                  {activeSub.submittedIp && (
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Live IP Address:</span>
                      <span className="font-mono text-white font-semibold">{activeSub.submittedIp}</span>
                    </div>
                  )}
                  {activeSub.submittedDeviceId && (
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Device / MAC ID:</span>
                      <span className="font-mono text-sky-300 font-semibold">{activeSub.submittedDeviceId}</span>
                    </div>
                  )}
                  {activeSub.submittedLocation && (
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Location:</span>
                      <span className="font-mono text-slate-200">{activeSub.submittedLocation}</span>
                    </div>
                  )}
                </div>
              )}
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 pt-2 border-t border-slate-800">
                <div className="min-w-0">
                  Submitted: {activeSub.submittedAt}
                  {activeSub.reviewedAt ? ` • Reviewed: ${activeSub.reviewedAt}` : ''}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !(revealDrawerEmail && revealDrawerPw);
                    setRevealDrawerEmail(next);
                    setRevealDrawerPw(next);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-md border text-[11px] font-bold shrink-0 cursor-pointer transition-colors ${
                    revealDrawerEmail || revealDrawerPw
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-slate-800 border-sky-400/40 text-sky-200 hover:bg-slate-700'
                  }`}
                >
                  {revealDrawerEmail || revealDrawerPw ? (
                    <>
                      <EyeOff className="w-4 h-4" /> Hide
                    </>
                  ) : (
                    <>
                      <Eye className="w-4 h-4" /> View
                    </>
                  )}
                </button>
              </div>

              {(revealDrawerEmail || revealDrawerPw) && (
                <div className="mt-2 pt-2 border-t border-slate-800/80 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Submitted Date &amp; Time:</span>
                    <span className="font-mono text-slate-200 font-semibold">{activeSub.submittedAt || '—'}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Web / Review Date &amp; Time:</span>
                    <span className="font-mono text-sky-300 font-semibold">{activeSub.reviewedAt || 'Pending'}</span>
                  </div>
                  {activeSub.reviewPhone ? (
                    <div
                      className={`flex items-center justify-between gap-2 rounded px-2 py-1 border ${
                        activeSub.reviewPhoneStatus === 'fail'
                          ? 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                          : 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                      }`}
                    >
                      <span className="font-bold">
                        {activeSub.reviewPhoneStatus === 'fail'
                          ? `❌ Phone Failed (${activeSub.reviewPhone}):`
                          : `✅ Phone Verified (${activeSub.reviewPhone}):`}
                      </span>
                      <span className="font-mono font-bold">
                        {activeSub.reviewPhoneAt || activeSub.reviewedAt || 'Recorded'}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 text-slate-400">
                      <span>Phone Verification:</span>
                      <span className="font-semibold text-sky-300">Not done yet (Web Verified / Pending)</span>
                    </div>
                  )}
                  {activeSub.adminRemark && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Admin Remark:</span>
                      <span className="text-slate-200 font-semibold text-right">{activeSub.adminRemark}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setInspectUid(activeSub.userId);
                  setActiveSub(null);
                }}
                className="px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 font-semibold cursor-pointer"
              >
                Full Inspect User
              </button>
              <button
                type="button"
                onClick={() => {
                  setWarnTarget({ uid: activeSub.userId, name: activeSub.userName });
                  setWarnText('Please verify your submission details carefully before resubmitting.');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-amber-500 text-slate-950 font-bold cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5" /> Warn User
              </button>
              {activeSub.status === 'Rejected' && onDeleteSubmission && (
                <button
                  type="button"
                  onClick={() => {
                    const target = activeSub;
                    setActiveSub(null);
                    onDeleteSubmission(target);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Move to Recycle Bin
                </button>
              )}
              {activeSub.reviewPhone && (
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded font-bold border ${
                    activeSub.reviewPhoneStatus === 'fail'
                      ? 'bg-rose-600/20 border-rose-400/50 text-rose-200'
                      : 'bg-emerald-600/20 border-emerald-400/50 text-emerald-200'
                  }`}
                >
                  {activeSub.reviewPhoneStatus === 'fail'
                    ? `❌ Phone Fail • ${activeSub.reviewPhone}`
                    : `Phone Verified • ${activeSub.reviewPhone} ✅`}
                  <button
                    type="button"
                    onClick={() => setPhonePickerOpen((v) => !v)}
                    className="ml-1 text-[10px] underline opacity-80 hover:opacity-100 cursor-pointer"
                  >
                    {phonePickerOpen ? 'Hide' : 'Change'}
                  </button>
                </span>
              )}
            </div>

            {((activeSub.status === 'Approved' && !activeSub.reviewPhone) ||
              ((activeSub.status === 'Approved' || activeSub.status === 'Pending') && phonePickerOpen)) && (
              <div className="rounded-lg border border-emerald-400/40 bg-emerald-950/30 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-emerald-300">
                    Review Success — Choose Phone
                  </span>
                  {!activeSub.reviewPhone && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-sky-500/20 text-sky-200 border border-sky-400/40">
                      💻 Web Verified
                    </span>
                  )}
                </div>
                <select
                  value={selectedReviewPhone}
                  onChange={(e) => setSelectedReviewPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded border border-emerald-400/40 bg-[#060d1b] text-white text-xs font-semibold"
                >
                  {REVIEW_PHONE_PRESETS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                {selectedReviewPhone === 'Other / Custom' && (
                  <input
                    type="text"
                    value={customReviewPhone}
                    onChange={(e) => setCustomReviewPhone(e.target.value)}
                    placeholder="Enter phone model (e.g. Redmi Note 12)"
                    className="w-full px-3 py-2 rounded border border-emerald-400/40 bg-[#060d1b] text-white text-xs"
                  />
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={savingReviewPhone}
                    onClick={async () => {
                      const phoneName =
                        selectedReviewPhone === 'Other / Custom'
                          ? customReviewPhone.trim()
                          : selectedReviewPhone;
                      if (!phoneName) {
                        onToast('Please enter a phone name first.');
                        return;
                      }
                      setSavingReviewPhone(true);
                      try {
                        await adminSaveSubmissionPhoneDoc(activeSub.id, phoneName, 'success');
                        const stamp = new Date().toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        });
                        setActiveSub({
                          ...activeSub,
                          reviewPhone: phoneName,
                          reviewPhoneStatus: 'success',
                          reviewPhoneAt: stamp,
                        });
                        setPhonePickerOpen(false);
                        onToast(`Phone Review Success saved: ${phoneName}`);
                      } catch {
                        onToast('Could not save phone review.');
                      } finally {
                        setSavingReviewPhone(false);
                      }
                    }}
                    className="py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                  >
                    {savingReviewPhone ? 'Saving...' : '✅ Success'}
                  </button>
                  <button
                    type="button"
                    disabled={savingReviewPhone}
                    onClick={async () => {
                      const phoneName =
                        selectedReviewPhone === 'Other / Custom'
                          ? customReviewPhone.trim()
                          : selectedReviewPhone;
                      if (!phoneName) {
                        onToast('Please enter a phone name first.');
                        return;
                      }
                      setSavingReviewPhone(true);
                      try {
                        await adminSaveSubmissionPhoneDoc(activeSub.id, phoneName, 'fail');
                        const stamp = new Date().toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        });
                        setActiveSub({
                          ...activeSub,
                          reviewPhone: phoneName,
                          reviewPhoneStatus: 'fail',
                          reviewPhoneAt: stamp,
                        });
                        setPhonePickerOpen(false);
                        onToast(`Phone Review Fail saved: ${phoneName}`);
                      } catch {
                        onToast('Could not save phone review.');
                      } finally {
                        setSavingReviewPhone(false);
                      }
                    }}
                    className="py-2 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                  >
                    {savingReviewPhone ? 'Saving...' : '❌ Fail'}
                  </button>
                </div>
              </div>
            )}

            {activeSub.status === 'Pending' && (
              <div className="space-y-3 pt-3 border-t border-sky-400/25 dark:border-slate-800">
                <div className="space-y-2 rounded-lg border border-sky-400/25 bg-[#030a17] p-3">
                  <span className="text-xs font-bold text-sky-300 block">
                    Verify Type (Approve As):
                  </span>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <label
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border cursor-pointer font-semibold ${
                        pendingVerifyMode === 'web'
                          ? 'border-sky-400 bg-sky-600/25 text-white'
                          : 'border-slate-700 bg-[#060d1b] text-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={pendingVerifyMode === 'web'}
                        onChange={() => setPendingVerifyMode('web')}
                        className="accent-sky-500 cursor-pointer"
                      />
                      💻 Web Verified
                    </label>
                    <label
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border cursor-pointer font-semibold ${
                        pendingVerifyMode === 'phone'
                          ? 'border-emerald-400 bg-emerald-600/25 text-white'
                          : 'border-slate-700 bg-[#060d1b] text-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={pendingVerifyMode === 'phone'}
                        onChange={() => setPendingVerifyMode('phone')}
                        className="accent-emerald-500 cursor-pointer"
                      />
                      📱 Phone Verified
                    </label>
                  </div>
                  {pendingVerifyMode === 'phone' && (
                    <div className="space-y-2 pt-1">
                      <select
                        value={selectedReviewPhone}
                        onChange={(e) => setSelectedReviewPhone(e.target.value)}
                        className="w-full px-3 py-1.5 rounded border border-emerald-400/40 bg-[#060d1b] text-white text-xs font-semibold"
                      >
                        {REVIEW_PHONE_PRESETS.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                      {selectedReviewPhone === 'Other / Custom' && (
                        <input
                          type="text"
                          value={customReviewPhone}
                          onChange={(e) => setCustomReviewPhone(e.target.value)}
                          placeholder="Enter phone model (e.g. Redmi Note 12)"
                          className="w-full px-3 py-1.5 rounded border border-emerald-400/40 bg-[#060d1b] text-white text-xs"
                        />
                      )}
                    </div>
                  )}
                </div>

                <label className="block space-y-1">
                  <span className="font-semibold">
                    Credit Amount (₹){' '}
                    {activeSub.taskCode === 'smart_gmail' && (
                      <span className="text-[10px] font-normal text-emerald-300">(Default min ₹14)</span>
                    )}
                  </span>
                  <input
                    type="number"
                    value={drawerCredit}
                    onChange={(e) => setDrawerCredit(e.target.value)}
                    className="w-full px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent tabular-nums"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold">Admin Remark</span>
                  <input
                    value={drawerRemark}
                    onChange={(e) => setDrawerRemark(e.target.value)}
                    placeholder="Verified & credited"
                    className="w-full px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
                  />
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const phoneName =
                        pendingVerifyMode === 'phone'
                          ? selectedReviewPhone === 'Other / Custom'
                            ? customReviewPhone.trim()
                            : selectedReviewPhone
                          : '';
                      if (pendingVerifyMode === 'phone' && !phoneName) {
                        onToast('Please enter a phone model first.');
                        return;
                      }
                      onApproveSubmission(activeSub.id, {
                        creditedAmount: Number(drawerCredit) || activeSub.amount,
                        adminRemark: drawerRemark || 'Verified & credited',
                      });
                      if (pendingVerifyMode === 'phone' && phoneName) {
                        try {
                          await adminSaveSubmissionPhoneDoc(activeSub.id, phoneName, 'success');
                        } catch {
                          // non-blocking
                        }
                      }
                      setActiveSub(null);
                    }}
                    className="w-full py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" /> Approve &amp; Credit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const phoneName =
                        selectedReviewPhone === 'Other / Custom'
                          ? customReviewPhone.trim()
                          : selectedReviewPhone;
                      try {
                        await adminSaveSubmissionPhoneDoc(activeSub.id, phoneName || 'Redmi Note 7', 'fail');
                      } catch {
                        // non-blocking
                      }
                      onRejectSubmission(activeSub.id, drawerRemark || `Phone Fail (${phoneName || 'Redmi Note 7'})`);
                      setActiveSub(null);
                    }}
                    className="w-full py-2 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    ❌ Phone Reject
                  </button>
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="block space-y-1">
                    <span className="font-semibold">Rejection Reason (20 Presets)</span>
                    <select
                      value={drawerRejectReason}
                      onChange={(e) => setDrawerRejectReason(e.target.value)}
                      className="w-full px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 bg-[#060d1b] dark:bg-slate-900"
                    >
                      {REJECTION_REASONS.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      onRejectSubmission(activeSub.id, drawerRemark || drawerRejectReason);
                      setActiveSub(null);
                    }}
                    className="w-full py-2 rounded bg-rose-600 text-white font-bold cursor-pointer"
                  >
                    Reject Submission
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Full Inspect User Modal */}
      {inspectedUser && (() => {
        const uSubs = state.submissions.filter((s) => s.userId === inspectedUser.id);
        const uWds = state.withdrawals.filter((w) => w.userId === inspectedUser.id);
        const uPaidWd = uWds.filter((w) => w.status === 'Paid').reduce((acc, w) => acc + w.amount, 0);
        const uPendWd = uWds.filter((w) => w.status === 'Pending').reduce((acc, w) => acc + w.amount, 0);
        const uAppCount = uSubs.filter((s) => s.status === 'Approved').length;
        const uPenCount = uSubs.filter((s) => s.status === 'Pending').length;
        const uRejCount = uSubs.filter((s) => s.status === 'Rejected').length;
        const uStatus = inspectedUser.status || 'active';
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 sm:p-4">
            <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto oe-theme-card rounded-lg border border-sky-400/30 bg-[#060d1b] p-5 sm:p-6 space-y-5 text-sm shadow-2xl">
              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-sky-400/20 pb-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base font-bold text-white">Full Inspect: {inspectedUser.name}</h2>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                      uStatus === 'suspended'
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                        : uStatus === 'pending_review'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    }`}>
                      {uStatus}
                    </span>
                  </div>
                  <div className="text-slate-300 text-xs flex flex-wrap gap-3">
                    {inspectedUser.joinedAt && (
                      <span>
                        Joined: <span className="text-white font-semibold">{inspectedUser.joinedAt}</span>
                      </span>
                    )}
                    {uStatus === 'suspended' && inspectedUser.suspendedAt && (
                      <span className="text-rose-300 font-semibold">
                        Suspended On: {inspectedUser.suspendedAt}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs pt-0.5">
                    <span className="text-slate-300">
                      Gmail:{' '}
                      <span className="font-semibold text-sky-300">{inspectedUser.email || 'N/A'}</span>
                      {inspectedUser.email && (
                        <button
                          type="button"
                          onClick={() => copyText(inspectedUser.email, 'User Gmail')}
                          className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                        >
                          Copy
                        </button>
                      )}
                    </span>
                    <span className="text-slate-300">
                      Mobile:{' '}
                      <span className="font-semibold text-emerald-300">{inspectedUser.phone || 'N/A'}</span>
                      {inspectedUser.phone && (
                        <button
                          type="button"
                          onClick={() => copyText(inspectedUser.phone, 'User Mobile')}
                          className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                        >
                          Copy
                        </button>
                      )}
                    </span>
                    <span className="text-slate-300">
                      Ref: <span className="font-mono text-amber-300">{inspectedUser.referralCode || 'N/A'}</span>
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={uStatus}
                    onChange={(e) => onUpdateUserStatus(inspectedUser.id, e.target.value as UserAccountStatus)}
                    className="px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-xs font-semibold text-white"
                  >
                    <option value="active">Active</option>
                    <option value="pending_review">Pending Review</option>
                    <option value="suspended">Suspended</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setShowSensitiveData((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-sky-400/35 hover:bg-slate-800 cursor-pointer text-sky-200 text-xs font-bold"
                    title={showSensitiveData ? 'Hide Money & Details' : 'View Money & Details'}
                  >
                    {showSensitiveData ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    <span>{showSensitiveData ? 'Hide' : 'View'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectUid(null)}
                    className="p-1.5 rounded border border-slate-700 hover:bg-slate-800 cursor-pointer text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Financial & Task Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <div className="p-2.5 rounded border border-sky-400/20 bg-[#030a17]">
                  <div className="text-[10px] text-slate-400">Balance</div>
                  <div className="font-bold text-sm tabular-nums text-white">{maskMoney(inspectedUser.balance)}</div>
                </div>
                <div className="p-2.5 rounded border border-sky-400/20 bg-[#030a17]">
                  <div className="text-[10px] text-slate-400">Total Earned</div>
                  <div className="font-bold text-sm tabular-nums text-emerald-400">{maskMoney(inspectedUser.totalEarned)}</div>
                </div>
                <div className="p-2.5 rounded border border-sky-400/20 bg-[#030a17]">
                  <div className="text-[10px] text-slate-400">Total Withdrawn</div>
                  <div className="font-bold text-sm tabular-nums text-amber-400">{maskMoney(uPaidWd)}</div>
                </div>
                <div className="p-2.5 rounded border border-sky-400/20 bg-[#030a17]">
                  <div className="text-[10px] text-slate-400">Pending WD</div>
                  <div className="font-bold text-sm tabular-nums text-sky-400">{maskMoney(uPendWd)}</div>
                </div>
                <div className="p-2.5 rounded border border-sky-400/20 bg-[#030a17]">
                  <div className="text-[10px] text-slate-400">Tasks (A/P/R)</div>
                  <div className="font-bold text-sm font-mono">
                    <span className="text-emerald-400">{uAppCount}</span>/
                    <span className="text-amber-400">{uPenCount}</span>/
                    <span className="text-rose-400">{uRejCount}</span>
                  </div>
                </div>
                <div className="p-2.5 rounded border border-sky-400/20 bg-[#030a17]">
                  <div className="text-[10px] text-slate-400">Gmails</div>
                  <div className="font-bold text-sm tabular-nums text-white">{inspectedUser.verifiedGmails}</div>
                </div>
              </div>

              {/* IP Address, Location & Device Fingerprint Strip */}
              <div className="p-3 rounded border border-cyan-500/25 bg-[#030a17] grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                <div>
                  <span className="text-slate-400">IP Address:</span>{' '}
                  <span className="font-mono text-cyan-300">{inspectedUser.ipAddress || 'Not captured yet'}</span>
                </div>
                <div>
                  <span className="text-slate-400">Location:</span>{' '}
                  <span className="text-emerald-300">{inspectedUser.location || 'Not captured yet'}</span>
                </div>
                <div>
                  <span className="text-slate-400">Device ID:</span>{' '}
                  <span className="font-mono text-amber-300">{inspectedUser.deviceId || 'Not captured yet'}</span>
                </div>
              </div>

              {/* Saved Payment Details + Face Audit */}
              {(inspectedUser.savedPayment.upiId || inspectedUser.savedPayment.bankAccount || inspectedUser.withdrawalFacePreview || inspectedUser.faceFraudFlag) && (
                <div className="p-3 rounded border border-sky-400/20 bg-[#030a17] space-y-2.5 text-[11px]">
                  <div className="flex flex-wrap gap-4">
                    {inspectedUser.savedPayment.upiId && (
                      <div><span className="text-slate-400">Legacy UPI:</span> <span className="font-mono text-sky-300">{inspectedUser.savedPayment.upiId}</span></div>
                    )}
                    {inspectedUser.savedPayment.bankAccount && (
                      <div>
                        <span className="text-slate-400">Bank:</span>{' '}
                        <span className="font-mono text-emerald-300">
                          {inspectedUser.savedPayment.bankName ? `${inspectedUser.savedPayment.bankName} • ` : ''}
                          {inspectedUser.savedPayment.bankHolder} • {inspectedUser.savedPayment.bankAccount} ({inspectedUser.savedPayment.bankIfsc})
                        </span>
                      </div>
                    )}
                  </div>
                  {(inspectedUser.withdrawalFacePreview || inspectedUser.faceFraudFlag) && (
                    <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-800">
                      {inspectedUser.withdrawalFacePreview && (
                        <img
                          src={inspectedUser.withdrawalFacePreview}
                          alt="Baseline Withdrawal Face"
                          className="w-12 h-12 rounded-lg object-cover border border-emerald-400/50 bg-slate-900 shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="font-bold text-white">
                          Registered Withdrawal Face
                        </div>
                        {inspectedUser.faceFraudFlag ? (
                          <div className="text-rose-300 font-semibold">
                            ⚠️ {inspectedUser.faceFraudFlag}
                            {inspectedUser.faceMatchedUid ? ` (Match UID: ${inspectedUser.faceMatchedUid} • ${inspectedUser.faceMatchedPct ?? 0}%)` : ''}
                          </div>
                        ) : (
                          <div className="text-emerald-300">No duplicate face conflict detected</div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* User Submitted Tasks — Card View */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-sm text-white">Submitted Tasks ({uSubs.length})</div>
                  <span className="text-[11px] text-slate-400">Card View • Click Review to Approve/Reject</span>
                </div>
                {uSubs.length === 0 ? (
                  <div className="p-4 rounded border border-slate-800 bg-[#030a17] text-slate-400 text-center">
                    No tasks submitted by this user yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-1">
                    {uSubs.map((s) => (
                      <div
                        key={s.id}
                        className="p-3 rounded border border-sky-400/20 bg-[#030a17] space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[10px] font-mono text-slate-400">#{s.id.slice(-6)}</div>
                            <div className="font-bold text-white truncate">{s.taskTitle || s.taskCode}</div>
                          </div>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                            s.status === 'Approved'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : s.status === 'Rejected'
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}>
                            {s.status}
                          </span>
                        </div>
                        {s.submittedEmail && (
                          <div className="flex items-center justify-between gap-2 text-[11px] text-sky-300">
                            <span className="truncate font-mono">{maskEmail(s.submittedEmail)}</span>
                            <button
                              type="button"
                              onClick={() => copyText(s.submittedEmail || '', 'Submitted Gmail')}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 cursor-pointer shrink-0"
                            >
                              Copy
                            </button>
                          </div>
                        )}
                        {s.submittedPassword && (
                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300 font-mono">
                            <span className="truncate">Pass: ••••••••</span>
                            <button
                              type="button"
                              onClick={() => copyText(s.submittedPassword || '', 'Password')}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 cursor-pointer shrink-0"
                            >
                              Copy
                            </button>
                          </div>
                        )}
                        {s.proofSummary && (
                          <div className="text-[11px] text-slate-400 truncate">Proof: {s.proofSummary}</div>
                        )}
                        {s.adminRemark && (
                          <div className="text-xs text-amber-300/90 truncate">Remark: {s.adminRemark}</div>
                        )}
                        <div className="text-xs text-slate-300 font-mono flex flex-wrap gap-x-3 gap-y-0.5 pt-0.5">
                          {s.submittedAt && <span>Submitted: {s.submittedAt}</span>}
                          {s.reviewedAt && (
                            <span className={s.status === 'Rejected' ? 'text-rose-300 font-semibold' : 'text-emerald-300'}>
                              {s.status === 'Rejected' ? 'Rejected' : 'Reviewed'}: {s.reviewedAt}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-800">
                          <span className="font-bold tabular-nums text-emerald-300">
                            {formatINR(s.creditedAmount ?? s.amount)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {s.status === 'Approved' && s.submittedEmail && (
                              <button
                                type="button"
                                onClick={() => setSecurityModalSub(s)}
                                className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                                  gmailSecurityMap[s.id]?.authenticatorVerified
                                    ? 'bg-emerald-600/25 border border-emerald-400/40 text-emerald-200'
                                    : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                                }`}
                              >
                                {gmailSecurityMap[s.id]?.authenticatorVerified
                                  ? '🛡️ Pass & 2FA ✓'
                                  : '🔐 Change Pass / 2FA'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openSubDrawer(s)}
                              className="px-2.5 py-1 rounded bg-[#0284C7] hover:bg-sky-500 text-white text-[10px] font-bold cursor-pointer"
                            >
                              Review
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Withdrawals History */}
              <div className="space-y-1.5">
                <div className="font-bold text-sm text-white">Withdrawals History ({uWds.length})</div>
                {uWds.length === 0 ? (
                  <div className="p-3 rounded border border-slate-800 bg-[#030a17] text-slate-400">
                    No withdrawal requests found for this user.
                  </div>
                ) : (
                  <div className="space-y-1 max-h-56 overflow-y-auto">
                    {uWds.map((w) => (
                      <div key={w.id} className="p-2.5 rounded border border-slate-800 bg-[#030a17] space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-bold text-white">{w.method}</span>
                            <span className="text-slate-300 ml-2 font-mono">{w.destination || '—'}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold tabular-nums text-amber-300">{formatINR(w.amount)}</span>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              w.status === 'Paid'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : w.status === 'Rejected'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}>
                              {w.status}
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                          <span>#{w.id.slice(-8)} • {w.requestedAt || 'Legacy Date'}</span>
                          {w.note && <span className="text-amber-300/90">{w.note}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <div className="flex flex-wrap justify-between items-center gap-2 pt-3 border-t border-sky-400/20">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setWarnTarget({ uid: inspectedUser.id, name: inspectedUser.name });
                      setWarnText(suspendReason);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-amber-500 text-slate-950 font-bold cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" /> Warn User
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateUserStatus(inspectedUser.id, uStatus === 'suspended' ? 'active' : 'suspended')}
                    className={`px-3 py-1.5 rounded font-bold cursor-pointer ${
                      uStatus === 'suspended' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                    }`}
                  >
                    {uStatus === 'suspended' ? 'Activate User' : 'Suspend User'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectUid(null)}
                  className="px-3 py-1.5 rounded border border-slate-700 hover:bg-slate-800 text-white cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Multi-User Side-by-Side Inspect Modal */}
      {multiInspectOpen && selectedUserIds.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 sm:p-4">
          <div className="w-full max-w-6xl max-h-[90vh] overflow-y-auto rounded-lg border border-sky-400/30 bg-[#060d1b] p-5 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b border-sky-400/20 pb-3">
              <div>
                <h2 className="text-base font-bold text-white">
                  Multiple User Inspect ({selectedUserIds.length} Selected)
                </h2>
                <p className="text-[11px] text-slate-400">
                  Side-by-side comparison of Gmail, Phone, Balances, Withdrawals, Submitted Tasks &amp; Suspension Status.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMultiInspectOpen(false)}
                className="p-1.5 rounded border border-slate-700 hover:bg-slate-800 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {selectedUserIds.map((id) => {
                const u = state.users.find((x) => x.id === id);
                if (!u) return null;
                const uSubs = state.submissions.filter((s) => s.userId === u.id);
                const uWds = state.withdrawals.filter((w) => w.userId === u.id && w.status === 'Paid');
                const wdSum = uWds.reduce((acc, w) => acc + w.amount, 0);
                const st = u.status || 'active';
                return (
                  <div key={u.id} className="p-3.5 rounded border border-sky-400/25 bg-[#030a17] space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-white truncate">{u.name}</div>
                        <div className="text-[11px] text-sky-300 truncate">{u.email || 'No Gmail'}</div>
                        <div className="text-[11px] text-emerald-300 font-mono">{u.phone || 'No Phone'}</div>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                        st === 'suspended' ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'
                      }`}>
                        {st}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 text-center">
                      <div className="p-1.5 rounded bg-[#060d1b] border border-slate-800">
                        <div className="text-[9px] text-slate-400">Balance</div>
                        <div className="font-bold text-white tabular-nums">{formatINR(u.balance)}</div>
                      </div>
                      <div className="p-1.5 rounded bg-[#060d1b] border border-slate-800">
                        <div className="text-[9px] text-slate-400">Earned</div>
                        <div className="font-bold text-emerald-300 tabular-nums">{formatINR(u.totalEarned)}</div>
                      </div>
                      <div className="p-1.5 rounded bg-[#060d1b] border border-slate-800">
                        <div className="text-[9px] text-slate-400">Withdrawn</div>
                        <div className="font-bold text-amber-300 tabular-nums">{formatINR(wdSum)}</div>
                      </div>
                    </div>
                    <div className="text-[10px] text-slate-400 flex justify-between font-mono">
                      <span>A: <b className="text-emerald-400">{uSubs.filter((s) => s.status === 'Approved').length}</b></span>
                      <span>P: <b className="text-amber-400">{uSubs.filter((s) => s.status === 'Pending').length}</b></span>
                      <span>R: <b className="text-rose-400">{uSubs.filter((s) => s.status === 'Rejected').length}</b></span>
                    </div>
                    <div className="text-[10px] text-slate-400 space-y-0.5 font-mono border-t border-slate-800/80 pt-1.5">
                      <div>IP: <span className="text-cyan-300">{u.ipAddress || '—'}</span></div>
                      <div>Loc: <span className="text-emerald-300">{u.location || '—'}</span></div>
                      <div>Dev: <span className="text-amber-300">{u.deviceId || '—'}</span></div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setMultiInspectOpen(false);
                          setInspectUid(u.id);
                        }}
                        className="flex-1 px-2 py-1 rounded bg-[#0284C7] text-white font-bold cursor-pointer"
                      >
                        Full Inspect
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateUserStatus(u.id, st === 'suspended' ? 'active' : 'suspended')}
                        className={`px-2 py-1 rounded font-bold cursor-pointer ${
                          st === 'suspended' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                        }`}
                      >
                        {st === 'suspended' ? 'Activate' : 'Suspend'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Official Warning Modal */}
      {warnTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md oe-theme-card rounded border border-amber-400 bg-[#060d1b] dark:bg-slate-950 p-5 space-y-3 text-xs shadow-2xl">
            <h2 className="text-sm font-bold flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-500" /> Issue Official Warning to {warnTarget.name}
            </h2>
            <textarea
              rows={3}
              value={warnText}
              onChange={(e) => setWarnText(e.target.value)}
              className="w-full px-3 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-transparent"
              placeholder="Write official warning message..."
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setWarnTarget(null)} className="px-3 py-1.5 rounded border border-sky-400/25 dark:border-slate-700 cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!warnText.trim()) return;
                  onWarnUser(warnTarget.uid, warnText.trim());
                  setWarnTarget(null);
                }}
                className="px-3 py-1.5 rounded bg-amber-500 text-slate-950 font-bold cursor-pointer"
              >
                Send Warning
              </button>
            </div>
          </div>
        </div>
      )}

      <EmailTesterModal
        open={emailTesterOpen}
        onClose={() => setEmailTesterOpen(false)}
        initialEmail={emailTesterSeed}
        submissions={state.submissions}
      />

      {securityModalSub && (() => {
        const assigned = buyerGmailsList.find((g) => g.submissionId === securityModalSub.id);
        const buyerObj = assigned
          ? buyerProfilesList.find((b) => b.uid === assigned.buyerUid)
          : undefined;
        return (
          <AdminGmailSecurityModal
            submission={securityModalSub}
            securityRecord={gmailSecurityMap[securityModalSub.id] || null}
            assignedBuyerGmail={assigned || null}
            assignedBuyerName={buyerObj?.userName}
            onClose={() => setSecurityModalSub(null)}
            onToast={onToast}
          />
        );
      })()}

      {/* Broadcast Announcement Modal */}
      {broadcastOpen && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/80 p-4">
          <div className="w-full max-w-md rounded-lg border border-purple-400/40 bg-[#060d1b] p-5 space-y-3 text-sm shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-white">Broadcast Announcement</h2>
              <button type="button" onClick={() => setBroadcastOpen(false)} className="text-slate-300 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300">
              Publish an instant live notice to all OnlineEarning users (What&apos;s New / Notice Board).
            </p>
            <input
              value={broadcastTitle}
              onChange={(e) => setBroadcastTitle(e.target.value)}
              placeholder="Title (e.g. Important Update)"
              className="w-full px-3 py-2 rounded border border-sky-400/30 bg-[#030a17] text-xs"
            />
            <textarea
              rows={3}
              value={broadcastMsg}
              onChange={(e) => setBroadcastMsg(e.target.value)}
              placeholder="Write broadcast message for all users..."
              className="w-full px-3 py-2 rounded border border-sky-400/30 bg-[#030a17] text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBroadcastOpen(false)}
                className="px-3 py-1.5 rounded border border-slate-700 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!broadcastMsg.trim()) return;
                  onAddNotice({
                    category: 'whats_new',
                    title: broadcastTitle.trim() || 'Admin Broadcast',
                    message: broadcastMsg.trim(),
                    isNew: true,
                  });
                  setBroadcastTitle('');
                  setBroadcastMsg('');
                  setBroadcastOpen(false);
                  onToast('Broadcast published live!');
                }}
                className="px-4 py-1.5 rounded bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold cursor-pointer"
              >
                Send Broadcast
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
