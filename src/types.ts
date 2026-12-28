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
  | 'admin';

export type AuthMode = 'login' | 'signup' | 'forgot';

export type DashboardTab =
  | 'home'
  | 'tasks'
  | 'special_login'
  | 'wallet'
  | 'history'
  | 'refer'
  | 'affiliate'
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
  | 'apk_testing';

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
  code: 'smart_gmail' | 'special_login' | 'whatsapp_share' | 'telegram_join' | 'survey_link' | 'instagram_video';
  title: string;
  category: string;
  rewardLabel: string;
  minReward: number;
  maxReward: number;
  shortDesc: string;
  instructions?: string;
  active: boolean;
  steps: string[];
  createdAt?: string;
}

export type SubmissionStatus = 'Pending' | 'Approved' | 'Rejected';

export interface TaskSubmission {
  id: string;
  userId: string;
  userName: string;
  userEmail?: string;
  taskCode: TaskDefinition['code'];
  taskTitle: string;
  proofSummary: string;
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
  amount: number;
  status: WithdrawalStatus;
  requestedAt: string;
  note?: string;
}

export type ComplaintStatus = 'Open' | 'Resolved';

export interface ComplaintTicket {
  id: string;
  userId: string;
  userName: string;
  category: string;
  subject: string;
  message: string;
  status: ComplaintStatus;
  reply?: string;
  createdAt: string;
}

export interface ReferralEntry {
  id: string;
  referrerId?: string;
  name: string;
  joinedAt: string;
  tasksCompleted: number;
  bonusStatus: 'Credited' | 'Pending';
  bonusAmount: number;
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
  savedPayment: SavedPaymentDetails;
  joinedAt: string;
  ipAddress?: string;
  location?: string;
  deviceId?: string;
  userAgent?: string;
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
  siteLook?: 'govt' | 'ai';
  loginStyle?: 'new' | 'old';
  userPortalMode?: 'new' | 'old';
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
  kind: 'task' | 'notice' | 'submission' | 'withdrawal' | 'worker';
  label: string;
  deletedAt: string;
  payload: unknown;
}

export interface RegisteredL1Device {
  id: string;
  label: string;
  fingerSlotLabel?: string;
  srno: string;
  dc: string;
  dpId: string;
  mi: string;
  rdsId: string;
  rdsVer: string;
  vendor: 'Mantra' | 'Morpho' | 'L1 Device';
  lastQuality?: string;
  lastNmPoints?: string;
  fTypeUsed?: '2' | '0';
  lastPidDigest?: string;
  registeredByEmail?: string;
  registeredAt: string;
  lastVerifiedAt?: string;
}

export interface RegisteredPasskey {
  id: string;
  rawIdB64: string;
  label: string;
  rpId: string;
  registeredAt: string;
  lastVerifiedAt?: string;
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
  quality: number;
  nfiq?: number;
  registeredByEmail?: string;
  registeredAt: string;
  lastVerifiedAt?: string;
}

export interface AdminBiometricConfig {
  enforceOnLogin: boolean;
  devices: RegisteredL1Device[];
  requirePasskeyWithL1?: boolean;
  passkeys?: RegisteredPasskey[];
  requireMfs100Match?: boolean;
  mfs100MinQuality?: number;
  mfs100Fingers?: RegisteredMfs100Finger[];
  updatedAt?: string;
  lastVerifiedAt?: string;
  lastVerifiedDeviceSrno?: string;
  lastVerifiedPasskeyLabel?: string;
  lastPidDigest?: string;
  lastVerifiedQuality?: string;
  lastVerifiedNmPoints?: string;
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
  contactMessages: ContactMessage[];
  settings: AppSettings;
}

export interface GeneratedIdentity {
  fullName: string;
  dob: string;
  suggestedEmail: string;
  password: string;
}

