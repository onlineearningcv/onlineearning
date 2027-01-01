export type AppView =
  | 'landing'
  | 'services'
  | 'notices'
  | 'faq'
  | 'about'
  | 'contact'
  | 'privacy'
  | 'terms'
  | 'auth'
  | 'dashboard'
  | 'admin'
  | 'tg_app';

export type AuthMode = 'login' | 'signup' | 'forgot';

export type DashboardTab =
  | 'home'
  | 'tasks'
  | 'daily_streak'
  | 'spin_win'
  | 'special_login'
  | 'wallet'
  | 'history'
  | 'refer'
  | 'affiliate'
  | 'buyer_desk'
  | 'payments'
  | 'verify_mobile'
  | 'support'
  | 'settings';

export type AdminTab =
  | 'overview'
  | 'tasks_create'
  | 'tasks_list'
  | 'submissions'
  | 'withdrawals'
  | 'users'
  | 'complaints'
  | 'affiliate'
  | 'referrals'
  | 'bonuses'
  | 'buyers'
  | 'workers_create'
  | 'workers_roster'
  | 'telegram'
  | 'finger_setup'
  | 'settings'
  | 'recycle'
  | 'reports'
  | 'special_login'
  | 'flags'
  | 'warnings'
  | 'apk_testing'
  | 'payment_dashboard'
  | 'payment_testing';

export type NoticeCategory = 'whats_new' | 'notification' | 'app_update';

export interface NoticeItem {
  id: string;
  category: NoticeCategory;
  date: string;
  title?: string;
  message: string;
  isNew?: boolean;
}

export interface TaskDefinition {
  id: string;
  code:
    | 'smart_gmail'
    | 'special_login'
    | 'whatsapp_share'
    | 'telegram_join'
    | 'survey_link'
    | 'instagram_video'
    | 'image_task';
  title: string;
  category: string;
  rewardLabel: string;
  minReward: number;
  maxReward: number;
  shortDesc: string;
  instructions?: string;
  actionUrl?: string;
  proofLabel?: string;
  requiresScreenshot?: boolean;
  active: boolean;
  steps: string[];
  createdAt?: string;
}

export type SubmissionStatus = 'Pending' | 'Approved' | 'Rejected';

export interface TaskSubmission {
  id: string;
  taskId?: string;
  userId: string;
  userName: string;
  userEmail?: string;
  taskCode: TaskDefinition['code'];
  taskTitle: string;
  proofSummary: string;
  proofImage?: string;
  submittedEmail?: string;
  submittedPassword?: string;
  amount: number;
  creditedAmount?: number;
  adminRemark?: string;
  status: SubmissionStatus;
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  note?: string;
  reviewPhone?: string;
  reviewPhoneAt?: string;
  reviewPhoneStatus?: 'success' | 'fail';
  submittedIp?: string;
  submittedDeviceId?: string;
  submittedLocation?: string;
  submittedVpnDetected?: boolean;
  submittedVpnInfo?: string;
  soldToBuyerUid?: string;
  soldToBuyerName?: string;
  soldAt?: string;
}

export type WithdrawalMethod = 'UPI' | 'Bank' | 'Voucher' | 'Recharge';
export type VoucherType = 'Amazon Voucher' | 'Google Play Redeem Code';
export type WithdrawalStatus = 'Pending' | 'Paid' | 'Rejected';

export interface WithdrawalRecord {
  id: string;
  userId: string;
  userName: string;
  method: WithdrawalMethod;
  destination: string;
  bankName?: string;
  bankIfsc?: string;
  bankBranch?: string;
  bankAccountKey?: string;
  amount: number;
  taxAmount?: number;
  totalDeducted?: number;
  facePreview?: string;
  baselineFacePreview?: string;
  faceSignature?: number[];
  faceSelfMatchPct?: number;
  faceFraudFlag?: string;
  faceMatchedUid?: string;
  faceMatchedPct?: number;
  status: WithdrawalStatus;
  requestedAt: string;
  note?: string;
}

export type ComplaintStatus = 'Open' | 'Resolved';

export type PaymentTxnStatus =
  | 'Pending'
  | 'Paid'
  | 'Failed'
  | 'Expired'
  | 'Cancelled'
  | 'Refunded'
  | 'Reversed';

export type PaymentTxnPurpose =
  | 'buyer_upgrade'
  | 'gmail_order'
  | 'mobile_recharge'
  | 'telegram_deposit'
  | 'gateway_test'
  | 'other';

export interface BuyerFeedbackEntry {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  rating: number;
  tags: string[];
  comment: string;
  createdAt: string;
}

export interface PaymentTransactionRecord {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  purpose: PaymentTxnPurpose;
  purposeLabel: string;
  amount: number;
  status: PaymentTxnStatus;
  method: string;
  gatewayOrderId?: string;
  gatewayTxId?: string;
  utrNumber?: string;
  screenshotDataUrl?: string;
  note?: string;
  paymentSignature?: string;
  recheckedAt?: string;
  createdAt: string;
  paidAt?: string;
  updatedAtMs: number;
}

export interface ComplaintTicket {
  id: string;
  userId: string;
  userName: string;
  userEmail?: string;
  userPhone?: string;
  category: string;
  subject: string;
  message: string;
  status: ComplaintStatus;
  reply?: string;
  createdAt: string;
  complaintKind?: 'general' | 'payment';
  paymentTxnId?: string;
  paymentOrderId?: string;
  paymentAmount?: number;
  paymentStatus?: string;
  paymentReason?: string;
  otherReasonText?: string;
  paymentUtr?: string;
  proofImage?: string;
  resolutionAction?: string;
}

export interface ReferralEntry {
  id: string;
  referrerId?: string;
  referredUid?: string;
  level1Uid?: string;
  level2Uid?: string;
  level3Uid?: string;
  name: string;
  email?: string;
  phone?: string;
  loggedIn?: boolean;
  loggedInAt?: string;
  joinedAt: string;
  tasksCompleted: number;
  bonusStatus: 'Credited' | 'Pending' | 'Rejected';
  bonusAmount: number;
  verifiedAt?: string;
}

export type BonusClaimType = 'signup' | 'telegram_join' | 'spin_collect' | 'referral' | 'admin_gift';

export interface BonusClaimRecord {
  id: string;
  userId: string;
  userName: string;
  userEmail?: string;
  type: BonusClaimType;
  amount: number;
  telegramHandle?: string;
  note?: string;
  status: 'Pending' | 'Credited' | 'Rejected';
  createdAt: string;
  reviewedAt?: string;
}

export interface AffiliateVideo {
  id: string;
  userId: string;
  userName: string;
  platform: 'YouTube Shorts' | 'Instagram Reels';
  url: string;
  views: number;
  payout: number;
  status: SubmissionStatus;
  submittedAt: string;
}

export interface SavedPaymentDetails {
  upiId: string;
  bankName?: string;
  bankHolder: string;
  bankAccount: string;
  bankIfsc: string;
  voucherType: VoucherType;
  voucherEmail: string;
}

export type UserAccountStatus = 'active' | 'pending_review' | 'suspended';

export interface UserAccount {
  id: string;
  appId: string;
  name: string;
  email: string;
  phone: string;
  mobileVerified?: boolean;
  status?: UserAccountStatus;
  password: string;
  role: 'user' | 'admin';
  balance: number;
  pendingHold: number;
  totalEarned: number;
  referralCode: string;
  referredBy?: string;
  verifiedGmails: number;
  activeReferrals: number;
  specialLoginBoxes: number[];
  whatsappShares: number;
  adminWarning?: string;
  adminWarningDismissed?: boolean;
  isTelegramVerified?: boolean;
  telegramBound?: boolean;
  telegramUserId?: string;
  telegramUsername?: string;
  telegramBoundAt?: string;
  telegramBindSignature?: string;
  telegramBonusCredited?: boolean;
  withdrawalFacePreview?: string;
  withdrawalFaceSig?: number[];
  faceFraudFlag?: string;
  faceMatchedUid?: string;
  faceMatchedPct?: number;
  suspiciousReason?: string;
  savedPayment: SavedPaymentDetails;
  joinedAt: string;
  ipAddress?: string;
  location?: string;
  deviceId?: string;
  userAgent?: string;
  photoURL?: string;
  suspendedAt?: string;
}

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  createdAt: string;
}

export interface AppSettings {
  appVersion: string;
  versionDate: string;
  withdrawalsEnabled: boolean;
  maintenanceMode: boolean;
  minWithdrawal: number;
  referralBonus: number;
  signupBonus?: number;
  telegramBonus?: number;
  siteLook?: 'govt' | 'ai';
  versionEpoch?: number;
}

export interface WorkerRecord {
  uid: string;
  name: string;
  email: string;
  role: string;
  status: 'active' | 'inactive';
  canFullInspect: boolean;
  canViewUsers: boolean;
  createdAt: string;
}

export interface SpecialTaskConfig {
  app1: string;
  app2: string;
  tutorial: string;
  adminPass: string;
  tgChannel: string;
  tgGroup: string;
}

export interface SpecialTaskRequest {
  uid: string;
  name: string;
  mobile: string;
  email: string;
  faceImage: string;
  ip: string;
  deviceId: string;
  location: string;
  status: 'pending' | 'approved' | 'rejected';
  assignedPassword: string;
  assignedNumbers: string[];
  createdAt: string;
}

export interface TelegramSettings {
  botToken: string;
  channelUrl: string;
  groupUrl: string;
  forceJoin: boolean;
}

export interface RecycleItem {
  id: string;
  kind:
    | 'task'
    | 'notice'
    | 'submission'
    | 'withdrawal'
    | 'worker'
    | 'payment_txn'
    | 'buyer_order'
    | 'payment_complaint';
  label: string;
  deletedAt: string;
  payload: unknown;
}

export interface Mfs100FingerSample {
  shotNumber: 1 | 2 | 3;
  isoTemplate: string;
  ansiTemplate?: string;
  cleanPngDataUrl?: string;
  ridgeFeatureB64: string;
  quality: number;
  nfiq?: number;
}

export interface RegisteredMfs100Finger {
  id: string;
  label: string;
  fingerSlotLabel: string;
  serialNo: string;
  make: string;
  model: string;
  isoTemplate: string;
  ansiTemplate?: string;
  previewPngDataUrl?: string;
  ridgeFeatureB64?: string;
  samples?: Mfs100FingerSample[];
  quality: number;
  nfiq?: number;
  registeredByEmail?: string;
  registeredAt: string;
  lastVerifiedAt?: string;
}

export interface AdminBiometricConfig {
  enforceOnLogin: boolean;
  requireMfs100Match?: boolean;
  mfs100Fingers?: RegisteredMfs100Finger[];
  updatedAt?: string;
  lastVerifiedAt?: string;
  lastVerifiedDeviceSrno?: string;
  lastVerifiedQuality?: string;
}

export type BuyerStatus = 'Pending' | 'Approved' | 'Rejected' | 'Revoked';

export interface BuyerProfile {
  uid: string;
  userName: string;
  userEmail: string;
  userPhone: string;
  status: BuyerStatus;
  pinConfigured: boolean;
  pinSalt?: string;
  pinHash?: string;
  requestedAt: string;
  approvedAt?: string;
  approvedBy?: string;
  note?: string;
  adminNote?: string;
  maxQuota?: number;
  vaultPaused?: boolean;
  assignedCount?: number;
  faceRegistered?: boolean;
  buyerFacePreview?: string;
  buyerFaceSig?: number[];
  buyerFaceRegisteredAt?: string;
  upgradeFeePaid?: boolean;
  upgradeFeeAmount?: number;
  upgradeGatewayOrderId?: string;
  upgradeUtr?: string;
  upgradeScreenshotUrl?: string;
  adminOtpRequired?: boolean;
  adminOtpVerified?: boolean;
  adminOtpVerifiedAt?: string;
  adminOtpCode?: string;
  adminOtpHash?: string;
  adminOtpSalt?: string;
  updatedAtMs?: number;
  photoURL?: string;
}

export interface BuyerGmailRecord {
  id: string;
  buyerUid: string;
  submissionId: string;
  seqNo: number;
  email: string;
  password: string;
  assignedAt: string;
}

export interface BuyerStoreConfig {
  unitPriceInr: number;
  upgradeFeeInr?: number;
  minOrderQty: number;
  maxOrderQty: number;
  upiId: string;
  payeeName: string;
  paymentNote?: string;
  bankDetails?: string;
  gatewayUrl?: string;
  gatewayEnabled?: boolean;
  updatedAtMs?: number;
  photoURL?: string;
}

export type BuyerOrderStatus = 'Pending' | 'Approved' | 'Rejected';

export interface BuyerOrderRecord {
  id: string;
  buyerUid: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  qtyRequested: number;
  unitPriceInr: number;
  totalPaidInr: number;
  utrNumber: string;
  screenshotDataUrl: string;
  gatewayOrderId?: string;
  gatewayTxId?: string;
  gatewayPaid?: boolean;
  note?: string;
  status: BuyerOrderStatus;
  assignedCount?: number;
  adminRemark?: string;
  createdAt: string;
  reviewedAt?: string;
  updatedAtMs: number;
}

export interface PortalState {
  users: UserAccount[];
  currentUserId: string | null;
  notices: NoticeItem[];
  tasks: TaskDefinition[];
  submissions: TaskSubmission[];
  withdrawals: WithdrawalRecord[];
  complaints: ComplaintTicket[];
  referrals: ReferralEntry[];
  affiliateVideos: AffiliateVideo[];
  bonusClaims?: BonusClaimRecord[];
  buyerProfiles?: BuyerProfile[];
  buyerGmails?: BuyerGmailRecord[];
  buyerOrders?: BuyerOrderRecord[];
  buyerStoreConfig?: BuyerStoreConfig;
  contactMessages: ContactMessage[];
  settings: AppSettings;
}

export interface AdminGmailPasswordBackup {
  password: string;
  backedUpAt: string;
  backedUpAtMs: number;
  source?: 'submitted' | 'admin_change';
  note?: string;
}

export interface AdminGmailSecurityRecord {
  subId: string;
  email: string;
  /** Latest password saved in the Admin-only Security Vault (never written back to submissions). */
  currentPassword?: string;
  passwordUpdatedAt?: string;
  passwordUpdatedAtMs?: number;
  /** Chronological backup history of every old/previous password before replacement. */
  passwordBackups: AdminGmailPasswordBackup[];
  /** Whether Admin has verified & locked Authenticator (2FA) on this Google account. */
  authenticatorVerified: boolean;
  authenticatorLabel?: string;
  authenticatorSecret?: string;
  authenticatorRecoveryCodes?: string;
  authenticatorVerifiedAt?: string;
  authenticatorVerifiedAtMs?: number;
  securityNote?: string;
  updatedAt?: string;
  updatedAtMs?: number;
}

export interface GeneratedIdentity {
  fullName: string;
  dob: string;
  suggestedEmail: string;
  password: string;
}

