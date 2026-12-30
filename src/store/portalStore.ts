import type { GeneratedIdentity, PortalState } from '../types';
import {
  ADMIN_APK_VERSION,
  APK_VERSION,
  APP_VERSION,
  BUYER_APK_FILE,
  BUYER_APK_VERSION,
  USER_APK_FILE,
  VERSION_EPOCH,
} from '../version';

export const STORAGE_KEY = 'onlineearning_portal_state_v1';

export const COMPLAINT_CATEGORIES = [
  'Pending / Hold Balance Delay',
  'Withdrawal Delay / UPI Payment Failed',
  'Rejected Task Clarification / Appeal',
  'Wallet Balance Calculation Discrepancy',
  'Other Query / Technical Problem',
] as const;

export const WITHDRAWAL_PRESETS = [25, 50, 75, 100] as const;

export const WITHDRAWAL_METHOD_PRESETS = {
  UPI: [100, 200, 300, 500, 1000],
  Bank: [25, 50, 75, 100],
  Voucher: [100, 200, 300, 500, 1000],
  Recharge: [100, 200, 300, 500, 1000],
} as const;

export const PORTAL_CONFIG = {
  appVersion: APP_VERSION,
  appFileName: USER_APK_FILE,
  userApkVersion: APK_VERSION,
  adminApkVersion: ADMIN_APK_VERSION,
  buyerApkVersion: BUYER_APK_VERSION,
  buyerApkFileName: BUYER_APK_FILE,
  versionEpoch: VERSION_EPOCH,
  appDownloadUrl: `https://github.com/onlineearningcv/onlineearning/releases/download/latest-apk/${USER_APK_FILE}`,
  tgChannel: 'https://t.me/onlineearningdesk',
  tgSupport: 'https://t.me/onlineearningcv',
  tutorialUrl: 'https://youtube.com/shorts/UIsW3hKA3OY?si=kJV1taCwo5oWXk2u',
  affiliateRatePer1k: 10,
  affiliateMinGmails: 6,
  affiliateMinRefers: 2,
  smartTaskMinReward: 14,
  smartTaskMaxReward: 35,
  minWithdrawal: 25,
  referralBonus: 2,
  signupBonus: 5,
  telegramBonus: 3,
  defaultWithdrawMethods: {
    UPI: false,
    Bank: true,
    Voucher: false,
    Recharge: false,
  },
} as const;

export {
  VERIFIED_RECHARGE_PLANS,
  TELECOM_CIRCLES,
  RECHARGE_CATEGORY_LABELS,
  type TelecomOperator,
  type RechargeCategory,
  type RechargePlan,
} from '../data/rechargePlans';

import { VERIFIED_RECHARGE_PLANS } from '../data/rechargePlans';
export const RECHARGE_PLANS = VERIFIED_RECHARGE_PLANS;

export const FAQ_ITEMS = [
  {
    q: 'Minimum withdrawal kitna hai?',
    a: 'Minimum withdrawal ₹100 hai. Aap fixed payout boxes (₹100, ₹200, ₹300, ₹500, ₹1,000) ke through UPI, Bank Transfer, Amazon/Google Play Voucher, ya Mobile Recharge request kar sakte hain.',
    category: 'Withdrawals',
  },
  {
    q: 'Withdrawal process hone me kitna time lagta hai?',
    a: 'Verified withdrawals usually 24 se 48 ghante ke andar directly aapke saved UPI ID, Bank account, email voucher, ya mobile number par bhej diye jaate hain.',
    category: 'Withdrawals',
  },
  {
    q: 'Fresh Gmail Account Creation task kaise complete karein?',
    a: 'Tasks tab me jaakar "Fresh Gmail Account Creation" kholen, auto-generated Indian Name, DOB (Fixed 2000), suggested Gmail, aur strong password ko step-by-step Copy karein. Account banane ke baad proof submit kar dein.',
    category: 'Tasks',
  },
  {
    q: 'Special Login Task (Daily Earning ₹200) kya hai?',
    a: 'Is task me 100-Box Daily Number Desk hota hai. Har verified login box ko unlock karne par aapka daily progress bar aage badhta hai aur milestone complete hone par ₹200 tak bonus earn hota hai.',
    category: 'Tasks',
  },
  {
    q: 'WhatsApp Viral Share task me reward kab milta hai?',
    a: '25 Shares par ₹25, 50 Shares par ₹50, aur 100 Shares complete karke screenshot proof submit karne par ₹100 tak cash reward aapke wallet me credit hota hai.',
    category: 'Tasks',
  },
  {
    q: 'Referral bonus ₹5.00 kab credit hota hai?',
    a: 'Jab aapka referred friend aapke code ya link se join karta hai aur kam se kam 2 verified tasks complete kar leta hai, tab ₹5.00 instant wallet credit aapke account me add ho jaata hai.',
    category: 'Referrals',
  },
  {
    q: 'Creator Affiliate Program kaise unlock hota hai?',
    a: 'Affiliate Program unlock karne ke liye kam se kam 6 Verified Gmail tasks aur 2 Active Referrals complete hona zaroori hai. Unlock hone par YouTube Shorts ya Instagram Reels par ₹10 per 1,000 verified views milta hai.',
    category: 'Affiliate',
  },
  {
    q: 'Agar task reject ho jaaye ya hold par ho to kya karein?',
    a: 'Support tab me jaakar complaint category select karein ("Rejected Task Clarification / Appeal" ya "Pending / Hold Balance Delay") aur apna task ID likhkar ticket submit karein.',
    category: 'Support',
  },
];

const FIRST_NAMES_MALE = [
  'Aarav', 'Aakash', 'Abhinav', 'Aditya', 'Ajay', 'Alok', 'Aman', 'Amit', 'Anand', 'Anil',
  'Ankit', 'Anmol', 'Anurag', 'Arjun', 'Ashish', 'Avinash', 'Ayush', 'Deepak', 'Devendra',
  'Gaurav', 'Harsh', 'Himanshu', 'Karan', 'Kunal', 'Manish', 'Mayank', 'Mohit', 'Mukesh',
  'Naveen', 'Nikhil', 'Nitin', 'Pankaj', 'Pradeep', 'Prakash', 'Prashant', 'Praveen',
  'Rahul', 'Rajnish', 'Rakesh', 'Ramesh', 'Ravi', 'Rishabh', 'Ritesh', 'Rohit', 'Sachin',
  'Sandeep', 'Sanjay', 'Saurabh', 'Shivam', 'Siddharth', 'Subhash', 'Sujeet', 'Sumit',
  'Suraj', 'Suresh', 'Tarun', 'Varun', 'Vikas', 'Vikram', 'Vinay', 'Vishal', 'Vivek', 'Yash',
];

const FIRST_NAMES_FEMALE = [
  'Aarti', 'Aditi', 'Ananya', 'Anjali', 'Ankita', 'Anushka', 'Divya', 'Garima', 'Isha',
  'Jyoti', 'Kajal', 'Khushi', 'Kavita', 'Komal', 'Manisha', 'Meera', 'Megha', 'Neha',
  'Nisha', 'Pooja', 'Pragya', 'Preeti', 'Priya', 'Priyanka', 'Rani', 'Ritu', 'Roshni',
  'Sakshi', 'Shalini', 'Sheetal', 'Shreya', 'Sneha', 'Sonam', 'Sunita', 'Swati', 'Tanya',
];

const LAST_NAMES = [
  'Sharma', 'Verma', 'Patel', 'Singh', 'Gupta', 'Yadav', 'Joshi', 'Mehta',
  'Kumar', 'Roy', 'Mishra', 'Pandey', 'Chaudhary', 'Das', 'Jha', 'Thakur',
  'Prasad', 'Sinha', 'Shukla', 'Tiwari', 'Dubey', 'Goswami', 'Tripathi', 'Upadhyay',
  'Sah', 'Mandal', 'Chauhan', 'Malhotra', 'Bansal', 'Kapoor', 'Rathore', 'Maurya',
];

const STRONG_PASS_WORDS = [
  'Bharat', 'India', 'Smart', 'Secure', 'Lucky', 'Super', 'Master', 'Royal',
  'Delta', 'Tiger', 'Target', 'Active', 'Bright', 'Shield', 'Falcon', 'Prime',
];

function secureRandInt(maxExclusive: number): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] % maxExclusive;
  }
  return Math.floor(Math.random() * maxExclusive);
}

export function generateIndianIdentity(excludeEmails?: Set<string>): GeneratedIdentity {
  for (let attempt = 0; attempt < 25; attempt++) {
    const isFemale = secureRandInt(10) < 3;
    const first = isFemale
      ? FIRST_NAMES_FEMALE[secureRandInt(FIRST_NAMES_FEMALE.length)]
      : FIRST_NAMES_MALE[secureRandInt(FIRST_NAMES_MALE.length)];
    const last = LAST_NAMES[secureRandInt(LAST_NAMES.length)];
    const day = String(secureRandInt(28) + 1).padStart(2, '0');
    const month = String(secureRandInt(12) + 1).padStart(2, '0');
    // 6-digit random unique number (100000 - 999999) so suggested Gmails never collide
    const sixDigit = 100000 + secureRandInt(900000);
    const useDot = secureRandInt(2) === 0;
    const email = useDot
      ? `${first.toLowerCase()}.${last.toLowerCase()}${sixDigit}@gmail.com`
      : `${first.toLowerCase()}${last.toLowerCase()}${sixDigit}@gmail.com`;

    if (excludeEmails && excludeEmails.has(email.toLowerCase()) && attempt < 20) {
      continue;
    }

    const passWord = STRONG_PASS_WORDS[secureRandInt(STRONG_PASS_WORDS.length)];
    const rand4 = 1000 + secureRandInt(9000);
    const symbols = ['@', '#', '!', '$'];
    const sym = symbols[secureRandInt(symbols.length)];

    return {
      fullName: `${first} ${last}`,
      dob: `${day}/${month}/2000`,
      suggestedEmail: email,
      password: `${passWord}${sym}${rand4}`,
    };
  }
  const fallbackNum = 100000 + secureRandInt(900000);
  return {
    fullName: 'Rohan Sharma',
    dob: '15/06/2000',
    suggestedEmail: `rohansharma${fallbackNum}@gmail.com`,
    password: `Bharat@${1000 + secureRandInt(9000)}`,
  };
}

export function detectOperator(phone: string): 'Jio' | 'Airtel' | 'Vi' | 'BSNL' {
  const clean = phone.replace(/\D/g, '');
  const prefix = clean.slice(0, 2);
  if (['98', '99', '97', '81', '95'].includes(prefix)) return 'Airtel';
  if (['96', '91', '90', '77', '88'].includes(prefix)) return 'Vi';
  if (['94', '89'].includes(prefix)) return 'BSNL';
  return 'Jio';
}

export function createInitialState(): PortalState {
  return {
    users: [
      {
        id: 'usr_demo_01',
        appId: 'OE-482910',
        name: 'Sunny Kumar',
        email: 'member@onlineearning.cv',
        phone: '9876543210',
        password: 'password123',
        role: 'user',
        balance: 248,
        pendingHold: 59,
        totalEarned: 648,
        referralCode: 'SUNNY5X',
        verifiedGmails: 4,
        activeReferrals: 1,
        specialLoginBoxes: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
        whatsappShares: 32,
        savedPayment: {
          upiId: 'sunny@ybl',
          bankHolder: 'Sunny Kumar',
          bankAccount: '382910448219',
          bankIfsc: 'SBIN0001234',
          voucherType: 'Amazon Voucher',
          voucherEmail: 'member@onlineearning.cv',
        },
        joinedAt: '02 Dec 2026',
      },
      {
        id: 'usr_admin_01',
        appId: 'OE-ADMIN1',
        name: 'Portal Admin',
        email: 'admin@onlineearning.cv',
        phone: '9000000001',
        password: 'password123',
        role: 'admin',
        balance: 1200,
        pendingHold: 0,
        totalEarned: 1200,
        referralCode: 'OEADMIN',
        verifiedGmails: 6,
        activeReferrals: 4,
        specialLoginBoxes: Array.from({ length: 100 }, (_, i) => i + 1),
        whatsappShares: 100,
        savedPayment: {
          upiId: 'admin@ybl',
          bankHolder: 'Portal Admin',
          bankAccount: '490112233445',
          bankIfsc: 'HDFC0001234',
          voucherType: 'Amazon Voucher',
          voucherEmail: 'admin@onlineearning.cv',
        },
        joinedAt: '01 Nov 2026',
      },
    ],
    currentUserId: null,
    notices: [
      {
        id: 'nt_1',
        category: 'whats_new',
        date: '18 Dec 2026',
        message: 'Special Login Task (Daily Earning ₹200) is now live.',
        isNew: true,
      },
      {
        id: 'nt_2',
        category: 'whats_new',
        date: '14 Dec 2026',
        message: 'New referral and affiliate tracking enabled for all members.',
      },
      {
        id: 'nt_3',
        category: 'whats_new',
        date: '10 Dec 2026',
        message: 'Fixed payout boxes (₹100 to ₹1,000) activated for faster UPI verification.',
      },
      {
        id: 'nt_4',
        category: 'notification',
        date: '18 Dec 2026',
        message: 'UPI, Bank & Voucher withdrawals processed within 24 hours.',
        isNew: true,
      },
      {
        id: 'nt_5',
        category: 'notification',
        date: '16 Dec 2026',
        message: 'Mobile verification active for account payout security.',
      },
      {
        id: 'nt_6',
        category: 'notification',
        date: '12 Dec 2026',
        message: 'Recharge payouts now auto-detect Jio, Airtel, Vi, and BSNL numbers.',
      },
      {
        id: 'nt_7',
        category: 'app_update',
        date: '29 Dec 2026',
        title: `Version ${APP_VERSION} Release`,
        message: `Online Earning Portal, User APK & Admin APK unified at ${APP_VERSION} with Bank-only 25% Tax payouts, Live Face Verification, Image Tasks & Native Updater.`,
        isNew: true,
      },
      {
        id: 'nt_8',
        category: 'app_update',
        date: '15 Dec 2026',
        title: 'Version 10.4.0',
        message: 'Special Login Task 100-Box Number Desk with daily progress tracker.',
      },
    ],
    tasks: [
      {
        id: 'task_gmail',
        code: 'smart_gmail',
        title: 'Fresh Gmail Account Creation',
        category: 'Gmail Micro-Tasks',
        rewardLabel: '₹14 – ₹35 / task',
        minReward: 14,
        maxReward: 35,
        shortDesc: 'Create fresh accounts using auto-guided details and submit proof for verification.',
        active: true,
        steps: [
          'Generate and copy the Indian Name, DOB (Fixed 2000), suggested Gmail, and strong password.',
          'Create the Gmail account with the exact copied details.',
          'Submit the created Gmail address below for verification and payout.',
        ],
      },
      {
        id: 'task_special',
        code: 'special_login',
        title: 'Special Login Task',
        category: 'Daily Desk',
        rewardLabel: 'Daily ₹200',
        minReward: 2,
        maxReward: 200,
        shortDesc: 'Install official partner apps and unlock up to 100 daily number boxes.',
        active: true,
        steps: [
          'Open the 100-Box Number Desk and select the next unlocked slot.',
          'Complete the daily check-in activity to mark the box verified.',
          'Reach 25, 50, or 100 boxes to claim up to ₹200 daily.',
        ],
      },
      {
        id: 'task_wa',
        code: 'whatsapp_share',
        title: 'WhatsApp & Social Share',
        category: 'Social Tasks',
        rewardLabel: '₹25 – ₹100 / campaign',
        minReward: 25,
        maxReward: 100,
        shortDesc: 'Share verified campaigns with friends or groups and upload screenshot proof.',
        active: true,
        steps: [
          'Use the 1-click Share button to send the invite link to WhatsApp contacts or groups.',
          'Track progress toward 25 (₹25), 50 (₹50), and 100 (₹100) shares.',
          'Attach your screenshot proof and submit your reward claim.',
        ],
      },
      {
        id: 'task_tg',
        code: 'telegram_join',
        title: 'Telegram Channel Verification',
        category: 'Community Tasks',
        rewardLabel: '₹10 / task',
        minReward: 10,
        maxReward: 10,
        shortDesc: 'Join the official updates channel and submit your Telegram username.',
        active: true,
        steps: [
          'Follow the official OnlineEarning announcements channel.',
          'Keep notifications enabled for payout alerts and new tasks.',
          'Submit your Telegram handle to claim ₹10.',
        ],
      },
      {
        id: 'task_survey',
        code: 'survey_link',
        title: 'Earn More Link & Survey Task',
        category: 'Link Tasks',
        rewardLabel: '₹15 – ₹45 / task',
        minReward: 15,
        maxReward: 45,
        shortDesc: 'Complete short partner verification links and submit the confirmation code.',
        active: true,
        steps: [
          'Review the partner task instructions carefully.',
          'Complete the brief questionnaire without ad-blockers.',
          'Paste your completion reference ID below.',
        ],
      },
      {
        id: 'task_image',
        code: 'image_task',
        title: 'Image & Screenshot Upload Task',
        category: 'Image Tasks',
        rewardLabel: '₹15 – ₹50 / image',
        minReward: 15,
        maxReward: 50,
        shortDesc: 'Upload clear verification screenshot/image proof and caption for instant admin check.',
        active: true,
        steps: [
          'Complete the assigned promo post / share / review action and take a clear full-screen screenshot.',
          'Choose or capture the proof image inside the uploader below.',
          'Add a brief caption / username and submit securely for verification.',
        ],
      },
    ],
    submissions: [
      {
        id: 'SUB-1042',
        userId: 'usr_demo_01',
        userName: 'Sunny Kumar',
        taskCode: 'smart_gmail',
        taskTitle: 'Fresh Gmail Account Creation',
        proofSummary: 'rohan.sharma482@gmail.com',
        amount: 24,
        status: 'Approved',
        submittedAt: '18 Dec 2026, 04:15 PM',
      },
      {
        id: 'SUB-1043',
        userId: 'usr_demo_01',
        userName: 'Sunny Kumar',
        taskCode: 'smart_gmail',
        taskTitle: 'Fresh Gmail Account Creation',
        proofSummary: 'priya.patel719@gmail.com',
        amount: 35,
        status: 'Pending',
        submittedAt: '19 Dec 2026, 11:05 AM',
      },
      {
        id: 'SUB-1044',
        userId: 'usr_demo_01',
        userName: 'Sunny Kumar',
        taskCode: 'whatsapp_share',
        taskTitle: 'WhatsApp & Social Share',
        proofSummary: '25 Shares Milestone · screenshot_25.png',
        amount: 25,
        status: 'Approved',
        submittedAt: '17 Dec 2026, 06:40 PM',
      },
      {
        id: 'SUB-1045',
        userId: 'usr_demo_01',
        userName: 'Sunny Kumar',
        taskCode: 'smart_gmail',
        taskTitle: 'Fresh Gmail Account Creation',
        proofSummary: 'arjun.verma205@gmail.com',
        amount: 24,
        status: 'Pending',
        submittedAt: '19 Dec 2026, 02:20 PM',
      },
    ],
    withdrawals: [
      {
        id: 'WD-8801',
        userId: 'usr_demo_01',
        userName: 'Sunny Kumar',
        method: 'UPI',
        destination: 'sunny@ybl',
        amount: 200,
        status: 'Paid',
        requestedAt: '14 Dec 2026, 09:30 AM',
      },
      {
        id: 'WD-8814',
        userId: 'usr_demo_01',
        userName: 'Sunny Kumar',
        method: 'Recharge',
        destination: 'Jio · 9876543210 (₹199 Plan)',
        amount: 200,
        status: 'Paid',
        requestedAt: '16 Dec 2026, 05:10 PM',
      },
    ],
    complaints: [
      {
        id: 'TKT-302',
        userId: 'usr_demo_01',
        userName: 'Sunny Kumar',
        category: 'Pending / Hold Balance Delay',
        subject: 'Gmail submission SUB-1043 review time',
        message: 'Submitted my fresh Gmail task earlier today. When will it move to approved balance?',
        status: 'Resolved',
        reply: 'Reviewed by desk. Fresh Gmail tasks are verified within 24 hours of submission.',
        createdAt: '19 Dec 2026, 12:15 PM',
      },
    ],
    referrals: [
      {
        id: 'REF-1',
        name: 'Rahul Verma',
        joinedAt: '10 Dec 2026',
        tasksCompleted: 4,
        bonusStatus: 'Credited',
        bonusAmount: 5,
      },
      {
        id: 'REF-2',
        name: 'Neha Singh',
        joinedAt: '16 Dec 2026',
        tasksCompleted: 1,
        bonusStatus: 'Pending',
        bonusAmount: 5,
      },
    ],
    affiliateVideos: [
      {
        id: 'AFF-501',
        userId: 'usr_admin_01',
        userName: 'Portal Admin',
        platform: 'YouTube Shorts',
        url: 'https://youtube.com/shorts/onlineearning-demo',
        views: 14200,
        payout: 142,
        status: 'Approved',
        submittedAt: '15 Dec 2026',
      },
    ],
    contactMessages: [],
    settings: {
      appVersion: PORTAL_CONFIG.appVersion,
      versionDate: '26 Dec 2026',
      withdrawalsEnabled: true,
      maintenanceMode: false,
      minWithdrawal: 25,
      referralBonus: 2,
      signupBonus: 5,
      telegramBonus: 3,
      versionEpoch: PORTAL_CONFIG.versionEpoch,
    },
  };
}

export function loadPortalState(): PortalState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw) as Partial<PortalState>;
    const initial = createInitialState();
    return {
      ...initial,
      ...parsed,
      settings: { ...initial.settings, ...(parsed.settings || {}) },
    };
  } catch {
    return createInitialState();
  }
}

export function savePortalState(state: PortalState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted sandboxes
  }
}

export function formatINR(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function nowLabel(): string {
  return new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function todayShort(): string {
  return new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
