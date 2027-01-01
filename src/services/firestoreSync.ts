import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  handleFirestoreError,
  warnFirestoreListenerError,
} from '../firebase';
import { PORTAL_CONFIG, createInitialState, nowLabel, todayShort } from '../store/portalStore';
import { normalizeBankAccountKey } from '../data/indianBanks';
import {
  createSalted12DigitPinHash,
  decryptAdminVaultJson,
  encryptAdminVaultJson,
  type EncryptedVaultBlob,
  verifySalted12DigitPinHash,
} from './adminCrypto';
import {
  buildUpdatedPasswordVaultState,
  mergeAdminGmailSecurityRecords,
  parseTotpInput,
} from '../utils/gmailSecurityVault';
import type {
  AdminBiometricConfig,
  AdminGmailSecurityRecord,
  AffiliateVideo,
  AppSettings,
  BonusClaimRecord,
  BuyerFeedbackEntry,
  BuyerGmailRecord,
  BuyerOrderRecord,
  BuyerOrderStatus,
  BuyerProfile,
  BuyerStatus,
  BuyerStoreConfig,
  ComplaintTicket,
  ContactMessage,
  Mfs100FingerSample,
  NoticeCategory,
  NoticeItem,
  PaymentTransactionRecord,
  PaymentTxnPurpose,
  PaymentTxnStatus,
  RecycleItem,
  ReferralEntry,
  RegisteredMfs100Finger,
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
} from '../types';

/**
 * Exact RTDB path map mirrored 1:1 with the OnlineEarning migration schema
 * (`earningPlatform/...`) while live persistence runs against the provisioned
 * Cloud Firestore database.
 */
export const RTDB_PATHS = {
  root: 'earningPlatform',
  users: (uid: string) => `earningPlatform/users/${uid}`,
  tasks: (taskId: string) => `earningPlatform/tasks/${taskId}`,
  submissions: (subId: string) => `earningPlatform/submissions/${subId}`,
  withdrawals: (wdId: string) => `earningPlatform/withdrawals/${wdId}`,
  complaints: (id: string) => `earningPlatform/complaints/${id}`,
  affiliateSubmissions: (id: string) => `earningPlatform/affiliateSubmissions/${id}`,
  workers: (uid: string) => `earningPlatform/workers/${uid}`,
  recycleBin: (id: string) => `earningPlatform/recycleBin/${id}`,
  inspectSessions: (id: string) => `earningPlatform/inspectSessions/${id}`,
  specialTaskConfig: 'earningPlatform/specialTaskConfig',
  specialTaskRequests: (uid: string) => `earningPlatform/specialTaskRequests/${uid}`,
  telegramSettings: 'earningPlatform/telegramSettings',
  settings: 'earningPlatform/settings',
} as const;

export const DEFAULT_SPECIAL_TASK_CONFIG: SpecialTaskConfig = {
  app1: 'https://onlineearning.cv/services.html',
  app2: 'https://onlineearning.cv/notices.html',
  tutorial: 'https://onlineearning.cv/faq.html',
  adminPass: 'OE@Task2026',
  tgChannel: 'https://t.me/onlineearningdesk',
  tgGroup: 'https://t.me/onlineearningcv',
};

export const DEFAULT_TELEGRAM_SETTINGS: TelegramSettings = {
  botToken: '',
  channelUrl: 'https://t.me/onlineearningdesk',
  groupUrl: 'https://t.me/onlineearningcv',
  forceJoin: false,
};

function clampStr(val: string, max: number): string {
  return String(val ?? '').trim().slice(0, max);
}

function makeRefCode(name: string): string {
  const clean = name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) || 'OEUSR';
  const rand = Math.floor(100 + Math.random() * 899);
  return `${clean}${rand}`.slice(0, 12);
}

function makeAppId(): string {
  return `OE-${Math.floor(100000 + Math.random() * 899999)}`;
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || `id_${Date.now()}`;
}

export function isUserAdminClaim(user: User | null): boolean {
  return Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL
  );
}

const inFlightProfiles = new Map<
  string,
  Promise<{ profile: UserAccount; isAdmin: boolean }>
>();

export function ensureUserProfile(
  fbUser: User,
  pendingReferralCode?: string
): Promise<{ profile: UserAccount; isAdmin: boolean }> {
  const uid = fbUser.uid;
  const existing = inFlightProfiles.get(uid);
  if (existing) return existing;

  const promise = ensureUserProfileInternal(fbUser, pendingReferralCode).finally(
    () => {
      inFlightProfiles.delete(uid);
    }
  );
  inFlightProfiles.set(uid, promise);
  return promise;
}

async function ensureUserProfileInternal(
  fbUser: User,
  pendingReferralCode?: string
): Promise<{ profile: UserAccount; isAdmin: boolean }> {
  const uid = fbUser.uid;
  const userPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/info`;

  let isAdmin = isUserAdminClaim(fbUser);
  if (!isAdmin) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      if (adminSnap.exists()) isAdmin = true;
    } catch {
      // Non-admins may not have an admins doc; keep false
    }
  }

  const displayName = clampStr(
    fbUser.displayName ||
      fbUser.email?.split('@')[0] ||
      fbUser.phoneNumber ||
      'OnlineEarning Member',
    80
  );
  const safeEmail = clampStr(fbUser.email || '', 160);
  const safePhone = clampStr(fbUser.phoneNumber || '', 20);
  const refCode = makeRefCode(displayName);
  const appId = makeAppId();
  const joinedAt = todayShort();
  const cleanRef = pendingReferralCode
    ? clampStr(pendingReferralCode.toUpperCase().replace(/[^A-Z0-9]/g, ''), 24)
    : '';

  let cfgSignupBonus: number = PORTAL_CONFIG.signupBonus ?? 5;
  let cfgReferralBonus: number = PORTAL_CONFIG.referralBonus ?? 2;
  try {
    const cfgSnap = await getDoc(doc(db, 'settings', 'portal'));
    if (cfgSnap.exists()) {
      const cfg = cfgSnap.data();
      if (typeof cfg.signupBonus === 'number' && cfg.signupBonus >= 0 && cfg.signupBonus <= 50) {
        cfgSignupBonus = cfg.signupBonus;
      }
      if (typeof cfg.referralBonus === 'number' && cfg.referralBonus >= 0 && cfg.referralBonus <= 10) {
        cfgReferralBonus = cfg.referralBonus;
      }
    }
  } catch {
    // fallback to PORTAL_CONFIG defaults
  }

  let refLookup: { level1Uid: string; level2Uid: string; level3Uid: string } | null = null;
  if (cleanRef) {
    try {
      const refCodeSnap = await getDoc(doc(db, 'referralCodes', cleanRef));
      if (refCodeSnap.exists()) {
        const rd = refCodeSnap.data();
        const l1 = String(rd.uid || '');
        if (l1 && l1 !== uid) {
          refLookup = {
            level1Uid: l1,
            level2Uid: String(rd.level1Uid || ''),
            level3Uid: String(rd.level2Uid || ''),
          };
        }
      }
    } catch {
      // ignore invalid or offline referral code lookup
    }
  }

  const userRef = doc(db, 'users', uid);
  const privRef = doc(db, 'users', uid, 'private', 'info');
  const cacheKey = `oe_user_cache_v1_${uid}`;
  const isQuotaErr = (e: unknown): boolean => {
    const code = String((e as { code?: string })?.code || '');
    const msg = e instanceof Error ? e.message : String(e || '');
    return /quota|resource-exhausted|exceeded/i.test(`${code} ${msg}`);
  };
  let preUserDataFallback: Record<string, unknown> | null = null;
  let prePrivDataFallback: Record<string, unknown> | null = null;

  // FAST ZERO-WRITE PATH FOR EXISTING USERS & ADMIN:
  // Only run a write transaction if the user or private doc does not exist yet!
  try {
    const [preUserSnap, prePrivSnap] = await Promise.all([
      getDoc(userRef),
      getDoc(privRef),
    ]);
    if (preUserSnap.exists()) {
      preUserDataFallback = preUserSnap.data() as Record<string, unknown>;
    }
    if (prePrivSnap.exists()) {
      prePrivDataFallback = prePrivSnap.data() as Record<string, unknown>;
    }
    if (preUserDataFallback && prePrivDataFallback) {
      const profile = mapUserDoc(uid, preUserDataFallback, prePrivDataFallback, isAdmin);
      try {
        localStorage.setItem(cacheKey, JSON.stringify(profile));
      } catch {
        // ignore storage quota
      }
      return { isAdmin, profile };
    }
  } catch (preErr) {
    if (isQuotaErr(preErr)) {
      try {
        const cachedRaw = localStorage.getItem(cacheKey);
        if (cachedRaw) {
          return { isAdmin, profile: JSON.parse(cachedRaw) as UserAccount };
        }
      } catch {
        // ignore
      }
      // Safe non-blocking fallback using verified Firebase Auth identity
      return {
        isAdmin,
        profile: mapUserDoc(
          uid,
          {
            uid,
            appId,
            name: displayName,
            email: safeEmail,
            phone: safePhone,
            referralCode: refCode,
            balance: 0,
            totalEarned: 0,
            joinedAt,
            status: 'active',
          },
          { email: safeEmail, phone: safePhone },
          isAdmin
        ),
      };
    }
  }

  let txResult: {
    userData: Record<string, unknown>;
    privData: Record<string, unknown>;
    isNewProfile: boolean;
  };

  try {
    txResult = await runTransaction(db, async (tx) => {
      const profileSnap = await tx.get(userRef);
      const privSnap = await tx.get(privRef);

      let userData: Record<string, unknown>;
      let privData: Record<string, unknown>;
      let isNewProfile = false;

      if (!profileSnap.exists()) {
        isNewProfile = true;
        const initBalance = isAdmin ? 0 : cfgSignupBonus;
        const newDoc = {
          uid,
          appId,
          name: displayName,
          ...(safeEmail ? { email: safeEmail } : {}),
          ...(safePhone ? { phone: safePhone } : {}),
          ...(fbUser.photoURL ? { photoURL: fbUser.photoURL } : {}),
          balance: initBalance,
          totalEarned: initBalance,
          referralCode: refCode,
          ...(cleanRef ? { referredBy: cleanRef } : {}),
          ...(refLookup?.level1Uid ? { referredByUid: refLookup.level1Uid } : {}),
          verifiedGmails: 0,
          activeReferrals: 0,
          specialLoginBoxes: [] as number[],
          whatsappShares: 0,
          status: 'active' as UserAccountStatus,
          mobileVerified: Boolean(fbUser.phoneNumber),
          adminWarning: '',
          adminWarningDismissed: true,
          isTelegramVerified: false,
          joinedAt,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        tx.set(userRef, newDoc);
        tx.set(doc(db, 'referralCodes', refCode), {
          uid,
          code: refCode,
          name: displayName,
          level1Uid: refLookup?.level1Uid || '',
          level2Uid: refLookup?.level2Uid || '',
          createdAt: serverTimestamp(),
        });
        if (initBalance > 0) {
          tx.set(doc(db, 'bonusClaims', `SIGNUP-${uid}`), {
            userId: uid,
            userName: displayName,
            ...(safeEmail ? { userEmail: safeEmail } : {}),
            type: 'signup',
            amount: initBalance,
            note: 'New User Welcome Signup Bonus',
            status: 'Credited',
            createdAt: nowLabel(),
            reviewedAt: nowLabel(),
            createdAtServer: serverTimestamp(),
          });
        }
        if (refLookup && refLookup.level1Uid !== uid) {
          tx.set(doc(db, 'referrals', `REF-${uid}`), {
            referrerId: refLookup.level1Uid,
            referredUid: uid,
            level1Uid: refLookup.level1Uid,
            level2Uid: refLookup.level2Uid,
            level3Uid: refLookup.level3Uid,
            name: displayName,
            email: safeEmail,
            phone: safePhone,
            loggedIn: true,
            loggedInAt: nowLabel(),
            joinedAt,
            tasksCompleted: 0,
            bonusStatus: 'Pending',
            bonusAmount: cfgReferralBonus,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        userData = { ...newDoc };
      } else {
        userData = profileSnap.data() as Record<string, unknown>;
        const patchUser: Record<string, unknown> = {};
        if (!userData.email && safeEmail) {
          patchUser.email = safeEmail;
          userData.email = safeEmail;
        }
        if (!userData.phone && safePhone) {
          patchUser.phone = safePhone;
          userData.phone = safePhone;
        }
        if (!userData.photoURL && fbUser.photoURL) {
          patchUser.photoURL = fbUser.photoURL;
          userData.photoURL = fbUser.photoURL;
        }
        if (Object.keys(patchUser).length > 0) {
          tx.update(userRef, { ...patchUser, updatedAt: serverTimestamp() });
        }
      }

      if (!privSnap.exists()) {
        const privateDoc = {
          uid,
          email: safeEmail,
          phone: safePhone,
          upiId: '',
          bankHolder: displayName,
          bankAccount: '',
          bankIfsc: '',
          voucherType: 'Amazon Voucher' as const,
          voucherEmail: safeEmail,
          updatedAt: serverTimestamp(),
        };
        tx.set(privRef, privateDoc);
        privData = { ...privateDoc };
      } else {
        privData = privSnap.data() as Record<string, unknown>;
        if (!privData.email && safeEmail) {
          privData.email = safeEmail;
          tx.update(privRef, { email: safeEmail, updatedAt: serverTimestamp() });
        }
      }

      return { userData, privData, isNewProfile };
    });
  } catch (err) {
    if (isQuotaErr(err)) {
      if (preUserDataFallback) {
        return {
          isAdmin,
          profile: mapUserDoc(
            uid,
            preUserDataFallback,
            prePrivDataFallback || { email: safeEmail, phone: safePhone },
            isAdmin
          ),
        };
      }
      try {
        const cachedRaw = localStorage.getItem(cacheKey);
        if (cachedRaw) {
          return { isAdmin, profile: JSON.parse(cachedRaw) as UserAccount };
        }
      } catch {
        // ignore
      }
      return {
        isAdmin,
        profile: mapUserDoc(
          uid,
          {
            uid,
            appId,
            name: displayName,
            email: safeEmail,
            phone: safePhone,
            referralCode: refCode,
            balance: 0,
            totalEarned: 0,
            joinedAt,
            status: 'active',
          },
          { email: safeEmail, phone: safePhone },
          isAdmin
        ),
      };
    }
    handleFirestoreError(err, OperationType.WRITE, `${userPath} (or ${privatePath})`);
  }

  // Ensure referral code & login contact update run at most once per session
  const existingCode = String(txResult.userData.referralCode || '');
  const refSyncKey = `oe_ref_sync_${uid}`;
  let alreadySyncedSession = false;
  try {
    alreadySyncedSession = sessionStorage.getItem(refSyncKey) === '1';
    if (!alreadySyncedSession) sessionStorage.setItem(refSyncKey, '1');
  } catch {
    // ignore
  }
  if (!alreadySyncedSession && existingCode) {
    getDoc(doc(db, 'referralCodes', existingCode))
      .then((s) => {
        if (!s.exists()) {
          setDoc(doc(db, 'referralCodes', existingCode), {
            uid,
            code: existingCode,
            name: String(txResult.userData.name || displayName),
            level1Uid: '',
            level2Uid: '',
            createdAt: serverTimestamp(),
          }).catch(() => {});
        }
      })
      .catch(() => {});
  }
  if (!alreadySyncedSession && !txResult.isNewProfile && txResult.userData.referredBy) {
    updateDoc(doc(db, 'referrals', `REF-${uid}`), {
      name: String(txResult.userData.name || displayName),
      ...(safeEmail || txResult.privData.email
        ? { email: String(txResult.privData.email || safeEmail) }
        : {}),
      ...(safePhone || txResult.privData.phone
        ? { phone: String(txResult.privData.phone || safePhone) }
        : {}),
      loggedIn: true,
      loggedInAt: nowLabel(),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }

  const profile = mapUserDoc(uid, txResult.userData, txResult.privData, isAdmin);
  try {
    localStorage.setItem(cacheKey, JSON.stringify(profile));
  } catch {
    // ignore
  }
  return {
    isAdmin,
    profile,
  };
}

export function mapUserDoc(
  uid: string,
  data: Record<string, unknown>,
  privData: Record<string, unknown> = {},
  forceAdmin = false
): UserAccount {
  const statusRaw = String(data.status || 'active').toLowerCase();
  const status: UserAccountStatus =
    statusRaw === 'suspended' || statusRaw === 'pending_review' ? statusRaw : 'active';
  const rawCreated = data.joinedAt || data.createdAt || '';
  const joinedStr =
    typeof rawCreated === 'number'
      ? new Date(rawCreated).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
      : String(rawCreated || '');
  return {
    id: uid,
    appId: String(data.appId || 'OE-000000'),
    name: String(data.name || 'Member'),
    email: String(privData.email || data.email || data.userEmail || ''),
    phone: String(privData.phone || privData.mobile || data.phone || data.mobile || ''),
    mobileVerified: Boolean(data.mobileVerified),
    status,
    password: '',
    role: forceAdmin ? 'admin' : 'user',
    balance: Number(data.balance ?? data.walletBalance ?? data.earnings ?? 0),
    pendingHold: Number(data.pendingHold ?? 0),
    totalEarned: Number(data.totalEarned ?? data.earnings ?? 0),
    referralCode: String(data.referralCode || 'OEUSER'),
    referredBy: data.referredBy ? String(data.referredBy) : undefined,
    verifiedGmails: Number(data.verifiedGmails || 0),
    activeReferrals: Number(data.activeReferrals || 0),
    specialLoginBoxes: Array.isArray(data.specialLoginBoxes)
      ? (data.specialLoginBoxes as number[])
      : [],
    whatsappShares: Number(data.whatsappShares || 0),
    adminWarning: data.adminWarning ? String(data.adminWarning) : '',
    adminWarningDismissed: Boolean(data.adminWarningDismissed ?? true),
    isTelegramVerified: Boolean(data.isTelegramVerified),
    telegramBound: Boolean(data.telegramBound),
    telegramUserId: data.telegramUserId ? String(data.telegramUserId) : undefined,
    telegramUsername: data.telegramUsername ? String(data.telegramUsername) : undefined,
    telegramBoundAt: data.telegramBoundAt ? String(data.telegramBoundAt) : undefined,
    telegramBindSignature: data.telegramBindSignature ? String(data.telegramBindSignature) : undefined,
    telegramBonusCredited: Boolean(data.telegramBonusCredited),
    withdrawalFacePreview: data.withdrawalFacePreview ? String(data.withdrawalFacePreview) : undefined,
    withdrawalFaceSig: Array.isArray(data.withdrawalFaceSig) ? data.withdrawalFaceSig.map(Number) : undefined,
    faceFraudFlag: data.faceFraudFlag ? String(data.faceFraudFlag) : undefined,
    faceMatchedUid: data.faceMatchedUid ? String(data.faceMatchedUid) : undefined,
    faceMatchedPct: data.faceMatchedPct !== undefined ? Number(data.faceMatchedPct) : undefined,
    suspiciousReason: data.suspiciousReason ? String(data.suspiciousReason) : undefined,
    savedPayment: {
      upiId: String(privData.upiId || data.upiId || ''),
      bankName: String(privData.bankName || data.bankName || ''),
      bankHolder: String(privData.bankHolder || data.bankHolder || data.name || ''),
      bankAccount: String(privData.bankAccount || data.bankAccount || ''),
      bankIfsc: String(privData.bankIfsc || data.bankIfsc || ''),
      voucherType:
        (privData.voucherType || data.voucherType) === 'Google Play Redeem Code'
          ? 'Google Play Redeem Code'
          : 'Amazon Voucher',
      voucherEmail: String(privData.voucherEmail || privData.email || data.email || ''),
    },
    joinedAt: joinedStr,
    ipAddress: data.ipAddress ? String(data.ipAddress) : data.ip ? String(data.ip) : undefined,
    location: data.location ? String(data.location) : data.city ? String(`${data.city}${data.region ? ', ' + data.region : ''}${data.country ? ', ' + data.country : ''}`) : undefined,
    deviceId: data.deviceId ? String(data.deviceId) : data.macAddress ? String(data.macAddress) : undefined,
    userAgent: data.userAgent ? String(data.userAgent) : undefined,
    photoURL: data.photoURL ? String(data.photoURL) : undefined,
    suspendedAt: data.suspendedAt ? formatTimestamp(data.suspendedAt) : undefined,
  };
}

let _cachedClientIp = '';
let _cachedDeviceId = '';

export function getClientDeviceMacFingerprint(): string {
  if (_cachedDeviceId) return _cachedDeviceId;
  try {
    const saved = localStorage.getItem('oe_device_fingerprint_v1');
    if (saved) {
      _cachedDeviceId = saved;
      return saved;
    }
  } catch {
    // ignore
  }
  const raw = [
    navigator.userAgent || '',
    navigator.language || '',
    `${screen.width}x${screen.height}`,
    Intl.DateTimeFormat().resolvedOptions().timeZone || '',
    navigator.platform || '',
  ].join('|');
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = ((hash << 5) - hash + raw.charCodeAt(i)) | 0;
  }
  const hex = Math.abs(hash).toString(16).padStart(8, '0').toUpperCase();
  const fp = `DEV-${hex.slice(0, 2)}:${hex.slice(2, 4)}:${hex.slice(4, 6)}:${hex.slice(6, 8)}`;
  _cachedDeviceId = fp;
  try {
    localStorage.setItem('oe_device_fingerprint_v1', fp);
  } catch {
    // ignore
  }
  return fp;
}

export interface LiveSubmissionTelemetry {
  ip: string;
  location: string;
  deviceId: string;
  vpnDetected: boolean;
  vpnInfo?: string;
}

export async function resolveLiveSubmissionTelemetry(
  fallbackIp?: string,
  fallbackLocation?: string
): Promise<LiveSubmissionTelemetry> {
  const deviceId = getClientDeviceMacFingerprint();
  let ip = fallbackIp || _cachedClientIp || '';
  let location = fallbackLocation || '';
  let vpnDetected = false;
  let vpnInfo = '';

  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 3200);
    const res = await fetch('https://ipwho.is/', { signal: ctrl.signal });
    window.clearTimeout(timer);
    if (res.ok) {
      const d = (await res.json()) as Record<string, unknown>;
      if (d && d.success !== false) {
        if (d.ip) ip = String(d.ip);
        const locParts = [d.city, d.region, d.country].filter(Boolean).map(String);
        if (locParts.length) location = locParts.join(', ');
        if (d.latitude && d.longitude) {
          location = `${location ? `${location} ` : ''}(${Number(d.latitude).toFixed(3)},${Number(d.longitude).toFixed(3)})`;
        }
        const sec = (d.security && typeof d.security === 'object' ? d.security : {}) as Record<string, unknown>;
        const conn = (d.connection && typeof d.connection === 'object' ? d.connection : {}) as Record<string, unknown>;
        const orgText = `${conn.isp || ''} ${conn.org || ''}`.toLowerCase();
        const ispVpnHit = /(vpn|proxy|tor|mullvad|proton|nordvpn|expressvpn|surfshark|cloudflare warp|cyberghost|windscribe|psiphon|tunnel)/i.test(orgText);
        if (sec.vpn || sec.proxy || sec.tor || ispVpnHit) {
          vpnDetected = true;
          vpnInfo = String(conn.isp || conn.org || 'VPN/Proxy network detected');
        }
      }
    }
  } catch {
    // fallback below
  }

  if (!ip || !location) {
    try {
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 2400);
      const res = await fetch('https://ipapi.co/json/', { signal: ctrl.signal });
      window.clearTimeout(timer);
      if (res.ok) {
        const info = (await res.json()) as Record<string, unknown>;
        if (!ip && info.ip) ip = String(info.ip);
        if (!location) {
          location = [info.city, info.region, info.country_name].filter(Boolean).map(String).join(', ');
        }
      }
    } catch {
      if (!ip) ip = await resolveClientPublicIp();
    }
  }

  if (ip) _cachedClientIp = ip;

  // Passive GPS check ONLY if browser geolocation permission is already granted (zero unexpected prompt)
  try {
    const perms = navigator.permissions;
    if (perms && navigator.geolocation) {
      const st = await perms.query({ name: 'geolocation' as PermissionName });
      if (st.state === 'granted') {
        const pos = await new Promise<GeolocationPosition | null>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (p) => resolve(p),
            () => resolve(null),
            { timeout: 1800, maximumAge: 60000 }
          );
        });
        if (pos) {
          const coords = `${pos.coords.latitude.toFixed(4)},${pos.coords.longitude.toFixed(4)}`;
          if (!location.includes(coords)) {
            location = location ? `${location} [GPS:${coords}]` : `GPS:${coords}`;
          }
        }
      }
    }
  } catch {
    // non-fatal
  }

  return { ip, location, deviceId, vpnDetected, vpnInfo: vpnInfo || undefined };
}

export async function resolveClientPublicIp(): Promise<string> {
  if (_cachedClientIp) return _cachedClientIp;
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 2200);
    const res = await fetch('https://api.ipify.org?format=json', { signal: ctrl.signal });
    window.clearTimeout(timer);
    if (res.ok) {
      const d = await res.json();
      _cachedClientIp = String(d.ip || '');
      return _cachedClientIp;
    }
  } catch {
    // ignore network timeout
  }
  return '';
}

export async function captureUserDeviceOnce(uid: string, existing?: { ipAddress?: string; deviceId?: string }) {
  if (!uid || (existing?.ipAddress && existing?.deviceId)) return;
  try {
    const k = `oe_dev_cap_${uid}`;
    if (sessionStorage.getItem(k) === '1') return;
    sessionStorage.setItem(k, '1');
  } catch {
    // ignore
  }
  try {
    const deviceId = existing?.deviceId || getClientDeviceMacFingerprint();
    let ipAddress = existing?.ipAddress || '';
    let location = '';
    if (!ipAddress) {
      try {
        const res = await fetch('https://ipapi.co/json/');
        if (res.ok) {
          const info = await res.json();
          ipAddress = String(info.ip || '');
          location = [info.city, info.region, info.country_name].filter(Boolean).join(', ');
          if (ipAddress) _cachedClientIp = ipAddress;
        }
      } catch {
        ipAddress = await resolveClientPublicIp();
      }
    }

    const patch: Record<string, unknown> = {
      deviceId,
      userAgent: (navigator.userAgent || '').slice(0, 220),
    };
    if (ipAddress) patch.ipAddress = ipAddress;
    if (location) patch.location = location;

    await updateDoc(doc(db, 'users', uid), patch);
  } catch {
    // non-fatal
  }
}

function pickHighestVersion(a: string, b: unknown): string {
  const parse = (v: string) => {
    const m = v.match(/(\d+)\.(\d+)\.(\d+)/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
  };
  const bStr = String(b || '').trim();
  if (!bStr) return a;
  const pa = parse(a);
  const pb = parse(bStr);
  for (let i = 0; i < 3; i++) {
    if (pb[i] > pa[i]) return bStr.startsWith('v') ? bStr : `v${bStr}`;
    if (pa[i] > pb[i]) return a;
  }
  return a;
}

function mapPortalSettingsDoc(s: Record<string, unknown>): AppSettings {
  const epochOk = Number(s.versionEpoch || 0) >= PORTAL_CONFIG.versionEpoch;
  return {
    appVersion: epochOk
      ? pickHighestVersion(PORTAL_CONFIG.appVersion, s.appVersion)
      : PORTAL_CONFIG.appVersion,
    versionDate: epochOk ? String(s.versionDate || '01 Jan 2027') : '01 Jan 2027',
    withdrawalsEnabled: Boolean(s.withdrawalsEnabled ?? true),
    maintenanceMode: Boolean(s.maintenanceMode ?? false),
    minWithdrawal: Number(s.minWithdrawal || 25),
    referralBonus: Number(s.referralBonus ?? 2),
    signupBonus: Number(s.signupBonus ?? 5),
    telegramBonus: Number(s.telegramBonus ?? 3),
    siteLook: 'govt',
    versionEpoch: Number(s.versionEpoch || PORTAL_CONFIG.versionEpoch),
  };
}

export async function fetchPublicPortalData(): Promise<{
  notices: NoticeItem[] | null;
  settings: AppSettings | null;
}> {
  let notices: NoticeItem[] | null = null;
  let settings: AppSettings | null = null;

  try {
    const snap = await getDocs(query(collection(db, 'notices'), limit(50)));
    if (!snap.empty) {
      notices = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            category: data.category as NoticeCategory,
            date: String(data.date || ''),
            title: data.title ? String(data.title) : undefined,
            message: String(data.message || ''),
            isNew: Boolean(data.isNew),
          };
        })
        .reverse();
    }
  } catch (err) {
    console.warn('fetchPublicPortalData notices:', err);
  }

  try {
    const setSnap = await getDoc(doc(db, 'settings', 'portal'));
    if (setSnap.exists()) {
      settings = mapPortalSettingsDoc(setSnap.data());
    }
  } catch (err) {
    console.warn('fetchPublicPortalData settings:', err);
  }

  return { notices, settings };
}

/* ── Real-time Subscriptions ── */
export function subscribeCurrentUser(
  uid: string,
  isAdmin: boolean,
  onData: (profile: Partial<UserAccount>) => void
) {
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      const statusRaw = String(d.status || 'active');
      const status: UserAccountStatus =
        statusRaw === 'suspended' || statusRaw === 'pending_review' ? statusRaw : 'active';
      onData({
        id: uid,
        appId: String(d.appId || ''),
        name: String(d.name || 'Member'),
        role: isAdmin ? 'admin' : 'user',
        balance: Number(d.balance || 0),
        totalEarned: Number(d.totalEarned || 0),
        referralCode: String(d.referralCode || ''),
        referredBy: d.referredBy ? String(d.referredBy) : undefined,
        verifiedGmails: Number(d.verifiedGmails || 0),
        activeReferrals: Number(d.activeReferrals || 0),
        specialLoginBoxes: Array.isArray(d.specialLoginBoxes)
          ? (d.specialLoginBoxes as number[])
          : [],
        whatsappShares: Number(d.whatsappShares || 0),
        status,
        mobileVerified: Boolean(d.mobileVerified),
        adminWarning: d.adminWarning ? String(d.adminWarning) : '',
        adminWarningDismissed: Boolean(d.adminWarningDismissed ?? true),
        isTelegramVerified: Boolean(d.isTelegramVerified),
        telegramBound: Boolean(d.telegramBound),
        telegramUserId: d.telegramUserId ? String(d.telegramUserId) : undefined,
        telegramUsername: d.telegramUsername ? String(d.telegramUsername) : undefined,
        telegramBoundAt: d.telegramBoundAt ? String(d.telegramBoundAt) : undefined,
        telegramBindSignature: d.telegramBindSignature ? String(d.telegramBindSignature) : undefined,
        telegramBonusCredited: Boolean(d.telegramBonusCredited),
        withdrawalFacePreview: d.withdrawalFacePreview ? String(d.withdrawalFacePreview) : undefined,
        withdrawalFaceSig: Array.isArray(d.withdrawalFaceSig) ? d.withdrawalFaceSig.map(Number) : undefined,
        faceFraudFlag: d.faceFraudFlag ? String(d.faceFraudFlag) : undefined,
        faceMatchedUid: d.faceMatchedUid ? String(d.faceMatchedUid) : undefined,
        faceMatchedPct: d.faceMatchedPct !== undefined ? Number(d.faceMatchedPct) : undefined,
        suspiciousReason: d.suspiciousReason ? String(d.suspiciousReason) : undefined,
        joinedAt: String(d.joinedAt || ''),
      });
    },
    (err) => warnFirestoreListenerError(err, OperationType.GET, `users/${uid}`)
  );
}

export function subscribePrivateInfo(
  uid: string,
  onData: (info: { email: string; phone: string; savedPayment: SavedPaymentDetails }) => void
) {
  return onSnapshot(
    doc(db, 'users', uid, 'private', 'info'),
    (snap) => {
      if (!snap.exists()) return;
      const p = snap.data();
      onData({
        email: String(p.email || ''),
        phone: String(p.phone || ''),
        savedPayment: {
          upiId: String(p.upiId || ''),
          bankName: String(p.bankName || ''),
          bankHolder: String(p.bankHolder || ''),
          bankAccount: String(p.bankAccount || ''),
          bankIfsc: String(p.bankIfsc || ''),
          voucherType:
            p.voucherType === 'Google Play Redeem Code'
              ? 'Google Play Redeem Code'
              : 'Amazon Voucher',
          voucherEmail: String(p.voucherEmail || ''),
        },
      });
    },
    (err) => warnFirestoreListenerError(err, OperationType.GET, `users/${uid}/private/info`)
  );
}

export function subscribeAllUsersAdmin(onData: (users: UserAccount[]) => void) {
  const privCache = new Map<string, Record<string, unknown>>();
  const fetchedSet = new Set<string>();
  let latestDocs: Array<{ id: string; data: Record<string, unknown> }> = [];
  let rtdbUsersCache: Record<string, Record<string, unknown>> = {};

  const emitList = () => {
    const list = latestDocs.map((d) => {
      const priv = privCache.get(d.id) || {};
      const rt = rtdbUsersCache[d.id] || {};
      const mergedPriv = {
        ...rt,
        ...priv,
      };
      return mapUserDoc(d.id, d.data, mergedPriv, false);
    });
    onData(list);
  };

  auth.currentUser
    ?.getIdToken()
    .then((token) => {
      const q = token ? `?auth=${encodeURIComponent(token)}` : '';
      return fetch(
        `https://onlineearning-cv-default-rtdb.asia-southeast1.firebasedatabase.app/earningPlatform/users.json${q}`
      );
    })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data && typeof data === 'object' && !('error' in data)) {
        rtdbUsersCache = data as Record<string, Record<string, unknown>>;
        if (latestDocs.length > 0) emitList();
      }
    })
    .catch(() => {});

  return onSnapshot(
    query(collection(db, 'users'), limit(200)),
    (snap) => {
      latestDocs = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
      emitList();

      const needPriv = latestDocs.filter(
        (d) => (!d.data.email || !d.data.phone) && !fetchedSet.has(d.id)
      );
      if (needPriv.length > 0) {
        needPriv.forEach((d) => fetchedSet.add(d.id));
        Promise.all(
          needPriv.map(async (d) => {
            try {
              const pSnap = await getDoc(doc(db, 'users', d.id, 'private', 'info'));
              if (pSnap.exists()) {
                const pData = pSnap.data() as Record<string, unknown>;
                privCache.set(d.id, pData);
              }
            } catch {
              // ignore private info read error
            }
          })
        ).then(() => {
          emitList();
        });
      }
    },
    (err) => warnFirestoreListenerError(err, OperationType.LIST, 'users')
  );
}

export function subscribeTasks(onData: (items: TaskDefinition[]) => void) {
  return onSnapshot(
    query(collection(db, 'tasks'), limit(100)),
    (snap) => {
      if (snap.empty) {
        onData([]);
        return;
      }
      const items = snap.docs.map((d) => {
        const x = d.data();
        return {
          id: d.id,
          code: (x.code || 'smart_gmail') as TaskDefinition['code'],
          title: String(x.title || ''),
          category: String(x.category || 'Micro-Task'),
          rewardLabel: String(x.rewardLabel || `₹${Number(x.minReward || 0)}–₹${Number(x.maxReward || 0)}`),
          minReward: Number(x.minReward || 0),
          maxReward: Number(x.maxReward || 0),
          shortDesc: String(x.shortDesc || ''),
          instructions: x.instructions ? String(x.instructions) : undefined,
          actionUrl: x.actionUrl ? String(x.actionUrl) : undefined,
          proofLabel: x.proofLabel ? String(x.proofLabel) : undefined,
          requiresScreenshot: Boolean(x.requiresScreenshot),
          active: x.active !== false,
          steps: Array.isArray(x.steps) ? x.steps.map(String) : [],
          createdAt: x.createdLabel ? String(x.createdLabel) : undefined,
        };
      });
      onData(items);
    },
    (err) => warnFirestoreListenerError(err, OperationType.LIST, 'tasks')
  );
}

export function subscribeWorkersAdmin(onData: (items: WorkerRecord[]) => void) {
  return onSnapshot(
    query(collection(db, 'workers'), limit(100)),
    (snap) => {
      const items = snap.docs.map((d) => {
        const x = d.data();
        return {
          uid: d.id,
          name: String(x.name || ''),
          email: String(x.email || ''),
          role: String(x.role || 'Verifier'),
          status: x.status === 'inactive' ? ('inactive' as const) : ('active' as const),
          canFullInspect: Boolean(x.canFullInspect),
          canViewUsers: Boolean(x.canViewUsers),
          createdAt: String(x.createdLabel || ''),
        };
      });
      onData(items);
    },
    (err) => warnFirestoreListenerError(err, OperationType.LIST, 'workers')
  );
}

export function subscribeSpecialConfig(onData: (cfg: SpecialTaskConfig) => void) {
  return onSnapshot(
    doc(db, 'config', 'specialTaskConfig'),
    (snap) => {
      if (!snap.exists()) return;
      const x = snap.data();
      onData({
        app1: String(x.app1 || DEFAULT_SPECIAL_TASK_CONFIG.app1),
        app2: String(x.app2 || DEFAULT_SPECIAL_TASK_CONFIG.app2),
        tutorial: String(x.tutorial || DEFAULT_SPECIAL_TASK_CONFIG.tutorial),
        adminPass: String(x.adminPass || DEFAULT_SPECIAL_TASK_CONFIG.adminPass),
        tgChannel: String(x.tgChannel || DEFAULT_SPECIAL_TASK_CONFIG.tgChannel),
        tgGroup: String(x.tgGroup || DEFAULT_SPECIAL_TASK_CONFIG.tgGroup),
      });
    },
    (err) => warnFirestoreListenerError(err, OperationType.GET, 'config/specialTaskConfig')
  );
}

export function subscribeSpecialRequestForUser(
  uid: string,
  onData: (req: SpecialTaskRequest | null) => void
) {
  return onSnapshot(
    doc(db, 'specialTaskRequests', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapSpecialRequest(snap.id, snap.data()));
    },
    (err) => warnFirestoreListenerError(err, OperationType.GET, `specialTaskRequests/${uid}`)
  );
}

export function subscribeAllSpecialRequestsAdmin(
  onData: (items: SpecialTaskRequest[]) => void
) {
  return onSnapshot(
    query(collection(db, 'specialTaskRequests'), limit(100)),
    (snap) => {
      onData(snap.docs.map((d) => mapSpecialRequest(d.id, d.data())));
    },
    (err) => warnFirestoreListenerError(err, OperationType.LIST, 'specialTaskRequests')
  );
}

function mapSpecialRequest(id: string, x: Record<string, unknown>): SpecialTaskRequest {
  const rawStatus = String(x.status || 'pending');
  const status: SpecialTaskRequest['status'] =
    rawStatus === 'approved' || rawStatus === 'rejected' ? rawStatus : 'pending';
  return {
    uid: id,
    name: String(x.name || ''),
    mobile: String(x.mobile || ''),
    email: String(x.email || ''),
    faceImage: String(x.faceImage || ''),
    ip: String(x.ip || ''),
    deviceId: String(x.deviceId || ''),
    location: String(x.location || ''),
    status,
    assignedPassword: String(x.assignedPassword || ''),
    assignedNumbers: Array.isArray(x.assignedNumbers)
      ? x.assignedNumbers.map(String)
      : [],
    createdAt: String(x.createdLabel || ''),
  };
}

export function subscribeTelegramSettingsAdmin(
  onData: (settings: TelegramSettings) => void
) {
  return onSnapshot(
    doc(db, 'config', 'telegramSettings'),
    (snap) => {
      if (!snap.exists()) return;
      const x = snap.data();
      onData({
        botToken: String(x.botToken || ''),
        channelUrl: String(x.channelUrl || DEFAULT_TELEGRAM_SETTINGS.channelUrl),
        groupUrl: String(x.groupUrl || DEFAULT_TELEGRAM_SETTINGS.groupUrl),
        forceJoin: Boolean(x.forceJoin),
      });
    },
    (err) => warnFirestoreListenerError(err, OperationType.GET, 'config/telegramSettings')
  );
}

function formatTimestamp(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw < 1e12 ? raw * 1000 : raw;
    return new Date(ms).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d{10,14}$/.test(trimmed)) {
      const n = Number(trimmed);
      const ms = n < 1e12 ? n * 1000 : n;
      return new Date(ms).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    return trimmed;
  }
  if (typeof raw === 'object' && raw !== null && 'seconds' in raw) {
    const sec = Number((raw as { seconds: unknown }).seconds);
    if (Number.isFinite(sec)) {
      return new Date(sec * 1000).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  }
  return String(raw);
}

function mapSubmissionRecord(id: string, x: Record<string, unknown>): TaskSubmission {
  const rawStatus = String(x.status || 'Pending').toLowerCase();
  const normStatus = (
    rawStatus === 'approved' ? 'Approved' :
    rawStatus === 'rejected' || rawStatus === 'failed' ? 'Rejected' :
    'Pending'
  ) as TaskSubmission['status'];
  const titleLower = String(x.taskTitle || '').toLowerCase();
  const inferredCode = (
    x.taskCode ? x.taskCode :
    titleLower.includes('gmail') ? 'smart_gmail' :
    titleLower.includes('whatsapp') ? 'whatsapp_share' :
    titleLower.includes('special') || titleLower.includes('login') ? 'special_login' :
    'affiliate_creator'
  ) as TaskDefinition['code'];
  return {
    id,
    userId: String(x.userId || x.uid || ''),
    userName: String(x.userName || ''),
    userEmail: x.userEmail ? String(x.userEmail) : undefined,
    taskCode: inferredCode,
    taskTitle: String(x.taskTitle || ''),
    proofSummary: String(x.proofSummary || x.proof || ''),
    proofImage: x.proofImage ? String(x.proofImage) : undefined,
    submittedEmail: x.submittedEmail ? String(x.submittedEmail) : undefined,
    submittedPassword: x.submittedPassword ? String(x.submittedPassword) : undefined,
    amount: Number(x.amount ?? x.reward ?? x.minReward ?? x.creditedAmount ?? 0),
    creditedAmount: x.creditedAmount !== undefined ? Number(x.creditedAmount) : undefined,
    adminRemark: x.adminRemark ? String(x.adminRemark) : undefined,
    status: normStatus,
    submittedAt: formatTimestamp(x.submittedAt ?? x.createdAt),
    reviewedAt: x.reviewedAt ? formatTimestamp(x.reviewedAt) : undefined,
    reviewedBy: x.reviewedBy ? String(x.reviewedBy) : undefined,
    reviewPhone: x.reviewPhone ? String(x.reviewPhone) : undefined,
    reviewPhoneAt: x.reviewPhoneAt ? formatTimestamp(x.reviewPhoneAt) : undefined,
    reviewPhoneStatus: (x.reviewPhoneStatus === 'fail'
      ? 'fail'
      : x.reviewPhoneStatus === 'success' || x.reviewPhone
        ? 'success'
        : undefined) as 'fail' | 'success' | undefined,
    submittedIp: x.submittedIp || x.ip ? String(x.submittedIp || x.ip) : undefined,
    submittedDeviceId:
      x.submittedDeviceId || x.deviceId || x.macAddress
        ? String(x.submittedDeviceId || x.deviceId || x.macAddress)
        : undefined,
    submittedLocation: x.submittedLocation || x.location ? String(x.submittedLocation || x.location) : undefined,
    submittedVpnDetected: Boolean(x.submittedVpnDetected),
    submittedVpnInfo: x.submittedVpnInfo ? String(x.submittedVpnInfo) : undefined,
    soldToBuyerUid: x.soldToBuyerUid ? String(x.soldToBuyerUid) : undefined,
    soldToBuyerName: x.soldToBuyerName ? String(x.soldToBuyerName) : undefined,
    soldAt: x.soldAt ? formatTimestamp(x.soldAt) : undefined,
  };
}

async function fetchAuthenticatedRtdbMap(
  nodeName: 'submissions' | 'withdrawals',
  uid: string,
  isAdmin: boolean
): Promise<Record<string, Record<string, unknown>> | null> {
  const token = await auth.currentUser?.getIdToken().catch(() => undefined);
  if (!token) return null;
  const authQ = `auth=${encodeURIComponent(token)}`;
  const baseUrl = `https://onlineearning-cv-default-rtdb.asia-southeast1.firebasedatabase.app/earningPlatform/${nodeName}.json`;
  const urls = isAdmin
    ? [`${baseUrl}?${authQ}`]
    : [
        `${baseUrl}?orderBy=${encodeURIComponent('"userId"')}&equalTo=${encodeURIComponent(`"${uid}"`)}&${authQ}`,
        `${baseUrl}?orderBy=${encodeURIComponent('"uid"')}&equalTo=${encodeURIComponent(`"${uid}"`)}&${authQ}`,
      ];
  const merged: Record<string, Record<string, unknown>> = {};
  let anyOk = false;
  await Promise.all(
    urls.map(async (u) => {
      try {
        const res = await fetch(u);
        if (!res.ok) return;
        const data = await res.json();
        if (data && typeof data === 'object' && !('error' in data)) {
          anyOk = true;
          Object.assign(merged, data as Record<string, Record<string, unknown>>);
        }
      } catch {
        // non-blocking RTDB read
      }
    })
  );
  return anyOk ? merged : null;
}

export function subscribeSubmissions(
  uid: string,
  isAdmin: boolean,
  onData: (items: TaskSubmission[]) => void
) {
  const q = isAdmin
    ? query(collection(db, 'submissions'), limit(2000))
    : query(collection(db, 'submissions'), where('userId', '==', uid), limit(300));

  let active = true;
  let fsItems: TaskSubmission[] = [];
  let rtdbItems: TaskSubmission[] = [];
  let lastRtdbSyncAt = 0;

  const emitMerged = () => {
    if (!active) return;
    const byId = new Map<string, TaskSubmission>();
    for (const r of rtdbItems) byId.set(r.id, r);
    for (const f of fsItems) byId.set(f.id, f);
    const merged = Array.from(byId.values());
    merged.sort((a, b) => b.id.localeCompare(a.id));
    onData(merged);
  };

  const refreshRtdb = async () => {
    const now = Date.now();
    if (now - lastRtdbSyncAt < 3500) return;
    lastRtdbSyncAt = now;
    const data = await fetchAuthenticatedRtdbMap('submissions', uid, isAdmin);
    if (!active || !data) return;
    rtdbItems = Object.entries(data)
      .filter(([, val]) => !val?.deletedInRecycleBin)
      .map(([id, val]) => mapSubmissionRecord(id, val || {}));
    emitMerged();
  };

  void refreshRtdb();
  const pollTimer = window.setInterval(() => void refreshRtdb(), 15000);

  const unsub = onSnapshot(
    q,
    (snap) => {
      fsItems = snap.docs.map((d) => mapSubmissionRecord(d.id, d.data()));
      emitMerged();
      void refreshRtdb();
    },
    (err) => warnFirestoreListenerError(err, OperationType.LIST, 'submissions')
  );

  return () => {
    active = false;
    window.clearInterval(pollTimer);
    unsub();
  };
}

function mapWithdrawalRecord(id: string, x: Record<string, unknown>): WithdrawalRecord {
  const rawStatus = String(x.status || 'Pending').toLowerCase();
  const normStatus = (
    rawStatus === 'paid' || rawStatus === 'approved' || rawStatus === 'completed' || rawStatus === 'success'
      ? 'Paid'
      : rawStatus === 'rejected' || rawStatus === 'failed' || rawStatus === 'declined'
      ? 'Rejected'
      : 'Pending'
  ) as WithdrawalRecord['status'];

  const pm =
    x.paymentMethod && typeof x.paymentMethod === 'object'
      ? (x.paymentMethod as Record<string, unknown>)
      : {};
  const bank =
    x.bankDetails && typeof x.bankDetails === 'object'
      ? (x.bankDetails as Record<string, unknown>)
      : {};

  const rawMethod = String(x.method || pm.type || 'UPI').trim().toLowerCase();
  const method: WithdrawalMethod =
    rawMethod === 'bank'
      ? 'Bank'
      : rawMethod === 'voucher' || rawMethod === 'redeem'
      ? 'Voucher'
      : rawMethod === 'recharge'
      ? 'Recharge'
      : 'UPI';

  const destination = String(
    x.destination ||
      x.upiId ||
      pm.upiId ||
      pm.accountNumber ||
      bank.accountNumber ||
      x.details ||
      x.accountNumber ||
      ''
  );

  const noteParts: string[] = [];
  if (x.note) noteParts.push(String(x.note));
  else if (x.remark) noteParts.push(String(x.remark));
  if (x.utr && String(x.utr).trim() && String(x.utr).toLowerCase() !== 'no utr found') {
    noteParts.push(`UTR: ${String(x.utr)}`);
  }
  if (x.redeemCode && String(x.redeemCode).trim()) {
    noteParts.push(`Code: ${String(x.redeemCode)}`);
  }

  return {
    id,
    userId: String(x.userId || x.uid || ''),
    userName: String(x.userName || ''),
    method,
    destination,
    bankName: x.bankName ? String(x.bankName) : bank.bankName ? String(bank.bankName) : undefined,
    bankIfsc: x.bankIfsc ? String(x.bankIfsc) : bank.ifsc ? String(bank.ifsc) : undefined,
    bankBranch: x.bankBranch ? String(x.bankBranch) : undefined,
    bankAccountKey: x.bankAccountKey ? String(x.bankAccountKey) : undefined,
    amount: Number(x.amount || 0),
    taxAmount: x.taxAmount !== undefined ? Number(x.taxAmount) : undefined,
    totalDeducted: x.totalDeducted !== undefined ? Number(x.totalDeducted) : undefined,
    facePreview: x.facePreview ? String(x.facePreview) : undefined,
    baselineFacePreview: x.baselineFacePreview ? String(x.baselineFacePreview) : undefined,
    faceSignature: Array.isArray(x.faceSignature) ? x.faceSignature.map(Number) : undefined,
    faceSelfMatchPct: x.faceSelfMatchPct !== undefined ? Number(x.faceSelfMatchPct) : undefined,
    faceFraudFlag: x.faceFraudFlag ? String(x.faceFraudFlag) : undefined,
    faceMatchedUid: x.faceMatchedUid ? String(x.faceMatchedUid) : undefined,
    faceMatchedPct: x.faceMatchedPct !== undefined ? Number(x.faceMatchedPct) : undefined,
    status: normStatus,
    requestedAt: formatTimestamp(x.requestedAt ?? x.createdAt),
    note: noteParts.length ? noteParts.join(' • ') : undefined,
  };
}

export function subscribeWithdrawals(
  uid: string,
  isAdmin: boolean,
  onData: (items: WithdrawalRecord[]) => void
) {
  const q = isAdmin
    ? query(collection(db, 'withdrawals'), limit(2000))
    : query(collection(db, 'withdrawals'), where('userId', '==', uid), limit(300));

  let active = true;
  let fsItems: WithdrawalRecord[] = [];
  let rtdbItems: WithdrawalRecord[] = [];
  let lastRtdbSyncAt = 0;

  const emitMerged = () => {
    if (!active) return;
    const byId = new Map<string, WithdrawalRecord>();
    for (const r of rtdbItems) byId.set(r.id, r);
    for (const f of fsItems) byId.set(f.id, f);
    const merged = Array.from(byId.values());
    merged.sort((a, b) => b.id.localeCompare(a.id));
    onData(merged);
  };

  const refreshRtdb = async () => {
    const now = Date.now();
    if (now - lastRtdbSyncAt < 3500) return;
    lastRtdbSyncAt = now;
    const data = await fetchAuthenticatedRtdbMap('withdrawals', uid, isAdmin);
    if (!active || !data) return;
    rtdbItems = Object.entries(data)
      .filter(([, val]) => !val?.deletedInRecycleBin)
      .map(([id, val]) => mapWithdrawalRecord(id, val || {}));
    emitMerged();
  };

  void refreshRtdb();
  const pollTimer = window.setInterval(() => void refreshRtdb(), 15000);

  const unsub = onSnapshot(
    q,
    (snap) => {
      fsItems = snap.docs.map((d) => mapWithdrawalRecord(d.id, d.data()));
      emitMerged();
      void refreshRtdb();
    },
    (err) => warnFirestoreListenerError(err, OperationType.LIST, 'withdrawals')
  );

  return () => {
    active = false;
    window.clearInterval(pollTimer);
    unsub();
  };
}

export function subscribeComplaints(
  uid: string,
  isAdmin: boolean,
  onData: (items: ComplaintTicket[]) => void
) {
  let active = true;
  let fsMap: Record<string, Record<string, unknown>> = {};
  let rtMap: Record<string, Record<string, unknown>> = {};

  const mapRow = (id: string, x: Record<string, unknown>): ComplaintTicket => ({
    id,
    userId: String(x.userId || ''),
    userName: String(x.userName || ''),
    userEmail: x.userEmail ? String(x.userEmail) : undefined,
    userPhone: x.userPhone ? String(x.userPhone) : undefined,
    category: String(x.category || ''),
    subject: String(x.subject || ''),
    message: String(x.message || ''),
    status: (x.status === 'Resolved' ? 'Resolved' : 'Open') as ComplaintTicket['status'],
    reply: x.reply ? String(x.reply) : undefined,
    createdAt: String(x.createdLabel || x.createdAt || ''),
    complaintKind: x.complaintKind === 'payment' ? 'payment' : 'general',
    paymentTxnId: x.paymentTxnId ? String(x.paymentTxnId) : undefined,
    paymentOrderId: x.paymentOrderId ? String(x.paymentOrderId) : undefined,
    paymentAmount: x.paymentAmount !== undefined ? Number(x.paymentAmount) : undefined,
    paymentStatus: x.paymentStatus ? String(x.paymentStatus) : undefined,
    paymentReason: x.paymentReason ? String(x.paymentReason) : undefined,
    otherReasonText: x.otherReasonText ? String(x.otherReasonText) : undefined,
    paymentUtr: x.paymentUtr ? String(x.paymentUtr) : undefined,
    proofImage: x.proofImage ? String(x.proofImage) : undefined,
    resolutionAction: x.resolutionAction ? String(x.resolutionAction) : undefined,
  });

  const emit = () => {
    if (!active) return;
    const merged: Record<string, Record<string, unknown>> = { ...rtMap, ...fsMap };
    const items = Object.entries(merged)
      .map(([id, x]) => mapRow(id, x))
      .filter((c) => isAdmin || c.userId === uid)
      .sort((a, b) => b.id.localeCompare(a.id));
    onData(items);
  };

  const pullRtdb = () => {
    const suffix = isAdmin
      ? 'complaints'
      : `complaints?orderBy="userId"&equalTo="${encodeURIComponent(uid)}"`;
    rtdbFetchJson<Record<string, Record<string, unknown>>>(suffix).then((d) => {
      if (!active || !d || typeof d !== 'object') return;
      rtMap = d;
      emit();
    });
  };
  pullRtdb();

  const q = isAdmin
    ? query(collection(db, 'complaints'), limit(200))
    : query(collection(db, 'complaints'), where('userId', '==', uid), limit(80));

  const unsub = onSnapshot(
    q,
    (snap) => {
      const next: Record<string, Record<string, unknown>> = {};
      for (const d of snap.docs) next[d.id] = d.data() as Record<string, unknown>;
      fsMap = next;
      emit();
    },
    (err) => {
      warnFirestoreListenerError(err, OperationType.LIST, 'complaints');
      pullRtdb();
    }
  );
  buyerListeners.add(pullRtdb);
  return () => {
    active = false;
    buyerListeners.delete(pullRtdb);
    unsub();
  };
}

export function subscribeReferrals(
  uid: string,
  isAdmin: boolean,
  onData: (items: ReferralEntry[]) => void
) {
  const q = isAdmin
    ? query(collection(db, 'referrals'), limit(300))
    : query(collection(db, 'referrals'), where('referrerId', '==', uid), limit(100));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => {
        const x = d.data();
        return {
          id: d.id,
          referrerId: String(x.referrerId || ''),
          referredUid: x.referredUid ? String(x.referredUid) : undefined,
          level1Uid: x.level1Uid ? String(x.level1Uid) : String(x.referrerId || ''),
          level2Uid: x.level2Uid ? String(x.level2Uid) : '',
          level3Uid: x.level3Uid ? String(x.level3Uid) : '',
          name: String(x.name || ''),
          email: x.email ? String(x.email) : undefined,
          phone: x.phone ? String(x.phone) : undefined,
          loggedIn: Boolean(x.loggedIn ?? true),
          loggedInAt: x.loggedInAt ? String(x.loggedInAt) : undefined,
          joinedAt: String(x.joinedAt || ''),
          tasksCompleted: Number(x.tasksCompleted || 0),
          bonusStatus: (x.bonusStatus || 'Pending') as ReferralEntry['bonusStatus'],
          bonusAmount: Number(x.bonusAmount ?? 2),
          verifiedAt: x.verifiedAt ? String(x.verifiedAt) : undefined,
        };
      });
      onData(items);
    },
    (err) => warnFirestoreListenerError(err, OperationType.LIST, 'referrals')
  );
}

export function subscribeBonusClaims(
  uid: string,
  isAdmin: boolean,
  onData: (items: BonusClaimRecord[]) => void
) {
  const q = isAdmin
    ? query(collection(db, 'bonusClaims'), limit(250))
    : query(collection(db, 'bonusClaims'), where('userId', '==', uid), limit(100));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => {
          const x = d.data();
          return {
            id: d.id,
            userId: String(x.userId || ''),
            userName: String(x.userName || 'Member'),
            userEmail: x.userEmail ? String(x.userEmail) : undefined,
            type: (x.type || 'admin_gift') as BonusClaimRecord['type'],
            amount: Number(x.amount ?? 0),
            telegramHandle: x.telegramHandle ? String(x.telegramHandle) : undefined,
            note: x.note ? String(x.note) : undefined,
            status: (x.status || 'Pending') as BonusClaimRecord['status'],
            createdAt: String(x.createdAt || ''),
            reviewedAt: x.reviewedAt ? String(x.reviewedAt) : undefined,
            _ts:
              typeof x.createdAtServer?.toMillis === 'function'
                ? x.createdAtServer.toMillis()
                : 0,
          };
        })
        .sort((a, b) => b._ts - a._ts)
        .map(({ _ts: _, ...rest }) => rest);
      onData(items);
    },
    () => onData([])
  );
}

export function subscribeAffiliateVideos(
  uid: string,
  isAdmin: boolean,
  onData: (items: AffiliateVideo[]) => void
) {
  const q = isAdmin
    ? query(collection(db, 'affiliateVideos'), limit(100))
    : query(collection(db, 'affiliateVideos'), where('userId', '==', uid), limit(50));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => {
        const x = d.data();
        return {
          id: d.id,
          userId: String(x.userId || ''),
          userName: String(x.userName || ''),
          platform: x.platform as AffiliateVideo['platform'],
          url: String(x.url || ''),
          views: Number(x.views || 0),
          payout: Number(x.payout || 0),
          status: x.status as AffiliateVideo['status'],
          submittedAt: String(x.submittedAt || ''),
        };
      });
      onData(items);
    },
    (err) => warnFirestoreListenerError(err, OperationType.LIST, 'affiliateVideos')
  );
}

export function subscribeContactMessagesAdmin(
  onData: (items: ContactMessage[]) => void
) {
  return onSnapshot(
    query(collection(db, 'contactMessages'), limit(50)),
    (snap) => {
      const items = snap.docs.map((d) => {
        const x = d.data();
        return {
          id: d.id,
          name: String(x.name || ''),
          email: String(x.email || ''),
          subject: String(x.subject || ''),
          message: String(x.message || ''),
          createdAt: String(x.createdLabel || ''),
        };
      });
      onData(items);
    },
    (err) => warnFirestoreListenerError(err, OperationType.LIST, 'contactMessages')
  );
}

export function subscribeNoticesPublic(onData: (items: NoticeItem[]) => void) {
  return onSnapshot(
    query(collection(db, 'notices'), limit(50)),
    (snap) => {
      if (snap.empty) return;
      const items = snap.docs
        .map((d) => {
          const x = d.data();
          return {
            id: d.id,
            category: x.category as NoticeCategory,
            date: String(x.date || ''),
            title: x.title ? String(x.title) : undefined,
            message: String(x.message || ''),
            isNew: Boolean(x.isNew),
          };
        })
        .reverse();
      onData(items);
    },
    (err) => warnFirestoreListenerError(err, OperationType.LIST, 'notices')
  );
}

export function subscribeSettingsPublic(onData: (s: AppSettings) => void) {
  return onSnapshot(
    doc(db, 'settings', 'portal'),
    (snap) => {
      if (!snap.exists()) return;
      onData(mapPortalSettingsDoc(snap.data()));
    },
    (err) => warnFirestoreListenerError(err, OperationType.GET, 'settings/portal')
  );
}

/* ── Write Mutations ── */
export async function createSubmissionDoc(
  user: UserAccount,
  payload: {
    taskId?: string;
    taskCode: TaskDefinition['code'];
    taskTitle: string;
    proofSummary: string;
    proofImage?: string;
    amount: number;
    submittedEmail?: string;
    submittedPassword?: string;
  }
): Promise<string> {
  const id = sanitizeId(`SUB-${Date.now()}`);
  const safeAmount = Math.min(500, Math.max(1, Number(payload.amount)));
  // Best-effort parse submittedEmail from proof summary if caller didn't pass it explicitly
  const emailMatch = payload.proofSummary.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const extractedEmail = clampStr(payload.submittedEmail || (emailMatch ? emailMatch[0] : ''), 160);
  const tel = await resolveLiveSubmissionTelemetry(user.ipAddress, user.location);
  if (tel.vpnDetected) {
    throw new Error(
      `⚠️ VPN / Proxy connection detected (${tel.vpnInfo || tel.ip}). Per security policy, please disconnect or disable VPN before submitting tasks.`
    );
  }
  const deviceId = tel.deviceId;
  const submittedIp = tel.ip;
  const submittedLocation = tel.location;
  try {
    await setDoc(doc(db, 'submissions', id), {
      id,
      ...(payload.taskId ? { taskId: clampStr(payload.taskId, 64) } : {}),
      userId: user.id,
      userName: clampStr(user.name, 80),
      userEmail: clampStr(user.email, 160),
      taskCode: payload.taskCode,
      taskTitle: clampStr(payload.taskTitle, 100),
      proofSummary: clampStr(payload.proofSummary, 240),
      ...(payload.proofImage ? { proofImage: clampStr(payload.proofImage, 150000) } : {}),
      ...(extractedEmail ? { submittedEmail: extractedEmail } : {}),
      ...(payload.submittedPassword
        ? { submittedPassword: clampStr(payload.submittedPassword, 120) }
        : {}),
      ...(submittedIp ? { submittedIp: clampStr(submittedIp, 64) } : {}),
      submittedDeviceId: clampStr(deviceId, 64),
      ...(submittedLocation ? { submittedLocation: clampStr(submittedLocation, 140) } : {}),
      submittedVpnDetected: false,
      amount: safeAmount,
      status: 'Pending',
      submittedAt: nowLabel(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    // Mirror latest background IP, location & MAC/device tag onto user profile (best-effort)
    updateDoc(doc(db, 'users', user.id), {
      deviceId: clampStr(deviceId, 64),
      ...(submittedIp ? { ipAddress: clampStr(submittedIp, 64) } : {}),
      ...(submittedLocation ? { location: clampStr(submittedLocation, 140) } : {}),
    }).catch(() => {});
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `submissions/${id}`);
  }
}

export async function updateSpecialBoxesDoc(uid: string, nextBoxes: number[]) {
  const clean = nextBoxes
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= 100)
    .slice(0, 100)
    .sort((a, b) => a - b);
  try {
    await updateDoc(doc(db, 'users', uid), {
      specialLoginBoxes: clean,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function submitSpecialRequestDoc(
  uid: string,
  payload: Omit<
    SpecialTaskRequest,
    'uid' | 'status' | 'assignedPassword' | 'assignedNumbers' | 'createdAt'
  >
) {
  try {
    await setDoc(doc(db, 'specialTaskRequests', uid), {
      uid,
      name: clampStr(payload.name, 80),
      mobile: clampStr(payload.mobile, 20),
      email: clampStr(payload.email, 160),
      faceImage: clampStr(payload.faceImage, 120000),
      ip: clampStr(payload.ip || 'Browser', 60),
      deviceId: clampStr(payload.deviceId || 'DEV-WEB', 60),
      location: clampStr(payload.location || 'Not shared', 120),
      status: 'pending',
      assignedPassword: '',
      assignedNumbers: [],
      createdLabel: nowLabel(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `specialTaskRequests/${uid}`);
  }
}

export async function updateWhatsappSharesDoc(uid: string, shares: number) {
  const clean = Math.max(0, Math.min(100, Math.round(shares)));
  try {
    await updateDoc(doc(db, 'users', uid), {
      whatsappShares: clean,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function savePrivatePaymentDoc(
  user: UserAccount,
  patch: Partial<SavedPaymentDetails>
) {
  const merged = { ...user.savedPayment, ...patch };
  try {
    await setDoc(doc(db, 'users', user.id, 'private', 'info'), {
      uid: user.id,
      email: clampStr(user.email, 160),
      phone: clampStr(user.phone, 20),
      upiId: clampStr(merged.upiId, 100),
      bankName: clampStr(merged.bankName || '', 80),
      bankHolder: clampStr(merged.bankHolder, 80),
      bankAccount: clampStr(merged.bankAccount, 30),
      bankIfsc: clampStr(merged.bankIfsc.toUpperCase(), 15),
      voucherType: merged.voucherType,
      voucherEmail: clampStr(merged.voucherEmail, 160),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.id}/private/info`);
  }
}

export async function saveUserProfileDoc(
  user: UserAccount,
  payload: { name: string; phone: string; email?: string }
) {
  const cleanName = clampStr(payload.name, 80);
  const cleanPhone = clampStr(payload.phone, 20);
  const cleanEmail = clampStr(payload.email || user.email, 160);
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', user.id), {
    name: cleanName,
    ...(cleanEmail ? { email: cleanEmail } : {}),
    ...(cleanPhone ? { phone: cleanPhone } : {}),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'users', user.id, 'private', 'info'), {
    uid: user.id,
    email: cleanEmail,
    phone: cleanPhone,
    upiId: clampStr(user.savedPayment.upiId, 100),
    bankHolder: clampStr(user.savedPayment.bankHolder || cleanName, 80),
    bankAccount: clampStr(user.savedPayment.bankAccount, 30),
    bankIfsc: clampStr(user.savedPayment.bankIfsc.toUpperCase(), 15),
    voucherType: user.savedPayment.voucherType,
    voucherEmail: clampStr(user.savedPayment.voucherEmail || cleanEmail, 160),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
    // Sync friend's name, email & phone into their referral record if referred
    updateDoc(doc(db, 'referrals', `REF-${user.id}`), {
      name: cleanName,
      ...(cleanEmail ? { email: cleanEmail } : {}),
      ...(cleanPhone ? { phone: cleanPhone } : {}),
      loggedIn: true,
      loggedInAt: nowLabel(),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.id}`);
  }
}

export async function flagOrBlockSuspiciousUserDoc(
  uid: string,
  reason: string,
  blockAccount = true
) {
  try {
    await updateDoc(doc(db, 'users', uid), {
      status: blockAccount ? 'suspended' : 'pending_review',
      ...(blockAccount ? { suspendedAt: nowLabel() } : {}),
      suspiciousReason: clampStr(reason, 300),
      adminWarning: clampStr(
        `Security Auto-Block: ${reason}. Contact Support if genuine.`,
        400
      ),
      adminWarningDismissed: false,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // ignore if rules block already-suspended transitions
  }
}

export async function markMobileVerifiedDoc(user: UserAccount, phone: string) {
  const cleanPhone = clampStr(phone, 20);
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', user.id), {
    mobileVerified: true,
    phone: cleanPhone,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'users', user.id, 'private', 'info'), {
    uid: user.id,
    email: clampStr(user.email, 160),
    phone: cleanPhone,
    upiId: clampStr(user.savedPayment.upiId, 100),
    bankHolder: clampStr(user.savedPayment.bankHolder || user.name, 80),
    bankAccount: clampStr(user.savedPayment.bankAccount, 30),
    bankIfsc: clampStr(user.savedPayment.bankIfsc.toUpperCase(), 15),
    voucherType: user.savedPayment.voucherType,
    voucherEmail: clampStr(user.savedPayment.voucherEmail || user.email, 160),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.id}`);
  }
}

export async function dismissUserWarningDoc(uid: string) {
  try {
    await updateDoc(doc(db, 'users', uid), {
      adminWarningDismissed: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

/**
 * Checks whether a normalized bank account number is already claimed by another user.
 * Claims it atomically under earningPlatform/bankLocks/{acctKey} on first use.
 */
export async function checkAndClaimBankLock(
  uid: string,
  bankName: string,
  bankAccount: string,
  bankIfsc: string
): Promise<{ ok: boolean; ownerUid?: string; acctKey: string }> {
  const acctKey = normalizeBankAccountKey(bankAccount);
  if (acctKey.length < 8) {
    return { ok: false, acctKey };
  }
  const token = await auth.currentUser?.getIdToken().catch(() => undefined);
  if (!token) return { ok: true, acctKey };
  const url = `https://onlineearning-cv-default-rtdb.asia-southeast1.firebasedatabase.app/earningPlatform/bankLocks/${encodeURIComponent(acctKey)}.json?auth=${encodeURIComponent(token)}`;
  try {
    const res = await fetch(url);
    if (res.ok) {
      const existing = (await res.json()) as Record<string, unknown> | null;
      if (existing && typeof existing === 'object' && !('error' in existing)) {
        const owner = String(existing.uid || '');
        if (owner && owner !== uid) {
          return { ok: false, ownerUid: owner, acctKey };
        }
        return { ok: true, ownerUid: uid, acctKey };
      }
    }
    // Claim first-use ownership
    await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uid,
        bankName: clampStr(bankName, 80),
        ifsc: clampStr(bankIfsc.toUpperCase(), 15),
        last4: acctKey.slice(-4),
        lockedAt: Date.now(),
      }),
    }).catch(() => {});
  } catch {
    // non-blocking
  }
  return { ok: true, acctKey };
}

/**
 * Atomic Anti-Double-Withdrawal Transaction Lock:
 * - Enforces Bank-only withdrawals, preset [25,50,75,100] or custom >100,
 *   plus 25% extra withdrawal tax deducted from wallet alongside payout amount.
 * - Enforces global unique bank account ownership + withdrawal live face audit.
 */
export async function createWithdrawalBatch(
  user: UserAccount,
  payload: {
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
  }
): Promise<string> {
  const id = sanitizeId(`WD-${Date.now()}`);
  const safeAmount = Number(Number(payload.amount).toFixed(2));
  const isPreset = [25, 50, 75, 100].includes(safeAmount);
  if (!isPreset && !(safeAmount > 100 && safeAmount <= 80000)) {
    throw new Error('Select a preset (₹25 / ₹50 / ₹75 / ₹100) or enter a custom amount strictly above ₹100 (min ₹101).');
  }

  const taxAmount = Number((safeAmount * 0.25).toFixed(2));
  const totalDeducted = Number((safeAmount + taxAmount).toFixed(2));

  const acctNum = payload.bankAccount || '';
  const acctKey = normalizeBankAccountKey(acctNum);
  if (acctKey.length >= 8) {
    const lockRes = await checkAndClaimBankLock(
      user.id,
      payload.bankName || '',
      acctNum,
      payload.bankIfsc || ''
    );
    if (!lockRes.ok && lockRes.ownerUid) {
      throw new Error(
        'This Bank Account is already bound to another user account. Each profile must use unique bank details.'
      );
    }
  }

  const userRef = doc(db, 'users', user.id);
  const wdRef = doc(db, 'withdrawals', id);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(userRef);
      if (!snap.exists()) {
        throw new Error('User ledger record not found.');
      }
      const uData = snap.data() || {};
      const serverBalance = Number(uData.balance || 0);
      if (totalDeducted > serverBalance) {
        throw new Error(
          `Insufficient wallet balance: ₹${totalDeducted.toFixed(2)} required (₹${safeAmount} withdrawal + 25% tax ₹${taxAmount.toFixed(2)}). Available: ₹${serverBalance.toFixed(2)}.`
        );
      }
      const nextBalance = Number((serverBalance - totalDeducted).toFixed(2));
      const existingBaselinePreview = String(
        uData.withdrawalFacePreview || payload.baselineFacePreview || ''
      );

      tx.set(wdRef, {
        id,
        userId: user.id,
        userName: clampStr(user.name, 80),
        method: 'Bank',
        destination: clampStr(payload.destination, 240),
        ...(payload.bankName ? { bankName: clampStr(payload.bankName, 80) } : {}),
        ...(payload.bankIfsc ? { bankIfsc: clampStr(payload.bankIfsc.toUpperCase(), 15) } : {}),
        ...(payload.bankBranch ? { bankBranch: clampStr(payload.bankBranch, 120) } : {}),
        ...(acctKey ? { bankAccountKey: acctKey } : {}),
        amount: safeAmount,
        taxAmount,
        totalDeducted,
        ...(payload.facePreview ? { facePreview: clampStr(payload.facePreview, 120000) } : {}),
        ...(existingBaselinePreview
          ? { baselineFacePreview: clampStr(existingBaselinePreview, 120000) }
          : payload.facePreview
            ? { baselineFacePreview: clampStr(payload.facePreview, 120000) }
            : {}),
        ...(payload.faceSignature ? { faceSignature: payload.faceSignature.slice(0, 128) } : {}),
        ...(payload.faceSelfMatchPct !== undefined ? { faceSelfMatchPct: payload.faceSelfMatchPct } : {}),
        ...(payload.faceFraudFlag ? { faceFraudFlag: clampStr(payload.faceFraudFlag, 240) } : {}),
        ...(payload.faceMatchedUid ? { faceMatchedUid: clampStr(payload.faceMatchedUid, 120) } : {}),
        ...(payload.faceMatchedPct !== undefined ? { faceMatchedPct: payload.faceMatchedPct } : {}),
        status: 'Pending',
        requestedAt: nowLabel(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const userPatch: Record<string, unknown> = {
        balance: nextBalance,
        updatedAt: serverTimestamp(),
      };
      if (!uData.withdrawalFacePreview && payload.facePreview) {
        userPatch.withdrawalFacePreview = clampStr(payload.facePreview, 120000);
      }
      if (!uData.withdrawalFaceSig && payload.faceSignature) {
        userPatch.withdrawalFaceSig = payload.faceSignature.slice(0, 128);
      }
      if (payload.faceFraudFlag) {
        if ((uData.status || 'active') === 'active') {
          userPatch.status = 'pending_review';
        }
        userPatch.suspiciousReason = clampStr(payload.faceFraudFlag, 240);
        userPatch.faceFraudFlag = clampStr(payload.faceFraudFlag, 240);
        if (payload.faceMatchedUid) userPatch.faceMatchedUid = clampStr(payload.faceMatchedUid, 120);
        if (payload.faceMatchedPct !== undefined) userPatch.faceMatchedPct = payload.faceMatchedPct;
      }
      tx.update(userRef, userPatch);
    });
    return id;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Wallet me') ||
        err.message.includes('Preset') ||
        err.message.includes('Bank Account'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `withdrawals/${id}`);
  }
}

export async function createComplaintDoc(
  user: UserAccount,
  payload: {
    category: string;
    subject: string;
    message: string;
    complaintKind?: 'general' | 'payment';
    paymentTxnId?: string;
    paymentOrderId?: string;
    paymentAmount?: number;
    paymentStatus?: string;
    paymentReason?: string;
    otherReasonText?: string;
    paymentUtr?: string;
    proofImage?: string;
  }
): Promise<string> {
  const id = sanitizeId(
    payload.complaintKind === 'payment' ? `PAYCMP-${Date.now()}` : `TKT-${Date.now()}`
  );
  const body = {
    id,
    userId: user.id,
    userName: clampStr(user.name, 80),
    userEmail: clampStr(user.email || '', 160),
    userPhone: clampStr(user.phone || '', 24),
    category: clampStr(payload.category, 100),
    subject: clampStr(payload.subject, 120),
    message: clampStr(payload.message, 1200),
    status: 'Open',
    createdLabel: nowLabel(),
    complaintKind: payload.complaintKind || 'general',
    ...(payload.paymentTxnId ? { paymentTxnId: clampStr(payload.paymentTxnId, 80) } : {}),
    ...(payload.paymentOrderId ? { paymentOrderId: clampStr(payload.paymentOrderId, 80) } : {}),
    ...(payload.paymentAmount !== undefined ? { paymentAmount: Number(payload.paymentAmount) || 0 } : {}),
    ...(payload.paymentStatus ? { paymentStatus: clampStr(payload.paymentStatus, 40) } : {}),
    ...(payload.paymentReason ? { paymentReason: clampStr(payload.paymentReason, 120) } : {}),
    ...(payload.otherReasonText ? { otherReasonText: clampStr(payload.otherReasonText, 240) } : {}),
    ...(payload.paymentUtr ? { paymentUtr: clampStr(payload.paymentUtr, 80) } : {}),
    ...(payload.proofImage ? { proofImage: String(payload.proofImage).slice(0, 160000) } : {}),
  };
  const [rtOk, fsOk] = await Promise.all([
    rtdbRequestJson(`complaints/${id}`, 'PUT', body),
    setDoc(doc(db, 'complaints', id), {
      ...body,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
      .then(() => true)
      .catch(() => false),
  ]);
  if (!rtOk && !fsOk) {
    throw new Error('Could not submit complaint ticket.');
  }
  notifyBuyerSyncListeners();
  return id;
}

export async function createAffiliateVideoDoc(
  user: UserAccount,
  payload: { platform: 'YouTube Shorts' | 'Instagram Reels'; url: string; views: number }
): Promise<string> {
  const id = sanitizeId(`AFF-${Date.now()}`);
  const views = Math.max(100, Math.min(100000000, Math.round(payload.views)));
  const payout = Number(((views / 1000) * 10).toFixed(2));
  try {
    await setDoc(doc(db, 'affiliateVideos', id), {
      id,
      userId: user.id,
      userName: clampStr(user.name, 80),
      platform: payload.platform,
      url: clampStr(payload.url, 300),
      views,
      payout,
      status: 'Pending',
      submittedAt: todayShort(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `affiliateVideos/${id}`);
  }
}

export async function createContactMessageDoc(payload: {
  name: string;
  email: string;
  subject: string;
  message: string;
}): Promise<void> {
  const id = sanitizeId(`MSG-${Date.now()}`);
  try {
    await setDoc(doc(db, 'contactMessages', id), {
      id,
      name: clampStr(payload.name, 80),
      email: clampStr(payload.email, 160),
      subject: clampStr(payload.subject || 'General Inquiry', 120),
      message: clampStr(payload.message, 1500),
      createdLabel: nowLabel(),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `contactMessages/${id}`);
  }
}

/* ── Admin Mutations ── */
async function patchRtdbNode(path: string, patch: Record<string, unknown>) {
  try {
    const token = await auth.currentUser?.getIdToken().catch(() => undefined);
    const q = token ? `?auth=${encodeURIComponent(token)}` : '';
    await fetch(`https://onlineearning-cv-default-rtdb.asia-southeast1.firebasedatabase.app/${path}.json${q}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  } catch {
    // non-blocking sync
  }
}

export async function adminApproveSubmissionBatch(
  sub: TaskSubmission,
  options?: { creditedAmount?: number; adminRemark?: string; reviewedBy?: string }
) {
  const credit = Math.max(
    1,
    Math.min(500, Number(options?.creditedAmount ?? sub.amount))
  );
  const remark = clampStr(options?.adminRemark || 'Verified & credited', 300);
  const reviewer = clampStr(options?.reviewedBy || ADMIN_EMAIL, 120);
  const reviewedLabel = nowLabel();
  const batch = writeBatch(db);
  batch.set(
    doc(db, 'submissions', sub.id),
    {
      id: sub.id,
      userId: sub.userId,
      userName: sub.userName,
      ...(sub.userEmail ? { userEmail: sub.userEmail } : {}),
      taskCode: sub.taskCode,
      taskTitle: sub.taskTitle,
      proofSummary: sub.proofSummary,
      ...(sub.submittedEmail ? { submittedEmail: sub.submittedEmail } : {}),
      ...(sub.submittedPassword ? { submittedPassword: sub.submittedPassword } : {}),
      amount: sub.amount,
      status: 'Approved',
      creditedAmount: credit,
      adminRemark: remark,
      reviewedAt: reviewedLabel,
      reviewedBy: reviewer,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  batch.set(
    doc(db, 'users', sub.userId),
    {
      balance: increment(credit),
      totalEarned: increment(credit),
      ...(sub.taskCode === 'smart_gmail' ? { verifiedGmails: increment(1) } : {}),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  try {
    await batch.commit();
    await patchRtdbNode(RTDB_PATHS.submissions(sub.id), {
      status: 'approved',
      creditedAmount: credit,
      adminRemark: remark,
      reviewedAt: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `submissions/${sub.id}`);
  }
}

export async function adminRejectSubmission(
  sub: TaskSubmission | string,
  adminRemark?: string,
  reviewedBy?: string
) {
  const id = typeof sub === 'string' ? sub : sub.id;
  const remark = clampStr(adminRemark || 'Rejected by verification desk', 300);
  const reviewer = clampStr(reviewedBy || ADMIN_EMAIL, 120);
  const reviewedLabel = nowLabel();
  try {
    const baseData =
      typeof sub === 'string'
        ? {}
        : {
            id: sub.id,
            userId: sub.userId,
            userName: sub.userName,
            taskCode: sub.taskCode,
            taskTitle: sub.taskTitle,
            proofSummary: sub.proofSummary,
            amount: sub.amount,
            ...(sub.submittedEmail ? { submittedEmail: sub.submittedEmail } : {}),
            ...(sub.submittedPassword ? { submittedPassword: sub.submittedPassword } : {}),
          };
    await setDoc(
      doc(db, 'submissions', id),
      {
        ...baseData,
        status: 'Rejected',
        adminRemark: remark,
        reviewedAt: reviewedLabel,
        reviewedBy: reviewer,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await patchRtdbNode(RTDB_PATHS.submissions(id), {
      status: 'rejected',
      adminRemark: remark,
      reviewedAt: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `submissions/${id}`);
  }
}

export async function adminPayWithdrawal(wd: WithdrawalRecord | string, note?: string) {
  const id = typeof wd === 'string' ? wd : wd.id;
  try {
    const baseData =
      typeof wd === 'string'
        ? {}
        : {
            id: wd.id,
            userId: wd.userId,
            userName: wd.userName,
            method: wd.method,
            destination: wd.destination,
            amount: wd.amount,
            requestedAt: wd.requestedAt,
          };
    await setDoc(
      doc(db, 'withdrawals', id),
      {
        ...baseData,
        status: 'Paid',
        ...(note ? { note: clampStr(note, 200) } : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await patchRtdbNode(RTDB_PATHS.withdrawals(id), {
      status: 'approved',
      ...(note ? { remark: clampStr(note, 200) } : {}),
      reviewedAt: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `withdrawals/${id}`);
  }
}

export async function adminRejectWithdrawalBatch(wd: WithdrawalRecord, note?: string) {
  const batch = writeBatch(db);
  batch.set(
    doc(db, 'withdrawals', wd.id),
    {
      id: wd.id,
      userId: wd.userId,
      userName: wd.userName,
      method: wd.method,
      destination: wd.destination,
      amount: wd.amount,
      requestedAt: wd.requestedAt,
      status: 'Rejected',
      ...(note ? { note: clampStr(note, 200) } : {}),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  const refundAmt = Number(wd.totalDeducted ?? wd.amount ?? 0);
  batch.set(
    doc(db, 'users', wd.userId),
    {
      balance: increment(refundAmt),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  try {
    await batch.commit();
    await patchRtdbNode(RTDB_PATHS.withdrawals(wd.id), {
      status: 'rejected',
      ...(note ? { remark: clampStr(note, 200) } : {}),
      reviewedAt: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `withdrawals/${wd.id}`);
  }
}

export async function adminSaveSubmissionPhoneDoc(
  subId: string,
  phoneName: string,
  status: 'success' | 'fail' = 'success',
  sub?: TaskSubmission
) {
  const id = sanitizeId(subId);
  const label = nowLabel();
  try {
    const baseData = sub
      ? {
          id: sub.id,
          userId: sub.userId,
          userName: sub.userName,
          taskCode: sub.taskCode,
          taskTitle: sub.taskTitle,
          proofSummary: sub.proofSummary,
          amount: sub.amount,
          status: sub.status,
          ...(sub.submittedEmail ? { submittedEmail: sub.submittedEmail } : {}),
          ...(sub.submittedPassword ? { submittedPassword: sub.submittedPassword } : {}),
        }
      : {};
    await setDoc(
      doc(db, 'submissions', id),
      {
        ...baseData,
        reviewPhone: clampStr(phoneName, 80),
        reviewPhoneAt: label,
        reviewPhoneStatus: status,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await patchRtdbNode(RTDB_PATHS.submissions(id), {
      reviewPhone: clampStr(phoneName, 80),
      reviewPhoneAt: Date.now(),
      reviewPhoneStatus: status,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `submissions/${id}`);
  }
}

export async function adminWarnUserDoc(uid: string, warningText: string) {
  const id = sanitizeId(uid);
  try {
    await setDoc(
      doc(db, 'users', id),
      {
        adminWarning: clampStr(warningText, 300),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${id}`);
  }
}

export async function adminUpdateUserStatusDoc(
  uid: string,
  status: UserAccountStatus
) {
  const id = sanitizeId(uid);
  try {
    await setDoc(
      doc(db, 'users', id),
      {
        status,
        ...(status === 'suspended' ? { suspendedAt: nowLabel() } : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${id}`);
  }
}

export function subscribeRecycleBinAdmin(
  onData: (items: RecycleItem[]) => void
) {
  const q = query(collection(db, 'recycleBin'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const items: RecycleItem[] = snap.docs.map((d) => {
        const x = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          kind: (x.kind || 'submission') as RecycleItem['kind'],
          label: String(x.label || d.id),
          deletedAt: x.deletedAt ? formatTimestamp(x.deletedAt) : nowLabel(),
          payload: x.payload ?? {},
        };
      });
      items.sort((a, b) => b.id.localeCompare(a.id));
      onData(items);
    },
    (err) => warnFirestoreListenerError(err, OperationType.LIST, 'recycleBin')
  );
}

function stripUndefinedDeep(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.map((x) => stripUndefinedDeep(x)).filter((x) => x !== undefined);
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (v === undefined) continue;
    const cleaned = stripUndefinedDeep(v);
    if (cleaned !== undefined) out[k] = cleaned;
  }
  return out;
}

export async function adminMoveItemToRecycleBin(
  item: RecycleItem,
  deleteFrom?: { col: 'tasks' | 'notices' | 'submissions' | 'withdrawals' | 'workers' | 'buyerOrders' | 'complaints'; id: string }
) {
  const binId = sanitizeId(item.id);
  const cleanPayload = (stripUndefinedDeep(item.payload ?? {}) || {}) as Record<string, unknown>;
  try {
    await setDoc(doc(db, 'recycleBin', binId), {
      id: binId,
      kind: item.kind,
      label: clampStr(item.label, 200),
      deletedAt: item.deletedAt || nowLabel(),
      payload: cleanPayload,
      updatedAt: serverTimestamp(),
    });
    if (deleteFrom) {
      const targetId = sanitizeId(deleteFrom.id);
      await deleteDoc(doc(db, deleteFrom.col, targetId)).catch(() => {});
      if (targetId !== deleteFrom.id) {
        await deleteDoc(doc(db, deleteFrom.col, deleteFrom.id)).catch(() => {});
      }
      if (deleteFrom.col === 'submissions') {
        await patchRtdbNode(RTDB_PATHS.submissions(deleteFrom.id), {
          deletedInRecycleBin: true,
        });
      } else if (deleteFrom.col === 'withdrawals') {
        await patchRtdbNode(RTDB_PATHS.withdrawals(deleteFrom.id), {
          deletedInRecycleBin: true,
        });
      } else if (deleteFrom.col === 'buyerOrders') {
        await adminDeleteBuyerOrderDoc(deleteFrom.id).catch(() => {});
      } else if (deleteFrom.col === 'complaints') {
        await rtdbRequestJson(`complaints/${deleteFrom.id}`, 'DELETE').catch(() => {});
        notifyBuyerSyncListeners();
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `recycleBin/${binId}`);
  }
}

export async function adminMovePaymentTxnToRecycleBin(tx: PaymentTransactionRecord) {
  const binId = sanitizeId(`BIN-PAY-${tx.id}`);
  const cleanPayload = (stripUndefinedDeep(tx ?? {}) || {}) as Record<string, unknown>;
  await setDoc(doc(db, 'recycleBin', binId), {
    id: binId,
    kind: 'payment_txn',
    label: clampStr(`${tx.userName} • ₹${tx.amount} (${tx.purposeLabel}) [${tx.status}]`, 200),
    deletedAt: nowLabel(),
    payload: cleanPayload,
    updatedAt: serverTimestamp(),
  });
  if (tx.userId && tx.userId !== 'gateway') {
    await adminDeletePaymentTransactionDoc(tx.userId, tx.id).catch(() => {});
  } else {
    const delCache = readLocalCacheMap<number>(LS_PAYMENT_TXNS_DELETED);
    delCache[tx.id] = Date.now();
    writeLocalCacheMap(LS_PAYMENT_TXNS_DELETED, delCache);
    notifyPaymentTxnListeners();
  }
}

export async function adminBulkMoveItemsToRecycleBin(
  entries: Array<{
    item: RecycleItem;
    col: 'submissions' | 'withdrawals';
    sourceId: string;
  }>
): Promise<number> {
  if (entries.length === 0) return 0;
  let moved = 0;
  for (let i = 0; i < entries.length; i += 150) {
    const chunk = entries.slice(i, i + 150);
    const batch = writeBatch(db);
    for (const entry of chunk) {
      const binId = sanitizeId(entry.item.id);
      const srcId = sanitizeId(entry.sourceId);
      const cleanPayload = (stripUndefinedDeep(entry.item.payload ?? {}) || {}) as Record<string, unknown>;
      batch.set(doc(db, 'recycleBin', binId), {
        id: binId,
        kind: entry.item.kind,
        label: clampStr(entry.item.label, 200),
        deletedAt: entry.item.deletedAt || nowLabel(),
        payload: cleanPayload,
        updatedAt: serverTimestamp(),
      });
      if (srcId) {
        batch.delete(doc(db, entry.col, srcId));
      }
      if (entry.sourceId && entry.sourceId !== srcId) {
        batch.delete(doc(db, entry.col, entry.sourceId));
      }
    }
    await batch.commit();
    await Promise.all(
      chunk.map((entry) =>
        patchRtdbNode(
          entry.col === 'submissions'
            ? RTDB_PATHS.submissions(entry.sourceId)
            : RTDB_PATHS.withdrawals(entry.sourceId),
          { deletedInRecycleBin: true }
        )
      )
    );
    moved += chunk.length;
  }
  return moved;
}

export async function adminRestoreRecycleItemDoc(item: RecycleItem) {
  const binId = sanitizeId(item.id);
  const rawPayload =
    item.payload && typeof item.payload === 'object'
      ? (item.payload as Record<string, unknown>)
      : {};
  try {
    if (item.kind === 'task') {
      await adminSaveTaskDoc(rawPayload as unknown as TaskDefinition);
    } else if (item.kind === 'worker') {
      await adminSaveWorkerDoc(rawPayload as unknown as WorkerRecord);
    } else if (item.kind === 'notice') {
      const notice = rawPayload as unknown as NoticeItem;
      const nid = sanitizeId(notice.id || `nt_${Date.now()}`);
      await setDoc(
        doc(db, 'notices', nid),
        {
          id: nid,
          category: notice.category || 'Update',
          date: notice.date || todayShort(),
          ...(notice.title ? { title: clampStr(notice.title, 100) } : {}),
          message: clampStr(notice.message || '', 400),
          isNew: Boolean(notice.isNew),
          createdAt: serverTimestamp(),
        },
        { merge: true }
      );
    } else if (item.kind === 'submission') {
      const sub = rawPayload as unknown as TaskSubmission;
      const sid = sanitizeId(sub.id || binId.replace(/^BIN-SUB-/, ''));
      await setDoc(
        doc(db, 'submissions', sid),
        {
          ...rawPayload,
          id: sid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await patchRtdbNode(RTDB_PATHS.submissions(sub.id || sid), {
        deletedInRecycleBin: null,
      });
    } else if (item.kind === 'withdrawal') {
      const wd = rawPayload as unknown as WithdrawalRecord;
      const wid = sanitizeId(wd.id || binId.replace(/^BIN-WD-/, ''));
      await setDoc(
        doc(db, 'withdrawals', wid),
        {
          ...rawPayload,
          id: wid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await patchRtdbNode(RTDB_PATHS.withdrawals(wd.id || wid), {
        deletedInRecycleBin: null,
      });
    } else if (item.kind === 'payment_txn') {
      const tx = rawPayload as unknown as PaymentTransactionRecord;
      const txId = String(tx.id || binId.replace(/^BIN-PAY-/, ''));
      const delCache = readLocalCacheMap<number>(LS_PAYMENT_TXNS_DELETED);
      delete delCache[txId];
      writeLocalCacheMap(LS_PAYMENT_TXNS_DELETED, delCache);
      if (tx.userId && tx.userId !== 'gateway') {
        const restored = { ...rawPayload, id: txId, deletedInRecycleBin: false, updatedAtMs: Date.now() };
        const cache = readLocalCacheMap<Record<string, unknown>>(LS_PAYMENT_TXNS);
        cache[txId] = restored;
        writeLocalCacheMap(LS_PAYMENT_TXNS, cache);
        await Promise.all([
          rtdbRequestJson(`users/${tx.userId}/paymentTxns/${txId}`, 'PUT', restored),
          setDoc(
            doc(db, 'users', tx.userId, 'private', 'paymentTxns'),
            { items: { [txId]: restored }, updatedAt: serverTimestamp() },
            { merge: true }
          ).catch(() => {}),
        ]);
      }
      notifyPaymentTxnListeners();
    } else if (item.kind === 'buyer_order') {
      const ord = rawPayload as unknown as BuyerOrderRecord;
      const oid = String(ord.id || binId.replace(/^BIN-ORD-/, ''));
      const delCache = readLocalCacheMap<number>(LS_BUYER_ORDERS_DELETED);
      delete delCache[oid];
      writeLocalCacheMap(LS_BUYER_ORDERS_DELETED, delCache);
      const restored = { ...rawPayload, id: oid, updatedAtMs: Date.now() };
      const cache = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_ORDERS);
      cache[oid] = restored;
      writeLocalCacheMap(LS_BUYER_ORDERS, cache);
      await Promise.all([
        rtdbRequestJson(`buyerOrders/${oid}`, 'PUT', restored),
        setDoc(doc(db, 'buyerOrders', oid), { ...restored, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {}),
      ]);
      notifyBuyerSyncListeners();
    } else if (item.kind === 'payment_complaint') {
      const cmp = rawPayload as unknown as ComplaintTicket;
      const cid = String(cmp.id || binId.replace(/^BIN-CMP-/, ''));
      const restored = { ...rawPayload, id: cid };
      await Promise.all([
        rtdbRequestJson(`complaints/${cid}`, 'PUT', restored),
        setDoc(doc(db, 'complaints', cid), { ...restored, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {}),
      ]);
      notifyBuyerSyncListeners();
    }
    await deleteDoc(doc(db, 'recycleBin', binId));
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `recycleBin/${binId}`);
  }
}

export async function adminDeleteRecycleItemDoc(id: string) {
  const binId = sanitizeId(id);
  try {
    await deleteDoc(doc(db, 'recycleBin', binId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `recycleBin/${binId}`);
  }
}

export async function adminEmptyRecycleBinDoc(ids: string[]) {
  try {
    for (let i = 0; i < ids.length; i += 400) {
      const batch = writeBatch(db);
      for (const id of ids.slice(i, i + 400)) {
        batch.delete(doc(db, 'recycleBin', sanitizeId(id)));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'recycleBin/empty');
  }
}

export async function adminSyncOldRtdbPendingToFirestore(): Promise<{
  submissions: number;
  withdrawals: number;
}> {
  const token = await auth.currentUser?.getIdToken().catch(() => undefined);
  const authQ = token ? `?auth=${encodeURIComponent(token)}` : '';
  const base = 'https://onlineearning-cv-default-rtdb.asia-southeast1.firebasedatabase.app/earningPlatform';
  const [subRes, wdRes, fsSubSnap, fsWdSnap, binSnap] = await Promise.all([
    fetch(`${base}/submissions.json${authQ}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${base}/withdrawals.json${authQ}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    getDocs(query(collection(db, 'submissions'), limit(2000))),
    getDocs(query(collection(db, 'withdrawals'), limit(2000))),
    getDocs(query(collection(db, 'recycleBin'), limit(500))),
  ]);

  const existingSubIds = new Set(fsSubSnap.docs.map((d) => d.id));
  const existingWdIds = new Set(fsWdSnap.docs.map((d) => d.id));
  const binOriginalIds = new Set(
    binSnap.docs.map((d) => {
      const p = (d.data()?.payload || {}) as Record<string, unknown>;
      return String(p.id || d.id.replace(/^BIN-(SUB|WD)-/, ''));
    })
  );

  let syncedSubs = 0;
  let syncedWds = 0;
  const ops: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];

  if (subRes && typeof subRes === 'object' && !('error' in subRes)) {
    for (const [rawId, val] of Object.entries(subRes as Record<string, Record<string, unknown>>)) {
      if (!val || val.deletedInRecycleBin || binOriginalIds.has(rawId)) continue;
      const sid = sanitizeId(rawId);
      if (existingSubIds.has(sid) || existingSubIds.has(rawId)) continue;
      const mapped = mapSubmissionRecord(rawId, val);
      ops.push({
        ref: doc(db, 'submissions', sid),
        data: {
          ...mapped,
          id: rawId,
          rtdbSource: true,
          updatedAt: serverTimestamp(),
        },
      });
      syncedSubs++;
    }
  }

  if (wdRes && typeof wdRes === 'object' && !('error' in wdRes)) {
    for (const [rawId, val] of Object.entries(wdRes as Record<string, Record<string, unknown>>)) {
      if (!val || val.deletedInRecycleBin || binOriginalIds.has(rawId)) continue;
      const wid = sanitizeId(rawId);
      if (existingWdIds.has(wid) || existingWdIds.has(rawId)) continue;
      const mapped = mapWithdrawalRecord(rawId, val);
      ops.push({
        ref: doc(db, 'withdrawals', wid),
        data: {
          ...mapped,
          id: rawId,
          rtdbSource: true,
          updatedAt: serverTimestamp(),
        },
      });
      syncedWds++;
    }
  }

  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + 400)) {
      batch.set(op.ref, op.data, { merge: true });
    }
    await batch.commit();
  }

  return { submissions: syncedSubs, withdrawals: syncedWds };
}

export async function adminResolveComplaint(
  ticketId: string,
  reply: string,
  resolutionAction?: string
) {
  const patch = {
    status: 'Resolved',
    reply: clampStr(reply, 1000),
    ...(resolutionAction ? { resolutionAction: clampStr(resolutionAction, 60) } : {}),
  };
  const [rtOk, fsOk] = await Promise.all([
    rtdbRequestJson(`complaints/${ticketId}`, 'PATCH', patch),
    updateDoc(doc(db, 'complaints', ticketId), {
      ...patch,
      updatedAt: serverTimestamp(),
    })
      .then(() => true)
      .catch(() => false),
  ]);
  if (!rtOk && !fsOk) {
    throw new Error('Could not update complaint ticket.');
  }
  notifyBuyerSyncListeners();
}

export async function adminApproveAffiliateBatch(vid: AffiliateVideo) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'affiliateVideos', vid.id), {
    status: 'Approved',
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'users', vid.userId), {
    balance: increment(vid.payout),
    totalEarned: increment(vid.payout),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `affiliateVideos/${vid.id}`);
  }
}

export async function adminSaveTaskDoc(task: TaskDefinition) {
  const id = sanitizeId(task.id || `TASK-${Date.now()}`);
  try {
    await setDoc(doc(db, 'tasks', id), {
      id,
      code: task.code,
      title: clampStr(task.title, 120),
      category: clampStr(task.category, 60),
      rewardLabel: clampStr(task.rewardLabel || `₹${task.minReward}–₹${task.maxReward}`, 40),
      minReward: Math.max(0, Number(task.minReward || 0)),
      maxReward: Math.max(0, Number(task.maxReward || 0)),
      shortDesc: clampStr(task.shortDesc, 300),
      instructions: clampStr(task.instructions || '', 1500),
      actionUrl: clampStr(task.actionUrl || '', 400),
      proofLabel: clampStr(task.proofLabel || '', 120),
      requiresScreenshot: Boolean(task.requiresScreenshot),
      active: Boolean(task.active),
      steps: task.steps.slice(0, 12).map((s) => clampStr(s, 200)),
      createdLabel: task.createdAt || todayShort(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tasks/${id}`);
  }
}

export async function adminDeleteTaskDoc(id: string) {
  try {
    await deleteDoc(doc(db, 'tasks', sanitizeId(id)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `tasks/${id}`);
  }
}

export async function adminSaveWorkerDoc(worker: WorkerRecord) {
  const uid = sanitizeId(worker.uid || `WRK-${Date.now()}`);
  try {
    await setDoc(doc(db, 'workers', uid), {
      uid,
      name: clampStr(worker.name, 80),
      email: clampStr(worker.email, 160),
      role: clampStr(worker.role, 60),
      status: worker.status === 'inactive' ? 'inactive' : 'active',
      canFullInspect: Boolean(worker.canFullInspect),
      canViewUsers: Boolean(worker.canViewUsers),
      createdLabel: worker.createdAt || todayShort(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workers/${uid}`);
  }
}

export async function adminDeleteWorkerDoc(uid: string) {
  try {
    await deleteDoc(doc(db, 'workers', sanitizeId(uid)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `workers/${uid}`);
  }
}

export async function adminSaveSpecialConfig(cfg: SpecialTaskConfig) {
  try {
    await setDoc(doc(db, 'config', 'specialTaskConfig'), {
      app1: clampStr(cfg.app1, 300),
      app2: clampStr(cfg.app2, 300),
      tutorial: clampStr(cfg.tutorial, 300),
      adminPass: clampStr(cfg.adminPass, 120),
      tgChannel: clampStr(cfg.tgChannel, 300),
      tgGroup: clampStr(cfg.tgGroup, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'config/specialTaskConfig');
  }
}

export async function adminUpdateSpecialRequest(
  uid: string,
  patch: {
    status: SpecialTaskRequest['status'];
    assignedPassword?: string;
    assignedNumbers?: string[];
  }
) {
  try {
    await updateDoc(doc(db, 'specialTaskRequests', sanitizeId(uid)), {
      status: patch.status,
      ...(patch.assignedPassword !== undefined
        ? { assignedPassword: clampStr(patch.assignedPassword, 120) }
        : {}),
      ...(patch.assignedNumbers !== undefined
        ? { assignedNumbers: patch.assignedNumbers.slice(0, 100).map((n) => clampStr(n, 30)) }
        : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `specialTaskRequests/${uid}`);
  }
}

export async function adminSaveTelegramSettings(settings: TelegramSettings) {
  try {
    await setDoc(doc(db, 'config', 'telegramSettings'), {
      botToken: clampStr(settings.botToken, 200),
      channelUrl: clampStr(settings.channelUrl, 300),
      groupUrl: clampStr(settings.groupUrl, 300),
      forceJoin: Boolean(settings.forceJoin),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'config/telegramSettings');
  }
}

export async function adminAddNoticeDoc(payload: {
  category: NoticeCategory;
  title?: string;
  message: string;
  isNew: boolean;
}) {
  const id = sanitizeId(`nt_${Date.now()}`);
  try {
    await setDoc(doc(db, 'notices', id), {
      id,
      category: payload.category,
      date: todayShort(),
      ...(payload.title?.trim() ? { title: clampStr(payload.title, 100) } : {}),
      message: clampStr(payload.message, 400),
      isNew: payload.isNew,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `notices/${id}`);
  }
}

export async function adminDeleteNoticeDoc(id: string) {
  try {
    await deleteDoc(doc(db, 'notices', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `notices/${id}`);
  }
}

export async function adminSaveSettingsDoc(settings: AppSettings) {
  const siteLook = 'govt';
  const batch = writeBatch(db);
  batch.set(
    doc(db, 'settings', 'portal'),
    {
      appVersion: clampStr(settings.appVersion, 24),
      versionDate: clampStr(settings.versionDate, 40),
      withdrawalsEnabled: Boolean(settings.withdrawalsEnabled),
      maintenanceMode: Boolean(settings.maintenanceMode),
      minWithdrawal: Number(settings.minWithdrawal || 25),
      referralBonus: Number(settings.referralBonus ?? 2),
      signupBonus: Number(settings.signupBonus ?? 5),
      telegramBonus: Number(settings.telegramBonus ?? 3),
      versionEpoch: PORTAL_CONFIG.versionEpoch,
      siteLook,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  batch.set(
    doc(db, 'config', 'settings'),
    {
      siteLook,
      appVersion: clampStr(settings.appVersion, 24),
      withdrawalsEnabled: Boolean(settings.withdrawalsEnabled),
      maintenanceMode: Boolean(settings.maintenanceMode),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/portal');
  }
}

export async function adminSeedDefaultsToFirestore(): Promise<void> {
  const initial = createInitialState();
  const batch = writeBatch(db);
  batch.set(doc(db, 'settings', 'portal'), {
    ...initial.settings,
    siteLook: 'govt',
    updatedAt: serverTimestamp(),
  });
  for (const n of initial.notices.slice(0, 8)) {
    const id = sanitizeId(n.id);
    batch.set(doc(db, 'notices', id), {
      id,
      category: n.category,
      date: n.date,
      ...(n.title ? { title: n.title } : {}),
      message: n.message,
      isNew: Boolean(n.isNew),
      createdAt: serverTimestamp(),
    });
  }
  for (const t of initial.tasks.slice(0, 8)) {
    const id = sanitizeId(t.id);
    batch.set(doc(db, 'tasks', id), {
      ...t,
      id,
      createdLabel: todayShort(),
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'notices/seed');
  }
}

export async function adminPushApkVersionsToRtdb(
  userVersion: string,
  adminVersion: string,
  buyerVersion: string = PORTAL_CONFIG.buyerApkVersion
): Promise<{ firestoreOk: boolean; rtdbOk: boolean; rtdbStatus: number }> {
  let firestoreOk = false;
  try {
    await setDoc(
      doc(db, 'settings', 'portal'),
      {
        appVersion: clampStr(PORTAL_CONFIG.appVersion, 24),
        userApkVersion: clampStr(userVersion, 24),
        adminApkVersion: clampStr(adminVersion, 24),
        buyerApkVersion: clampStr(buyerVersion, 24),
        versionEpoch: PORTAL_CONFIG.versionEpoch,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    firestoreOk = true;
  } catch {
    firestoreOk = false;
  }

  const token = await auth.currentUser?.getIdToken();
  const q = token ? `?auth=${encodeURIComponent(token)}` : '';
  const base = 'https://onlineearning-cv-default-rtdb.asia-southeast1.firebasedatabase.app/earningPlatform';
  const [uRes, aRes, bRes] = await Promise.all([
    fetch(`${base}/appVersion.json${q}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: clampStr(userVersion, 24),
        versionEpoch: PORTAL_CONFIG.versionEpoch,
        apkUrl: `https://github.com/onlineearningcv/onlineearning/releases/download/latest-apk/OnlineEarning_${clampStr(userVersion, 24)}.apk`,
        notes: `Update ${clampStr(userVersion, 24)} available with Fixed Single-APK Updater, Bank 25% Tax Withdrawals, Live Face Check, Image Task & VPN Shield.`,
      }),
    }).catch(() => null),
    fetch(`${base}/adminAppVersion.json${q}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: clampStr(adminVersion, 24),
        versionEpoch: PORTAL_CONFIG.versionEpoch,
        apkUrl: `https://github.com/onlineearningcv/onlineearning/releases/download/latest-admin-apk/OnlineEarningAdmin_${clampStr(adminVersion, 24)}.apk`,
        notes: `Admin Update ${clampStr(adminVersion, 24)} available with 5-Face Aadhaar FaceRD Local Cache Match, Payment Recycle Bin & Full Re-Check.`,
      }),
    }).catch(() => null),
    fetch(`${base}/buyerAppVersion.json${q}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: clampStr(buyerVersion, 24),
        versionEpoch: PORTAL_CONFIG.versionEpoch,
        apkUrl: `https://github.com/onlineearningcv/onlineearning/releases/download/latest-buyer-apk/OnlineEarningBuyer_${clampStr(buyerVersion, 24)}.apk`,
        notes: `Buyer APK Update ${clampStr(buyerVersion, 24)} available with Razorpay-Style Checkout, Locked Profile & Change Password.`,
      }),
    }).catch(() => null),
  ]);
  return {
    firestoreOk,
    rtdbOk: Boolean(uRes?.ok && aRes?.ok && bRes?.ok),
    rtdbStatus: uRes?.status ?? 0,
  };
}

export const DEFAULT_ADMIN_BIOMETRIC_CONFIG: AdminBiometricConfig = {
  enforceOnLogin: false,
  requireMfs100Match: true,
  mfs100Fingers: [],
};

function parseMfsSamples(raw: unknown): Mfs100FingerSample[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const list: Mfs100FingerSample[] = raw
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    .map((x, idx) => ({
      shotNumber: (Number(x.shotNumber) === 2 ? 2 : Number(x.shotNumber) === 3 ? 3 : idx + 1) as 1 | 2 | 3,
      isoTemplate: String(x.isoTemplate || ''),
      ansiTemplate: x.ansiTemplate ? String(x.ansiTemplate) : undefined,
      cleanPngDataUrl: x.cleanPngDataUrl ? String(x.cleanPngDataUrl) : undefined,
      ridgeFeatureB64: String(x.ridgeFeatureB64 || ''),
      quality: Number(x.quality ?? 0) || 0,
      nfiq: x.nfiq !== undefined ? Number(x.nfiq) || 0 : undefined,
    }))
    .filter((s) => Boolean(s.isoTemplate));
  return list.length > 0 ? list.slice(0, 3) : undefined;
}

export async function submitTelegramJoinBonusClaim(
  user: UserAccount,
  telegramHandle: string,
  bonusAmount = 3
): Promise<'submitted' | 'already_claimed'> {
  const ref = doc(db, 'bonusClaims', `TG-${user.id}`);
  const snap = await getDoc(ref);
  if (snap.exists() && snap.data()?.status !== 'Rejected') {
    return 'already_claimed';
  }
  const safeAmt = Math.max(1, Math.min(50, Number(bonusAmount) || 3));
  await setDoc(ref, {
    userId: user.id,
    userName: clampStr(user.name, 80),
    ...(user.email ? { userEmail: clampStr(user.email, 160) } : {}),
    type: 'telegram_join',
    amount: safeAmt,
    telegramHandle: clampStr(telegramHandle, 80),
    note: 'Telegram Channel & Group Joining Bonus',
    status: 'Pending',
    createdAt: nowLabel(),
    createdAtServer: serverTimestamp(),
  });
  return 'submitted';
}

export async function submitSpinCollectBonusClaim(
  user: UserAccount,
  validReferrals: number
): Promise<string> {
  const id = sanitizeId(`SPIN-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`);
  await setDoc(doc(db, 'bonusClaims', id), {
    userId: user.id,
    userName: clampStr(user.name, 80),
    ...(user.email ? { userEmail: clampStr(user.email, 160) } : {}),
    type: 'spin_collect',
    amount: 100,
    note: `Spin & Win ₹100 Threshold Collection (${validReferrals} Valid Referrals)`,
    status: 'Pending',
    createdAt: nowLabel(),
    createdAtServer: serverTimestamp(),
  });
  return id;
}

export async function creditTelegramBindBonusDoc(
  user: UserAccount,
  payload: {
    telegramUserId: string;
    telegramUsername?: string;
    boundAt: string;
    lockSignature?: string;
  },
  bonusAmount = 5
): Promise<'credited' | 'already_credited' | 'pending_admin'> {
  const safeBonus = Math.max(1, Math.min(10, Number(bonusAmount || 5)));
  const claimId = sanitizeId(`TGBIND_${user.id}`);
  const userRef = doc(db, 'users', user.id);
  const claimRef = doc(db, 'bonusClaims', claimId);
  const label = nowLabel();

  try {
    let outcome: 'credited' | 'already_credited' = 'credited';
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(userRef);
      const uData = snap.exists() ? snap.data() || {} : {};
      if (uData.telegramBonusCredited === true) {
        outcome = 'already_credited';
        return;
      }
      const curBal = Number(uData.balance || 0);
      const curTot = Number(uData.totalEarned || 0);
      tx.set(
        userRef,
        {
          isTelegramVerified: true,
          telegramBound: true,
          telegramBonusCredited: true,
          telegramUserId: clampStr(payload.telegramUserId, 40),
          ...(payload.telegramUsername ? { telegramUsername: clampStr(payload.telegramUsername, 80) } : {}),
          telegramBoundAt: clampStr(payload.boundAt || new Date().toISOString(), 60),
          ...(payload.lockSignature ? { telegramBindSignature: clampStr(payload.lockSignature, 140) } : {}),
          balance: Number((curBal + safeBonus).toFixed(2)),
          totalEarned: Number((curTot + safeBonus).toFixed(2)),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      tx.set(claimRef, {
        id: claimId,
        userId: user.id,
        userName: clampStr(user.name, 80),
        ...(user.email ? { userEmail: clampStr(user.email, 160) } : {}),
        type: 'telegram_join',
        amount: safeBonus,
        telegramHandle: clampStr(
          payload.telegramUsername ? `@${payload.telegramUsername}` : payload.telegramUserId,
          80
        ),
        note: `Auto-Collected ₹${safeBonus} Telegram Bot Bind Bonus`,
        status: 'Credited',
        createdAt: label,
        reviewedAt: label,
        createdAtServer: serverTimestamp(),
      });
    });
    return outcome;
  } catch {
    // Fallback if live Firestore rules haven't deployed 1-time self-credit yet -> lock bind + create Pending claim for instant Admin auto-credit
    try {
      await updateDoc(userRef, {
        isTelegramVerified: true,
        telegramBound: true,
        telegramUserId: clampStr(payload.telegramUserId, 40),
        ...(payload.telegramUsername ? { telegramUsername: clampStr(payload.telegramUsername, 80) } : {}),
        telegramBoundAt: clampStr(payload.boundAt || new Date().toISOString(), 60),
        ...(payload.lockSignature ? { telegramBindSignature: clampStr(payload.lockSignature, 140) } : {}),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore if already locked
    }
    try {
      const existingClaim = await getDoc(claimRef);
      if (!existingClaim.exists()) {
        await setDoc(claimRef, {
          id: claimId,
          userId: user.id,
          userName: clampStr(user.name, 80),
          ...(user.email ? { userEmail: clampStr(user.email, 160) } : {}),
          type: 'telegram_join',
          amount: safeBonus,
          telegramHandle: clampStr(
            payload.telegramUsername ? `@${payload.telegramUsername}` : payload.telegramUserId,
            80
          ),
          note: `Telegram Bot Auto-Bind Bonus (₹${safeBonus})`,
          status: 'Pending',
          createdAt: label,
          createdAtServer: serverTimestamp(),
        });
      }
    } catch {
      // ignore
    }
    return 'pending_admin';
  }
}

export async function adminCreditTelegramBindBonusDoc(
  uid: string,
  payload: {
    userName?: string;
    userEmail?: string;
    telegramUserId: string;
    telegramUsername?: string;
    boundAt?: string;
    lockSignature?: string;
  },
  bonusAmount = 5
): Promise<boolean> {
  const safeBonus = Math.max(1, Math.min(10, Number(bonusAmount || 5)));
  const claimId = sanitizeId(`TGBIND_${uid}`);
  const userRef = doc(db, 'users', uid);
  const claimRef = doc(db, 'bonusClaims', claimId);
  const label = nowLabel();
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(userRef);
      if (!snap.exists()) return;
      const uData = snap.data() || {};
      if (uData.telegramBonusCredited === true) return;
      tx.update(userRef, {
        isTelegramVerified: true,
        telegramBound: true,
        telegramBonusCredited: true,
        telegramUserId: clampStr(payload.telegramUserId, 40),
        ...(payload.telegramUsername ? { telegramUsername: clampStr(payload.telegramUsername, 80) } : {}),
        ...(payload.boundAt ? { telegramBoundAt: clampStr(payload.boundAt, 60) } : {}),
        ...(payload.lockSignature ? { telegramBindSignature: clampStr(payload.lockSignature, 140) } : {}),
        balance: increment(safeBonus),
        totalEarned: increment(safeBonus),
        updatedAt: serverTimestamp(),
      });
      tx.set(
        claimRef,
        {
          id: claimId,
          userId: uid,
          userName: clampStr(payload.userName || String(uData.name || 'Member'), 80),
          ...(payload.userEmail || uData.email
            ? { userEmail: clampStr(payload.userEmail || String(uData.email || ''), 160) }
            : {}),
          type: 'telegram_join',
          amount: safeBonus,
          telegramHandle: clampStr(
            payload.telegramUsername ? `@${payload.telegramUsername}` : payload.telegramUserId,
            80
          ),
          note: `Auto-Collected ₹${safeBonus} Telegram Bot Bind Bonus`,
          status: 'Credited',
          createdAt: label,
          reviewedAt: label,
          createdAtServer: serverTimestamp(),
        },
        { merge: true }
      );
    });
      return true;
  } catch {
    return false;
  }
}

export async function adminCreditTelegramDepositDoc(payload: {
  uid: string;
  orderId: string;
  amount: number;
  utr?: string;
  transactionId?: string;
  userName?: string;
  userEmail?: string;
  paidAt?: string;
}): Promise<boolean> {
  const uid = String(payload.uid || '').trim();
  const orderId = String(payload.orderId || '').trim().toUpperCase();
  const safeAmt = Math.round(Math.min(50000, Math.max(0, Number(payload.amount || 0))) * 100) / 100;
  if (!uid || uid === 'gateway' || !orderId || safeAmt <= 0) return false;

  const claimId = sanitizeId(`TGPAY_${orderId}`);
  const txId = sanitizeId(`TXN_${orderId}`);
  const userRef = doc(db, 'users', uid);
  const claimRef = doc(db, 'bonusClaims', claimId);
  const label = payload.paidAt ? clampStr(payload.paidAt, 60) : nowLabel();

  try {
    let newlyCredited = false;
    let resolvedName = payload.userName || 'Member';
    let resolvedEmail = payload.userEmail || '';

    await runTransaction(db, async (tx) => {
      const [uSnap, cSnap] = await Promise.all([tx.get(userRef), tx.get(claimRef)]);
      if (!uSnap.exists()) return;
      const uData = uSnap.data() || {};
      resolvedName = String(payload.userName || uData.name || 'Member');
      resolvedEmail = String(payload.userEmail || uData.email || '');
      if (cSnap.exists()) return;

      tx.update(userRef, {
        balance: increment(safeAmt),
        totalEarned: increment(safeAmt),
        updatedAt: serverTimestamp(),
      });
      tx.set(
        claimRef,
        {
          id: claimId,
          userId: uid,
          userName: clampStr(resolvedName, 80),
          ...(resolvedEmail ? { userEmail: clampStr(resolvedEmail, 160) } : {}),
          type: 'telegram_join',
          amount: safeAmt,
          telegramHandle: clampStr(orderId, 80),
          note: `TG Bot UPI Payment Credited (${orderId}${payload.utr ? ` • UTR ${payload.utr}` : ''})`,
          status: 'Credited',
          createdAt: label,
          reviewedAt: label,
          createdAtServer: serverTimestamp(),
        },
        { merge: true }
      );
      newlyCredited = true;
    });

    if (newlyCredited) {
      await upsertPaymentTransactionDoc({
        id: txId,
        userId: uid,
        userName: resolvedName,
        userEmail: resolvedEmail,
        purpose: 'telegram_deposit',
        purposeLabel: `Telegram Bot UPI Add Money (${orderId})`,
        amount: safeAmt,
        status: 'Paid',
        method: 'FamApp Gateway (Telegram)',
        gatewayOrderId: orderId,
        gatewayTxId: payload.transactionId,
        utrNumber: payload.utr || payload.transactionId || orderId,
        paidAt: label,
        note: `Auto-added ₹${safeAmt} from Telegram Bot payment`,
      }).catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}

export async function adminResetTelegramBindDoc(uid: string): Promise<boolean> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      isTelegramVerified: false,
      telegramBound: false,
      telegramBonusCredited: false,
      telegramUserId: deleteField(),
      telegramUsername: deleteField(),
      telegramBoundAt: deleteField(),
      telegramBindSignature: deleteField(),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function bindTelegramProfileDoc(
  uid: string,
  payload: {
    telegramUserId: string;
    telegramUsername?: string;
    boundAt: string;
    lockSignature?: string;
  }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      isTelegramVerified: true,
      telegramBound: true,
      telegramUserId: clampStr(payload.telegramUserId, 40),
      ...(payload.telegramUsername ? { telegramUsername: clampStr(payload.telegramUsername, 80) } : {}),
      telegramBoundAt: clampStr(payload.boundAt, 60),
      ...(payload.lockSignature ? { telegramBindSignature: clampStr(payload.lockSignature, 140) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if already locked by immutable rule
  }
}

export async function syncBotGmailSubmissionDoc(payload: {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  submittedEmail: string;
  submittedPassword?: string;
  amount: number;
  telegramUserId?: string;
}): Promise<boolean> {
  const safeId = sanitizeId(payload.id);
  const safeAmt = Math.min(500, Math.max(1, Number(payload.amount || 14)));
  try {
    await setDoc(doc(db, 'submissions', safeId), {
      id: safeId,
      userId: payload.userId,
      userName: clampStr(payload.userName || 'Member', 80),
      userEmail: clampStr(payload.userEmail || '', 160),
      taskCode: 'smart_gmail',
      taskTitle: 'Fresh Gmail Account Creation (Telegram Bot)',
      proofSummary: clampStr(`${payload.submittedEmail} (via Telegram Bot)`, 240),
      submittedEmail: clampStr(payload.submittedEmail, 160),
      ...(payload.submittedPassword ? { submittedPassword: clampStr(payload.submittedPassword, 120) } : {}),
      submittedDeviceId: clampStr(`TGBOT-${payload.telegramUserId || 'VERIFIED'}`, 64),
      amount: safeAmt,
      status: 'Pending',
      submittedAt: nowLabel(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function saveStreakStateDoc(
  uid: string,
  streak: { currentStreak: number; longestStreak: number; lastCheckInDate: string; checkedDates: string[] }
): Promise<void> {
  await setDoc(
    doc(db, 'users', uid, 'private', 'activityStreak'),
    {
      currentStreak: Number(streak.currentStreak || 0),
      longestStreak: Number(streak.longestStreak || 0),
      lastCheckInDate: String(streak.lastCheckInDate || ''),
      checkedDates: Array.isArray(streak.checkedDates) ? streak.checkedDates.slice(-60) : [],
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  ).catch(() => {});
}

export function subscribeStreakStateDoc(
  uid: string,
  onData: (streak: { currentStreak: number; longestStreak: number; lastCheckInDate: string; checkedDates: string[] }) => void
) {
  return onSnapshot(
    doc(db, 'users', uid, 'private', 'activityStreak'),
    (snap) => {
      if (!snap.exists()) {
        onData({ currentStreak: 0, longestStreak: 0, lastCheckInDate: '', checkedDates: [] });
        return;
      }
      const x = snap.data() || {};
      onData({
        currentStreak: Number(x.currentStreak || 0),
        longestStreak: Number(x.longestStreak || 0),
        lastCheckInDate: String(x.lastCheckInDate || ''),
        checkedDates: Array.isArray(x.checkedDates) ? x.checkedDates.map(String) : [],
      });
    },
    () => {}
  );
}

export async function adminVerifyReferralBonusBatch(
  entry: ReferralEntry,
  approve: boolean
) {
  const refDoc = doc(db, 'referrals', entry.id);
  const stamp = nowLabel();
  const batch = writeBatch(db);
  if (!approve) {
    batch.update(refDoc, {
      bonusStatus: 'Rejected',
      verifiedAt: stamp,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return;
  }

  batch.update(refDoc, {
    bonusStatus: 'Credited',
    verifiedAt: stamp,
    updatedAt: serverTimestamp(),
  });
  const referrerUid = entry.level1Uid || entry.referrerId || '';
  if (referrerUid && entry.bonusAmount > 0) {
    batch.update(doc(db, 'users', referrerUid), {
      balance: increment(entry.bonusAmount),
      totalEarned: increment(entry.bonusAmount),
      activeReferrals: increment(1),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'bonusClaims', `REF-${entry.id}`), {
      userId: referrerUid,
      userName: clampStr(entry.name || 'Member', 80),
      ...(entry.email ? { userEmail: clampStr(entry.email, 160) } : {}),
      type: 'referral',
      amount: entry.bonusAmount,
      note: `Verified Referral Bonus for ${entry.name} (${entry.email || entry.phone || entry.id})`,
      status: 'Credited',
      createdAt: stamp,
      reviewedAt: stamp,
      createdAtServer: serverTimestamp(),
    });
  }
  await batch.commit();
}

export async function adminReviewBonusClaimBatch(
  claim: BonusClaimRecord,
  approve: boolean
) {
  const claimRef = doc(db, 'bonusClaims', claim.id);
  const stamp = nowLabel();
  const batch = writeBatch(db);
  batch.update(claimRef, {
    status: approve ? 'Credited' : 'Rejected',
    reviewedAt: stamp,
  });
  if (approve && claim.amount > 0 && claim.userId) {
    batch.update(doc(db, 'users', claim.userId), {
      balance: increment(claim.amount),
      totalEarned: increment(claim.amount),
      ...(claim.type === 'telegram_join' ? { isTelegramVerified: true } : {}),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

export async function adminGrantManualBonus(payload: {
  targetUser: UserAccount;
  amount: number;
  note: string;
}) {
  const safeAmt = Math.max(1, Math.min(5000, Math.round(payload.amount * 100) / 100));
  const id = `GIFT-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
  const stamp = nowLabel();
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', payload.targetUser.id), {
    balance: increment(safeAmt),
    totalEarned: increment(safeAmt),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'bonusClaims', id), {
    userId: payload.targetUser.id,
    userName: clampStr(payload.targetUser.name, 80),
    ...(payload.targetUser.email ? { userEmail: clampStr(payload.targetUser.email, 160) } : {}),
    type: 'admin_gift',
    amount: safeAmt,
    note: clampStr(payload.note || 'Admin Bonus Credit', 200),
    status: 'Credited',
    createdAt: stamp,
    reviewedAt: stamp,
    createdAtServer: serverTimestamp(),
  });
  await batch.commit();
  return id;
}

export function subscribeAdminBiometricConfig(
  onData: (cfg: AdminBiometricConfig, loaded: boolean) => void
) {
  return onSnapshot(
    doc(db, 'admins', 'biometricLock'),
    async (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_ADMIN_BIOMETRIC_CONFIG }, true);
        return;
      }
      const d = snap.data() as Record<string, unknown>;
      let rawMfs: unknown[] = [];
      if (d.encryptedVault) {
        const dec = await decryptAdminVaultJson<RegisteredMfs100Finger[]>(d.encryptedVault);
        if (Array.isArray(dec)) {
          rawMfs = dec;
        }
      }
      if (!rawMfs.length && Array.isArray(d.mfs100Fingers)) {
        rawMfs = d.mfs100Fingers;
      }
      const mfs100Fingers: RegisteredMfs100Finger[] = rawMfs
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((x) => ({
          id: String(x.id || ''),
          label: String(x.label || 'Finger Verification Scanner'),
          fingerSlotLabel: String(x.fingerSlotLabel || 'Right Thumb (Admin)'),
          serialNo: String(x.serialNo || ''),
          make: String(x.make || 'Biometric'),
          model: String(x.model || 'Scanner'),
          isoTemplate: String(x.isoTemplate || ''),
          ansiTemplate: x.ansiTemplate ? String(x.ansiTemplate) : undefined,
          previewPngDataUrl: x.previewPngDataUrl ? String(x.previewPngDataUrl) : undefined,
          ridgeFeatureB64: x.ridgeFeatureB64 ? String(x.ridgeFeatureB64) : undefined,
          samples: parseMfsSamples(x.samples),
          quality: Number(x.quality ?? 0) || 0,
          nfiq: x.nfiq !== undefined ? Number(x.nfiq) || 0 : undefined,
          registeredByEmail: x.registeredByEmail ? String(x.registeredByEmail) : undefined,
          registeredAt: String(x.registeredAt || ''),
          lastVerifiedAt: x.lastVerifiedAt ? String(x.lastVerifiedAt) : undefined,
        }))
        .filter((f) => Boolean(f.id && (f.isoTemplate || (f.samples && f.samples.length > 0))));

      onData(
        {
          enforceOnLogin: Boolean(d.enforceOnLogin && mfs100Fingers.length > 0),
          requireMfs100Match: mfs100Fingers.length > 0,
          mfs100Fingers,
          updatedAt: d.updatedAt ? formatTimestamp(d.updatedAt) : undefined,
          lastVerifiedAt: d.lastVerifiedAt ? formatTimestamp(d.lastVerifiedAt) : undefined,
          lastVerifiedDeviceSrno: d.lastVerifiedDeviceSrno ? String(d.lastVerifiedDeviceSrno) : undefined,
          lastVerifiedQuality: d.lastVerifiedQuality ? String(d.lastVerifiedQuality) : undefined,
        },
        true
      );
    },
    () => {
      onData({ ...DEFAULT_ADMIN_BIOMETRIC_CONFIG }, true);
    }
  );
}

function cleanMfsSamplesForFirestore(samples?: Mfs100FingerSample[]): Record<string, unknown>[] | undefined {
  if (!samples || !samples.length) return undefined;
  return samples.slice(0, 3).map((s, idx) => ({
    shotNumber: (s.shotNumber || idx + 1) as 1 | 2 | 3,
    isoTemplate: clampStr(s.isoTemplate, 12000),
    ridgeFeatureB64: clampStr(s.ridgeFeatureB64, 4000),
    quality: Math.max(0, Math.min(100, Number(s.quality) || 0)),
    ...(s.ansiTemplate ? { ansiTemplate: clampStr(s.ansiTemplate, 12000) } : {}),
    ...(s.cleanPngDataUrl ? { cleanPngDataUrl: clampStr(s.cleanPngDataUrl, 48000) } : {}),
    ...(s.nfiq !== undefined ? { nfiq: s.nfiq } : {}),
  }));
}

function cleanMfs100FingersForFirestore(
  fingers: RegisteredMfs100Finger[]
): Record<string, unknown>[] {
  return fingers.slice(0, 6).map((f) => {
    const cleanSamples = cleanMfsSamplesForFirestore(f.samples);
    return {
      id: f.id,
      label: clampStr(f.label, 80),
      fingerSlotLabel: clampStr(f.fingerSlotLabel, 60),
      serialNo: clampStr(f.serialNo, 80),
      make: clampStr(f.make, 40),
      model: clampStr(f.model, 40),
      isoTemplate: clampStr(f.isoTemplate, 12000),
      quality: Math.max(0, Math.min(100, Number(f.quality) || 0)),
      registeredAt: f.registeredAt,
      ...(f.ansiTemplate ? { ansiTemplate: clampStr(f.ansiTemplate, 12000) } : {}),
      ...(f.previewPngDataUrl ? { previewPngDataUrl: clampStr(f.previewPngDataUrl, 48000) } : {}),
      ...(f.ridgeFeatureB64 ? { ridgeFeatureB64: clampStr(f.ridgeFeatureB64, 4000) } : {}),
      ...(cleanSamples ? { samples: cleanSamples } : {}),
      ...(f.nfiq !== undefined ? { nfiq: f.nfiq } : {}),
      ...(f.registeredByEmail ? { registeredByEmail: clampStr(f.registeredByEmail, 120) } : {}),
      ...(f.lastVerifiedAt ? { lastVerifiedAt: f.lastVerifiedAt } : {}),
    };
  });
}

export async function saveAdminBiometricConfig(cfg: AdminBiometricConfig): Promise<void> {
  const safeMfsFingers = cleanMfs100FingersForFirestore(cfg.mfs100Fingers || []);
  const encryptedVault = await encryptAdminVaultJson(safeMfsFingers);
  const redactedMeta = safeMfsFingers.map((f) => ({
    id: f.id,
    label: f.label,
    fingerSlotLabel: f.fingerSlotLabel,
    serialNo: f.serialNo,
    quality: f.quality,
    registeredAt: f.registeredAt,
    ...(f.lastVerifiedAt ? { lastVerifiedAt: f.lastVerifiedAt } : {}),
  }));
  try {
    await setDoc(doc(db, 'admins', 'biometricLock'), {
      enforceOnLogin: Boolean(cfg.enforceOnLogin && safeMfsFingers.length > 0),
      devices: [],
      requireMfs100Match: safeMfsFingers.length > 0,
      encrypted: true,
      encryptedVault,
      // Plaintext templates stripped from document — metadata only
      mfs100Fingers: [],
      mfs100FingersMeta: redactedMeta,
      updatedAt: serverTimestamp(),
      ...(cfg.lastVerifiedAt ? { lastVerifiedAt: cfg.lastVerifiedAt } : {}),
      ...(cfg.lastVerifiedDeviceSrno ? { lastVerifiedDeviceSrno: clampStr(cfg.lastVerifiedDeviceSrno, 80) } : {}),
      ...(cfg.lastVerifiedQuality ? { lastVerifiedQuality: clampStr(cfg.lastVerifiedQuality, 20) } : {}),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'admins/biometricLock');
  }
}

export async function recordAdminBiometricUnlock(
  cfg: AdminBiometricConfig,
  serialNo: string,
  qualityPct: string,
  matchedMfsFingerId?: string | null
): Promise<void> {
  const stamp = nowLabel();
  const nextMfs = matchedMfsFingerId
    ? (cfg.mfs100Fingers || []).map((f) =>
        f.id === matchedMfsFingerId ? { ...f, lastVerifiedAt: stamp } : f
      )
    : cfg.mfs100Fingers || [];
  const safeMfs = cleanMfs100FingersForFirestore(nextMfs);
  const encryptedVault = await encryptAdminVaultJson(safeMfs);
  try {
    await setDoc(
      doc(db, 'admins', 'biometricLock'),
      {
        encrypted: true,
        encryptedVault,
        mfs100Fingers: [],
        lastVerifiedAt: stamp,
        ...(serialNo ? { lastVerifiedDeviceSrno: clampStr(serialNo, 80) } : {}),
        ...(qualityPct ? { lastVerifiedQuality: clampStr(qualityPct, 20) } : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'admins/biometricLock/unlock');
  }
}

/* ── Gmail Buyer System (Dual Firestore + RTDB Mirror so Quota/Rules never lose data) ── */
const RTDB_PLATFORM_BASE =
  'https://onlineearning-cv-default-rtdb.asia-southeast1.firebasedatabase.app/earningPlatform';
const LS_BUYER_PROFILES = 'oe_admin_buyer_profiles_v1';
const LS_BUYER_GMAILS = 'oe_admin_buyer_gmails_v1';
const LS_BUYER_UNASSIGNED = 'oe_buyer_unassigned_v1';
const LS_BUYER_DELETED = 'oe_buyer_deleted_v1';

const buyerListeners = new Set<() => void>();
function notifyBuyerSyncListeners() {
  buyerListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore
    }
  });
}

async function getRtdbAuthQuery(): Promise<string> {
  try {
    const token = await auth.currentUser?.getIdToken();
    return token ? `?auth=${encodeURIComponent(token)}` : '';
  } catch {
    return '';
  }
}

async function rtdbFetchJson<T>(pathSuffix: string): Promise<T | null> {
  try {
    const q = await getRtdbAuthQuery();
    const res = await fetch(`${RTDB_PLATFORM_BASE}/${pathSuffix}.json${q}`);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || (typeof data === 'object' && 'error' in data)) return null;
    return data as T;
  } catch {
    return null;
  }
}

async function rtdbRequestJson(
  pathSuffix: string,
  method: 'PUT' | 'PATCH' | 'DELETE',
  body?: unknown
): Promise<boolean> {
  try {
    const q = await getRtdbAuthQuery();
    const res = await fetch(`${RTDB_PLATFORM_BASE}/${pathSuffix}.json${q}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return res.ok;
  } catch {
    return false;
  }
}

function readLocalCacheMap<T>(key: string): Record<string, T> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeLocalCacheMap<T>(key: string, map: Record<string, T>): void {
  try {
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function mapBuyerProfileDoc(uid: string, x: Record<string, unknown>): BuyerProfile {
  const raw = String(x.status || 'Pending');
  const status: BuyerStatus =
    raw === 'Approved' || raw === 'Rejected' || raw === 'Revoked' ? raw : 'Pending';
  return {
    uid,
    userName: String(x.userName || 'Member'),
    userEmail: String(x.userEmail || ''),
    userPhone: String(x.userPhone || ''),
    status,
    pinConfigured: Boolean(x.pinConfigured && x.pinSalt && x.pinHash),
    pinSalt: x.pinSalt ? String(x.pinSalt) : undefined,
    pinHash: x.pinHash ? String(x.pinHash) : undefined,
    requestedAt: String(x.requestedAt || ''),
    approvedAt: x.approvedAt ? String(x.approvedAt) : undefined,
    approvedBy: x.approvedBy ? String(x.approvedBy) : undefined,
    note: x.note ? String(x.note) : undefined,
    adminNote: x.adminNote ? String(x.adminNote) : undefined,
    maxQuota: Number.isFinite(Number(x.maxQuota)) ? Number(x.maxQuota) : undefined,
    vaultPaused: Boolean(x.vaultPaused),
    assignedCount: Number(x.assignedCount ?? 0),
    faceRegistered: Boolean(x.faceRegistered),
    buyerFacePreview: x.buyerFacePreview ? String(x.buyerFacePreview) : undefined,
    buyerFaceSig: Array.isArray(x.buyerFaceSig) ? x.buyerFaceSig.map((n) => Number(n) || 0) : undefined,
    buyerFaceRegisteredAt: x.buyerFaceRegisteredAt ? String(x.buyerFaceRegisteredAt) : undefined,
    upgradeFeePaid: x.upgradeFeePaid !== undefined ? Boolean(x.upgradeFeePaid) : undefined,
    upgradeFeeAmount: x.upgradeFeeAmount !== undefined ? Number(x.upgradeFeeAmount) : undefined,
    upgradeGatewayOrderId: x.upgradeGatewayOrderId ? String(x.upgradeGatewayOrderId) : undefined,
    upgradeUtr: x.upgradeUtr ? String(x.upgradeUtr) : undefined,
    upgradeScreenshotUrl: x.upgradeScreenshotUrl ? String(x.upgradeScreenshotUrl) : undefined,
    adminOtpRequired: false,
    adminOtpVerified: true,
    adminOtpVerifiedAt: x.adminOtpVerifiedAt ? String(x.adminOtpVerifiedAt) : undefined,
    adminOtpCode: x.adminOtpCode ? String(x.adminOtpCode) : undefined,
    adminOtpHash: x.adminOtpHash ? String(x.adminOtpHash) : undefined,
    adminOtpSalt: x.adminOtpSalt ? String(x.adminOtpSalt) : undefined,
    updatedAtMs: x.updatedAtMs !== undefined ? Number(x.updatedAtMs) : undefined,
  };
}

export function subscribeBuyerProfile(
  uid: string,
  onData: (profile: BuyerProfile | null) => void
) {
  let active = true;
  let fsRaw: Record<string, unknown> | null = null;
  let rtdbRaw: Record<string, unknown> | null = null;

  const emit = () => {
    if (!active) return;
    const fsMs = Number(fsRaw?.updatedAtMs || 0);
    const rtMs = Number(rtdbRaw?.updatedAtMs || 0);
    const chosen = rtMs > fsMs ? rtdbRaw : fsRaw || rtdbRaw;
    if (!chosen) {
      const cached = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_PROFILES)[uid];
      onData(cached ? mapBuyerProfileDoc(uid, cached) : null);
      return;
    }
    const allCache = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_PROFILES);
    allCache[uid] = chosen;
    writeLocalCacheMap(LS_BUYER_PROFILES, allCache);
    onData(mapBuyerProfileDoc(uid, chosen));
  };

  const pullRtdb = () => {
    rtdbFetchJson<Record<string, unknown>>(`buyerProfiles/${uid}`).then((d) => {
      if (!active) return;
      if (d) {
        rtdbRaw = d;
        emit();
      }
    });
  };

  pullRtdb();
  const unsubFs = onSnapshot(
    doc(db, 'buyerProfiles', uid),
    (snap) => {
      fsRaw = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
      emit();
    },
    (err) => {
      warnFirestoreListenerError(err, OperationType.GET, `buyerProfiles/${uid}`);
      pullRtdb();
    }
  );
  buyerListeners.add(pullRtdb);
  return () => {
    active = false;
    buyerListeners.delete(pullRtdb);
    unsubFs();
  };
}

export function subscribeAllBuyerProfilesAdmin(onData: (items: BuyerProfile[]) => void) {
  let active = true;
  let fsMap: Record<string, Record<string, unknown>> = {};
  let rtdbMap: Record<string, Record<string, unknown>> = {};
  let deletedMap: Record<string, number> = readLocalCacheMap<number>(LS_BUYER_DELETED);

  const emit = () => {
    if (!active) return;
    const merged: Record<string, Record<string, unknown>> = {};
    const cached = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_PROFILES);
    if (Object.keys(fsMap).length === 0 && Object.keys(rtdbMap).length === 0) {
      const list = Object.entries(cached)
        .filter(([id, v]) => !(deletedMap[id] && deletedMap[id] >= Number(v.updatedAtMs || 0)))
        .map(([id, v]) => mapBuyerProfileDoc(id, v));
      if (list.length > 0) onData(list);
    }
    for (const [id, v] of Object.entries(rtdbMap)) merged[id] = v;
    for (const [id, v] of Object.entries(fsMap)) {
      const delMs = Number(deletedMap[id] || 0);
      const fsMs = Number(v.updatedAtMs || 0);
      if (delMs > 0 && delMs >= fsMs) continue;
      const prev = merged[id];
      const rtMs = Number(prev?.updatedAtMs || 0);
      if (!prev || fsMs >= rtMs) merged[id] = v;
    }
    writeLocalCacheMap(LS_BUYER_PROFILES, merged);
    onData(Object.entries(merged).map(([id, v]) => mapBuyerProfileDoc(id, v)));
  };

  const pullRtdb = () => {
    Promise.all([
      rtdbFetchJson<Record<string, Record<string, unknown>>>('buyerProfiles'),
      rtdbFetchJson<Record<string, number>>('buyerProfilesDeleted'),
    ]).then(([d, del]) => {
      if (!active) return;
      if (del && typeof del === 'object') {
        deletedMap = { ...deletedMap, ...del };
        writeLocalCacheMap(LS_BUYER_DELETED, deletedMap);
      }
      if (d === null) {
        rtdbMap = {};
        emit();
      } else if (typeof d === 'object') {
        rtdbMap = d;
        emit();
      }
    });
  };

  pullRtdb();
  const poll = window.setInterval(pullRtdb, 15000);
  const unsubFs = onSnapshot(
    query(collection(db, 'buyerProfiles'), limit(300)),
    (snap) => {
      const next: Record<string, Record<string, unknown>> = {};
      for (const d of snap.docs) next[d.id] = d.data() as Record<string, unknown>;
      fsMap = next;
      emit();
    },
    (err) => {
      warnFirestoreListenerError(err, OperationType.LIST, 'buyerProfiles/admin');
      pullRtdb();
    }
  );
  buyerListeners.add(pullRtdb);
  return () => {
    active = false;
    window.clearInterval(poll);
    buyerListeners.delete(pullRtdb);
    unsubFs();
  };
}

export function subscribeBuyerGmails(
  uid: string,
  isAdmin: boolean,
  onData: (items: BuyerGmailRecord[]) => void
) {
  let active = true;
  let fsMap: Record<string, Record<string, unknown>> = {};
  let rtdbMap: Record<string, Record<string, unknown>> = {};
  let unassignedMap: Record<string, number> = readLocalCacheMap<number>(LS_BUYER_UNASSIGNED);

  const toRecord = (id: string, x: Record<string, unknown>): BuyerGmailRecord => ({
    id,
    buyerUid: String(x.buyerUid || ''),
    submissionId: String(x.submissionId || ''),
    seqNo: Number(x.seqNo ?? 0),
    email: String(x.email || ''),
    password: String(x.password || ''),
    assignedAt: String(x.assignedAt || ''),
  });

  const emit = () => {
    if (!active) return;
    const merged: Record<string, Record<string, unknown>> = {};
    if (isAdmin && Object.keys(fsMap).length === 0 && Object.keys(rtdbMap).length === 0) {
      const cached = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_GMAILS);
      for (const [id, v] of Object.entries(cached)) {
        const uMs = Number(unassignedMap[id] || 0);
        if (uMs > 0 && uMs >= Number(v.updatedAtMs || 0)) continue;
        merged[id] = v;
      }
    }
    for (const [id, v] of Object.entries(rtdbMap)) {
      const uMs = Number(unassignedMap[id] || 0);
      if (uMs > 0 && uMs >= Number(v.updatedAtMs || 0)) continue;
      merged[id] = v;
    }
    for (const [id, v] of Object.entries(fsMap)) {
      const uMs = Number(unassignedMap[id] || 0);
      const fsMs = Number(v.updatedAtMs || 0);
      if (uMs > 0 && uMs >= fsMs) continue;
      const prev = merged[id];
      const rtMs = Number(prev?.updatedAtMs || 0);
      if (!prev || fsMs >= rtMs) merged[id] = v;
    }
    if (isAdmin) writeLocalCacheMap(LS_BUYER_GMAILS, merged);
    const list = Object.entries(merged)
      .map(([id, v]) => toRecord(id, v))
      .filter((g) => isAdmin || g.buyerUid === uid)
      .sort((a, b) => a.seqNo - b.seqNo);
    onData(list);
  };

  const pullRtdb = () => {
    const suffix = isAdmin
      ? 'buyerGmails'
      : `buyerGmails?orderBy="buyerUid"&equalTo="${encodeURIComponent(uid)}"`;
    const run = async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        const sep = suffix.includes('?') ? '&' : '?';
        const q = token ? `${sep}auth=${encodeURIComponent(token)}` : '';
        const qPlain = token ? `?auth=${encodeURIComponent(token)}` : '';
        const [resG, resU] = await Promise.all([
          fetch(`${RTDB_PLATFORM_BASE}/${suffix}.json${q}`),
          isAdmin ? fetch(`${RTDB_PLATFORM_BASE}/buyerUnassigned.json${qPlain}`) : Promise.resolve(null),
        ]);
        if (!active) return;
        if (resU && resU.ok) {
          const ud = await resU.json();
          if (ud && typeof ud === 'object' && !('error' in ud)) {
            unassignedMap = { ...unassignedMap, ...(ud as Record<string, number>) };
            writeLocalCacheMap(LS_BUYER_UNASSIGNED, unassignedMap);
          }
        }
        if (resG.ok) {
          const d = await resG.json();
          if (d === null) {
            rtdbMap = {};
            emit();
          } else if (typeof d === 'object' && !('error' in d)) {
            rtdbMap = d as Record<string, Record<string, unknown>>;
            emit();
          }
        }
      } catch {
        // ignore
      }
    };
    void run();
  };

  pullRtdb();
  const poll = window.setInterval(pullRtdb, 15000);
  const q = isAdmin
    ? query(collection(db, 'buyerGmails'), limit(1000))
    : query(collection(db, 'buyerGmails'), where('buyerUid', '==', uid), limit(500));

  const unsubFs = onSnapshot(
    q,
    (snap) => {
      const next: Record<string, Record<string, unknown>> = {};
      for (const d of snap.docs) next[d.id] = d.data() as Record<string, unknown>;
      fsMap = next;
      emit();
    },
    (err) => {
      warnFirestoreListenerError(err, OperationType.LIST, 'buyerGmails');
      pullRtdb();
    }
  );
  buyerListeners.add(pullRtdb);
  return () => {
    active = false;
    window.clearInterval(poll);
    buyerListeners.delete(pullRtdb);
    unsubFs();
  };
}

export async function requestBuyerUpgradeDoc(
  user: UserAccount,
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
): Promise<void> {
  const hasValidPin = /^\d{12}$/.test(pin12.trim());
  const { pinSalt, pinHash } = hasValidPin
    ? await createSalted12DigitPinHash(pin12.trim())
    : { pinSalt: '', pinHash: '' };
  const ms = Date.now();
  const feeAmount = Math.max(1, Number(feePayment?.feeAmount ?? 15));
  const rtdbBody = {
    uid: user.id,
    userName: clampStr(user.name, 80),
    userEmail: clampStr(user.email, 160),
    userPhone: clampStr(user.phone, 24),
    status: 'Pending',
    pinConfigured: hasValidPin,
    pinSalt,
    pinHash,
    upgradeFeePaid: Boolean(feePayment?.gatewayPaid || feePayment?.utrNumber),
    upgradeFeeAmount: feeAmount,
    upgradeGatewayOrderId: clampStr(feePayment?.gatewayOrderId || '', 64),
    upgradeUtr: clampStr(feePayment?.utrNumber || '', 64),
    upgradeScreenshotUrl: String(feePayment?.screenshotDataUrl || '').slice(0, 150000),
    adminOtpRequired: false,
    adminOtpVerified: true,
    requestedAt: nowLabel(),
    note: clampStr(note, 200),
    assignedCount: 0,
    updatedAtMs: ms,
  };
  const txnFallback = await upsertPaymentTransactionDoc({
    id: feePayment?.gatewayOrderId ? `TXN-${feePayment.gatewayOrderId}` : `TXN-UPG-${ms}`,
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    purpose: 'buyer_upgrade',
    purposeLabel: `Buyer Upgrade Fee (₹${feeAmount})`,
    amount: feeAmount,
    status: feePayment?.gatewayPaid ? 'Paid' : 'Pending',
    method: feePayment?.gatewayPaid ? 'FamApp Gateway' : 'Manual UPI + UTR',
    gatewayOrderId: feePayment?.gatewayOrderId,
    gatewayTxId: feePayment?.gatewayTxId,
    utrNumber: feePayment?.utrNumber,
    screenshotDataUrl: feePayment?.screenshotDataUrl,
    note: clampStr(note || 'Buyer Upgrade Fee Submitted', 200),
    ...(feePayment?.gatewayPaid ? { paidAt: nowLabel() } : {}),
  })
    .then(() => true)
    .catch(() => false);

  const [rtOk, fsOk] = await Promise.all([
    rtdbRequestJson(`buyerProfiles/${user.id}`, 'PUT', rtdbBody),
    hasValidPin
      ? setDoc(doc(db, 'buyerProfiles', user.id), { ...rtdbBody, updatedAt: serverTimestamp() })
          .then(() => true)
          .catch(() => false)
      : Promise.resolve(false),
  ]);
  if (!rtOk && !fsOk && !txnFallback) {
    throw new Error('Could not save buyer request (Firestore quota or database rules blocked).');
  }
  const cache = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_PROFILES);
  cache[user.id] = rtdbBody;
  writeLocalCacheMap(LS_BUYER_PROFILES, cache);
  notifyBuyerSyncListeners();
}

export async function adminReconcilePaidUpgradeDoc(payload: {
  uid: string;
  userName: string;
  userEmail: string;
  userPhone?: string;
  feeAmount: number;
  utrNumber?: string;
  gatewayOrderId?: string;
  screenshotDataUrl?: string;
  note?: string;
  requestedAt?: string;
}): Promise<void> {
  const uid = payload.uid;
  if (!uid || uid === 'gateway') return;
  const ms = Date.now();
  const patch: Record<string, unknown> = {
    uid,
    userName: clampStr(payload.userName || 'Buyer', 80),
    userEmail: clampStr(payload.userEmail || '', 160),
    userPhone: clampStr(payload.userPhone || '', 24),
    status: 'Pending',
    pinConfigured: false,
    upgradeFeePaid: true,
    upgradeFeeAmount: Math.max(1, Number(payload.feeAmount) || 15),
    upgradeGatewayOrderId: clampStr(payload.gatewayOrderId || '', 64),
    upgradeUtr: clampStr(payload.utrNumber || payload.gatewayOrderId || '', 64),
    ...(payload.screenshotDataUrl
      ? { upgradeScreenshotUrl: String(payload.screenshotDataUrl).slice(0, 150000) }
      : {}),
    adminOtpRequired: false,
    adminOtpVerified: true,
    requestedAt: payload.requestedAt || nowLabel(),
    note: clampStr(payload.note || '₹15 Upgrade Fee Auto-Detected (Gateway Paid)', 200),
    assignedCount: 0,
    updatedAtMs: ms,
  };
  await Promise.all([
    rtdbRequestJson('', 'PATCH', {
      [`buyerProfiles/${uid}`]: patch,
      [`buyerProfilesDeleted/${uid}`]: null,
    }),
    setDoc(doc(db, 'buyerProfiles', uid), { ...patch, updatedAt: serverTimestamp() }, { merge: true }).catch(
      () => {}
    ),
  ]);
  const delCache = readLocalCacheMap<number>(LS_BUYER_DELETED);
  delete delCache[uid];
  writeLocalCacheMap(LS_BUYER_DELETED, delCache);
  const cache = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_PROFILES);
  cache[uid] = { ...(cache[uid] || {}), ...patch };
  writeLocalCacheMap(LS_BUYER_PROFILES, cache);
  notifyBuyerSyncListeners();
}

export async function saveBuyer12DigitPinDoc(uid: string, pin12: string): Promise<void> {
  const { pinSalt, pinHash } = await createSalted12DigitPinHash(pin12);
  const patch = {
    pinConfigured: true,
    pinSalt,
    pinHash,
    updatedAtMs: Date.now(),
  };
  const [rtOk, fsOk] = await Promise.all([
    rtdbRequestJson(`buyerProfiles/${uid}`, 'PATCH', patch),
    updateDoc(doc(db, 'buyerProfiles', uid), { ...patch, updatedAt: serverTimestamp() })
      .then(() => true)
      .catch(() => false),
  ]);
  if (!rtOk && !fsOk) throw new Error('Could not save 12-digit buyer PIN.');
  const cache = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_PROFILES);
  cache[uid] = { ...(cache[uid] || { uid }), ...patch };
  writeLocalCacheMap(LS_BUYER_PROFILES, cache);
  notifyBuyerSyncListeners();
}

export async function adminReviewOrPromoteBuyerDoc(payload: {
  targetUser: { uid: string; name: string; email: string; phone: string };
  status: BuyerStatus;
  note?: string;
}): Promise<void> {
  const stamp = nowLabel();
  const ms = Date.now();
  const uid = payload.targetUser.uid;
  const cache = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_PROFILES);
  let existingData: Record<string, unknown> | null = cache[uid] || null;
  if (!existingData) {
    existingData = await rtdbFetchJson<Record<string, unknown>>(`buyerProfiles/${uid}`);
  }
  if (!existingData) {
    try {
      const snap = await getDoc(doc(db, 'buyerProfiles', uid));
      if (snap.exists()) existingData = snap.data() as Record<string, unknown>;
    } catch {
      // ignore if Firestore quota hit
    }
  }

  const otpPatch: Record<string, unknown> = {
    adminOtpRequired: false,
    adminOtpVerified: true,
  };

  const nextObj: Record<string, unknown> = existingData
    ? {
        ...existingData,
        ...otpPatch,
        uid,
        userName: existingData.userName || clampStr(payload.targetUser.name, 80),
        userEmail: existingData.userEmail || clampStr(payload.targetUser.email, 160),
        userPhone: existingData.userPhone || clampStr(payload.targetUser.phone, 24),
        status: payload.status,
        ...(payload.status === 'Approved' ? { approvedAt: stamp, approvedBy: ADMIN_EMAIL } : {}),
        ...(payload.note !== undefined ? { note: clampStr(payload.note, 200) } : {}),
        updatedAtMs: ms,
      }
    : {
        ...otpPatch,
        uid,
        userName: clampStr(payload.targetUser.name, 80),
        userEmail: clampStr(payload.targetUser.email, 160),
        userPhone: clampStr(payload.targetUser.phone, 24),
        status: payload.status,
        pinConfigured: false,
        requestedAt: stamp,
        ...(payload.status === 'Approved' ? { approvedAt: stamp, approvedBy: ADMIN_EMAIL } : {}),
        ...(payload.note ? { note: clampStr(payload.note, 200) } : {}),
        assignedCount: 0,
        updatedAtMs: ms,
      };

  const [rtOk, fsOk] = await Promise.all([
    rtdbRequestJson(`buyerProfiles/${uid}`, 'PATCH', nextObj),
    setDoc(doc(db, 'buyerProfiles', uid), { ...nextObj, updatedAt: serverTimestamp() }, { merge: true })
      .then(() => true)
      .catch(() => false),
  ]);
  if (!rtOk && !fsOk) {
    throw new Error('Buyer approve failed: Firestore quota full & RTDB rules not published.');
  }
  cache[uid] = nextObj;
  writeLocalCacheMap(LS_BUYER_PROFILES, cache);
  notifyBuyerSyncListeners();
}

export async function adminAssignGmailsToBuyerBatch(
  buyer: BuyerProfile,
  approvedGmails: TaskSubmission[],
  startSeq = 0
): Promise<number> {
  const eligible = approvedGmails.filter(
    (s) => s.status === 'Approved' && Boolean(s.submittedEmail)
  );
  if (!eligible.length) return 0;

  // Prefer Admin-hardened password from encrypted Admin Security Vault if one exists.
  const vaultPasswordMap: Record<string, string> = {};
  try {
    const rtVault = await rtdbFetchJson<Record<string, Record<string, unknown>>>('adminSecurity/gmailVault');
    const localVault = readLocalCacheMap<Record<string, unknown>>(LS_ADMIN_GMAIL_SECURITY);
    const mergedRaw: Record<string, Record<string, unknown>> = { ...localVault, ...(rtVault || {}) };
    await Promise.all(
      eligible.map(async (sub) => {
        const key = sanitizeId(sub.id);
        const envelope = mergedRaw[key] || mergedRaw[sub.id];
        if (envelope && typeof envelope === 'object' && 'encryptedVault' in envelope) {
          const dec = await decryptAdminVaultJson<AdminGmailSecurityRecord>(
            (envelope as Record<string, unknown>).encryptedVault
          );
          if (dec?.currentPassword) {
            vaultPasswordMap[sub.id] = dec.currentPassword;
          }
        }
      })
    );
  } catch {
    // Fallback cleanly to submittedPassword
  }

  const stamp = nowLabel();
  const ms = Date.now();
  let seq = startSeq;
  const rtdbPatch: Record<string, unknown> = {};
  const cacheGmails = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_GMAILS);
  const unassignedCache = readLocalCacheMap<number>(LS_BUYER_UNASSIGNED);

  const CHUNK_SIZE = 200;
  let fsOk = true;
  for (let i = 0; i < eligible.length; i += CHUNK_SIZE) {
    const chunk = eligible.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const sub of chunk) {
      seq += 1;
      const itemId = `BG-${buyer.uid}-${sub.id}`;
      const effectivePassword = vaultPasswordMap[sub.id] || sub.submittedPassword || '';
      const record = {
        buyerUid: buyer.uid,
        submissionId: sub.id,
        seqNo: seq,
        email: clampStr(sub.submittedEmail || '', 160),
        password: clampStr(effectivePassword, 120),
        assignedAt: stamp,
        updatedAtMs: ms,
      };
      rtdbPatch[`buyerGmails/${itemId}`] = record;
      rtdbPatch[`buyerUnassigned/${itemId}`] = null;
      delete unassignedCache[itemId];
      rtdbPatch[`submissions/${sub.id}/soldToBuyerUid`] = buyer.uid;
      rtdbPatch[`submissions/${sub.id}/soldToBuyerName`] = clampStr(buyer.userName, 80);
      rtdbPatch[`submissions/${sub.id}/soldAt`] = stamp;
      cacheGmails[itemId] = record;

      batch.set(doc(db, 'buyerGmails', itemId), { ...record, assignedAtServer: serverTimestamp() });
      batch.set(
        doc(db, 'submissions', sub.id),
        {
          soldToBuyerUid: buyer.uid,
          soldToBuyerName: clampStr(buyer.userName, 80),
          soldAt: stamp,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
    if (i + CHUNK_SIZE >= eligible.length) {
      rtdbPatch[`buyerProfiles/${buyer.uid}/assignedCount`] = seq;
      rtdbPatch[`buyerProfiles/${buyer.uid}/updatedAtMs`] = ms;
      batch.set(
        doc(db, 'buyerProfiles', buyer.uid),
        { assignedCount: seq, updatedAtMs: ms, updatedAt: serverTimestamp() },
        { merge: true }
      );
    }
    await batch.commit().catch(() => {
      fsOk = false;
    });
  }
  const rtOk = await rtdbRequestJson('', 'PATCH', rtdbPatch);
  if (!rtOk && !fsOk) {
    throw new Error('Could not assign Gmails (Firestore quota & RTDB rules blocked).');
  }
  writeLocalCacheMap(LS_BUYER_UNASSIGNED, unassignedCache);
  writeLocalCacheMap(LS_BUYER_GMAILS, cacheGmails);
  const cacheProfiles = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_PROFILES);
  if (cacheProfiles[buyer.uid]) {
    cacheProfiles[buyer.uid] = { ...cacheProfiles[buyer.uid], assignedCount: seq, updatedAtMs: ms };
    writeLocalCacheMap(LS_BUYER_PROFILES, cacheProfiles);
  }
  notifyBuyerSyncListeners();
  return eligible.length;
}

async function recalcBuyerAssignedCount(buyerUid: string): Promise<void> {
  const ms = Date.now();
  let count: number | null = null;
  try {
    const token = await auth.currentUser?.getIdToken();
    const q = token ? `&auth=${encodeURIComponent(token)}` : '';
    const res = await fetch(
      `${RTDB_PLATFORM_BASE}/buyerGmails.json?orderBy="buyerUid"&equalTo="${encodeURIComponent(buyerUid)}"${q}`
    );
    if (res.ok) {
      const data = await res.json();
      if (data && typeof data === 'object' && !('error' in data)) {
        count = Object.keys(data).length;
      } else if (data === null) {
        count = 0;
      }
    }
  } catch {
    // ignore
  }
  if (count === null) {
    try {
      const snap = await getDocs(query(collection(db, 'buyerGmails'), where('buyerUid', '==', buyerUid)));
      count = snap.size;
    } catch {
      return;
    }
  }
  await Promise.all([
    rtdbRequestJson(`buyerProfiles/${buyerUid}`, 'PATCH', { assignedCount: count, updatedAtMs: ms }),
    setDoc(
      doc(db, 'buyerProfiles', buyerUid),
      { assignedCount: count, updatedAtMs: ms, updatedAt: serverTimestamp() },
      { merge: true }
    ).catch(() => {}),
  ]);
  const cacheProfiles = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_PROFILES);
  if (cacheProfiles[buyerUid]) {
    cacheProfiles[buyerUid] = { ...cacheProfiles[buyerUid], assignedCount: count, updatedAtMs: ms };
    writeLocalCacheMap(LS_BUYER_PROFILES, cacheProfiles);
  }
}

export async function adminUnassignBuyerGmailBatch(item: BuyerGmailRecord): Promise<void> {
  const ms = Date.now();
  const rtdbPatch: Record<string, unknown> = {};
  rtdbPatch[`buyerGmails/${item.id}`] = null;
  rtdbPatch[`buyerUnassigned/${item.id}`] = ms;
  if (item.submissionId) {
    rtdbPatch[`submissions/${item.submissionId}/soldToBuyerUid`] = '';
    rtdbPatch[`submissions/${item.submissionId}/soldToBuyerName`] = '';
    rtdbPatch[`submissions/${item.submissionId}/soldAt`] = '';
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, 'buyerGmails', item.id));
  if (item.submissionId) {
    batch.set(
      doc(db, 'submissions', item.submissionId),
      {
        soldToBuyerUid: '',
        soldToBuyerName: '',
        soldAt: '',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }
  const [rtOk, fsOk] = await Promise.all([
    rtdbRequestJson('', 'PATCH', rtdbPatch),
    batch.commit().then(() => true).catch(() => false),
  ]);
  if (!rtOk && !fsOk) throw new Error('Could not unassign Gmail.');
  const unassignedCache = readLocalCacheMap<number>(LS_BUYER_UNASSIGNED);
  unassignedCache[item.id] = ms;
  writeLocalCacheMap(LS_BUYER_UNASSIGNED, unassignedCache);
  const cacheGmails = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_GMAILS);
  delete cacheGmails[item.id];
  writeLocalCacheMap(LS_BUYER_GMAILS, cacheGmails);
  if (item.buyerUid) {
    await recalcBuyerAssignedCount(item.buyerUid);
  }
  notifyBuyerSyncListeners();
}

export async function adminBulkUnassignBuyerGmailsBatch(
  items: BuyerGmailRecord[]
): Promise<number> {
  if (!items.length) return 0;
  const ms = Date.now();
  const CHUNK_SIZE = 200;
  const touchedBuyers = new Set<string>();
  const rtdbPatch: Record<string, unknown> = {};
  const cacheGmails = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_GMAILS);
  const unassignedCache = readLocalCacheMap<number>(LS_BUYER_UNASSIGNED);
  let fsOk = true;

  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const chunk = items.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const item of chunk) {
      if (item.buyerUid) touchedBuyers.add(item.buyerUid);
      rtdbPatch[`buyerGmails/${item.id}`] = null;
      rtdbPatch[`buyerUnassigned/${item.id}`] = ms;
      unassignedCache[item.id] = ms;
      delete cacheGmails[item.id];
      batch.delete(doc(db, 'buyerGmails', item.id));
      if (item.submissionId) {
        rtdbPatch[`submissions/${item.submissionId}/soldToBuyerUid`] = '';
        rtdbPatch[`submissions/${item.submissionId}/soldToBuyerName`] = '';
        rtdbPatch[`submissions/${item.submissionId}/soldAt`] = '';
        batch.set(
          doc(db, 'submissions', item.submissionId),
          {
            soldToBuyerUid: '',
            soldToBuyerName: '',
            soldAt: '',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
    }
    await batch.commit().catch(() => {
      fsOk = false;
    });
  }
  const rtOk = await rtdbRequestJson('', 'PATCH', rtdbPatch);
  if (!rtOk && !fsOk) throw new Error('Bulk unassign failed.');
  writeLocalCacheMap(LS_BUYER_UNASSIGNED, unassignedCache);
  writeLocalCacheMap(LS_BUYER_GMAILS, cacheGmails);
  for (const uid of touchedBuyers) {
    await recalcBuyerAssignedCount(uid);
  }
  notifyBuyerSyncListeners();
  return items.length;
}

export async function adminTransferBuyerGmailsBatch(
  items: BuyerGmailRecord[],
  toBuyer: BuyerProfile,
  startSeq = 0
): Promise<number> {
  if (!items.length) return 0;
  const stamp = nowLabel();
  const ms = Date.now();
  let seq = startSeq;
  const CHUNK_SIZE = 160;
  const sourceUids = new Set<string>();
  const rtdbPatch: Record<string, unknown> = {};
  const cacheGmails = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_GMAILS);
  const unassignedCache = readLocalCacheMap<number>(LS_BUYER_UNASSIGNED);
  let fsOk = true;

  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const chunk = items.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const item of chunk) {
      if (item.buyerUid === toBuyer.uid) continue;
      if (item.buyerUid) sourceUids.add(item.buyerUid);
      seq += 1;
      const newItemId = item.submissionId
        ? `BG-${toBuyer.uid}-${item.submissionId}`
        : `BG-${toBuyer.uid}-${Date.now()}-${seq}`;
      const record = {
        buyerUid: toBuyer.uid,
        submissionId: item.submissionId || '',
        seqNo: seq,
        email: clampStr(item.email, 160),
        password: clampStr(item.password, 120),
        assignedAt: stamp,
        updatedAtMs: ms,
      };
      rtdbPatch[`buyerGmails/${item.id}`] = null;
      rtdbPatch[`buyerUnassigned/${item.id}`] = ms;
      rtdbPatch[`buyerGmails/${newItemId}`] = record;
      rtdbPatch[`buyerUnassigned/${newItemId}`] = null;
      unassignedCache[item.id] = ms;
      delete unassignedCache[newItemId];
      delete cacheGmails[item.id];
      cacheGmails[newItemId] = record;

      batch.delete(doc(db, 'buyerGmails', item.id));
      batch.set(doc(db, 'buyerGmails', newItemId), { ...record, assignedAtServer: serverTimestamp() });
      if (item.submissionId) {
        rtdbPatch[`submissions/${item.submissionId}/soldToBuyerUid`] = toBuyer.uid;
        rtdbPatch[`submissions/${item.submissionId}/soldToBuyerName`] = clampStr(toBuyer.userName, 80);
        rtdbPatch[`submissions/${item.submissionId}/soldAt`] = stamp;
        batch.set(
          doc(db, 'submissions', item.submissionId),
          {
            soldToBuyerUid: toBuyer.uid,
            soldToBuyerName: clampStr(toBuyer.userName, 80),
            soldAt: stamp,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
    }
    await batch.commit().catch(() => {
      fsOk = false;
    });
  }
  const rtOk = await rtdbRequestJson('', 'PATCH', rtdbPatch);
  if (!rtOk && !fsOk) throw new Error('Transfer failed.');
  writeLocalCacheMap(LS_BUYER_UNASSIGNED, unassignedCache);
  writeLocalCacheMap(LS_BUYER_GMAILS, cacheGmails);
  await recalcBuyerAssignedCount(toBuyer.uid);
  for (const uid of sourceUids) {
    await recalcBuyerAssignedCount(uid);
  }
  notifyBuyerSyncListeners();
  return items.length;
}

export async function adminUpdateBuyerControlsDoc(
  uid: string,
  patch: {
    status?: BuyerStatus;
    maxQuota?: number;
    vaultPaused?: boolean;
    adminNote?: string;
    resetPin?: boolean;
    resetFace?: boolean;
  }
): Promise<void> {
  const ms = Date.now();
  const payload: Record<string, unknown> = {
    updatedAtMs: ms,
  };
  if (patch.status !== undefined) {
    payload.status = patch.status;
    if (patch.status === 'Approved') {
      payload.approvedAt = nowLabel();
      payload.approvedBy = ADMIN_EMAIL;
    }
  }
  if (patch.maxQuota !== undefined) {
    payload.maxQuota = Math.max(0, Math.floor(Number(patch.maxQuota) || 0));
  }
  if (patch.vaultPaused !== undefined) {
    payload.vaultPaused = Boolean(patch.vaultPaused);
  }
  if (patch.adminNote !== undefined) {
    payload.adminNote = clampStr(patch.adminNote, 240);
  }
  if (patch.resetPin) {
    payload.pinConfigured = false;
    payload.pinSalt = '';
    payload.pinHash = '';
  }
  if (patch.resetFace) {
    payload.faceRegistered = false;
    payload.buyerFacePreview = '';
    payload.buyerFaceSig = [];
    payload.buyerFaceRegisteredAt = '';
  }
  const [rtOk, fsOk] = await Promise.all([
    rtdbRequestJson(`buyerProfiles/${uid}`, 'PATCH', payload),
    setDoc(doc(db, 'buyerProfiles', uid), { ...payload, updatedAt: serverTimestamp() }, { merge: true })
      .then(() => true)
      .catch(() => false),
  ]);
  if (!rtOk && !fsOk) throw new Error('Could not update buyer controls.');
  const cache = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_PROFILES);
  cache[uid] = { ...(cache[uid] || { uid }), ...payload };
  writeLocalCacheMap(LS_BUYER_PROFILES, cache);
  notifyBuyerSyncListeners();
}

export async function adminDeleteBuyerProfileDoc(
  uid: string,
  assignedItems: BuyerGmailRecord[]
): Promise<void> {
  const ms = Date.now();
  const ownItems = assignedItems.filter((g) => g.buyerUid === uid);
  if (ownItems.length > 0) {
    await adminBulkUnassignBuyerGmailsBatch(ownItems);
  }
  const [rtOk, fsOk] = await Promise.all([
    rtdbRequestJson('', 'PATCH', {
      [`buyerProfiles/${uid}`]: null,
      [`buyerProfilesDeleted/${uid}`]: ms,
    }),
    deleteDoc(doc(db, 'buyerProfiles', uid)).then(() => true).catch(() => false),
  ]);
  if (!rtOk && !fsOk) throw new Error('Could not delete buyer profile.');
  const delCache = readLocalCacheMap<number>(LS_BUYER_DELETED);
  delCache[uid] = ms;
  writeLocalCacheMap(LS_BUYER_DELETED, delCache);
  const cache = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_PROFILES);
  delete cache[uid];
  writeLocalCacheMap(LS_BUYER_PROFILES, cache);
  notifyBuyerSyncListeners();
}

export async function adminRegenerateBuyerOtpDoc(uid: string): Promise<string> {
  const code6 = String(Math.floor(100000 + Math.random() * 900000));
  const { pinSalt, pinHash } = await createSalted12DigitPinHash(code6);
  const ms = Date.now();
  const patch = {
    adminOtpRequired: true,
    adminOtpVerified: false,
    adminOtpVerifiedAt: '',
    adminOtpCode: code6,
    adminOtpSalt: pinSalt,
    adminOtpHash: pinHash,
    updatedAtMs: ms,
  };
  const [rtOk, fsOk] = await Promise.all([
    rtdbRequestJson(`buyerProfiles/${uid}`, 'PATCH', patch),
    setDoc(doc(db, 'buyerProfiles', uid), { ...patch, updatedAt: serverTimestamp() }, { merge: true })
      .then(() => true)
      .catch(() => false),
  ]);
  if (!rtOk && !fsOk) throw new Error('Could not generate 1-Time Admin Verification Code.');
  const cache = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_PROFILES);
  cache[uid] = { ...(cache[uid] || { uid }), ...patch };
  writeLocalCacheMap(LS_BUYER_PROFILES, cache);
  notifyBuyerSyncListeners();
  return code6;
}

export async function verifyBuyerOneTimeAdminCodeDoc(
  uid: string,
  enteredCode: string,
  profile: BuyerProfile
): Promise<boolean> {
  const clean = enteredCode.trim();
  if (!clean) return false;
  let valid = false;
  if (profile.adminOtpSalt && profile.adminOtpHash) {
    valid = await verifySalted12DigitPinHash(clean, profile.adminOtpSalt, profile.adminOtpHash);
  }
  if (!valid && profile.adminOtpCode && clean === profile.adminOtpCode.trim()) {
    valid = true;
  }
  if (!valid) return false;

  const ms = Date.now();
  const stamp = nowLabel();
  const consumePatch = {
    adminOtpRequired: false,
    adminOtpVerified: true,
    adminOtpVerifiedAt: stamp,
    adminOtpCode: '',
    adminOtpSalt: '',
    adminOtpHash: '',
    updatedAtMs: ms,
  };
  const [rtOk, fsOk] = await Promise.all([
    rtdbRequestJson(`buyerProfiles/${uid}`, 'PATCH', consumePatch),
    setDoc(
      doc(db, 'buyerProfiles', uid),
      { ...consumePatch, updatedAt: serverTimestamp() },
      { merge: true }
    )
      .then(() => true)
      .catch(() => false),
  ]);
  if (!rtOk && !fsOk) throw new Error('Could not verify code cleanly. Please retry.');
  const cache = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_PROFILES);
  cache[uid] = { ...(cache[uid] || { uid }), ...consumePatch };
  writeLocalCacheMap(LS_BUYER_PROFILES, cache);
  notifyBuyerSyncListeners();
  return true;
}

export async function adminDeleteMultipleBuyersDoc(
  buyers: BuyerProfile[],
  allBuyerGmails: BuyerGmailRecord[]
): Promise<number> {
  if (!buyers.length) return 0;
  const uidSet = new Set(buyers.map((b) => b.uid));
  const ownGmails = allBuyerGmails.filter((g) => uidSet.has(g.buyerUid));
  if (ownGmails.length > 0) {
    await adminBulkUnassignBuyerGmailsBatch(ownGmails);
  }
  const ms = Date.now();
  const rtdbPatch: Record<string, unknown> = {};
  const delCache = readLocalCacheMap<number>(LS_BUYER_DELETED);
  const cache = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_PROFILES);

  for (const b of buyers) {
    rtdbPatch[`buyerProfiles/${b.uid}`] = null;
    rtdbPatch[`buyerProfilesDeleted/${b.uid}`] = ms;
    delCache[b.uid] = ms;
    delete cache[b.uid];
  }
  const rtOk = await rtdbRequestJson('', 'PATCH', rtdbPatch);
  let fsOk = true;
  await Promise.all(
    buyers.map((b) =>
      deleteDoc(doc(db, 'buyerProfiles', b.uid)).catch(() => {
        fsOk = false;
      })
    )
  );
  if (!rtOk && !fsOk) throw new Error('Could not delete buyer profiles.');
  writeLocalCacheMap(LS_BUYER_DELETED, delCache);
  writeLocalCacheMap(LS_BUYER_PROFILES, cache);
  notifyBuyerSyncListeners();
  return buyers.length;
}

/* ── Buyer Store Pricing & Payment Proof Orders (Dual RTDB + Firestore) ── */
const LS_BUYER_STORE_CFG = 'oe_buyer_store_cfg_v1';
const LS_BUYER_ORDERS = 'oe_buyer_orders_v1';
const LS_BUYER_ORDERS_DELETED = 'oe_buyer_orders_deleted_v1';

export const DEFAULT_BUYER_STORE_CONFIG: BuyerStoreConfig = {
  unitPriceInr: 25,
  upgradeFeeInr: 15,
  minOrderQty: 1,
  maxOrderQty: 500,
  upiId: '8544253547@fam',
  payeeName: 'Sunny121521',
  paymentNote: 'Click Pay Now to generate your Live Auto-Verify UPI QR & verify via instant auto-match or 12-digit UTR (manual payment is disabled).',
  bankDetails: '',
  gatewayUrl: 'https://onlineearning-portal.onrender.com',
  gatewayEnabled: true,
};

function mapBuyerStoreConfig(x: Record<string, unknown> | null | undefined): BuyerStoreConfig {
  if (!x) return { ...DEFAULT_BUYER_STORE_CONFIG };
  const rawGw = x.gatewayUrl !== undefined ? String(x.gatewayUrl).trim() : '';
  const resolvedGw =
    !rawGw || rawGw.includes('localhost') || rawGw.includes('127.0.0.1')
      ? DEFAULT_BUYER_STORE_CONFIG.gatewayUrl
      : rawGw;
  const updatedMs = Number(x.updatedAtMs || 0);
  // Migrate legacy default minOrderQty=5 saved before v1.3.1 -> minOrderQty=1
  const resolvedMinQty =
    updatedMs < 1798632000000 ? 1 : Math.max(1, Number(x.minOrderQty ?? 1));
  const rawNote = x.paymentNote !== undefined ? String(x.paymentNote) : '';
  const resolvedNote =
    !rawNote || /upload screenshot/i.test(rawNote)
      ? DEFAULT_BUYER_STORE_CONFIG.paymentNote
      : rawNote;
  return {
    unitPriceInr: Math.max(1, Number(x.unitPriceInr ?? DEFAULT_BUYER_STORE_CONFIG.unitPriceInr)),
    upgradeFeeInr: Math.max(1, Number(x.upgradeFeeInr ?? DEFAULT_BUYER_STORE_CONFIG.upgradeFeeInr ?? 15)),
    minOrderQty: resolvedMinQty,
    maxOrderQty: Math.max(1, Number(x.maxOrderQty ?? DEFAULT_BUYER_STORE_CONFIG.maxOrderQty)),
    upiId: String(x.upiId ?? DEFAULT_BUYER_STORE_CONFIG.upiId),
    payeeName: String(x.payeeName ?? DEFAULT_BUYER_STORE_CONFIG.payeeName),
    paymentNote: resolvedNote,
    bankDetails: x.bankDetails ? String(x.bankDetails) : '',
    gatewayUrl: resolvedGw,
    gatewayEnabled: x.gatewayEnabled !== undefined ? Boolean(x.gatewayEnabled) : true,
    updatedAtMs: Number(x.updatedAtMs || 0),
  };
}

function mapBuyerOrderDoc(id: string, x: Record<string, unknown>): BuyerOrderRecord {
  const st = String(x.status || 'Pending');
  const status: BuyerOrderStatus = st === 'Approved' || st === 'Rejected' ? st : 'Pending';
  return {
    id,
    buyerUid: String(x.buyerUid || ''),
    buyerName: String(x.buyerName || 'Buyer'),
    buyerEmail: String(x.buyerEmail || ''),
    buyerPhone: String(x.buyerPhone || ''),
    qtyRequested: Math.max(1, Number(x.qtyRequested ?? 1)),
    unitPriceInr: Math.max(1, Number(x.unitPriceInr ?? 1)),
    totalPaidInr: Math.max(1, Number(x.totalPaidInr ?? 1)),
    utrNumber: String(x.utrNumber || ''),
    screenshotDataUrl: String(x.screenshotDataUrl || ''),
    gatewayOrderId: x.gatewayOrderId ? String(x.gatewayOrderId) : undefined,
    gatewayTxId: x.gatewayTxId ? String(x.gatewayTxId) : undefined,
    gatewayPaid: Boolean(x.gatewayPaid),
    note: x.note ? String(x.note) : undefined,
    status,
    assignedCount: x.assignedCount !== undefined ? Number(x.assignedCount) : undefined,
    adminRemark: x.adminRemark ? String(x.adminRemark) : undefined,
    createdAt: String(x.createdAt || ''),
    reviewedAt: x.reviewedAt ? String(x.reviewedAt) : undefined,
    updatedAtMs: Number(x.updatedAtMs || 0),
  };
}

export function subscribeBuyerStoreConfig(onData: (cfg: BuyerStoreConfig) => void) {
  let active = true;
  let fsData: Record<string, unknown> | null = null;
  let rtData: Record<string, unknown> | null = null;

  try {
    const raw = localStorage.getItem(LS_BUYER_STORE_CFG);
    if (raw) onData(mapBuyerStoreConfig(JSON.parse(raw) as Record<string, unknown>));
  } catch {
    // ignore
  }

  const emit = () => {
    if (!active) return;
    const fsMs = Number(fsData?.updatedAtMs || 0);
    const rtMs = Number(rtData?.updatedAtMs || 0);
    const chosen = rtMs > fsMs ? rtData : fsData || rtData;
    const cfg = mapBuyerStoreConfig(chosen);
    try {
      localStorage.setItem(LS_BUYER_STORE_CFG, JSON.stringify(cfg));
    } catch {
      // ignore
    }
    onData(cfg);
  };

  const pullRtdb = () => {
    rtdbFetchJson<Record<string, unknown>>('buyerStoreConfig').then((d) => {
      if (!active) return;
      if (d) {
        rtData = d;
        emit();
      }
    });
  };

  pullRtdb();
  const unsubFs = onSnapshot(
    doc(db, 'config', 'buyerStore'),
    (snap) => {
      fsData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
      emit();
    },
    (err) => {
      warnFirestoreListenerError(err, OperationType.GET, 'config/buyerStore');
      pullRtdb();
    }
  );
  buyerListeners.add(pullRtdb);
  return () => {
    active = false;
    buyerListeners.delete(pullRtdb);
    unsubFs();
  };
}

export async function adminSaveBuyerStoreConfig(cfg: BuyerStoreConfig): Promise<void> {
  const payload = {
    unitPriceInr: Math.max(1, Math.round(Number(cfg.unitPriceInr) || 25)),
    upgradeFeeInr: Math.max(1, Math.round(Number(cfg.upgradeFeeInr) || 15)),
    minOrderQty: Math.max(1, Math.floor(Number(cfg.minOrderQty) || 1)),
    maxOrderQty: Math.max(1, Math.floor(Number(cfg.maxOrderQty) || 500)),
    upiId: clampStr(cfg.upiId, 120),
    payeeName: clampStr(cfg.payeeName, 80),
    paymentNote: clampStr(cfg.paymentNote || '', 240),
    bankDetails: clampStr(cfg.bankDetails || '', 240),
    gatewayUrl: clampStr(cfg.gatewayUrl || '', 240),
    gatewayEnabled: Boolean(cfg.gatewayEnabled),
    updatedAtMs: Date.now(),
  };
  const [rtOk, fsOk] = await Promise.all([
    rtdbRequestJson('buyerStoreConfig', 'PUT', payload),
    setDoc(doc(db, 'config', 'buyerStore'), { ...payload, updatedAt: serverTimestamp() }, { merge: true })
      .then(() => true)
      .catch(() => false),
  ]);
  if (!rtOk && !fsOk) throw new Error('Could not save buyer store payment settings.');
  try {
    localStorage.setItem(LS_BUYER_STORE_CFG, JSON.stringify(payload));
  } catch {
    // ignore
  }
  notifyBuyerSyncListeners();
}

export function subscribeBuyerOrders(
  uid: string,
  isAdmin: boolean,
  onData: (items: BuyerOrderRecord[]) => void
) {
  let active = true;
  let fsMap: Record<string, Record<string, unknown>> = {};
  let rtdbMap: Record<string, Record<string, unknown>> = {};
  let delMap: Record<string, number> = readLocalCacheMap<number>(LS_BUYER_ORDERS_DELETED);

  const emit = () => {
    if (!active) return;
    const merged: Record<string, Record<string, unknown>> = {};
    if (isAdmin && Object.keys(fsMap).length === 0 && Object.keys(rtdbMap).length === 0) {
      const cached = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_ORDERS);
      for (const [id, v] of Object.entries(cached)) {
        const dMs = Number(delMap[id] || 0);
        if (dMs > 0 && dMs >= Number(v.updatedAtMs || 0)) continue;
        merged[id] = v;
      }
    }
    for (const [id, v] of Object.entries(rtdbMap)) {
      const dMs = Number(delMap[id] || 0);
      if (dMs > 0 && dMs >= Number(v.updatedAtMs || 0)) continue;
      merged[id] = v;
    }
    for (const [id, v] of Object.entries(fsMap)) {
      const dMs = Number(delMap[id] || 0);
      const fsMs = Number(v.updatedAtMs || 0);
      if (dMs > 0 && dMs >= fsMs) continue;
      const prev = merged[id];
      const rtMs = Number(prev?.updatedAtMs || 0);
      if (!prev || fsMs >= rtMs) merged[id] = v;
    }
    if (isAdmin) writeLocalCacheMap(LS_BUYER_ORDERS, merged);
    const list = Object.entries(merged)
      .map(([id, v]) => mapBuyerOrderDoc(id, v))
      .filter((o) => isAdmin || o.buyerUid === uid)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    onData(list);
  };

  const pullRtdb = () => {
    const suffix = isAdmin
      ? 'buyerOrders'
      : `buyerOrders?orderBy="buyerUid"&equalTo="${encodeURIComponent(uid)}"`;
    const run = async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        const sep = suffix.includes('?') ? '&' : '?';
        const q = token ? `${sep}auth=${encodeURIComponent(token)}` : '';
        const res = await fetch(`${RTDB_PLATFORM_BASE}/${suffix}.json${q}`);
        if (!res.ok || !active) return;
        const d = await res.json();
        if (d === null) {
          rtdbMap = {};
          emit();
        } else if (typeof d === 'object' && !('error' in d)) {
          rtdbMap = d as Record<string, Record<string, unknown>>;
          emit();
        }
      } catch {
        // ignore
      }
    };
    void run();
  };

  pullRtdb();
  const poll = window.setInterval(pullRtdb, 15000);
  const q = isAdmin
    ? query(collection(db, 'buyerOrders'), limit(300))
    : query(collection(db, 'buyerOrders'), where('buyerUid', '==', uid), limit(100));

  const unsubFs = onSnapshot(
    q,
    (snap) => {
      const next: Record<string, Record<string, unknown>> = {};
      for (const d of snap.docs) next[d.id] = d.data() as Record<string, unknown>;
      fsMap = next;
      emit();
    },
    (err) => {
      warnFirestoreListenerError(err, OperationType.LIST, 'buyerOrders');
      pullRtdb();
    }
  );
  buyerListeners.add(pullRtdb);
  return () => {
    active = false;
    window.clearInterval(poll);
    buyerListeners.delete(pullRtdb);
    unsubFs();
  };
}

export async function submitBuyerOrderDoc(payload: {
  user: Pick<UserAccount, 'id' | 'name' | 'email' | 'phone'>;
  qtyRequested: number;
  unitPriceInr: number;
  utrNumber: string;
  screenshotDataUrl: string;
  gatewayOrderId?: string;
  gatewayTxId?: string;
  gatewayPaid?: boolean;
  note?: string;
}): Promise<void> {
  const ms = Date.now();
  const qty = Math.max(1, Math.floor(payload.qtyRequested));
  const unitPrice = Math.max(1, Number(payload.unitPriceInr));
  const totalPaid = Math.round(qty * unitPrice);
  const id = `ORD-${ms}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const docBody = {
    buyerUid: payload.user.id,
    buyerName: clampStr(payload.user.name, 80),
    buyerEmail: clampStr(payload.user.email, 160),
    buyerPhone: clampStr(payload.user.phone, 24),
    qtyRequested: qty,
    unitPriceInr: unitPrice,
    totalPaidInr: totalPaid,
    utrNumber: clampStr(payload.utrNumber, 64),
    screenshotDataUrl: payload.screenshotDataUrl
      ? String(payload.screenshotDataUrl).slice(0, 180000)
      : payload.gatewayPaid
      ? `gateway://auto-verified/${clampStr(payload.gatewayOrderId || id, 40)}`
      : '',
    gatewayOrderId: clampStr(payload.gatewayOrderId || '', 64),
    gatewayTxId: clampStr(payload.gatewayTxId || '', 64),
    gatewayPaid: Boolean(payload.gatewayPaid),
    note: clampStr(payload.note || '', 200),
    status: 'Pending',
    createdAt: nowLabel(),
    updatedAtMs: ms,
  };
  const [rtOk, fsOk] = await Promise.all([
    rtdbRequestJson(`buyerOrders/${id}`, 'PUT', docBody),
    setDoc(doc(db, 'buyerOrders', id), { ...docBody, createdAtServer: serverTimestamp() })
      .then(() => true)
      .catch(() => false),
  ]);
  if (!rtOk && !fsOk) {
    throw new Error('Order submit failed (check Firebase rules / connection).');
  }
  const cache = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_ORDERS);
  cache[id] = docBody;
  writeLocalCacheMap(LS_BUYER_ORDERS, cache);
  notifyBuyerSyncListeners();
}

export async function adminApproveBuyerOrderAndAssignBatch(payload: {
  order: BuyerOrderRecord;
  buyerProfile: BuyerProfile;
  poolGmailsToAssign: TaskSubmission[];
  startSeq: number;
  adminRemark?: string;
}): Promise<number> {
  const assignedCount = await adminAssignGmailsToBuyerBatch(
    payload.buyerProfile,
    payload.poolGmailsToAssign,
    payload.startSeq
  );
  const ms = Date.now();
  const patch = {
    status: 'Approved',
    assignedCount,
    reviewedAt: nowLabel(),
    adminRemark: clampStr(
      payload.adminRemark || `Payment verified ✅ ${assignedCount} Gmail(s) assigned`,
      200
    ),
    updatedAtMs: ms,
  };
  await Promise.all([
    rtdbRequestJson(`buyerOrders/${payload.order.id}`, 'PATCH', patch),
    setDoc(
      doc(db, 'buyerOrders', payload.order.id),
      { ...patch, updatedAt: serverTimestamp() },
      { merge: true }
    ).catch(() => {}),
  ]);
  const cache = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_ORDERS);
  cache[payload.order.id] = { ...(cache[payload.order.id] || { id: payload.order.id }), ...patch };
  writeLocalCacheMap(LS_BUYER_ORDERS, cache);
  notifyBuyerSyncListeners();
  return assignedCount;
}

export async function adminRejectBuyerOrderDoc(
  orderId: string,
  adminRemark: string
): Promise<void> {
  const ms = Date.now();
  const patch = {
    status: 'Rejected',
    reviewedAt: nowLabel(),
    adminRemark: clampStr(adminRemark || 'Payment screenshot not verified by Admin', 200),
    updatedAtMs: ms,
  };
  const [rtOk, fsOk] = await Promise.all([
    rtdbRequestJson(`buyerOrders/${orderId}`, 'PATCH', patch),
    setDoc(
      doc(db, 'buyerOrders', orderId),
      { ...patch, updatedAt: serverTimestamp() },
      { merge: true }
    )
      .then(() => true)
      .catch(() => false),
  ]);
  if (!rtOk && !fsOk) throw new Error('Could not reject buyer order.');
  const cache = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_ORDERS);
  cache[orderId] = { ...(cache[orderId] || { id: orderId }), ...patch };
  writeLocalCacheMap(LS_BUYER_ORDERS, cache);
  notifyBuyerSyncListeners();
}

export async function adminDeleteBuyerOrderDoc(orderId: string): Promise<void> {
  const ms = Date.now();
  const [rtOk, fsOk] = await Promise.all([
    rtdbRequestJson(`buyerOrders/${orderId}`, 'DELETE'),
    deleteDoc(doc(db, 'buyerOrders', orderId)).then(() => true).catch(() => false),
  ]);
  if (!rtOk && !fsOk) throw new Error('Could not delete buyer order.');
  const delCache = readLocalCacheMap<number>(LS_BUYER_ORDERS_DELETED);
  delCache[orderId] = ms;
  writeLocalCacheMap(LS_BUYER_ORDERS_DELETED, delCache);
  const cache = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_ORDERS);
  delete cache[orderId];
  writeLocalCacheMap(LS_BUYER_ORDERS, cache);
  notifyBuyerSyncListeners();
}

// ----------------------------------------------------------------------------
// Unified Payment Transactions Ledger (Records ALL attempts: Paid, Failed,
// Expired, Cancelled, Pending, Refunded — visible on User & Admin sides!)
// Uses existing user-writable paths:
//   RTDB: earningPlatform/users/{uid}/paymentTxns/{txId}
//   Firestore: users/{uid}/private/paymentTxns (items map)
// ----------------------------------------------------------------------------
const LS_PAYMENT_TXNS = 'oe_payment_txns_v1';
const LS_PAYMENT_TXNS_DELETED = 'oe_payment_txns_del_v1';
const paymentTxnListeners = new Set<() => void>();
export function notifyPaymentTxnListeners() {
  paymentTxnListeners.forEach((fn) => fn());
}

function mapPaymentTxnRecord(id: string, x: Record<string, unknown>): PaymentTransactionRecord {
  const st = String(x.status || 'Pending');
  const status: PaymentTxnStatus =
    st === 'Paid' || st === 'Failed' || st === 'Expired' || st === 'Cancelled' || st === 'Refunded'
      ? st
      : 'Pending';
  const pur = String(x.purpose || 'other');
  const purpose: PaymentTxnPurpose =
    pur === 'buyer_upgrade' ||
    pur === 'gmail_order' ||
    pur === 'mobile_recharge' ||
    pur === 'telegram_deposit' ||
    pur === 'gateway_test'
      ? pur
      : 'other';
  return {
    id,
    userId: String(x.userId || ''),
    userName: String(x.userName || 'Member'),
    userEmail: String(x.userEmail || ''),
    purpose,
    purposeLabel: String(x.purposeLabel || 'Payment'),
    amount: Number(x.amount ?? 0),
    status,
    method: String(x.method || 'FamApp UPI'),
    gatewayOrderId: x.gatewayOrderId ? String(x.gatewayOrderId) : undefined,
    gatewayTxId: x.gatewayTxId ? String(x.gatewayTxId) : undefined,
    utrNumber: x.utrNumber ? String(x.utrNumber) : undefined,
    screenshotDataUrl: x.screenshotDataUrl ? String(x.screenshotDataUrl) : undefined,
    note: x.note ? String(x.note) : undefined,
    paymentSignature: x.paymentSignature ? String(x.paymentSignature) : undefined,
    recheckedAt: x.recheckedAt ? String(x.recheckedAt) : undefined,
    createdAt: String(x.createdAt || ''),
    paidAt: x.paidAt ? String(x.paidAt) : undefined,
    updatedAtMs: Number(x.updatedAtMs || 0),
  };
}

export async function upsertPaymentTransactionDoc(
  tx: Omit<PaymentTransactionRecord, 'createdAt' | 'updatedAtMs'> & {
    createdAt?: string;
    updatedAtMs?: number;
  }
): Promise<PaymentTransactionRecord> {
  const id = sanitizeId(tx.id);
  const ms = tx.updatedAtMs || Date.now();
  const createdAt = tx.createdAt || nowLabel();
  const record: PaymentTransactionRecord = {
    id,
    userId: tx.userId,
    userName: clampStr(tx.userName, 80),
    userEmail: clampStr(tx.userEmail, 160),
    purpose: tx.purpose,
    purposeLabel: clampStr(tx.purposeLabel, 100),
    amount: Math.round((Number(tx.amount) || 0) * 100) / 100,
    status: tx.status,
    method: clampStr(tx.method, 60),
    ...(tx.gatewayOrderId ? { gatewayOrderId: clampStr(tx.gatewayOrderId, 64) } : {}),
    ...(tx.gatewayTxId ? { gatewayTxId: clampStr(tx.gatewayTxId, 64) } : {}),
    ...(tx.utrNumber ? { utrNumber: clampStr(tx.utrNumber, 64) } : {}),
    ...(tx.screenshotDataUrl ? { screenshotDataUrl: String(tx.screenshotDataUrl).slice(0, 140000) } : {}),
    ...(tx.note ? { note: clampStr(tx.note, 220) } : {}),
    ...(tx.paymentSignature ? { paymentSignature: clampStr(tx.paymentSignature, 128) } : {}),
    ...(tx.recheckedAt ? { recheckedAt: clampStr(tx.recheckedAt, 60) } : {}),
    createdAt,
    ...(tx.paidAt ? { paidAt: clampStr(tx.paidAt, 60) } : {}),
    updatedAtMs: ms,
  };

  const cache = readLocalCacheMap<Record<string, unknown>>(LS_PAYMENT_TXNS);
  cache[id] = record as unknown as Record<string, unknown>;
  writeLocalCacheMap(LS_PAYMENT_TXNS, cache);
  notifyPaymentTxnListeners();

  await Promise.all([
    rtdbRequestJson(`users/${tx.userId}/paymentTxns/${id}`, 'PUT', record),
    setDoc(
      doc(db, 'users', tx.userId, 'private', 'paymentTxns'),
      {
        items: { [id]: record },
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch(() => {}),
  ]);
  return record;
}

export async function adminUpdatePaymentTransactionDoc(
  userId: string,
  txId: string,
  patch: Partial<
    Pick<
      PaymentTransactionRecord,
      'status' | 'utrNumber' | 'note' | 'paidAt' | 'gatewayTxId' | 'paymentSignature' | 'recheckedAt'
    >
  >
): Promise<void> {
  const ms = Date.now();
  const payload: Record<string, unknown> = {
    ...patch,
    updatedAtMs: ms,
  };
  if (patch.status === 'Paid' && !patch.paidAt) {
    payload.paidAt = nowLabel();
  }
  const cache = readLocalCacheMap<Record<string, unknown>>(LS_PAYMENT_TXNS);
  const next = { ...(cache[txId] || { id: txId, userId }), ...payload };
  cache[txId] = next;
  writeLocalCacheMap(LS_PAYMENT_TXNS, cache);
  notifyPaymentTxnListeners();

  await Promise.all([
    rtdbRequestJson(`users/${userId}/paymentTxns/${txId}`, 'PATCH', payload),
    setDoc(
      doc(db, 'users', userId, 'private', 'paymentTxns'),
      {
        items: { [txId]: next },
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch(() => {}),
  ]);
}

export async function adminDeletePaymentTransactionDoc(userId: string, txId: string): Promise<void> {
  const ms = Date.now();
  const delCache = readLocalCacheMap<number>(LS_PAYMENT_TXNS_DELETED);
  delCache[txId] = ms;
  writeLocalCacheMap(LS_PAYMENT_TXNS_DELETED, delCache);
  const cache = readLocalCacheMap<Record<string, unknown>>(LS_PAYMENT_TXNS);
  delete cache[txId];
  writeLocalCacheMap(LS_PAYMENT_TXNS, cache);
  notifyPaymentTxnListeners();

  await Promise.all([
    rtdbRequestJson(`users/${userId}/paymentTxns/${txId}`, 'DELETE'),
    setDoc(
      doc(db, 'users', userId, 'private', 'paymentTxns'),
      {
        items: { [txId]: { id: txId, userId, deletedInRecycleBin: true, updatedAtMs: ms } },
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch(() => {}),
  ]);
}

export async function adminDeletePermanentPaymentTxnDoc(tx: PaymentTransactionRecord): Promise<void> {
  if (tx.userId && tx.userId !== 'gateway') {
    await adminDeletePaymentTransactionDoc(tx.userId, tx.id);
  }
}

export function subscribePaymentTransactions(
  uid: string,
  isAdmin: boolean,
  onData: (items: PaymentTransactionRecord[]) => void
) {
  let active = true;
  let fsMap: Record<string, Record<string, unknown>> = {};
  let rtdbMap: Record<string, Record<string, unknown>> = {};

  const emit = () => {
    if (!active) return;
    const delMap = readLocalCacheMap<number>(LS_PAYMENT_TXNS_DELETED);
    const merged: Record<string, Record<string, unknown>> = {};
    const localCache = readLocalCacheMap<Record<string, unknown>>(LS_PAYMENT_TXNS);

    for (const [id, v] of Object.entries(localCache)) {
      if (v.deletedInRecycleBin) continue;
      if (delMap[id] && delMap[id] >= Number(v.updatedAtMs || 0)) continue;
      if (isAdmin || String(v.userId || '') === uid) merged[id] = v;
    }
    for (const [id, v] of Object.entries(rtdbMap)) {
      if (v.deletedInRecycleBin) continue;
      if (delMap[id] && delMap[id] >= Number(v.updatedAtMs || 0)) continue;
      const curMs = Number(merged[id]?.updatedAtMs || 0);
      if (!merged[id] || Number(v.updatedAtMs || 0) >= curMs) merged[id] = v;
    }
    for (const [id, v] of Object.entries(fsMap)) {
      if (v.deletedInRecycleBin) {
        delete merged[id];
        continue;
      }
      if (delMap[id] && delMap[id] >= Number(v.updatedAtMs || 0)) continue;
      const curMs = Number(merged[id]?.updatedAtMs || 0);
      if (!merged[id] || Number(v.updatedAtMs || 0) >= curMs) merged[id] = v;
    }
    writeLocalCacheMap(LS_PAYMENT_TXNS, merged);
    const list = Object.entries(merged)
      .map(([id, v]) => mapPaymentTxnRecord(id, v))
      .filter((t) => isAdmin || t.userId === uid)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    onData(list);
  };

  const pullRtdb = () => {
    const run = async () => {
      try {
        if (isAdmin) {
          const allUsers = await rtdbFetchJson<Record<string, Record<string, unknown>>>('users');
          if (!active || !allUsers) return;
          const flat: Record<string, Record<string, unknown>> = {};
          for (const [uId, uData] of Object.entries(allUsers)) {
            const pMap = uData?.paymentTxns as Record<string, Record<string, unknown>> | undefined;
            if (!pMap || typeof pMap !== 'object') continue;
            for (const [txId, txVal] of Object.entries(pMap)) {
              if (txVal && typeof txVal === 'object') {
                flat[txId] = { ...txVal, userId: txVal.userId || uId };
              }
            }
          }
          rtdbMap = flat;
          emit();
        } else {
          const pMap = await rtdbFetchJson<Record<string, Record<string, unknown>>>(`users/${uid}/paymentTxns`);
          if (!active || !pMap) return;
          rtdbMap = pMap;
          emit();
        }
      } catch {
        // ignore
      }
    };
    void run();
  };

  emit();
  pullRtdb();
  const poll = window.setInterval(pullRtdb, 15000);

  let unsubFs = () => {};
  if (isAdmin) {
    // One-time Firestore private/paymentTxns sweep per admin mount so transactions written to Firestore-only are never missed
    void (async () => {
      try {
        const usersSnap = await getDocs(query(collection(db, 'users'), limit(120)));
        if (!active) return;
        const docs = await Promise.all(
          usersSnap.docs.map((ud) =>
            getDoc(doc(db, 'users', ud.id, 'private', 'paymentTxns'))
              .then((ps) => ({ uId: ud.id, ps }))
              .catch(() => null)
          )
        );
        if (!active) return;
        const nextFs: Record<string, Record<string, unknown>> = {};
        for (const item of docs) {
          if (!item || !item.ps.exists()) continue;
          const map = item.ps.data()?.items as Record<string, Record<string, unknown>> | undefined;
          if (!map || typeof map !== 'object') continue;
          for (const [txId, txVal] of Object.entries(map)) {
            if (txVal && typeof txVal === 'object') {
              nextFs[txId] = { ...txVal, userId: txVal.userId || item.uId };
            }
          }
        }
        fsMap = nextFs;
        emit();
      } catch {
        // fallback cleanly to RTDB
      }
    })();
  } else {
    unsubFs = onSnapshot(
      doc(db, 'users', uid, 'private', 'paymentTxns'),
      (snap) => {
        const data = snap.exists() ? (snap.data()?.items as Record<string, Record<string, unknown>> | undefined) : undefined;
        fsMap = data && typeof data === 'object' ? data : {};
        emit();
      },
      () => pullRtdb()
    );
  }
  paymentTxnListeners.add(pullRtdb);
  return () => {
    active = false;
    window.clearInterval(poll);
    paymentTxnListeners.delete(pullRtdb);
    unsubFs();
  };
}

export async function submitBuyerFeedbackDoc(
  user: UserAccount,
  payload: { rating: number; tags: string[]; comment: string }
): Promise<BuyerFeedbackEntry> {
  const id = sanitizeId(`FB-${Date.now()}`);
  const entry: BuyerFeedbackEntry = {
    id,
    userId: user.id,
    userName: clampStr(user.name, 80),
    userEmail: clampStr(user.email, 160),
    rating: Math.max(1, Math.min(5, Math.round(Number(payload.rating) || 5))),
    tags: Array.isArray(payload.tags) ? payload.tags.slice(0, 8).map((t) => clampStr(t, 40)) : [],
    comment: clampStr(payload.comment, 500),
    createdAt: nowLabel(),
  };

  await setDoc(
    doc(db, 'users', user.id, 'private', 'buyerFeedback'),
    {
      items: { [id]: entry },
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // Mirror summary into contactMessages so Admin sees Buyer Feedback immediately
  await setDoc(doc(db, 'contactMessages', id), {
    id,
    name: clampStr(user.name, 80),
    email: clampStr(user.email || `${user.id}@onlineearning.local`, 160),
    subject: `Buyer Feedback (${entry.rating}/5 Stars)`,
    message: `${entry.comment}${entry.tags.length ? `\nTags: ${entry.tags.join(', ')}` : ''}`,
    createdLabel: entry.createdAt,
    createdAt: serverTimestamp(),
  }).catch(() => {});

  return entry;
}

export function subscribeBuyerFeedbackForUser(
  uid: string,
  onData: (items: BuyerFeedbackEntry[]) => void
) {
  return onSnapshot(
    doc(db, 'users', uid, 'private', 'buyerFeedback'),
    (snap) => {
      if (!snap.exists()) {
        onData([]);
        return;
      }
      const raw = (snap.data()?.items || {}) as Record<string, Partial<BuyerFeedbackEntry>>;
      const list: BuyerFeedbackEntry[] = Object.values(raw)
        .filter((x) => x && x.id)
        .map((x) => ({
          id: String(x.id),
          userId: String(x.userId || uid),
          userName: String(x.userName || 'Buyer'),
          userEmail: String(x.userEmail || ''),
          rating: Number(x.rating || 5),
          tags: Array.isArray(x.tags) ? x.tags.map(String) : [],
          comment: String(x.comment || ''),
          createdAt: String(x.createdAt || ''),
        }))
        .reverse();
      onData(list);
    },
    () => onData([])
  );
}

// ---------------------------------------------------------------------------
// ADMIN-ONLY APPROVED GMAIL SECURITY VAULT (Password Rotation + Backups + 2FA)
// ---------------------------------------------------------------------------
// Security boundary:
//   * Regular workers can read their own `submissions/{subId}` docs per firestore.rules.
//   * New strong passwords, old password backups, and TOTP secrets are NEVER written
//     to `submissions/{subId}` — they live encrypted via AES-256-GCM inside
//     `admins/GMAILSEC_{subId}` and RTDB `adminSecurity/gmailVault/{subId}` (isAdmin() only).

const LS_ADMIN_GMAIL_SECURITY = 'oe_admin_gmail_security_v1';
const gmailSecurityListeners = new Set<() => void>();

function notifyGmailSecurityListeners() {
  gmailSecurityListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore
    }
  });
}

interface EncryptedGmailSecEnvelope {
  subId: string;
  email: string;
  recordKind: 'gmail_security_vault';
  hasUpdatedPassword: boolean;
  authenticatorVerified: boolean;
  backupCount: number;
  updatedAtMs: number;
  encryptedVault: EncryptedVaultBlob;
}

function normalizeDecryptedGmailSecRecord(
  subId: string,
  dec: Partial<AdminGmailSecurityRecord>
): AdminGmailSecurityRecord {
  return {
    subId: String(dec.subId || subId),
    email: String(dec.email || ''),
    ...(dec.currentPassword ? { currentPassword: String(dec.currentPassword) } : {}),
    ...(dec.passwordUpdatedAt ? { passwordUpdatedAt: String(dec.passwordUpdatedAt) } : {}),
    ...(dec.passwordUpdatedAtMs ? { passwordUpdatedAtMs: Number(dec.passwordUpdatedAtMs) } : {}),
    passwordBackups: Array.isArray(dec.passwordBackups)
      ? dec.passwordBackups
          .filter((b) => b && typeof b === 'object' && b.password)
          .map((b) => ({
            password: String(b.password),
            backedUpAt: String(b.backedUpAt || ''),
            backedUpAtMs: Number(b.backedUpAtMs || 0),
            source: b.source === 'submitted' ? ('submitted' as const) : ('admin_change' as const),
            ...(b.note ? { note: String(b.note) } : {}),
          }))
      : [],
    authenticatorVerified: Boolean(dec.authenticatorVerified),
    ...(dec.authenticatorLabel ? { authenticatorLabel: String(dec.authenticatorLabel) } : {}),
    ...(dec.authenticatorSecret ? { authenticatorSecret: String(dec.authenticatorSecret) } : {}),
    ...(dec.authenticatorRecoveryCodes
      ? { authenticatorRecoveryCodes: String(dec.authenticatorRecoveryCodes) }
      : {}),
    ...(dec.authenticatorVerifiedAt
      ? { authenticatorVerifiedAt: String(dec.authenticatorVerifiedAt) }
      : {}),
    ...(dec.authenticatorVerifiedAtMs
      ? { authenticatorVerifiedAtMs: Number(dec.authenticatorVerifiedAtMs) }
      : {}),
    ...(dec.securityNote ? { securityNote: String(dec.securityNote) } : {}),
    ...(dec.updatedAt ? { updatedAt: String(dec.updatedAt) } : {}),
    ...(dec.updatedAtMs ? { updatedAtMs: Number(dec.updatedAtMs) } : {}),
  };
}

export function subscribeAdminGmailSecurityVault(
  onData: (recordsBySubId: Record<string, AdminGmailSecurityRecord>) => void
) {
  let active = true;
  const fsEnvelopes: Record<string, EncryptedGmailSecEnvelope> = {};
  let rtdbEnvelopes: Record<string, EncryptedGmailSecEnvelope> = {};

  const emit = async () => {
    if (!active) return;
    const localEnvelopes = readLocalCacheMap<EncryptedGmailSecEnvelope>(LS_ADMIN_GMAIL_SECURITY);
    const combinedByKey: Record<string, AdminGmailSecurityRecord> = {};
    const allKeys = new Set([
      ...Object.keys(localEnvelopes),
      ...Object.keys(rtdbEnvelopes),
      ...Object.keys(fsEnvelopes),
    ]);

    const nextCache: Record<string, EncryptedGmailSecEnvelope> = { ...localEnvelopes };

    await Promise.all(
      Array.from(allKeys).map(async (key) => {
        const candidates = [localEnvelopes[key], rtdbEnvelopes[key], fsEnvelopes[key]].filter(
          Boolean
        ) as EncryptedGmailSecEnvelope[];
        for (const env of candidates) {
          if (!env.encryptedVault) continue;
          const dec = await decryptAdminVaultJson<AdminGmailSecurityRecord>(env.encryptedVault);
          if (!dec) continue;
          const subId = String(dec.subId || env.subId || key.replace(/^GMAILSEC_/, ''));
          const norm = normalizeDecryptedGmailSecRecord(subId, dec);
          combinedByKey[subId] = combinedByKey[subId]
            ? mergeAdminGmailSecurityRecords(combinedByKey[subId], norm)
            : norm;
          const curCached = nextCache[sanitizeId(subId)];
          if (!curCached || Number(env.updatedAtMs || 0) >= Number(curCached.updatedAtMs || 0)) {
            nextCache[sanitizeId(subId)] = env;
          }
        }
      })
    );

    if (!active) return;
    writeLocalCacheMap(LS_ADMIN_GMAIL_SECURITY, nextCache);
    onData(combinedByKey);
  };

  void emit();

  const pullRtdb = async () => {
    const data = await rtdbFetchJson<Record<string, Record<string, unknown>>>(
      'adminSecurity/gmailVault'
    );
    if (!active) return;
    if (data && typeof data === 'object') {
      const next: Record<string, EncryptedGmailSecEnvelope> = {};
      for (const [k, v] of Object.entries(data)) {
        if (!v || typeof v !== 'object' || !v.encryptedVault) continue;
        next[k] = v as unknown as EncryptedGmailSecEnvelope;
      }
      rtdbEnvelopes = next;
    }
    void emit();
  };
  void pullRtdb();

  const unsubFs = onSnapshot(
    query(collection(db, 'admins'), where('recordKind', '==', 'gmail_security_vault')),
    (snap) => {
      Object.keys(fsEnvelopes).forEach((k) => delete fsEnvelopes[k]);
      snap.docs.forEach((d) => {
        const x = d.data() as Partial<EncryptedGmailSecEnvelope>;
        if (!x?.encryptedVault) return;
        const cleanKey = sanitizeId(String(x.subId || d.id.replace(/^GMAILSEC_/, '')));
        fsEnvelopes[cleanKey] = x as EncryptedGmailSecEnvelope;
      });
      void emit();
    },
    (err) => {
      warnFirestoreListenerError(err, OperationType.LIST, 'admins/GMAILSEC_*');
      void emit();
    }
  );

  const onLocalBump = () => {
    void emit();
  };
  gmailSecurityListeners.add(onLocalBump);

  return () => {
    active = false;
    gmailSecurityListeners.delete(onLocalBump);
    unsubFs();
  };
}

async function persistAdminGmailSecurityRecord(record: AdminGmailSecurityRecord): Promise<void> {
  const safeSubId = sanitizeId(record.subId);
  const nowMs = record.updatedAtMs || Date.now();
  const encryptedVault = await encryptAdminVaultJson(record);
  const envelope: EncryptedGmailSecEnvelope = {
    subId: record.subId,
    email: clampStr(record.email, 160),
    recordKind: 'gmail_security_vault',
    hasUpdatedPassword: Boolean(record.currentPassword),
    authenticatorVerified: Boolean(record.authenticatorVerified),
    backupCount: record.passwordBackups.length,
    updatedAtMs: nowMs,
    encryptedVault,
  };

  // Persist local encrypted envelope immediately so Admin UI stays instant
  const localCache = readLocalCacheMap<EncryptedGmailSecEnvelope>(LS_ADMIN_GMAIL_SECURITY);
  localCache[safeSubId] = envelope;
  writeLocalCacheMap(LS_ADMIN_GMAIL_SECURITY, localCache);
  notifyGmailSecurityListeners();

  const [rtOk, fsOk] = await Promise.all([
    rtdbRequestJson(`adminSecurity/gmailVault/${safeSubId}`, 'PUT', envelope),
    setDoc(doc(db, 'admins', `GMAILSEC_${safeSubId}`), {
      ...envelope,
      updatedAt: serverTimestamp(),
    })
      .then(() => true)
      .catch(() => false),
  ]);

  if (!rtOk && !fsOk) {
    throw new Error('Could not save Admin Gmail Security Vault to cloud (check Admin auth).');
  }
}

export async function adminChangeGmailPasswordWithBackupDoc(params: {
  existing?: AdminGmailSecurityRecord | null;
  subId: string;
  email: string;
  currentSubmittedPassword?: string;
  newStrongPassword: string;
  note?: string;
  syncAssignedBuyerGmail?: BuyerGmailRecord | null;
}): Promise<AdminGmailSecurityRecord> {
  const nowStr = nowLabel();
  const nowMs = Date.now();
  const nextRecord = buildUpdatedPasswordVaultState({
    existing: params.existing,
    subId: params.subId,
    email: params.email,
    currentSubmittedPassword: params.currentSubmittedPassword,
    newPassword: params.newStrongPassword,
    note: params.note,
    nowStr,
    nowMs,
  });

  await persistAdminGmailSecurityRecord(nextRecord);

  if (params.syncAssignedBuyerGmail && nextRecord.currentPassword) {
    const bgId = params.syncAssignedBuyerGmail.id;
    const cleanPw = clampStr(nextRecord.currentPassword, 120);
    await Promise.all([
      rtdbRequestJson(`buyerGmails/${bgId}`, 'PATCH', { password: cleanPw, updatedAtMs: nowMs }),
      setDoc(
        doc(db, 'buyerGmails', bgId),
        { password: cleanPw, updatedAtMs: nowMs, updatedAt: serverTimestamp() },
        { merge: true }
      ).catch(() => {}),
    ]);
    const cacheGmails = readLocalCacheMap<Record<string, unknown>>(LS_BUYER_GMAILS);
    if (cacheGmails[bgId]) {
      cacheGmails[bgId] = { ...cacheGmails[bgId], password: cleanPw, updatedAtMs: nowMs };
      writeLocalCacheMap(LS_BUYER_GMAILS, cacheGmails);
      notifyBuyerSyncListeners();
    }
  }

  return nextRecord;
}

export async function adminUpdateGmailAuthenticatorDoc(params: {
  existing?: AdminGmailSecurityRecord | null;
  subId: string;
  email: string;
  authenticatorVerified: boolean;
  authenticatorLabel?: string;
  authenticatorSecret?: string;
  authenticatorRecoveryCodes?: string;
  securityNote?: string;
}): Promise<AdminGmailSecurityRecord> {
  const nowStr = nowLabel();
  const nowMs = Date.now();
  const parsed = parseTotpInput(params.authenticatorSecret || '');
  const cleanLabel = clampStr(
    params.authenticatorLabel || parsed.issuer || 'Google Authenticator (2FA)',
    80
  );
  const cleanRecovery = clampStr(params.authenticatorRecoveryCodes || '', 600);
  const cleanNote = clampStr(params.securityNote || '', 240);

  const existing = params.existing;
  const nextRecord: AdminGmailSecurityRecord = {
    subId: params.subId,
    email: params.email,
    ...(existing?.currentPassword ? { currentPassword: existing.currentPassword } : {}),
    ...(existing?.passwordUpdatedAt ? { passwordUpdatedAt: existing.passwordUpdatedAt } : {}),
    ...(existing?.passwordUpdatedAtMs
      ? { passwordUpdatedAtMs: existing.passwordUpdatedAtMs }
      : {}),
    passwordBackups: existing?.passwordBackups ? [...existing.passwordBackups] : [],
    authenticatorVerified: Boolean(params.authenticatorVerified),
    authenticatorLabel: cleanLabel,
    ...(parsed.secret ? { authenticatorSecret: parsed.secret } : {}),
    ...(cleanRecovery ? { authenticatorRecoveryCodes: cleanRecovery } : {}),
    ...(params.authenticatorVerified
      ? {
          authenticatorVerifiedAt: existing?.authenticatorVerified
            ? existing.authenticatorVerifiedAt || nowStr
            : nowStr,
          authenticatorVerifiedAtMs: existing?.authenticatorVerified
            ? existing.authenticatorVerifiedAtMs || nowMs
            : nowMs,
        }
      : {}),
    ...(cleanNote ? { securityNote: cleanNote } : {}),
    updatedAt: nowStr,
    updatedAtMs: nowMs,
  };

  await persistAdminGmailSecurityRecord(nextRecord);
  return nextRecord;
}
