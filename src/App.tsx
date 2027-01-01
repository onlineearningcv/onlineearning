/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import { triggerLogoRotate } from './components/BrandMark';
import { LandingPage } from './components/LandingPage';
import {
  BigScreenPreviewModal,
  FloatingSupportBot,
  InAppUpdatePopup,
  NotificationCenterModal,
  TelegramJoinPopup,
  type ScreenPreviewMode,
} from './components/PortalOverlays';
import { PublicLayout } from './components/PublicLayout';
import type { MethodAvailability } from './components/WalletSection';
import {
  applyLocalStreakCheckIn,
  formatLocalDateKey,
  type StreakState,
} from './utils/spinAndStreak';
import { getVisibleUserTasks } from './utils/taskSync';
import type {
  BotEmailSubmissionDto,
  TelegramBindingInfo,
} from './components/TelegramBindCard';
import { useBackgroundSeo } from './utils/seo';

const AdminDesk = lazy(() =>
  import('./components/AdminDesk').then((m) => ({ default: m.AdminDesk }))
);
const AdminPortalLogin = lazy(() =>
  import('./components/AdminPortalLogin').then((m) => ({ default: m.AdminPortalLogin }))
);
const AdminVaultPinGate = lazy(() =>
  import('./components/AdminVaultPinGate').then((m) => ({ default: m.AdminVaultPinGate }))
);
const AuthPortal = lazy(() =>
  import('./components/AuthPortal').then((m) => ({ default: m.AuthPortal }))
);
const Dashboard = lazy(() =>
  import('./components/Dashboard').then((m) => ({ default: m.Dashboard }))
);
const TelegramMiniApp = lazy(() =>
  import('./components/TelegramMiniApp').then((m) => ({ default: m.TelegramMiniApp }))
);
const ProfileCompletionModal = lazy(() =>
  import('./components/ProfileCompletionModal').then((m) => ({ default: m.ProfileCompletionModal }))
);
const ThemeStudioModal = lazy(() =>
  import('./components/ThemeStudioModal').then((m) => ({ default: m.ThemeStudioModal }))
);
const ServicesPage = lazy(() =>
  import('./components/SubPages').then((m) => ({ default: m.ServicesPage }))
);
const NoticesPage = lazy(() =>
  import('./components/SubPages').then((m) => ({ default: m.NoticesPage }))
);
const FaqPage = lazy(() =>
  import('./components/SubPages').then((m) => ({ default: m.FaqPage }))
);
const AboutPage = lazy(() =>
  import('./components/SubPages').then((m) => ({ default: m.AboutPage }))
);
const ContactPage = lazy(() =>
  import('./components/SubPages').then((m) => ({ default: m.ContactPage }))
);
const LegalPage = lazy(() =>
  import('./components/SubPages').then((m) => ({ default: m.LegalPage }))
);

const PortalViewFallback = () => (
  <div className="min-h-[60vh] bg-[#030a17] flex flex-col items-center justify-center text-slate-200 text-xs gap-3">
    <div className="w-9 h-9 rounded-full border-4 border-sky-500/30 border-t-sky-400 animate-spin" />
    <span>Loading Secure Workspace...</span>
  </div>
);
import {
  PLATFORM_THEMES,
  applyPlatformTheme,
  applySiteLook,
  getStoredSiteLook,
  getStoredTheme,
  type PlatformThemeId,
  type SiteLookMode,
} from './data/themes';
import {
  findServiceById,
  findServiceByRoute,
  type PortalServiceSpec,
} from './data/portalServices';
import { ADMIN_EMAIL, auth, googleProvider } from './firebase';
import {
  loadPendingGatewaySessionsForUser,
  markGatewayOrderFulfilled,
} from './services/gatewayRecovery';
import {
  DEFAULT_ADMIN_BIOMETRIC_CONFIG,
  DEFAULT_BUYER_STORE_CONFIG,
  DEFAULT_SPECIAL_TASK_CONFIG,
  DEFAULT_TELEGRAM_SETTINGS,
  adminAddNoticeDoc,
  adminApproveAffiliateBatch,
  adminApproveBuyerOrderAndAssignBatch,
  adminApproveSubmissionBatch,
  adminAssignGmailsToBuyerBatch,
  adminBulkMoveItemsToRecycleBin,
  adminBulkUnassignBuyerGmailsBatch,
  adminDeleteBuyerOrderDoc,
  adminDeleteBuyerProfileDoc,
  adminDeleteMultipleBuyersDoc,
  adminDeleteNoticeDoc,
  adminDeleteRecycleItemDoc,
  adminDeleteTaskDoc,
  adminDeleteWorkerDoc,
  adminEmptyRecycleBinDoc,
  adminGrantManualBonus,
  adminMoveItemToRecycleBin,
  adminMovePaymentTxnToRecycleBin,
  adminPayWithdrawal,
  adminReconcilePaidUpgradeDoc,
  adminRejectBuyerOrderDoc,
  adminRejectSubmission,
  adminRejectWithdrawalBatch,
  adminResetTelegramBindDoc,
  adminResolveComplaint,
  adminCreditTelegramBindBonusDoc,
  adminCreditTelegramDepositDoc,
  adminRestoreRecycleItemDoc,
  adminReviewBonusClaimBatch,
  adminReviewOrPromoteBuyerDoc,
  adminSaveBuyerStoreConfig,
  adminSaveSettingsDoc,
  adminSaveSpecialConfig,
  adminSaveTaskDoc,
  adminSaveTelegramSettings,
  adminSaveWorkerDoc,
  adminSeedDefaultsToFirestore,
  adminSyncOldRtdbPendingToFirestore,
  adminTransferBuyerGmailsBatch,
  adminUnassignBuyerGmailBatch,
  adminUpdateBuyerControlsDoc,
  adminUpdatePaymentTransactionDoc,
  adminUpdateSpecialRequest,
  adminUpdateUserStatusDoc,
  adminVerifyReferralBonusBatch,
  adminWarnUserDoc,
  createAffiliateVideoDoc,
  createComplaintDoc,
  createContactMessageDoc,
  createSubmissionDoc,
  createWithdrawalBatch,
  dismissUserWarningDoc,
  ensureUserProfile,
  fetchPublicPortalData,
  flagOrBlockSuspiciousUserDoc,
  markMobileVerifiedDoc,
  recordAdminBiometricUnlock,
  requestBuyerUpgradeDoc,
  saveAdminBiometricConfig,
  saveBuyer12DigitPinDoc,
  savePrivatePaymentDoc,
  saveStreakStateDoc,
  saveUserProfileDoc,
  submitBuyerOrderDoc,
  submitBuyerFeedbackDoc,
  submitSpecialRequestDoc,
  submitSpinCollectBonusClaim,
  submitTelegramJoinBonusClaim,
  subscribeAdminBiometricConfig,
  subscribeAffiliateVideos,
  subscribeAllBuyerProfilesAdmin,
  subscribeAllSpecialRequestsAdmin,
  subscribeAllUsersAdmin,
  subscribeBonusClaims,
  subscribeBuyerFeedbackForUser,
  subscribeBuyerGmails,
  subscribeBuyerOrders,
  subscribeBuyerProfile,
  subscribeBuyerStoreConfig,
  subscribeComplaints,
  subscribeContactMessagesAdmin,
  subscribeCurrentUser,
  subscribeNoticesPublic,
  subscribePaymentTransactions,
  subscribePrivateInfo,
  subscribeStreakStateDoc,
  upsertPaymentTransactionDoc,
  subscribeRecycleBinAdmin,
  subscribeReferrals,
  subscribeSettingsPublic,
  subscribeSpecialConfig,
  subscribeSpecialRequestForUser,
  subscribeSubmissions,
  subscribeTasks,
  subscribeTelegramSettingsAdmin,
  subscribeWithdrawals,
  subscribeWorkersAdmin,
  updateSpecialBoxesDoc,
  updateWhatsappSharesDoc,
  bindTelegramProfileDoc,
  captureUserDeviceOnce,
  creditTelegramBindBonusDoc,
  syncBotGmailSubmissionDoc,
} from './services/firestoreSync';
import { createInitialState, nowLabel } from './store/portalStore';
import type {
  AdminBiometricConfig,
  AffiliateVideo,
  AppSettings,
  AppView,
  AuthMode,
  BonusClaimRecord,
  BuyerFeedbackEntry,
  BuyerGmailRecord,
  BuyerOrderRecord,
  BuyerProfile,
  BuyerStatus,
  BuyerStoreConfig,
  ComplaintTicket,
  ContactMessage,
  DashboardTab,
  NoticeCategory,
  NoticeItem,
  PaymentTransactionRecord,
  PortalState,
  RecycleItem,
  ReferralEntry,
  SavedPaymentDetails,
  SpecialTaskConfig,
  SpecialTaskRequest,
  TaskDefinition,
  TaskSubmission,
  TelegramSettings,
  UserAccount,
  UserAccountStatus,
  WithdrawalMethod,
  WithdrawalRecord,
  WorkerRecord,
} from './types';

const DEFAULT_PORTAL = createInitialState();
const RECYCLE_STORAGE_KEY = 'oe_recycle_bin_v1';

function viewToPath(view: AppView, authMode: AuthMode): string {
  if (view === 'auth') return authMode === 'signup' ? '/register' : '/login';
  if (view === 'dashboard') return '/dashboard';
  if (view === 'admin') return '/admin';
  if (view === 'tg_app') return '/tg-app';
  if (view === 'landing') return '/';
  return `/${view}`;
}

export default function App() {
  const [view, setView] = useState<AppView>(() => {
    try {
      const p = window.location.pathname.toLowerCase();
      if (p === '/tg-app' || p === '/tg-app/') return 'tg_app';
      if (p === '/admin' || p === '/admin/') return 'admin';
      if (p === '/login' || p === '/register') return 'auth';
    } catch {
      // ignore
    }
    return 'landing';
  });
  const [authMode, setAuthMode] = useState<AuthMode>(() => {
    try {
      return window.location.pathname.toLowerCase() === '/register' ? 'signup' : 'login';
    } catch {
      return 'login';
    }
  });
  const [toast, setToast] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [pendingRoute, setPendingRoute] = useState<{
    tab: DashboardTab;
    taskCode?: TaskDefinition['code'];
  } | null>(null);
  const [previewServiceId, setPreviewServiceId] = useState<string | null>(() => {
    try {
      const svc = new URLSearchParams(window.location.search).get('service');
      return svc && findServiceById(svc) ? svc : null;
    } catch {
      return null;
    }
  });
  const [authReady, setAuthReady] = useState(false);

  const [activeTheme, setActiveTheme] = useState<PlatformThemeId>(getStoredTheme);
  const [siteLook, setSiteLook] = useState<SiteLookMode>(getStoredSiteLook);
  const [themeStudioOpen, setThemeStudioOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [previewState, setPreviewState] = useState<{ mode: ScreenPreviewMode; reason?: string }>({
    mode: 'none',
  });

  const [methodAvailability, setMethodAvailability] = useState<MethodAvailability>(() => {
    try {
      const raw = localStorage.getItem('oe_withdraw_methods_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<MethodAvailability>;
        return {
          UPI: parsed.UPI ?? true,
          Bank: parsed.Bank ?? true,
          Voucher: parsed.Voucher ?? true,
          Recharge: parsed.Recharge ?? true,
        };
      }
    } catch {
      // ignore
    }
    return { UPI: true, Bank: true, Voucher: true, Recharge: true };
  });

  const [recycleItems, setRecycleItems] = useState<RecycleItem[]>(() => {
    try {
      const raw = localStorage.getItem(RECYCLE_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as RecycleItem[];
    } catch {
      // ignore
    }
    return [];
  });

  const isDark = true;

  // Public Firestore data (falls back to clean defaults until admin seeds cloud docs)
  const [notices, setNotices] = useState<NoticeItem[]>(DEFAULT_PORTAL.notices);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_PORTAL.settings);
  const [tasks, setTasks] = useState<TaskDefinition[]>(DEFAULT_PORTAL.tasks);
  const [specialConfig, setSpecialConfig] = useState<SpecialTaskConfig>(DEFAULT_SPECIAL_TASK_CONFIG);

  // Authenticated state synced from Firebase
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [profileChecked, setProfileChecked] = useState(false);
  const [allUsers, setAllUsers] = useState<UserAccount[]>([]);
  const [submissions, setSubmissions] = useState<TaskSubmission[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);
  const [complaints, setComplaints] = useState<ComplaintTicket[]>([]);
  const [referrals, setReferrals] = useState<ReferralEntry[]>([]);
  const [affiliateVideos, setAffiliateVideos] = useState<AffiliateVideo[]>([]);
  const [bonusClaims, setBonusClaims] = useState<BonusClaimRecord[]>([]);
  const [buyerProfile, setBuyerProfile] = useState<BuyerProfile | null>(null);
  const [allBuyerProfiles, setAllBuyerProfiles] = useState<BuyerProfile[]>([]);
  const [buyerGmails, setBuyerGmails] = useState<BuyerGmailRecord[]>([]);
  const [buyerOrders, setBuyerOrders] = useState<BuyerOrderRecord[]>([]);
  const [buyerStoreConfig, setBuyerStoreConfig] = useState<BuyerStoreConfig>(DEFAULT_BUYER_STORE_CONFIG);
  const [buyerFeedbacks, setBuyerFeedbacks] = useState<BuyerFeedbackEntry[]>([]);
  const [streakState, setStreakState] = useState<StreakState>({
    currentStreak: 0,
    longestStreak: 0,
    lastCheckInDate: '',
    checkedDates: [],
  });
  const [streakCheckingIn, setStreakCheckingIn] = useState(false);
  const [paymentTransactions, setPaymentTransactions] = useState<PaymentTransactionRecord[]>([]);
  const [contactMessages, setContactMessages] = useState<ContactMessage[]>([]);
  const [workers, setWorkers] = useState<WorkerRecord[]>([]);
  const [specialRequest, setSpecialRequest] = useState<SpecialTaskRequest | null>(null);
  const [allSpecialRequests, setAllSpecialRequests] = useState<SpecialTaskRequest[]>([]);
  const [telegramSettings, setTelegramSettings] = useState<TelegramSettings>(
    DEFAULT_TELEGRAM_SETTINGS
  );
  const [bioConfig, setBioConfig] = useState<AdminBiometricConfig>(DEFAULT_ADMIN_BIOMETRIC_CONFIG);
  const [bioConfigLoaded, setBioConfigLoaded] = useState(false);
  const [adminBioUnlocked, setAdminBioUnlocked] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('oe_admin_l0_unlocked_v1') === '1';
    } catch {
      return false;
    }
  });
  const [adminPinUnlocked, setAdminPinUnlocked] = useState(false);
  const [adminUserPreview, setAdminUserPreview] = useState(false);
  const [forceProfileOpen, setForceProfileOpen] = useState(false);
  const [submitCooldownSec, setSubmitCooldownSec] = useState(0);
  const cooldownStrikesRef = useRef(0);
  const burstTimestampsRef = useRef<number[]>([]);
  const tasksCloudSyncedRef = useRef(false);

  // Refs for popstate auth guard
  const authGuardRef = useRef({ signedIn: false, isAdmin: false });
  useEffect(() => {
    authGuardRef.current = { signedIn: Boolean(currentUser), isAdmin };
  }, [currentUser, isAdmin]);

  useEffect(() => {
    applyPlatformTheme(activeTheme);
  }, [activeTheme]);

  useEffect(() => {
    applySiteLook(siteLook);
  }, [siteLook]);

  useEffect(() => {
    try {
      localStorage.setItem(RECYCLE_STORAGE_KEY, JSON.stringify(recycleItems));
    } catch {
      // ignore
    }
  }, [recycleItems]);

  const navigateWithHistory = useCallback(
    (nextView: AppView, nextAuthMode?: AuthMode, replace = false) => {
      const mode = nextAuthMode ?? authMode;
      // Strict auth guard: never expose dashboard when logged out;
      // /admin renders AdminPortalLogin when logged out and AdminDesk when verified as Admin
      if (nextView === 'dashboard' && !authGuardRef.current.signedIn) {
        setView('landing');
        window.history.replaceState({ view: 'landing' }, '', '/');
        return;
      }
      if (nextAuthMode) setAuthMode(nextAuthMode);
      setPreviewServiceId(null);
      setView(nextView);
      const nextPath = viewToPath(nextView, mode);
      try {
        if (replace) {
          window.history.replaceState({ view: nextView, authMode: mode }, '', nextPath);
        } else if (window.location.pathname + window.location.search !== nextPath) {
          window.history.pushState({ view: nextView, authMode: mode }, '', nextPath);
        }
      } catch {
        // ignore sandbox history errors
      }
    },
    [authMode]
  );

  // Intercept browser Back/Forward so logged-out users always land on / cleanly
  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname;
      const { signedIn, isAdmin: adminFlag } = authGuardRef.current;
      try {
        const svcParam = new URLSearchParams(window.location.search).get('service');
        setPreviewServiceId(svcParam && findServiceById(svcParam) ? svcParam : null);
      } catch {
        setPreviewServiceId(null);
      }
      if (path === '/login') {
        setAuthMode('login');
        setView('auth');
      } else if (path === '/register') {
        setAuthMode('signup');
        setView('auth');
      } else if (path === '/dashboard') {
        if (signedIn) setView('dashboard');
        else {
          setView('landing');
          window.history.replaceState({ view: 'landing' }, '', '/');
        }
      } else if (path === '/admin' || path === '/admin/') {
        setView('admin');
      } else {
        setView('landing');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const handleToggleDarkLight = () => {
    // Permanent dark theme — light-clean theme removed per user design requirement
    setActiveTheme('default');
  };

  const handleToggleSiteLook = async () => {
    const nextLook: SiteLookMode = siteLook === 'govt' ? 'ai' : 'govt';
    setSiteLook(nextLook);
    applySiteLook(nextLook);
    const nextSettings = { ...settings, siteLook: nextLook };
    setSettings(nextSettings);
    if (isAdmin) {
      await adminSaveSettingsDoc(nextSettings);
    }
    showToast(
      nextLook === 'govt'
        ? 'Switched to Monochrome Govt Portal Look'
        : 'Switched to AI Modern Dark Glassmorphism Look'
    );
  };

  const handleUpdateMethodAvailability = (patch: Partial<MethodAvailability>) => {
    setMethodAvailability((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem('oe_withdraw_methods_v1', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    showToast('Withdrawal method availability updated');
  };

  // Load public notices & settings once, plus live updates
  useEffect(() => {
    let active = true;
    fetchPublicPortalData()
      .then((res) => {
        if (!active) return;
        if (res.notices) setNotices(res.notices);
        if (res.settings) {
          setSettings(res.settings);
          if (res.settings.siteLook) {
            setSiteLook(res.settings.siteLook);
            applySiteLook(res.settings.siteLook);
          }
        }
      })
      .catch(() => {
        // ignore
      });

    const unsubNotices = subscribeNoticesPublic(setNotices);
    const unsubSettings = subscribeSettingsPublic((s) => {
      setSettings(s);
      if (s.siteLook) {
        setSiteLook(s.siteLook);
        applySiteLook(s.siteLook);
      }
    });
    const unsubTasks = subscribeTasks((cloudTasks) => {
      if (cloudTasks.length > 0) {
        tasksCloudSyncedRef.current = true;
        setTasks(cloudTasks);
      } else if (tasksCloudSyncedRef.current) {
        setTasks([]);
      }
    });
    const unsubSpecialCfg = subscribeSpecialConfig(setSpecialConfig);

    return () => {
      active = false;
      unsubNotices();
      unsubSettings();
      unsubTasks();
      unsubSpecialCfg();
    };
  }, []);

  // Firebase Auth readiness gate & profile creation
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setCurrentUser(null);
        setIsAdmin(false);
        setProfileChecked(false);
        setAllUsers([]);
        setSubmissions([]);
        setWithdrawals([]);
        setComplaints([]);
        setReferrals([]);
        setAffiliateVideos([]);
        setBonusClaims([]);
        setBuyerProfile(null);
        setAllBuyerProfiles([]);
        setBuyerGmails([]);
        setBuyerOrders([]);
        setBuyerFeedbacks([]);
        setStreakState({ currentStreak: 0, longestStreak: 0, lastCheckInDate: '', checkedDates: [] });
        setContactMessages([]);
        setWorkers([]);
        setSpecialRequest(null);
        setAllSpecialRequests([]);
        setBioConfig(DEFAULT_ADMIN_BIOMETRIC_CONFIG);
        setBioConfigLoaded(false);
        setAdminBioUnlocked(false);
        setAdminPinUnlocked(false);
        setAdminUserPreview(false);
        try {
          sessionStorage.removeItem('oe_admin_l0_unlocked_v1');
        } catch {
          // ignore
        }
        setAuthReady(true);
        return;
      }

      try {
        const pendingRef = sessionStorage.getItem('oe_pending_ref') || undefined;
        sessionStorage.removeItem('oe_pending_ref');
        const { profile, isAdmin: adminFlag } = await ensureUserProfile(fbUser, pendingRef);
        setIsAdmin(adminFlag);
        setCurrentUser(profile);
        captureUserDeviceOnce(profile.id, { ipAddress: profile.ipAddress, deviceId: profile.deviceId });
        setProfileChecked(true);
        setAuthReady(true);
      } catch (err) {
        console.error(err);
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  // Live Firestore subscriptions scoped to current user (or all collections for admin)
  const uid = currentUser?.id;
  useEffect(() => {
    if (!authReady || !uid) return;

    const unsubs = [
      subscribeCurrentUser(uid, isAdmin, (partial) => {
        setCurrentUser((prev) => (prev && prev.id === uid ? { ...prev, ...partial } : prev));
      }),
      subscribePrivateInfo(uid, (info) => {
        setCurrentUser((prev) =>
          prev && prev.id === uid
            ? { ...prev, email: info.email, phone: info.phone, savedPayment: info.savedPayment }
            : prev
        );
      }),
      subscribeSubmissions(uid, isAdmin, setSubmissions),
      subscribeWithdrawals(uid, isAdmin, setWithdrawals),
      subscribeComplaints(uid, isAdmin, setComplaints),
      subscribeReferrals(uid, isAdmin, setReferrals),
      subscribeAffiliateVideos(uid, isAdmin, setAffiliateVideos),
      subscribeBonusClaims(uid, isAdmin, setBonusClaims),
      subscribeBuyerProfile(uid, setBuyerProfile),
      subscribeBuyerOrders(uid, isAdmin, setBuyerOrders),
      subscribeBuyerFeedbackForUser(uid, setBuyerFeedbacks),
      subscribeStreakStateDoc(uid, setStreakState),
      subscribeBuyerStoreConfig(setBuyerStoreConfig),
      subscribePaymentTransactions(uid, isAdmin, setPaymentTransactions),
      subscribeSpecialRequestForUser(uid, setSpecialRequest),
    ];

    if (isAdmin) {
      unsubs.push(subscribeAllUsersAdmin(setAllUsers));
      unsubs.push(subscribeAllBuyerProfilesAdmin(setAllBuyerProfiles));
      unsubs.push(subscribeContactMessagesAdmin(setContactMessages));
      unsubs.push(subscribeWorkersAdmin(setWorkers));
      unsubs.push(subscribeAllSpecialRequestsAdmin(setAllSpecialRequests));
      unsubs.push(subscribeTelegramSettingsAdmin(setTelegramSettings));
      unsubs.push(subscribeRecycleBinAdmin(setRecycleItems));
      unsubs.push(
        subscribeAdminBiometricConfig((cfg, loaded) => {
          setBioConfig(cfg);
          setBioConfigLoaded(loaded);
        })
      );
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, uid, isAdmin]);

  // Subscribe assigned Approved Buyer Gmails only when Approved Buyer or Admin
  useEffect(() => {
    if (!authReady || !uid) return;
    if (!isAdmin && buyerProfile?.status !== 'Approved') {
      setBuyerGmails([]);
      return;
    }
    return subscribeBuyerGmails(uid, isAdmin, setBuyerGmails);
  }, [authReady, uid, isAdmin, buyerProfile?.status]);

  const reconciledPaidRef = useRef<Set<string>>(new Set());

  // Auto-reconcile any Paid ₹15 Buyer Upgrade fee (from Payment Ledger or live Render Gateway)
  // straight into Admin `buyerProfiles` so paid buyers never get missed in Admin -> Buyers.
  useEffect(() => {
    if (!authReady || !isAdmin) return;
    let cancelled = false;

    const reconcileOne = async (cand: {
      key: string;
      uid: string;
      userName: string;
      userEmail: string;
      feeAmount: number;
      utrNumber?: string;
      gatewayOrderId?: string;
      screenshotDataUrl?: string;
      paidAt?: string;
      tsMs: number;
    }) => {
      if (cancelled || !cand.uid || cand.uid === 'gateway') return;
      if (reconciledPaidRef.current.has(cand.key)) return;
      const existing = allBuyerProfiles.find((b) => b.uid === cand.uid);
      if (existing && (existing.status === 'Approved' || existing.status === 'Pending') && existing.upgradeFeePaid) {
        reconciledPaidRef.current.add(cand.key);
        return;
      }
      if (existing && existing.status === 'Approved') {
        reconciledPaidRef.current.add(cand.key);
        return;
      }
      // Do not resurrect if explicitly updated AFTER payment timestamp
      if (existing && existing.updatedAtMs && existing.updatedAtMs > cand.tsMs + 5000) {
        reconciledPaidRef.current.add(cand.key);
        return;
      }
      reconciledPaidRef.current.add(cand.key);
      const userObj = allUsers.find((u) => u.id === cand.uid);
      await adminReconcilePaidUpgradeDoc({
        uid: cand.uid,
        userName: userObj?.name || cand.userName,
        userEmail: userObj?.email || cand.userEmail,
        userPhone: userObj?.phone || '',
        feeAmount: cand.feeAmount,
        utrNumber: cand.utrNumber,
        gatewayOrderId: cand.gatewayOrderId,
        screenshotDataUrl: cand.screenshotDataUrl,
        requestedAt: cand.paidAt,
      }).catch(() => {});
    };

    // 1. From subscribed paymentTransactions
    for (const tx of paymentTransactions) {
      if (tx.purpose === 'buyer_upgrade' && tx.status === 'Paid' && tx.userId) {
        void reconcileOne({
          key: `txn:${tx.id}`,
          uid: tx.userId,
          userName: tx.userName,
          userEmail: tx.userEmail,
          feeAmount: tx.amount || 15,
          utrNumber: tx.utrNumber,
          gatewayOrderId: tx.gatewayOrderId,
          screenshotDataUrl: tx.screenshotDataUrl,
          paidAt: tx.paidAt || tx.createdAt,
          tsMs: tx.updatedAtMs || Date.now(),
        });
      }
    }

    // 2. From live Render Gateway `/api/orders` (catches paid upgrades even if browser closed before TXN write!)
    const pullGatewayPaidUpgrades = async () => {
      try {
        const gwUrl = (buyerStoreConfig.gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
        const apiKey = (() => {
          try {
            return localStorage.getItem('oe_famapp_gateway_key_v1') || 'oe-famapp-test-2026';
          } catch {
            return 'oe-famapp-test-2026';
          }
        })();
        const res = await fetch(`${gwUrl}/api/orders`, { headers: { 'x-api-key': apiKey } });
        if (!res.ok || cancelled) return;
        const json = await res.json();
        const orders = Array.isArray(json?.orders) ? json.orders : [];
        for (const o of orders) {
          if (o?.status !== 'PAID') continue;
          const meta = (o?.metadata || {}) as Record<string, unknown>;
          if (meta.purpose !== 'buyer_upgrade') continue;
          const uId = String(meta.userId || '').trim();
          if (!uId) continue;
          const paidMs = o.paidAt ? new Date(o.paidAt).getTime() : Date.now();
          const oid = String(o.orderId || '');
          const txId = o.transactionId ? String(o.transactionId) : '';
          await reconcileOne({
            key: `gw:${oid}`,
            uid: uId,
            userName: String(meta.userName || 'Paid Buyer'),
            userEmail: String(meta.userEmail || ''),
            feeAmount: Number(o.amount || 15),
            utrNumber: txId || oid,
            gatewayOrderId: oid,
            paidAt: o.paidAt ? new Date(o.paidAt).toLocaleString() : undefined,
            tsMs: paidMs,
          });
        }
      } catch {
        // ignore network hiccup
      }
    };

    const reconcileTelegramBindings = async () => {
      try {
        // 1. Auto-clean stale pre-reset test bindings (< 2026-12-31T19:55:00Z) so users start clean without "already bound" errors
        const staleBoundUsers = allUsers.filter(
          (u) =>
            u.telegramBound &&
            (!u.telegramBoundAt || String(u.telegramBoundAt) < '2026-12-31T19:55:00Z')
        );
        for (const staleUser of staleBoundUsers) {
          await adminResetTelegramBindDoc(staleUser.id);
        }

        // 2. Auto-credit any bound user whose ₹5 Telegram Bind Bonus hasn't settled yet
        const gwUrl = (buyerStoreConfig.gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
        const apiKey = (() => {
          try {
            return localStorage.getItem('oe_famapp_gateway_key_v1') || 'oe-famapp-test-2026';
          } catch {
            return 'oe-famapp-test-2026';
          }
        })();
        const res = await fetch(`${gwUrl}/api/telegram/status?refresh=0`, { headers: { 'x-api-key': apiKey } });
        if (!res.ok || cancelled) return;
        const json = await res.json();
        const bindingsList = Array.isArray(json?.bindings) ? json.bindings : [];
        for (const b of bindingsList) {
          if (!b?.uid || b.bonusStatus === 'Credited') continue;
          const target = allUsers.find((u) => u.id === b.uid);
          if (target?.telegramBonusCredited) {
            void fetch(`${gwUrl}/api/telegram/admin/mark-bonus-credited`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
              body: JSON.stringify({ uid: b.uid }),
            }).catch(() => {});
            continue;
          }
          const creditedOk = await adminCreditTelegramBindBonusDoc(b.uid, {
            userName: target?.name || b.name,
            userEmail: target?.email || b.email,
            telegramUserId: b.telegramUserId,
            telegramUsername: b.telegramUsername,
            boundAt: b.boundAt,
            lockSignature: b.lockSignature,
          }, Number(b.bonusAmount || 5));
          if (creditedOk) {
            void fetch(`${gwUrl}/api/telegram/admin/mark-bonus-credited`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
              body: JSON.stringify({ uid: b.uid }),
            }).catch(() => {});
          }
        }
      } catch {
        // ignore network hiccup
      }
    };

    const restoreFirestoreBindingsToGateway = async () => {
      try {
        const gwUrl = (buyerStoreConfig.gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
        const apiKey = (() => {
          try {
            return localStorage.getItem('oe_famapp_gateway_key_v1') || 'oe-famapp-test-2026';
          } catch {
            return 'oe-famapp-test-2026';
          }
        })();
        const boundFromFs = allUsers
          .filter((u) => Boolean(u.telegramBound && u.telegramUserId))
          .map((u) => ({
            uid: u.id,
            email: u.email,
            name: u.name,
            appId: u.appId || '',
            telegramUserId: String(u.telegramUserId || ''),
            telegramUsername: u.telegramUsername || '',
            boundAt: u.telegramBoundAt || '',
            bonusCredited: Boolean(u.telegramBonusCredited),
            lockSignature: u.telegramBindSignature || '',
          }));
        if (boundFromFs.length > 0 && !cancelled) {
          await fetch(`${gwUrl}/api/telegram/admin/restore-bindings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
            body: JSON.stringify({ bindings: boundFromFs }),
          }).catch(() => {});
        }
        // Re-sync botToken / chats if gateway restarted fresh without env var set
        if (telegramSettings?.botToken && !telegramSettings.botToken.includes('...') && !cancelled) {
          const stRes = await fetch(`${gwUrl}/api/telegram/status?refresh=0`, {
            headers: { 'x-api-key': apiKey },
          }).catch(() => null);
          const stJson = stRes && stRes.ok ? await stRes.json().catch(() => null) : null;
          if (stJson && !stJson.configured) {
            await fetch(`${gwUrl}/api/telegram/config`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
              body: JSON.stringify({
                botToken: telegramSettings.botToken,
                channelUrl: telegramSettings.channelUrl || 'https://t.me/onlineearningdesk',
                groupUrl: telegramSettings.groupUrl || 'https://t.me/onlineearningcv',
                publicUrl: gwUrl,
                mode: 'auto',
              }),
            }).catch(() => {});
          }
        }
      } catch {
        // ignore transient network error
      }
    };

    const reconcileTelegramWalletCredits = async () => {
      try {
        const gwUrl = (buyerStoreConfig.gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
        const apiKey = (() => {
          try {
            return localStorage.getItem('oe_famapp_gateway_key_v1') || 'oe-famapp-test-2026';
          } catch {
            return 'oe-famapp-test-2026';
          }
        })();
        const res = await fetch(`${gwUrl}/api/telegram/admin/wallet-credits`, {
          headers: { 'x-api-key': apiKey },
        });
        if (!res.ok || cancelled) return;
        const json = await res.json();
        const credits = Array.isArray(json?.credits) ? json.credits : [];
        const syncedOrderIds: string[] = [];
        for (const c of credits) {
          if (c?.status === 'Reversed' || c?.walletSyncedToFirestore) continue;
          const uid = String(c?.uid || '').trim();
          const orderId = String(c?.orderId || '').trim().toUpperCase();
          const amount = Number(c?.amount || 0);
          if (!uid || !orderId || amount <= 0) continue;
          const uObj = allUsers.find((u) => u.id === uid);
          const ok = await adminCreditTelegramDepositDoc({
            uid,
            orderId,
            amount,
            utr: c.utr ? String(c.utr) : undefined,
            transactionId: c.transactionId ? String(c.transactionId) : undefined,
            userName: uObj?.name || 'Member',
            userEmail: uObj?.email || '',
            paidAt: c.createdAt ? new Date(String(c.createdAt)).toLocaleString() : undefined,
          });
          if (ok) syncedOrderIds.push(orderId);
        }
        if (syncedOrderIds.length > 0) {
          await fetch(`${gwUrl}/api/telegram/admin/ack-wallet-sync`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
            body: JSON.stringify({ orderIds: syncedOrderIds }),
          }).catch(() => {});
        }
      } catch {
        // non-fatal background sync
      }
    };

    void restoreFirestoreBindingsToGateway();
    void pullGatewayPaidUpgrades();
    void reconcileTelegramBindings();
    void reconcileTelegramWalletCredits();
    const timer = window.setInterval(() => {
      void restoreFirestoreBindingsToGateway();
      void pullGatewayPaidUpgrades();
      void reconcileTelegramBindings();
      void reconcileTelegramWalletCredits();
    }, 25000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [authReady, isAdmin, paymentTransactions, allBuyerProfiles, allUsers, buyerStoreConfig.gatewayUrl, telegramSettings]);

  useEffect(() => {
    if (bioConfigLoaded && isAdmin && !bioConfig.enforceOnLogin) {
      setAdminBioUnlocked(true);
    }
  }, [bioConfigLoaded, isAdmin, bioConfig.enforceOnLogin]);

  // Compute pending hold dynamically from live pending submissions
  const hydratedUser: UserAccount | null = useMemo(() => {
    if (!currentUser) return null;
    const pendingSum = submissions
      .filter((s) => s.userId === currentUser.id && s.status === 'Pending')
      .reduce((acc, s) => acc + s.amount, 0);
    return { ...currentUser, pendingHold: pendingSum };
  }, [currentUser, submissions]);

  // Auto-restore permanently bound Telegram ID on Render whenever a bound user opens Website or APK
  useEffect(() => {
    if (
      !authReady ||
      !hydratedUser?.id ||
      !hydratedUser.telegramBound ||
      !hydratedUser.telegramUserId ||
      !auth.currentUser
    ) {
      return;
    }
    const gwUrl = (buyerStoreConfig.gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
    let cancelled = false;
    void (async () => {
      try {
        const idToken = await auth.currentUser?.getIdToken();
        if (!idToken || cancelled) return;
        await fetch(`${gwUrl}/api/telegram/bind/restore`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            idToken,
            email: hydratedUser.email,
            name: hydratedUser.name,
            appId: hydratedUser.appId,
            telegramUserId: hydratedUser.telegramUserId,
            telegramUsername: hydratedUser.telegramUsername || '',
            boundAt: hydratedUser.telegramBoundAt || '',
            bonusCredited: Boolean(hydratedUser.telegramBonusCredited),
            lockSignature: hydratedUser.telegramBindSignature || '',
          }),
        });
      } catch {
        // non-fatal background auto-restore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    authReady,
    hydratedUser?.id,
    hydratedUser?.telegramBound,
    hydratedUser?.telegramUserId,
    hydratedUser?.telegramBoundAt,
    hydratedUser?.telegramBonusCredited,
    hydratedUser?.telegramBindSignature,
    buyerStoreConfig.gatewayUrl,
  ]);

  // Global Background Payment Watcher: keeps checking pending/recently-cut QR payments
  // even when user closes the QR modal, switches tabs, or reloads the page!
  useEffect(() => {
    if (!authReady || !uid || isAdmin) return;
    let cancelled = false;
    const inflight = new Set<string>();

    const checkPendingSessions = async () => {
      const list = loadPendingGatewaySessionsForUser(uid);
      if (list.length === 0) return;
      for (const sess of list) {
        if (cancelled || inflight.has(sess.orderId)) continue;
        inflight.add(sess.orderId);
        try {
          const gwBase = (sess.gatewayUrl || buyerStoreConfig.gatewayUrl || 'https://onlineearning-portal.onrender.com')
            .trim()
            .replace(/\/+$/, '');
          const ageMs = Date.now() - Number(sess.createdAtMs || 0);
          // Every 25s or around 2-min expiry, hit /recheck so live IMAP catches delayed credits even after QR close!
          const useRecheck = ageMs >= 110_000 && (!sess.lastRecheckMs || Date.now() - sess.lastRecheckMs >= 25_000);
          const res = useRecheck
            ? await fetch(`${gwBase}/api/orders/${encodeURIComponent(sess.orderId)}/recheck`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ expectedAmount: sess.amount }),
              })
            : await fetch(`${gwBase}/api/orders/${encodeURIComponent(sess.orderId)}`);
          if (useRecheck) sess.lastRecheckMs = Date.now();
          const json = await res.json();
          if (!json?.ok || cancelled) continue;

          if (json.paid && json.status === 'PAID' && Number(json.amount || 0) + 0.01 >= Number(sess.baseAmount || 1)) {
            markGatewayOrderFulfilled(sess.orderId);
            const resolvedUtr = String(json.utr || json.transactionId || sess.orderId);
            await upsertPaymentTransactionDoc({
              id: `TXN-${sess.orderId}`,
              userId: uid,
              userName: hydratedUser?.name || sess.userName,
              userEmail: hydratedUser?.email || sess.userEmail,
              purpose: sess.purpose,
              purposeLabel: sess.purposeLabel,
              amount: Number(json.amount || sess.amount),
              status: 'Paid',
              method: 'FamApp Gateway',
              gatewayOrderId: sess.orderId,
              gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
              utrNumber: resolvedUtr,
              paymentSignature: json.paymentSignature ? String(json.paymentSignature) : undefined,
              paidAt: new Date().toLocaleString(),
              note: 'Verified automatically in background ✅',
            }).catch(() => {});

            if (sess.purpose === 'buyer_upgrade' && hydratedUser) {
              await requestBuyerUpgradeDoc(hydratedUser, '', `Background verified ₹${json.amount || sess.amount}`, {
                feeAmount: Number(json.amount || sess.amount),
                utrNumber: resolvedUtr,
                gatewayOrderId: sess.orderId,
                gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
                gatewayPaid: true,
              }).catch(() => {});
            } else if (sess.purpose === 'gmail_order' && hydratedUser) {
              await submitBuyerOrderDoc({
                user: hydratedUser,
                qtyRequested: sess.qtyRequested || 1,
                unitPriceInr: buyerStoreConfig.unitPriceInr || 25,
                utrNumber: resolvedUtr,
                screenshotDataUrl: '',
                gatewayOrderId: sess.orderId,
                gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
                gatewayPaid: true,
                note: `Background Paid ₹${json.amount || sess.amount} (${sess.orderId})`,
              }).catch(() => {});
            }
            showToast(`✅ Background Payment Verified (${sess.orderId} • ₹${json.amount || sess.amount})!`);
          }
        } catch {
          // ignore transient network error during background poll
        } finally {
          inflight.delete(sess.orderId);
        }
      }
    };

    void checkPendingSessions();
    const t = window.setInterval(() => {
      void checkPendingSessions();
    }, 6000);
    window.addEventListener('oe-gw-sessions-changed', checkPendingSessions);
    return () => {
      cancelled = true;
      window.clearInterval(t);
      window.removeEventListener('oe-gw-sessions-changed', checkPendingSessions);
    };
  }, [authReady, uid, isAdmin, hydratedUser?.name, hydratedUser?.email, buyerStoreConfig.gatewayUrl, buyerStoreConfig.unitPriceInr]);

  const visibleUserTasks = useMemo(() => getVisibleUserTasks(tasks), [tasks]);

  const portalState: PortalState = useMemo(
    () => ({
      users: isAdmin ? allUsers : hydratedUser ? [hydratedUser] : [],
      currentUserId: hydratedUser?.id || null,
      notices,
      tasks,
      submissions,
      withdrawals,
      complaints,
      referrals,
      affiliateVideos,
      bonusClaims,
      buyerProfiles: isAdmin ? allBuyerProfiles : buyerProfile ? [buyerProfile] : [],
      buyerGmails,
      buyerOrders,
      buyerStoreConfig,
      contactMessages,
      settings,
    }),
    [
      isAdmin,
      allUsers,
      hydratedUser,
      notices,
      tasks,
      submissions,
      withdrawals,
      complaints,
      referrals,
      affiliateVideos,
      bonusClaims,
      buyerProfile,
      allBuyerProfiles,
      buyerGmails,
      buyerOrders,
      buyerStoreConfig,
      contactMessages,
      settings,
    ]
  );

  // Background SEO synchronization across portal hub, service guides & workspace views
  useBackgroundSeo(view, previewServiceId, authMode);

  // Redirect Phone OTP / already signed-in users off the Auth screen into Dashboard/Admin, preserving pendingRoute
  useEffect(() => {
    if (authReady && hydratedUser && view === 'auth') {
      navigateWithHistory(isAdmin ? 'admin' : 'dashboard', undefined, true);
    }
  }, [authReady, hydratedUser, isAdmin, view, navigateWithHistory]);

  // Preload Dashboard module quietly in the background once user is authenticated
  useEffect(() => {
    if (!authReady || !hydratedUser) return;
    const t = window.setTimeout(() => {
      void import('./components/Dashboard');
    }, 350);
    return () => window.clearTimeout(t);
  }, [authReady, hydratedUser]);

  const openAuth = (mode: AuthMode) => {
    navigateWithHistory('auth', mode);
    window.scrollTo({ top: 0 });
  };

  const openServiceGuide = useCallback((serviceId: string) => {
    const valid = findServiceById(serviceId);
    if (!valid) return;
    setPreviewServiceId(valid.id);
    setView('landing');
    try {
      const target = `/?service=${encodeURIComponent(valid.id)}`;
      if (window.location.pathname + window.location.search !== target) {
        window.history.pushState({ view: 'landing', serviceId: valid.id }, '', target);
      }
    } catch {
      // ignore sandbox history errors
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleSelectService = useCallback(
    (service: PortalServiceSpec) => {
      if (hydratedUser) {
        setPreviewServiceId(null);
        if (service.tab) {
          setPendingRoute({ tab: service.tab, taskCode: service.taskCode });
          navigateWithHistory('dashboard');
          window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
        openServiceGuide(service.id);
        return;
      }
      // Show rich Service Details & How-It-Works guide before login instead of blocking with login!
      openServiceGuide(service.id);
    },
    [hydratedUser, navigateWithHistory, openServiceGuide]
  );

  const handleAuthFromServiceGuide = useCallback(
    (service: PortalServiceSpec, mode: AuthMode) => {
      setPendingRoute(
        service.tab ? { tab: service.tab, taskCode: service.taskCode } : null
      );
      setPreviewServiceId(null);
      navigateWithHistory('auth', mode);
      window.scrollTo({ top: 0 });
      showToast(`Sign in to launch ${service.shortNavLabel} directly!`);
    },
    [navigateWithHistory]
  );

  const handleGoogleSignIn = async (referralCode: string): Promise<string | null> => {
    setAuthBusy(true);
    try {
      if (referralCode) {
        sessionStorage.setItem('oe_pending_ref', referralCode);
      }
      const cred = await signInWithPopup(auth, googleProvider);
      const { profile, isAdmin: adminFlag } = await ensureUserProfile(cred.user, referralCode);
      setIsAdmin(adminFlag);
      setCurrentUser(profile);
      setProfileChecked(true);
      authGuardRef.current = { signedIn: true, isAdmin: adminFlag };
      navigateWithHistory(adminFlag ? 'admin' : 'dashboard');
      showToast(`Signed in as ${profile.name}`);
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (msg.includes('popup-closed-by-user')) return 'Sign-in popup was closed before completing.';
      if (msg.includes('popup-blocked')) {
        return 'Popup was blocked by your browser. Please allow popups and try again.';
      }
      return msg;
    } finally {
      setAuthBusy(false);
    }
  };

  const handleEmailAuth = async (
    mode: 'login' | 'signup',
    email: string,
    password: string,
    name: string,
    referralCode: string
  ): Promise<string | null> => {
    setAuthBusy(true);
    try {
      if (referralCode) sessionStorage.setItem('oe_pending_ref', referralCode);
      const cred =
        mode === 'signup'
          ? await createUserWithEmailAndPassword(auth, email, password)
          : await signInWithEmailAndPassword(auth, email, password);
      if (mode === 'signup' && name.trim()) {
        await updateProfile(cred.user, { displayName: name.trim() });
      }
      const { profile, isAdmin: adminFlag } = await ensureUserProfile(cred.user, referralCode);
      setIsAdmin(adminFlag);
      setCurrentUser(profile);
      setProfileChecked(true);
      authGuardRef.current = { signedIn: true, isAdmin: adminFlag };
      navigateWithHistory(adminFlag ? 'admin' : 'dashboard');
      showToast(`Welcome, ${profile.name}`);
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      return msg.replace('Firebase: ', '');
    } finally {
      setAuthBusy(false);
    }
  };

  const handlePasswordReset = async (email: string): Promise<string | null> => {
    const clean = email.trim();
    if (!clean || !/\S+@\S+\.\S+/.test(clean)) {
      return 'Please enter a valid email address.';
    }
    try {
      await sendPasswordResetEmail(auth, clean);
      showToast(`Password reset link sent to ${clean}`);
      return null;
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Could not send password reset email.';
      if (raw.includes('user-not-found')) {
        return 'No email/password account found for this address. Try Continue with Google or Register first.';
      }
      if (raw.includes('too-many-requests')) {
        return 'Too many reset attempts. Please wait a few minutes and try again.';
      }
      return raw.replace('Firebase: ', '');
    }
  };

  const handleLogout = async (stayOnAdminLogin = false) => {
    await signOut(auth);
    triggerLogoRotate();
    setAdminBioUnlocked(false);
    setAdminPinUnlocked(false);
    setBioConfigLoaded(false);
    try {
      sessionStorage.removeItem('oe_admin_l0_unlocked_v1');
    } catch {
      // ignore
    }
    authGuardRef.current = { signedIn: false, isAdmin: false };
    navigateWithHistory(stayOnAdminLogin ? 'admin' : 'landing', undefined, true);
    showToast(stayOnAdminLogin ? 'Admin signed out securely' : 'Signed out securely');
  };

  const handleAdminPasswordLogin = async (email: string, password: string): Promise<string | null> => {
    setAuthBusy(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      const { profile, isAdmin: adminFlag } = await ensureUserProfile(cred.user);
      if (!adminFlag) {
        await signOut(auth);
        return 'Unauthorized account. Only Super Admin credentials can access the Admin Portal.';
      }
      setAdminBioUnlocked(false);
      try {
        sessionStorage.removeItem('oe_admin_l0_unlocked_v1');
      } catch {
        // ignore
      }
      setIsAdmin(true);
      setCurrentUser(profile);
      setProfileChecked(true);
      authGuardRef.current = { signedIn: true, isAdmin: true };
      navigateWithHistory('admin');
      showToast(`Admin signed in, ${profile.name}`);
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Admin authentication failed.';
      return msg.replace('Firebase: ', '');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminGoogleLogin = async (): Promise<string | null> => {
    setAuthBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const { profile, isAdmin: adminFlag } = await ensureUserProfile(cred.user);
      if (!adminFlag) {
        await signOut(auth);
        return `Unauthorized Google account (${cred.user.email || 'unknown'}). Only ${ADMIN_EMAIL} is allowed.`;
      }
      setAdminBioUnlocked(false);
      try {
        sessionStorage.removeItem('oe_admin_l0_unlocked_v1');
      } catch {
        // ignore
      }
      setIsAdmin(true);
      setCurrentUser(profile);
      setProfileChecked(true);
      authGuardRef.current = { signedIn: true, isAdmin: true };
      navigateWithHistory('admin');
      showToast(`Admin signed in, ${profile.name}`);
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Admin sign-in failed.';
      if (msg.includes('popup-closed-by-user')) return 'Sign-in popup was closed before completing.';
      if (msg.includes('popup-blocked')) {
        return 'Popup was blocked by your browser. Please allow popups and try again.';
      }
      return msg;
    } finally {
      setAuthBusy(false);
    }
  };

  const handleStage2PasswordReauth = async (password: string): Promise<string | null> => {
    if (!auth.currentUser) return 'Session expired. Please sign in again.';
    try {
      const cred = EmailAuthProvider.credential(ADMIN_EMAIL, password);
      await reauthenticateWithCredential(auth.currentUser, cred);
      try {
        sessionStorage.setItem('oe_admin_l0_unlocked_v1', '1');
      } catch {
        // ignore
      }
      setAdminBioUnlocked(true);
      showToast('Admin verified & unlocked!');
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Password verification failed.';
      if (msg.includes('wrong-password') || msg.includes('invalid-credential')) {
        return 'Incorrect password or Google-only Admin account. If using Google Sign-In, click "Re-Verify via Admin Google Account" below.';
      }
      return msg.replace('Firebase: ', '');
    }
  };

  const handleStage2GoogleReauth = async (): Promise<string | null> => {
    if (!auth.currentUser) return 'Session expired. Please sign in again.';
    try {
      const res = await reauthenticateWithPopup(auth.currentUser, googleProvider);
      if (res.user.email?.toLowerCase() !== ADMIN_EMAIL) {
        return `Unauthorized account. Only ${ADMIN_EMAIL} is allowed.`;
      }
      try {
        sessionStorage.setItem('oe_admin_l0_unlocked_v1', '1');
      } catch {
        // ignore
      }
      setAdminBioUnlocked(true);
      showToast('Admin Google re-verification complete!');
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google re-verification failed.';
      if (msg.includes('popup-closed-by-user')) return 'Popup closed before completing.';
      return msg;
    }
  };

  const handleSaveProfile = async (payload: {
    name: string;
    email?: string;
    phone: string;
    newPassword?: string;
  }): Promise<string | null> => {
    if (!hydratedUser) return 'Not signed in.';
    try {
      await saveUserProfileDoc(hydratedUser, {
        name: payload.name,
        email: payload.email,
        phone: payload.phone,
      });
      if (payload.newPassword && auth.currentUser) {
        await updatePassword(auth.currentUser, payload.newPassword);
      }
      setCurrentUser((prev) =>
        prev
          ? {
              ...prev,
              name: payload.name,
              email: payload.email || prev.email,
              phone: payload.phone,
            }
          : prev
      );
      setForceProfileOpen(false);
      showToast('Profile saved securely');
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Could not update profile.';
    }
  };

  const handleChangePasswordOnly = async (
    currentPassword: string,
    newPassword: string
  ): Promise<string | null> => {
    const curUser = auth.currentUser;
    if (!curUser) return 'Session expired. Please sign in again.';
    if (newPassword.length < 6) return 'New password kam se kam 6 characters ka hona chahiye.';
    try {
      if (currentPassword.trim() && curUser.email) {
        const cred = EmailAuthProvider.credential(curUser.email, currentPassword);
        await reauthenticateWithCredential(curUser, cred);
      }
      await updatePassword(curUser, newPassword);
      showToast('Account password updated securely ✅');
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update password.';
      if (msg.includes('requires-recent-login')) {
        return 'Security Check: Please enter your Current Password above OR logout and login again to change password.';
      }
      if (msg.includes('wrong-password') || msg.includes('invalid-credential')) {
        return 'Current Password galat hai.';
      }
      return msg.replace('Firebase: ', '');
    }
  };

  useEffect(() => {
    if (submitCooldownSec <= 0) return;
    const id = window.setTimeout(() => setSubmitCooldownSec((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [submitCooldownSec]);

  const handleMarkMobileVerified = async (phone: string) => {
    if (!hydratedUser) return;
    await markMobileVerifiedDoc(hydratedUser, phone);
    showToast('Mobile number verified!');
  };

  const handleDismissWarning = async () => {
    if (!hydratedUser) return;
    await dismissUserWarningDoc(hydratedUser.id);
    showToast('Warning acknowledged');
  };

  const handleSubmitTask = async (payload: {
    taskId?: string;
    taskCode: TaskDefinition['code'];
    taskTitle: string;
    proofSummary: string;
    proofImage?: string;
    amount: number;
    submittedEmail?: string;
    submittedPassword?: string;
  }) => {
    if (!hydratedUser) return;
    if (hydratedUser.status === 'suspended') {
      showToast('Account blocked due to suspicious activity. Contact Support.');
      return;
    }

    const mySubs = submissions.filter((s) => s.userId === hydratedUser.id);
    const hasCompleteProfile =
      Boolean(hydratedUser.name?.trim()) &&
      hydratedUser.name.trim().toLowerCase() !== 'member' &&
      Boolean(hydratedUser.email?.trim()) &&
      hydratedUser.phone.replace(/\D/g, '').length >= 10;

    if (mySubs.length >= 2 && !hasCompleteProfile) {
      setForceProfileOpen(true);
      showToast('Complete Name, Email & 10-digit Mobile after 2 tasks to continue.');
      return;
    }

    // Security Cooldown: 60s between consecutive task submissions + auto-block spam bursts
    const cooldownKey = `oe_last_submit_${hydratedUser.id}`;
    const nowMs = Date.now();
    let lastMs = 0;
    try {
      lastMs = Number(localStorage.getItem(cooldownKey) || 0);
    } catch {
      // ignore
    }
    const elapsed = nowMs - lastMs;
    if (lastMs > 0 && elapsed < 60000) {
      const rem = Math.ceil((60000 - elapsed) / 1000);
      setSubmitCooldownSec(rem);
      cooldownStrikesRef.current += 1;
      if (cooldownStrikesRef.current >= 4) {
        await flagOrBlockSuspiciousUserDoc(
          hydratedUser.id,
          'Repeated task spam during 60s security cooldown',
          true
        );
        showToast('Account auto-blocked for suspicious rapid spam activity.');
        return;
      }
      showToast(`Security cooldown: please wait ${rem}s before submitting next task.`);
      return;
    }

    // 10-minute burst detector (>= 8 submissions inside 10 min -> auto-block)
    burstTimestampsRef.current = burstTimestampsRef.current.filter((t) => nowMs - t < 600000);
    burstTimestampsRef.current.push(nowMs);
    if (burstTimestampsRef.current.length >= 8) {
      await flagOrBlockSuspiciousUserDoc(
        hydratedUser.id,
        'Suspicious automated burst: 8+ submissions inside 10 minutes',
        true
      );
      showToast('Account auto-blocked due to suspicious burst submissions.');
      return;
    }

    cooldownStrikesRef.current = 0;
    try {
      const subId = await createSubmissionDoc(hydratedUser, payload);
      try {
        localStorage.setItem(cooldownKey, String(nowMs));
      } catch {
        // ignore
      }
      setSubmitCooldownSec(60);
      showToast(`Task submitted (${subId}) & synced to Firebase`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Task submission failed.';
      showToast(msg);
      throw err;
    }
  };

  const handleToggleSpecialBox = async (boxNum: number) => {
    if (!hydratedUser) return;
    const exists = hydratedUser.specialLoginBoxes.includes(boxNum);
    const next = exists
      ? hydratedUser.specialLoginBoxes.filter((n) => n !== boxNum)
      : [...hydratedUser.specialLoginBoxes, boxNum];
    await updateSpecialBoxesDoc(hydratedUser.id, next);
  };

  const handleSubmitSpecialRequest = async (
    payload: Omit<
      SpecialTaskRequest,
      'uid' | 'status' | 'assignedPassword' | 'assignedNumbers' | 'createdAt'
    >
  ) => {
    if (!hydratedUser) return;
    await submitSpecialRequestDoc(hydratedUser.id, payload);
    showToast('Special Login Task request submitted');
  };

  const handleIncrementShare = async (step = 1) => {
    if (!hydratedUser) return;
    const next = Math.min(100, hydratedUser.whatsappShares + step);
    await updateWhatsappSharesDoc(hydratedUser.id, next);
  };

  const handleResetShares = async () => {
    if (!hydratedUser) return;
    await updateWhatsappSharesDoc(hydratedUser.id, 0);
    showToast('Share counter reset to 0');
  };

  const handleSavePayment = async (details: Partial<SavedPaymentDetails>) => {
    if (!hydratedUser) return;
    await savePrivatePaymentDoc(hydratedUser, details);
  };

  const handleRequestWithdrawal = async (payload: {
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
  }): Promise<string | null> => {
    if (!hydratedUser) return 'Please sign in first.';
    const totalNeed = Number((payload.amount * 1.25).toFixed(2));
    if (totalNeed > hydratedUser.balance) {
      return `Wallet me ₹${totalNeed.toFixed(2)} hona chahiye (₹${payload.amount} payout + 25% tax). Available: ₹${hydratedUser.balance.toFixed(2)}.`;
    }
    try {
      const id = await createWithdrawalBatch(hydratedUser, payload);
      showToast(
        payload.faceFraudFlag
          ? `Withdrawal ${id} submitted & flagged for face audit!`
          : `Bank withdrawal ${id} submitted (₹${payload.amount} + 25% tax)!`
      );
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Withdrawal failed';
      showToast(msg);
      return msg;
    }
  };

  const handleSubmitBuyerFeedback = async (payload: {
    rating: number;
    tags: string[];
    comment: string;
  }): Promise<string | null> => {
    if (!hydratedUser) return 'Please sign in first.';
    try {
      await submitBuyerFeedbackDoc(hydratedUser, payload);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Could not save feedback.';
    }
  };

  const handleSubmitComplaint = async (payload: {
    category: string;
    subject: string;
    message: string;
  }) => {
    if (!hydratedUser) return;
    const id = await createComplaintDoc(hydratedUser, payload);
    showToast(`Ticket ${id} saved to Firebase`);
  };

  const handleSubmitPaymentComplaint = async (payload: {
    paymentTxnId: string;
    paymentOrderId?: string;
    paymentAmount: number;
    paymentStatus: string;
    paymentReason: string;
    otherReasonText?: string;
    paymentUtr?: string;
    message: string;
    proofImage?: string;
  }) => {
    if (!hydratedUser) return;
    const id = await createComplaintDoc(hydratedUser, {
      category: 'Payment Dispute',
      subject: payload.paymentReason,
      message: payload.message,
      complaintKind: 'payment',
      paymentTxnId: payload.paymentTxnId,
      paymentOrderId: payload.paymentOrderId,
      paymentAmount: payload.paymentAmount,
      paymentStatus: payload.paymentStatus,
      paymentReason: payload.paymentReason,
      otherReasonText: payload.otherReasonText,
      paymentUtr: payload.paymentUtr,
      proofImage: payload.proofImage,
    });
    showToast(`Payment Complaint ${id} submitted to Admin!`);
  };

  const handleSubmitAffiliateVideo = async (payload: {
    platform: 'YouTube Shorts' | 'Instagram Reels';
    url: string;
    views: number;
  }) => {
    if (!hydratedUser) return;
    const id = await createAffiliateVideoDoc(hydratedUser, payload);
    showToast(`Affiliate video submitted (${id})`);
  };

  const handleContactMessage = async (payload: {
    name: string;
    email: string;
    subject: string;
    message: string;
  }) => {
    await createContactMessageDoc(payload);
    showToast('Message saved to Contact Desk');
  };

  /* ── Admin Actions ── */
  const handleApproveSubmission = async (
    id: string,
    options?: { creditedAmount?: number; adminRemark?: string }
  ) => {
    const sub = submissions.find((s) => s.id === id);
    if (!sub || sub.status !== 'Pending') return;
    await adminApproveSubmissionBatch(sub, options);
    showToast(`Submission ${id} approved & wallet credited`);
  };

  const handleRejectSubmission = async (id: string, adminRemark?: string) => {
    const sub = submissions.find((s) => s.id === id);
    await adminRejectSubmission(sub || id, adminRemark);
    showToast(`Submission ${id} rejected`);
  };

  const handlePayWithdrawal = async (id: string, note?: string) => {
    const wd = withdrawals.find((w) => w.id === id);
    await adminPayWithdrawal(wd || id, note);
    showToast(`Withdrawal ${id} marked Paid`);
  };

  const handleRejectWithdrawal = async (id: string, note?: string) => {
    const wd = withdrawals.find((w) => w.id === id);
    if (!wd || wd.status !== 'Pending') return;
    await adminRejectWithdrawalBatch(wd, note);
    showToast(`Withdrawal ${id} rejected & refunded`);
  };

  const handleAddNotice = async (payload: {
    category: NoticeCategory;
    title?: string;
    message: string;
    isNew: boolean;
  }) => {
    await adminAddNoticeDoc(payload);
    showToast('Notice published to Firebase');
  };

  const handleDeleteNotice = async (id: string) => {
    const existing = notices.find((n) => n.id === id);
    if (existing) {
      const binItem: RecycleItem = {
        id: `BIN-NOT-${Date.now()}-${Math.floor(Math.random() * 999)}`,
        kind: 'notice',
        label: existing.title || existing.message.slice(0, 60),
        deletedAt: nowLabel(),
        payload: existing,
      };
      await adminMoveItemToRecycleBin(binItem, { col: 'notices', id });
    } else {
      await adminDeleteNoticeDoc(id);
    }
    showToast('Notice moved to Recycle Bin');
  };

  const handleDeleteSubmissionToBin = async (sub: TaskSubmission) => {
    if (sub.status !== 'Rejected') {
      showToast('Only Rejected submissions can be moved to Recycle Bin');
      return;
    }
    const binItem: RecycleItem = {
      id: `BIN-SUB-${sub.id}`,
      kind: 'submission',
      label: `${sub.userName || 'Member'} • ${sub.submittedEmail || sub.taskTitle} (Rejected)`,
      deletedAt: nowLabel(),
      payload: sub,
    };
    await adminMoveItemToRecycleBin(binItem, { col: 'submissions', id: sub.id });
    setSubmissions((prev) => prev.filter((s) => s.id !== sub.id));
    showToast(`Rejected submission ${sub.id} moved to Recycle Bin`);
  };

  const handleBulkDeleteRejectedSubs = async () => {
    const targets = submissions.filter((s) => s.status.toLowerCase() === 'rejected');
    if (targets.length === 0) {
      showToast('No Rejected submissions to delete');
      return;
    }
    showToast(`Moving ${targets.length} rejected submissions to Recycle Bin...`);
    try {
      const moved = await adminBulkMoveItemsToRecycleBin(
        targets.map((sub) => ({
          col: 'submissions' as const,
          sourceId: sub.id,
          item: {
            id: `BIN-SUB-${sub.id}`,
            kind: 'submission' as const,
            label: `${sub.userName || 'Member'} • ${sub.submittedEmail || sub.taskTitle} (Rejected)`,
            deletedAt: nowLabel(),
            payload: sub,
          },
        }))
      );
      setSubmissions((prev) => prev.filter((s) => s.status.toLowerCase() !== 'rejected'));
      showToast(`${moved} rejected submissions moved to Recycle Bin`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to move rejected submissions');
    }
  };

  const handleDeleteWithdrawalToBin = async (wd: WithdrawalRecord) => {
    if (wd.status.toLowerCase() !== 'rejected') {
      showToast('Only Rejected withdrawals can be moved to Recycle Bin');
      return;
    }
    const binItem: RecycleItem = {
      id: `BIN-WD-${wd.id}`,
      kind: 'withdrawal',
      label: `${wd.userName || 'Member'} • ₹${wd.amount} (${wd.method})`,
      deletedAt: nowLabel(),
      payload: wd,
    };
    await adminMoveItemToRecycleBin(binItem, { col: 'withdrawals', id: wd.id });
    setWithdrawals((prev) => prev.filter((w) => w.id !== wd.id));
    showToast(`Rejected withdrawal ${wd.id} moved to Recycle Bin`);
  };

  const handleBulkDeleteRejectedWds = async () => {
    const targets = withdrawals.filter((w) => w.status.toLowerCase() === 'rejected');
    if (targets.length === 0) {
      showToast('No Rejected withdrawals to delete');
      return;
    }
    showToast(`Moving ${targets.length} rejected withdrawals to Recycle Bin...`);
    try {
      const moved = await adminBulkMoveItemsToRecycleBin(
        targets.map((wd) => ({
          col: 'withdrawals' as const,
          sourceId: wd.id,
          item: {
            id: `BIN-WD-${wd.id}`,
            kind: 'withdrawal' as const,
            label: `${wd.userName || 'Member'} • ₹${wd.amount} (${wd.method})`,
            deletedAt: nowLabel(),
            payload: wd,
          },
        }))
      );
      setWithdrawals((prev) => prev.filter((w) => w.status.toLowerCase() !== 'rejected'));
      showToast(`${moved} rejected withdrawals moved to Recycle Bin`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to move rejected withdrawals');
    }
  };

  const handleSyncOldRtdbPending = async () => {
    const res = await adminSyncOldRtdbPendingToFirestore();
    showToast(
      res.submissions + res.withdrawals > 0
        ? `Synced ${res.submissions} cloud submissions & ${res.withdrawals} cloud withdrawals into Cloud DB`
        : 'All cloud submissions & withdrawals are already synced'
    );
  };

  const handleResolveComplaint = async (id: string, reply: string) => {
    await adminResolveComplaint(id, reply);
    showToast(`Ticket ${id} resolved`);
  };

  const handleApproveAffiliate = async (id: string) => {
    const vid = affiliateVideos.find((v) => v.id === id);
    if (!vid || vid.status !== 'Pending') return;
    await adminApproveAffiliateBatch(vid);
    showToast(`Affiliate video ${id} approved`);
  };

  const tgBonusSyncingRef = useRef<Set<string>>(new Set());

  const handleBotDataSynced = async (payload: {
    binding?: TelegramBindingInfo | null;
    streak?: StreakState | null;
    botSubmissions?: BotEmailSubmissionDto[];
  }) => {
    if (!hydratedUser) return;
    if (payload.binding?.telegramUserId) {
      if (!hydratedUser.telegramBound) {
        await bindTelegramProfileDoc(hydratedUser.id, payload.binding);
      }
      if (!hydratedUser.telegramBonusCredited && !tgBonusSyncingRef.current.has(hydratedUser.id)) {
        tgBonusSyncingRef.current.add(hydratedUser.id);
        const bonusOutcome = await creditTelegramBindBonusDoc(
          hydratedUser,
          payload.binding,
          Number(payload.binding.bonusAmount || 5)
        );
        if (bonusOutcome === 'credited') {
          showToast('🎉 Telegram Bot Linked & +₹5 Auto-Collected to Wallet!');
          if (auth.currentUser) {
            const gwUrl = (buyerStoreConfig.gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
            const idToken = await auth.currentUser.getIdToken().catch(() => '');
            if (idToken) {
              void fetch(`${gwUrl}/api/telegram/bind/ack-bonus`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ idToken }),
              }).catch(() => {});
            }
          }
        } else if (bonusOutcome === 'pending_admin') {
          showToast('🎉 Telegram Bot Linked! ₹5 bonus queued & auto-credits shortly.');
        }
      }
    }
    if (payload.streak?.checkedDates?.length) {
      const mergedDates = Array.from(
        new Set([...(streakState.checkedDates || []), ...payload.streak.checkedDates])
      )
        .sort()
        .slice(-60);
      const nextStreak: StreakState = {
        currentStreak: Math.max(streakState.currentStreak || 0, payload.streak.currentStreak || 0),
        longestStreak: Math.max(streakState.longestStreak || 0, payload.streak.longestStreak || 0),
        lastCheckInDate:
          [streakState.lastCheckInDate || '', payload.streak.lastCheckInDate || '']
            .filter(Boolean)
            .sort()
            .pop() || '',
        checkedDates: mergedDates,
      };
      const changed =
        mergedDates.length !== (streakState.checkedDates || []).length ||
        nextStreak.currentStreak !== streakState.currentStreak;
      if (changed) {
        setStreakState(nextStreak);
        await saveStreakStateDoc(hydratedUser.id, nextStreak);
      }
    }
    const incomingSubs = (payload.botSubmissions || []).filter(
      (b) => !b.syncedToFirestore && !submissions.some((s) => s.id === b.id)
    );
    if (incomingSubs.length > 0) {
      const syncedIds: string[] = [];
      for (const item of incomingSubs) {
        const ok = await syncBotGmailSubmissionDoc({
          id: item.id,
          userId: hydratedUser.id,
          userName: hydratedUser.name,
          userEmail: hydratedUser.email,
          submittedEmail: item.submittedEmail,
          submittedPassword: item.submittedPassword,
          amount: item.amount,
          telegramUserId: item.telegramUserId,
        });
        if (ok) syncedIds.push(item.id);
      }
      if (syncedIds.length > 0 && auth.currentUser) {
        const gwUrl = (buyerStoreConfig.gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
        const idToken = await auth.currentUser.getIdToken().catch(() => '');
        if (idToken) {
          void fetch(`${gwUrl}/api/telegram/bind/ack-sync`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken, submissionIds: syncedIds }),
          }).catch(() => {});
        }
      }
    }
  };

  const handleCheckInStreakToday = async () => {
    if (!hydratedUser || streakCheckingIn) return;
    setStreakCheckingIn(true);
    try {
      const todayKey = formatLocalDateKey();
      const { next, alreadyCheckedToday } = applyLocalStreakCheckIn(streakState, todayKey);
      if (alreadyCheckedToday) {
        showToast('Already checked in today!');
        return;
      }
      setStreakState(next);
      await saveStreakStateDoc(hydratedUser.id, next);
      const gwUrl = (buyerStoreConfig.gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
      void fetch(`${gwUrl}/api/streak/checkin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: hydratedUser.id, dateKey: todayKey }),
      }).catch(() => {});
      showToast(`30-Day Streak updated: Day ${next.currentStreak} Complete 🔥`);
    } finally {
      setStreakCheckingIn(false);
    }
  };

  const handleCollectSpinRewards = async (payload: {
    validReferrals: number;
    pendingPool: number;
  }): Promise<string | null> => {
    if (!hydratedUser) return 'Not signed in.';
    if (payload.validReferrals < 20) {
      return '20 valid referrals required before collecting ₹100 spin rewards.';
    }
    if (payload.pendingPool < 100) {
      return 'Minimum ₹100 pending spin balance required to collect.';
    }
    try {
      await submitSpinCollectBonusClaim(hydratedUser, payload.validReferrals);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Could not submit spin reward collection.';
    }
  };

  const handleSubmitTelegramBonusClaim = async (telegramHandle: string): Promise<string | null> => {
    if (!hydratedUser) return 'Not signed in.';
    try {
      const amt = Number(settings.telegramBonus ?? 3);
      const res = await submitTelegramJoinBonusClaim(hydratedUser, telegramHandle, amt);
      if (res === 'already_claimed') {
        return 'Telegram joining bonus already submitted/credited for your account.';
      }
      showToast(`Telegram bonus claim (₹${amt}) submitted for Admin verification!`);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Could not submit Telegram bonus claim.';
    }
  };

  const handleVerifyReferralBonus = async (entry: ReferralEntry, approve: boolean) => {
    await adminVerifyReferralBonusBatch(entry, approve);
    showToast(
      approve
        ? `Referral ₹${entry.bonusAmount} verified & unlocked for withdrawal!`
        : `Referral entry ${entry.name} rejected`
    );
  };

  const handleReviewBonusClaim = async (claim: BonusClaimRecord, approve: boolean) => {
    await adminReviewBonusClaimBatch(claim, approve);
    showToast(
      approve
        ? `Bonus claim ₹${claim.amount} verified & credited to ${claim.userName}`
        : `Bonus claim rejected`
    );
  };

  const handleGrantManualBonus = async (payload: {
    targetUser: UserAccount;
    amount: number;
    note: string;
  }) => {
    await adminGrantManualBonus(payload);
    showToast(`₹${payload.amount} bonus credited to ${payload.targetUser.name}!`);
  };

  const handleRequestBuyerUpgrade = async (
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
  ): Promise<string | null> => {
    if (!hydratedUser) return 'Not signed in.';
    try {
      await requestBuyerUpgradeDoc(hydratedUser, pin12, note, feePayment);
      showToast('Buyer Upgrade request & ₹15 fee submitted! Pending administrator verification.');
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Could not submit buyer upgrade request.';
    }
  };

  const handleSetupBuyerPinFirstTime = async (pin12: string): Promise<string | null> => {
    if (!hydratedUser) return 'Not signed in.';
    try {
      await saveBuyer12DigitPinDoc(hydratedUser.id, pin12);
      showToast('🔐 12-Digit Buyer Security Code saved!');
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Could not save 12-digit buyer PIN.';
    }
  };

  const handleAdminReviewOrPromoteBuyer = async (payload: {
    targetUser: { uid: string; name: string; email: string; phone: string };
    status: BuyerStatus;
    note?: string;
  }) => {
    try {
      await adminReviewOrPromoteBuyerDoc(payload);
      showToast(`Buyer status for ${payload.targetUser.name} set to ${payload.status}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Buyer status update failed.');
    }
  };

  const handleAdminAssignGmailsToBuyer = async (
    buyer: BuyerProfile,
    selectedGmails: TaskSubmission[]
  ) => {
    try {
      const startSeq = buyerGmails
        .filter((g) => g.buyerUid === buyer.uid)
        .reduce((m, g) => Math.max(m, g.seqNo), 0);
      const count = await adminAssignGmailsToBuyerBatch(buyer, selectedGmails, startSeq);
      showToast(`${count} Verified Gmail(s) assigned to Buyer ${buyer.userName}!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not assign Gmails.');
    }
  };

  const handleAdminUnassignBuyerGmail = async (item: BuyerGmailRecord) => {
    try {
      await adminUnassignBuyerGmailBatch(item);
      showToast(`Removed ${item.email} from buyer vault`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not unassign Gmail.');
    }
  };

  const handleAdminBulkUnassignBuyerGmails = async (items: BuyerGmailRecord[]) => {
    try {
      const count = await adminBulkUnassignBuyerGmailsBatch(items);
      showToast(`${count} Gmail(s) unassigned back to Approved Pool`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk unassign failed.');
    }
  };

  const handleAdminTransferBuyerGmails = async (
    items: BuyerGmailRecord[],
    toBuyer: BuyerProfile
  ) => {
    try {
      const startSeq = buyerGmails
        .filter((g) => g.buyerUid === toBuyer.uid)
        .reduce((m, g) => Math.max(m, g.seqNo), 0);
      const count = await adminTransferBuyerGmailsBatch(items, toBuyer, startSeq);
      showToast(`${count} Gmail(s) transferred to ${toBuyer.userName}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Transfer failed.');
    }
  };

  const handleAdminUpdateBuyerControls = async (
    uid: string,
    patch: {
      status?: BuyerStatus;
      maxQuota?: number;
      vaultPaused?: boolean;
      adminNote?: string;
      resetPin?: boolean;
      resetFace?: boolean;
    }
  ) => {
    try {
      await adminUpdateBuyerControlsDoc(uid, patch);
      showToast('Buyer control settings updated!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update buyer controls.');
    }
  };

  const handleAdminDeleteBuyerProfile = async (uid: string) => {
    try {
      await adminDeleteBuyerProfileDoc(uid, buyerGmails);
      showToast('Buyer profile deleted & assigned Gmails returned to pool');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete buyer profile.');
    }
  };

  const handleAdminDeleteAllBuyers = async (targets: BuyerProfile[]) => {
    try {
      const count = await adminDeleteMultipleBuyersDoc(targets, buyerGmails);
      showToast(`${count} Buyer(s) deleted & all assigned Gmails returned to Pool!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete buyers.');
    }
  };

  const handleRecordPaymentTxn = async (
    tx: Omit<PaymentTransactionRecord, 'createdAt' | 'updatedAtMs'>
  ) => {
    await upsertPaymentTransactionDoc(tx);
  };

  const handleUpdatePaymentTxnAdmin = async (
    userId: string,
    txId: string,
    patch: Partial<
      Pick<
        PaymentTransactionRecord,
        'status' | 'utrNumber' | 'note' | 'paidAt' | 'gatewayTxId' | 'paymentSignature' | 'recheckedAt'
      >
    >
  ) => {
    await adminUpdatePaymentTransactionDoc(userId, txId, patch);
    showToast(`Transaction ${txId} updated (${patch.status || 'Saved'})!`);
  };

  const handleReconcileVerifiedPaymentAdmin = async (
    tx: PaymentTransactionRecord,
    verified: { utr?: string; gatewayTxId?: string; amount: number; paymentSignature?: string }
  ) => {
    if (!tx.userId || tx.userId === 'gateway') return;
    const uObj = allUsers.find((u) => u.id === tx.userId);
    const bObj = allBuyerProfiles.find((b) => b.uid === tx.userId);
    if (tx.purpose === 'buyer_upgrade') {
      await adminReconcilePaidUpgradeDoc({
        uid: tx.userId,
        userName: uObj?.name || tx.userName,
        userEmail: uObj?.email || tx.userEmail,
        userPhone: uObj?.phone || bObj?.userPhone || '',
        feeAmount: verified.amount || tx.amount || buyerStoreConfig.upgradeFeeInr || 15,
        utrNumber: verified.utr || tx.utrNumber,
        gatewayOrderId: tx.gatewayOrderId || tx.id.replace(/^TXN-|^GW-/, ''),
        requestedAt: new Date().toLocaleString(),
      }).catch(() => {});
    } else if (tx.purpose === 'gmail_order') {
      const gwOid = tx.gatewayOrderId || tx.id.replace(/^TXN-|^GW-/, '');
      const alreadyExists = buyerOrders.some(
        (o) =>
          (gwOid && o.gatewayOrderId === gwOid) ||
          (verified.utr && o.utrNumber && o.utrNumber === verified.utr)
      );
      if (!alreadyExists) {
        const unitRate = Math.max(1, buyerStoreConfig.unitPriceInr || 25);
        const qtyEst = Math.max(1, Math.round((verified.amount || tx.amount) / unitRate));
        await submitBuyerOrderDoc({
          user: {
            id: tx.userId,
            name: uObj?.name || tx.userName,
            email: uObj?.email || tx.userEmail,
            phone: uObj?.phone || bObj?.userPhone || '',
          },
          qtyRequested: qtyEst,
          unitPriceInr: unitRate,
          utrNumber: verified.utr || verified.gatewayTxId || gwOid,
          screenshotDataUrl: '',
          gatewayOrderId: gwOid,
          gatewayTxId: verified.gatewayTxId,
          gatewayPaid: true,
          note: `Reconciled via Admin Re-Check (₹${verified.amount})`,
        }).catch(() => {});
      }
    } else if (tx.purpose === 'telegram_deposit') {
      const orderId = tx.gatewayOrderId || tx.id.replace(/^TXN-|^GW-/, '');
      await adminCreditTelegramDepositDoc({
        uid: tx.userId,
        orderId,
        amount: verified.amount || tx.amount,
        utr: verified.utr || tx.utrNumber,
        transactionId: verified.gatewayTxId,
        userName: uObj?.name || tx.userName,
        userEmail: uObj?.email || tx.userEmail,
        paidAt: new Date().toLocaleString(),
      }).catch(() => {});
    }
  };

  const handleMovePaymentTxnToBinAdmin = async (tx: PaymentTransactionRecord) => {
    await adminMovePaymentTxnToRecycleBin(tx);
    showToast(`Transaction ${tx.id} moved to Payment Recycle Bin`);
  };

  const handleMoveBuyerOrderToBinAdmin = async (ord: BuyerOrderRecord) => {
    await adminMoveItemToRecycleBin(
      {
        id: `BIN-ORD-${ord.id}`,
        kind: 'buyer_order',
        label: `${ord.buyerName} • ${ord.qtyRequested} Gmails (₹${ord.totalPaidInr}) [${ord.status}]`,
        deletedAt: nowLabel(),
        payload: ord,
      },
      { col: 'buyerOrders', id: ord.id }
    );
    showToast(`Buyer order ${ord.id} moved to Payment Recycle Bin`);
  };

  const handleMovePaymentComplaintToBinAdmin = async (cmp: ComplaintTicket) => {
    await adminMoveItemToRecycleBin(
      {
        id: `BIN-CMP-${cmp.id}`,
        kind: 'payment_complaint',
        label: `${cmp.userName} • ${cmp.paymentReason || cmp.subject}`,
        deletedAt: nowLabel(),
        payload: cmp,
      },
      { col: 'complaints', id: cmp.id }
    );
    showToast(`Payment complaint ${cmp.id} moved to Payment Recycle Bin`);
  };

  const handleEmptyPaymentRecycleBinAdmin = async () => {
    const paymentIds = recycleItems
      .filter((r) => r.kind === 'payment_txn' || r.kind === 'buyer_order' || r.kind === 'payment_complaint')
      .map((r) => r.id);
    if (paymentIds.length === 0) return;
    await adminEmptyRecycleBinDoc(paymentIds);
    showToast(`Cleared ${paymentIds.length} items from Payment Recycle Bin permanently`);
  };

  const handleResolvePaymentComplaintAdmin = async (
    ticketId: string,
    reply: string,
    resolutionAction?: string
  ) => {
    await adminResolveComplaint(ticketId, reply, resolutionAction);
    showToast(`Payment complaint ${ticketId} marked ${resolutionAction || 'Resolved'}`);
  };

  const handleSubmitBuyerOrder = async (payload: {
    qtyRequested: number;
    utrNumber: string;
    screenshotDataUrl: string;
    gatewayOrderId?: string;
    gatewayTxId?: string;
    gatewayPaid?: boolean;
    note?: string;
  }): Promise<string | null> => {
    if (!hydratedUser) return 'Not signed in.';
    try {
      await submitBuyerOrderDoc({
        user: hydratedUser,
        qtyRequested: payload.qtyRequested,
        unitPriceInr: buyerStoreConfig.unitPriceInr,
        utrNumber: payload.utrNumber,
        screenshotDataUrl: payload.screenshotDataUrl,
        gatewayOrderId: payload.gatewayOrderId,
        gatewayTxId: payload.gatewayTxId,
        gatewayPaid: payload.gatewayPaid,
        note: payload.note,
      });
      showToast(`Order (${payload.qtyRequested} Gmails) submitted for Admin verification!`);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Failed to submit buyer order.';
    }
  };

  const handleCreateGatewayBuyerOrderFromAdmin = async (payload: {
    buyer: BuyerProfile;
    qtyRequested: number;
    unitPriceInr: number;
    utrNumber: string;
    gatewayOrderId: string;
    gatewayTxId?: string;
    note?: string;
  }) => {
    await submitBuyerOrderDoc({
      user: {
        id: payload.buyer.uid,
        name: payload.buyer.userName,
        email: payload.buyer.userEmail,
        phone: payload.buyer.userPhone || '',
      },
      qtyRequested: payload.qtyRequested,
      unitPriceInr: payload.unitPriceInr,
      utrNumber: payload.utrNumber,
      screenshotDataUrl: '',
      gatewayOrderId: payload.gatewayOrderId,
      gatewayTxId: payload.gatewayTxId,
      gatewayPaid: true,
      note: payload.note,
    });
  };

  const handleAdminSaveBuyerStoreConfig = async (cfg: BuyerStoreConfig) => {
    try {
      await adminSaveBuyerStoreConfig(cfg);
      setBuyerStoreConfig(cfg);
      showToast('Buyer Store rate & UPI payment details saved!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save store payment config.');
    }
  };

  const handleAdminApproveBuyerOrder = async (
    order: BuyerOrderRecord,
    buyerObj: BuyerProfile,
    poolToAssign: TaskSubmission[],
    adminRemark?: string
  ) => {
    try {
      const startSeq = buyerGmails
        .filter((g) => g.buyerUid === buyerObj.uid)
        .reduce((m, g) => Math.max(m, g.seqNo), 0);
      const count = await adminApproveBuyerOrderAndAssignBatch({
        order,
        buyerProfile: buyerObj,
        poolGmailsToAssign: poolToAssign,
        startSeq,
        adminRemark,
      });
      showToast(`Payment verified ✅ ${count} Gmail(s) auto-assigned to ${buyerObj.userName}!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Order approval failed.');
    }
  };

  const handleAdminRejectBuyerOrder = async (orderId: string, remark: string) => {
    try {
      await adminRejectBuyerOrderDoc(orderId, remark);
      showToast('Buyer order marked Rejected');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not reject order.');
    }
  };

  const handleAdminDeleteBuyerOrder = async (orderId: string) => {
    try {
      await adminDeleteBuyerOrderDoc(orderId);
      showToast('Buyer order deleted');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete order.');
    }
  };

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    await adminSaveSettingsDoc(next);
    showToast('Portal settings synced to Firebase');
  };

  const handleSaveTask = async (task: TaskDefinition) => {
    tasksCloudSyncedRef.current = true;
    await adminSaveTaskDoc(task);
    showToast(`Task "${task.title}" ${task.active ? 'published' : 'paused & saved'}`);
  };

  const handleDeleteTask = async (task: TaskDefinition) => {
    tasksCloudSyncedRef.current = true;
    const binItem: RecycleItem = {
      id: `BIN-TSK-${task.id}`,
      kind: 'task',
      label: task.title,
      deletedAt: nowLabel(),
      payload: task,
    };
    await adminMoveItemToRecycleBin(binItem, { col: 'tasks', id: task.id });
    showToast('Task moved to Recycle Bin');
  };

  const handlePermanentDeleteTask = async (task: TaskDefinition) => {
    tasksCloudSyncedRef.current = true;
    await adminDeleteTaskDoc(task.id);
    showToast(`Task "${task.title}" removed permanently`);
  };

  const handleSaveWorker = async (worker: WorkerRecord) => {
    await adminSaveWorkerDoc(worker);
    showToast(`Staff record "${worker.name}" saved`);
  };

  const handleDeleteWorker = async (worker: WorkerRecord) => {
    const binItem: RecycleItem = {
      id: `BIN-WRK-${worker.uid}`,
      kind: 'worker',
      label: `${worker.name} (${worker.role})`,
      deletedAt: nowLabel(),
      payload: worker,
    };
    await adminMoveItemToRecycleBin(binItem, { col: 'workers', id: worker.uid });
    showToast('Staff record moved to Recycle Bin');
  };

  const handleSaveSpecialConfig = async (cfg: SpecialTaskConfig) => {
    setSpecialConfig(cfg);
    await adminSaveSpecialConfig(cfg);
    showToast('Special Login Task config saved');
  };

  const handleUpdateSpecialRequest = async (
    targetUid: string,
    patch: { status: SpecialTaskRequest['status']; assignedPassword?: string; assignedNumbers?: string[] }
  ) => {
    await adminUpdateSpecialRequest(targetUid, patch);
    showToast(`Special task request marked ${patch.status}`);
  };

  const handleSaveTelegramSettings = async (cfg: TelegramSettings) => {
    setTelegramSettings(cfg);
    await adminSaveTelegramSettings(cfg);
    showToast('Telegram Hub settings saved securely');
  };

  const handleWarnUser = async (targetUid: string, warningText: string) => {
    await adminWarnUserDoc(targetUid, warningText);
    showToast('Official warning sent to user dashboard');
  };

  const handleUpdateUserStatus = async (targetUid: string, status: UserAccountStatus) => {
    await adminUpdateUserStatusDoc(targetUid, status);
    showToast(`Member status updated to ${status}`);
  };

  const handleRestoreRecycleItem = async (item: RecycleItem) => {
    await adminRestoreRecycleItemDoc(item);
    showToast(`Restored "${item.label}"`);
  };

  const handleDeleteRecycleItem = async (id: string) => {
    await adminDeleteRecycleItemDoc(id);
    showToast('Permanently deleted from Recycle Bin');
  };

  const handleEmptyRecycleBin = async () => {
    if (recycleItems.length === 0) return;
    await adminEmptyRecycleBinDoc(recycleItems.map((r) => r.id));
    showToast('Recycle Bin emptied permanently');
  };

  const handleSeedDefaults = async () => {
    await adminSeedDefaultsToFirestore();
    showToast('Default tasks, notices & settings seeded');
  };

  const mySubsCount = hydratedUser
    ? submissions.filter((s) => s.userId === hydratedUser.id).length
    : 0;
  const needsProfileFields =
    Boolean(hydratedUser) &&
    !isAdmin &&
    (!hydratedUser?.name?.trim() ||
      hydratedUser.name.trim().toLowerCase() === 'member' ||
      !hydratedUser?.email?.trim() ||
      hydratedUser.phone.replace(/\D/g, '').length < 10);

  const showMandatoryProfileModal =
    Boolean(hydratedUser) &&
    profileChecked &&
    (forceProfileOpen || needsProfileFields) &&
    (view === 'dashboard' || view === 'admin');

  return (
    <>
      {view === 'auth' && (
        <Suspense fallback={<PortalViewFallback />}>
          <AuthPortal
            initialMode={authMode}
            onBack={() => navigateWithHistory('landing')}
            isDark={isDark}
            onToggleTheme={handleToggleDarkLight}
            onGoogleSignIn={handleGoogleSignIn}
            onEmailAuth={handleEmailAuth}
            onPasswordReset={handlePasswordReset}
            busy={authBusy}
            pendingServiceTitle={findServiceByRoute(pendingRoute)?.title}
          />
        </Suspense>
      )}

      {view === 'dashboard' && hydratedUser && (
        <Suspense fallback={<PortalViewFallback />}>
          <Dashboard
            user={hydratedUser}
            settings={settings}
            tasks={visibleUserTasks}
            submissions={submissions}
            withdrawals={withdrawals}
            complaints={complaints}
            referrals={referrals}
            affiliateVideos={affiliateVideos}
            bonusClaims={bonusClaims}
            buyerProfile={buyerProfile}
            buyerGmails={buyerGmails}
            buyerStoreConfig={buyerStoreConfig}
            buyerOrders={buyerOrders}
            buyerFeedbacks={buyerFeedbacks}
            onSubmitBuyerFeedback={handleSubmitBuyerFeedback}
            paymentTransactions={paymentTransactions}
            specialConfig={specialConfig}
            specialRequest={specialRequest}
            isDark={isDark}
            isAdminPreview={isAdmin && adminUserPreview}
            onReturnFromPreview={() => {
              setAdminUserPreview(false);
              navigateWithHistory('admin');
            }}
            methodAvailability={methodAvailability}
            submitCooldownSec={submitCooldownSec}
            requestedTab={pendingRoute?.tab || null}
            requestedTaskCode={pendingRoute?.taskCode || null}
            onClearRequestedRoute={() => setPendingRoute(null)}
            onOpenThemeStudio={() => setThemeStudioOpen(true)}
            onOpenNotifications={() => setNotifOpen(true)}
            onToggleTheme={handleToggleDarkLight}
            onGoPublic={() => navigateWithHistory('landing')}
            onSwitchToAdmin={() => {
              if (isAdmin) {
                if (!adminUserPreview) {
                  setAdminPinUnlocked(false);
                }
                setAdminUserPreview(false);
                navigateWithHistory('admin');
              }
            }}
            onLogout={() => handleLogout(false)}
            onSubmitTask={handleSubmitTask}
            onToggleSpecialBox={handleToggleSpecialBox}
            onSubmitSpecialRequest={handleSubmitSpecialRequest}
            onIncrementShare={handleIncrementShare}
            onResetShares={handleResetShares}
            onSavePayment={handleSavePayment}
            onRequestWithdrawal={handleRequestWithdrawal}
            onSubmitComplaint={handleSubmitComplaint}
            onSubmitAffiliateVideo={handleSubmitAffiliateVideo}
            onSubmitTelegramBonus={handleSubmitTelegramBonusClaim}
            onBotDataSynced={handleBotDataSynced}
            streakState={streakState}
            streakCheckingIn={streakCheckingIn}
            onCheckInStreakToday={handleCheckInStreakToday}
            onCollectSpinRewards={handleCollectSpinRewards}
            onRequestBuyerUpgrade={handleRequestBuyerUpgrade}
            onSetupBuyerPinFirstTime={handleSetupBuyerPinFirstTime}
            onSubmitBuyerOrder={handleSubmitBuyerOrder}
            onRecordPaymentTxn={handleRecordPaymentTxn}
            onSubmitPaymentComplaint={handleSubmitPaymentComplaint}
            onDismissWarning={handleDismissWarning}
            onSaveProfile={handleSaveProfile}
            onChangePassword={handleChangePasswordOnly}
            onMarkMobileVerified={handleMarkMobileVerified}
            onToast={showToast}
          />
        </Suspense>
      )}

      {view === 'tg_app' && (
        <Suspense fallback={<PortalViewFallback />}>
          <TelegramMiniApp
            user={hydratedUser}
            authReady={authReady}
            submissions={submissions}
            withdrawals={withdrawals}
            referrals={referrals}
            buyerProfile={buyerProfile}
            buyerStoreConfig={buyerStoreConfig}
            streakState={streakState}
            onCheckInStreakToday={handleCheckInStreakToday}
            onSavePayment={handleSavePayment}
            onRequestWithdrawal={handleRequestWithdrawal}
            onRequestBuyerUpgrade={handleRequestBuyerUpgrade}
            onRecordPaymentTxn={handleRecordPaymentTxn}
            onBotDataSynced={handleBotDataSynced}
            onGoWebDashboard={() =>
              navigateWithHistory(hydratedUser ? 'dashboard' : 'auth', 'login')
            }
            onToast={showToast}
          />
        </Suspense>
      )}

      {view === 'admin' && !authReady && (
        <div className="min-h-screen bg-[#030a17] flex flex-col items-center justify-center text-white text-sm gap-3">
          <div className="w-10 h-10 rounded-full border-4 border-indigo-500/30 border-t-indigo-400 animate-spin" />
          <span>Loading Secure Admin Portal...</span>
        </div>
      )}
      {view === 'admin' && authReady && !isAdmin && (
        <Suspense fallback={<PortalViewFallback />}>
          <AdminPortalLogin
            stage="step1_credentials"
            busy={authBusy}
            currentNonAdminEmail={hydratedUser?.email || auth.currentUser?.email || null}
            onStep1PasswordSignIn={handleAdminPasswordLogin}
            onStep1GoogleSignIn={handleAdminGoogleLogin}
            onSignOutUser={() => handleLogout(true)}
            onBackPublic={() => navigateWithHistory('landing')}
          />
        </Suspense>
      )}
      {view === 'admin' && isAdmin && !bioConfigLoaded && (
        <div className="min-h-screen bg-[#030a17] flex flex-col items-center justify-center text-white text-sm gap-3">
          <div className="w-10 h-10 rounded-full border-4 border-sky-500/30 border-t-sky-400 animate-spin" />
          <span>Loading Admin Finger Verification...</span>
        </div>
      )}
      {view === 'admin' && isAdmin && bioConfigLoaded && !adminBioUnlocked && (
        <Suspense fallback={<PortalViewFallback />}>
          <AdminPortalLogin
            stage="step2_verify"
            busy={authBusy}
            verifiedAdminEmail={hydratedUser?.email || auth.currentUser?.email || ADMIN_EMAIL}
            bioConfig={bioConfig}
            onStep1PasswordSignIn={handleAdminPasswordLogin}
            onStep1GoogleSignIn={handleAdminGoogleLogin}
            onBackPublic={() => navigateWithHistory('landing')}
            onStage2BiometricUnlock={async (serialNo, fingerSlotLabel, matchedMfsFingerId, matchSummary) => {
              await recordAdminBiometricUnlock(
                bioConfig,
                serialNo,
                matchSummary,
                matchedMfsFingerId
              );
              try {
                sessionStorage.setItem('oe_admin_l0_unlocked_v1', '1');
              } catch {
                // ignore
              }
              setAdminBioUnlocked(true);
              showToast(`Admin unlocked via Finger Verification (${matchSummary || fingerSlotLabel})`);
            }}
            onStage2PasswordReauth={handleStage2PasswordReauth}
            onStage2GoogleReauth={handleStage2GoogleReauth}
            onAdminLogout={() => handleLogout(true)}
          />
        </Suspense>
      )}
      {view === 'admin' && isAdmin && bioConfigLoaded && adminBioUnlocked && !adminPinUnlocked && (
        <Suspense fallback={<PortalViewFallback />}>
          <AdminVaultPinGate
            onUnlocked={() => setAdminPinUnlocked(true)}
            onBackToUser={() => {
              setAdminPinUnlocked(false);
              navigateWithHistory('dashboard');
            }}
            onToast={showToast}
          />
        </Suspense>
      )}
      {view === 'admin' && isAdmin && bioConfigLoaded && adminBioUnlocked && adminPinUnlocked && (
        <Suspense fallback={<PortalViewFallback />}>
          <AdminDesk
            state={portalState}
            isDark={isDark}
            siteLook={siteLook}
            onToggleSiteLook={handleToggleSiteLook}
            methodAvailability={methodAvailability}
            onUpdateMethodAvailability={handleUpdateMethodAvailability}
            specialConfig={specialConfig}
            specialRequests={allSpecialRequests}
            workers={workers}
            telegramSettings={telegramSettings}
            recycleItems={recycleItems}
            onOpenThemeStudio={() => setThemeStudioOpen(true)}
            onOpenPreview={(mode, reason) => setPreviewState({ mode, reason })}
            onPreviewUserExperience={() => {
              setAdminUserPreview(true);
              navigateWithHistory('dashboard');
            }}
            onToggleTheme={handleToggleDarkLight}
            onBackToUser={() => {
              setAdminUserPreview(false);
              setAdminPinUnlocked(false);
              navigateWithHistory('dashboard');
            }}
            onGoPublic={() => {
              setAdminPinUnlocked(false);
              navigateWithHistory('landing');
            }}
            onApproveSubmission={handleApproveSubmission}
            onRejectSubmission={handleRejectSubmission}
            onPayWithdrawal={handlePayWithdrawal}
            onRejectWithdrawal={handleRejectWithdrawal}
            onAddNotice={handleAddNotice}
            onDeleteNotice={handleDeleteNotice}
            onResolveComplaint={handleResolveComplaint}
            onApproveAffiliate={handleApproveAffiliate}
            onVerifyReferral={handleVerifyReferralBonus}
            onReviewBonusClaim={handleReviewBonusClaim}
            onGrantManualBonus={handleGrantManualBonus}
            onReviewOrPromoteBuyer={handleAdminReviewOrPromoteBuyer}
            onAssignGmailsToBuyer={handleAdminAssignGmailsToBuyer}
            onUnassignBuyerGmail={handleAdminUnassignBuyerGmail}
            onBulkUnassignBuyerGmails={handleAdminBulkUnassignBuyerGmails}
            onTransferBuyerGmails={handleAdminTransferBuyerGmails}
            onUpdateBuyerControls={handleAdminUpdateBuyerControls}
            onDeleteBuyerProfile={handleAdminDeleteBuyerProfile}
            onDeleteAllBuyers={handleAdminDeleteAllBuyers}
            onSaveBuyerStoreConfig={handleAdminSaveBuyerStoreConfig}
            onApproveBuyerOrder={handleAdminApproveBuyerOrder}
            onCreateGatewayBuyerOrder={handleCreateGatewayBuyerOrderFromAdmin}
            onRejectBuyerOrder={handleAdminRejectBuyerOrder}
            onDeleteBuyerOrder={handleAdminDeleteBuyerOrder}
            paymentTransactions={paymentTransactions}
            onUpdatePaymentTxn={handleUpdatePaymentTxnAdmin}
            onReconcileVerifiedPayment={handleReconcileVerifiedPaymentAdmin}
            onMovePaymentTxnToBin={handleMovePaymentTxnToBinAdmin}
            onMoveBuyerOrderToBin={handleMoveBuyerOrderToBinAdmin}
            onMovePaymentComplaintToBin={handleMovePaymentComplaintToBinAdmin}
            onEmptyPaymentRecycleBin={handleEmptyPaymentRecycleBinAdmin}
            onResolvePaymentComplaint={handleResolvePaymentComplaintAdmin}
            onUpdateSettings={handleUpdateSettings}
            onSaveTask={handleSaveTask}
            onDeleteTask={handleDeleteTask}
            onPermanentDeleteTask={handlePermanentDeleteTask}
            onSaveWorker={handleSaveWorker}
            onDeleteWorker={handleDeleteWorker}
            onSaveSpecialConfig={handleSaveSpecialConfig}
            onUpdateSpecialRequest={handleUpdateSpecialRequest}
            onSaveTelegramSettings={handleSaveTelegramSettings}
            onWarnUser={handleWarnUser}
            onUpdateUserStatus={handleUpdateUserStatus}
            onRestoreRecycleItem={handleRestoreRecycleItem}
            onDeleteRecycleItem={handleDeleteRecycleItem}
            onEmptyRecycleBin={handleEmptyRecycleBin}
            onDeleteSubmission={handleDeleteSubmissionToBin}
            onBulkDeleteRejectedSubs={handleBulkDeleteRejectedSubs}
            onDeleteWithdrawal={handleDeleteWithdrawalToBin}
            onBulkDeleteRejectedWds={handleBulkDeleteRejectedWds}
            onSyncOldPortalData={handleSyncOldRtdbPending}
            bioConfig={bioConfig}
            onSaveBioConfig={saveAdminBiometricConfig}
            onLogout={() => handleLogout(true)}
            onLockAdmin={() => {
              try {
                sessionStorage.removeItem('oe_admin_l0_unlocked_v1');
              } catch {
                // ignore
              }
              setAdminPinUnlocked(false);
              setAdminBioUnlocked(false);
              showToast('Admin Panel locked — Finger Verification scan required to unlock');
            }}
            onSeedDefaults={handleSeedDefaults}
            onToast={showToast}
          />
        </Suspense>
      )}

      {view !== 'auth' && !(view === 'dashboard' && hydratedUser) && view !== 'admin' && view !== 'tg_app' && (
        <PublicLayout
          currentView={view}
          activeServiceId={previewServiceId}
          onNavigate={(v) => navigateWithHistory(v)}
          onOpenAuth={openAuth}
          isDark={isDark}
          onToggleTheme={handleToggleDarkLight}
          settings={settings}
          isAuthenticated={Boolean(hydratedUser)}
          onOpenDashboard={() => navigateWithHistory(isAdmin ? 'admin' : 'dashboard')}
          onSelectService={handleSelectService}
        >
          {settings.maintenanceMode && (
            <div className="bg-amber-500 text-slate-950 text-xs font-semibold text-center py-2 px-4">
              Scheduled Maintenance Notice: Portal services may experience brief pauses during updates.
            </div>
          )}

          {view === 'landing' && (
            <LandingPage
              notices={notices}
              settings={settings}
              buyerStoreConfig={buyerStoreConfig}
              previewServiceId={previewServiceId}
              onNavigate={(v) => navigateWithHistory(v)}
              onOpenAuth={openAuth}
              isAuthenticated={Boolean(hydratedUser)}
              onOpenDashboard={() => navigateWithHistory('dashboard')}
              onSelectService={handleSelectService}
              onClearPreviewService={() => {
                setPreviewServiceId(null);
                navigateWithHistory('landing');
              }}
              onSwitchPreviewService={(svc) => openServiceGuide(svc.id)}
              onAuthFromServiceGuide={handleAuthFromServiceGuide}
            />
          )}
          <Suspense fallback={<PortalViewFallback />}>
            {view === 'services' && (
              <ServicesPage
                tasks={tasks}
                onOpenAuth={openAuth}
                isAuthenticated={Boolean(hydratedUser)}
                onOpenDashboard={() => navigateWithHistory('dashboard')}
                onOpenServiceGuide={(serviceId) => {
                  const found = findServiceById(serviceId);
                  if (found) handleSelectService(found);
                }}
              />
            )}
            {view === 'notices' && <NoticesPage notices={notices} settings={settings} />}
            {view === 'faq' && <FaqPage />}
            {view === 'about' && <AboutPage />}
            {view === 'contact' && <ContactPage onSubmitMessage={handleContactMessage} />}
            {view === 'privacy' && <LegalPage kind="privacy" />}
            {view === 'terms' && <LegalPage kind="terms" />}
          </Suspense>
        </PublicLayout>
      )}

      {hydratedUser && view !== 'tg_app' && showMandatoryProfileModal && (
        <Suspense fallback={null}>
          <ProfileCompletionModal
            open={showMandatoryProfileModal}
            initialName={hydratedUser.name}
            initialEmail={hydratedUser.email}
            initialPhone={hydratedUser.phone}
            reasonText={
              mySubsCount >= 2
                ? 'You have submitted 2+ tasks! Complete your Full Name, Email Address, and 10-digit Mobile Number to unlock unlimited submissions.'
                : undefined
            }
            onSave={handleSaveProfile}
            mandatory={true}
          />
        </Suspense>
      )}

      {themeStudioOpen && view !== 'tg_app' && (
        <Suspense fallback={null}>
          <ThemeStudioModal
            open={themeStudioOpen}
            onClose={() => setThemeStudioOpen(false)}
            activeTheme={activeTheme}
            onSelectTheme={setActiveTheme}
            siteLook={siteLook}
            onSelectSiteLook={(next) => {
              setSiteLook(next);
              applySiteLook(next);
            }}
          />
        </Suspense>
      )}

      {view !== 'tg_app' && <InAppUpdatePopup currentVersion={settings.appVersion} />}

      <NotificationCenterModal
        open={notifOpen && view !== 'tg_app'}
        onClose={() => setNotifOpen(false)}
        notices={notices}
      />

      {view === 'dashboard' && hydratedUser && !isAdmin && (
        <TelegramJoinPopup
          channelUrl={telegramSettings.channelUrl}
          groupUrl={telegramSettings.groupUrl}
        />
      )}

      <BigScreenPreviewModal
        mode={previewState.mode}
        reason={previewState.reason}
        onClose={() => setPreviewState({ mode: 'none' })}
      />

      {view !== 'admin' && view !== 'tg_app' && <FloatingSupportBot />}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 right-4 z-50 px-4 py-2.5 rounded bg-[#09090B] dark:bg-sky-600 text-white text-xs font-semibold shadow-lg border border-slate-700 dark:border-sky-400/50"
        >
          {toast}
        </div>
      )}
    </>
  );
}
