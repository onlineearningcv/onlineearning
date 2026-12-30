import React from 'react';
import {
  Camera,
  CreditCard,
  Mail,
  Share2,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Users,
  Video,
  Wallet,
} from 'lucide-react';
import { PORTAL_CONFIG } from '../store/portalStore';
import type {
  AppSettings,
  BuyerStoreConfig,
  DashboardTab,
  TaskDefinition,
} from '../types';

export type PortalBoxCategory = 'all' | 'earn' | 'buy' | 'wallet' | 'apps';

export interface ServiceStepGuide {
  step: string;
  title: string;
  detail: string;
}

export interface ServiceMetricChip {
  label: string;
  value: string;
}

export interface ServiceFaqItem {
  q: string;
  a: string;
}

export interface PortalServiceSpec {
  id: string;
  shortNavLabel: string;
  navSubtitle: string;
  filterGroup: Exclude<PortalBoxCategory, 'all'>;
  categoryPill: string;
  pillColor: string;
  iconBg: string;
  iconColor: string;
  btnGradient: string;
  accentHex: string;
  topRibbon?: string;
  title: string;
  description: string;
  bullets: [string, string, string];
  icon: React.ComponentType<{ className?: string }>;
  tab?: DashboardTab;
  taskCode?: TaskDefinition['code'];
  isApkCard?: boolean;
  /** Full Service Guide metadata shown when clicked before login. */
  overviewHeadline: string;
  whatIsIt: string;
  workflowSteps: ServiceStepGuide[];
  getMetrics: (settings: AppSettings, buyerCfg: BuyerStoreConfig) => ServiceMetricChip[];
  previewMock: {
    heading: string;
    rows: Array<{ label: string; value: string; badge?: string }>;
    footerHint: string;
  };
  importantRules: string[];
  faqs: ServiceFaqItem[];
}

export const PORTAL_SERVICES: PortalServiceSpec[] = [
  {
    id: 'sell_gmail',
    shortNavLabel: 'Sell Gmail',
    navSubtitle: 'Fresh Gmail submit & earn ₹14–₹35',
    filterGroup: 'earn',
    categoryPill: 'SELL GMAIL',
    pillColor: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300',
    iconBg: 'bg-emerald-500/15 border-emerald-400/30',
    iconColor: 'text-emerald-400',
    btnGradient: 'from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500',
    accentHex: '#10b981',
    topRibbon: '₹14 – ₹35 / MAIL',
    title: 'Sell Fresh Gmail Accounts',
    description:
      'Step-by-step guided identity aur strong password copy karke fresh Gmails submit karein aur verified payout paayein.',
    bullets: [
      '₹14 – ₹35 Per Verified Gmail',
      '60s Security Timer & Duplicate Block',
      'Live Admin Review & Instant Credit',
    ],
    icon: Mail,
    tab: 'tasks',
    taskCode: 'smart_gmail',
    overviewHeadline: 'Fresh Gmail Banayein, Password Submit Karein aur Har Verified Gmail par ₹14–₹35 Kamayein',
    whatIsIt:
      'Yeh OnlineEarning ka main earning portal hai. Andar jaane par system aapko khud ek unique Indian Name, Fixed DOB (2000), suggested Gmail address aur strong Password generate karke deta hai. Aapko wahi details copy karke ek naya Gmail create karna hota hai aur yahan submit kar dena hota hai.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Identity & Password Copy Karein',
        detail:
          'Dashboard → Micro-Tasks → "Fresh Gmail Account Creation" me jaakar auto-generated First Name, Last Name, suggested Gmail aur Password copy karein.',
      },
      {
        step: 'Step 2',
        title: 'Apne Phone/Browser me Gmail Create Karein',
        detail:
          'Google account creation screen par bilkul wahi Name, DOB (2000) aur suggested Gmail/Password dalkar fresh account banayein.',
      },
      {
        step: 'Step 3',
        title: '60-Second Timer Complete Karke Submit Karein',
        detail:
          'Details copy karne ke baad 60 second ka verification countdown chalta hai. Timer pura hote hi exact Gmail aur Password dalkar Submit button dabayein.',
      },
      {
        step: 'Step 4',
        title: 'Admin Approval & Wallet Credit',
        detail:
          'Background anti-duplicate & authenticity verification pass hone par Admin approval dete hi ₹14 se ₹35 directly aapke Withdraw Wallet me add ho jaata hai.',
      },
    ],
    getMetrics: () => [
      { label: 'Per Verified Gmail', value: '₹14 – ₹35' },
      { label: 'Security Cooldown', value: '60 Seconds' },
      { label: 'Duplicate Check', value: 'Live Auto-Block' },
      { label: 'Withdrawal Eligible', value: 'Instant After Approval' },
    ],
    previewMock: {
      heading: 'Inside Workspace Preview — Fresh Gmail Generator',
      rows: [
        { label: 'Auto Identity Name', value: 'Aarav Verma (DOB: 2000)', badge: 'Copy Ready' },
        { label: 'Suggested Email', value: 'aarav.verma2000.xx@gmail.com', badge: 'Unique Check' },
        { label: 'Generated Password', value: 'Strong 12-Char Encrypted', badge: '1-Tap Copy' },
        { label: 'Submission Guard', value: '60s Countdown + Device/IP Lock', badge: 'Active' },
      ],
      footerHint: 'Login karne ke baad aap sidha is live generator screen ke andar pahunch jayenge.',
    },
    importantRules: [
      'Same Gmail dobara submit karne par system auto-reject aur duplicate block kar deta hai.',
      'VPN / Proxy app ON hone par task submission block rahegi — genuine network use karein.',
      'Kam se kam 2 submissions ke baad profile (Name, Email, 10-digit Mobile) verified hona zaroori hai.',
      'Bina account create kiye fake ya random Gmail dalne par account suspend ho sakta hai.',
    ],
    faqs: [
      {
        q: 'Ek din me kitne Gmail submit kar sakte hain?',
        a: 'Har genuine fresh Gmail submit kar sakte hain; bas har copy ke baad 60 second ka genuine creation timer follow karna hota hai.',
      },
      {
        q: 'Paisa kab aur kahan milta hai?',
        a: 'Admin approve karte hi amount aapke main Wallet me credit ho jaata hai, jise aap ₹25+ hone par apne Bank me withdraw kar sakte hain.',
      },
    ],
  },
  {
    id: 'buy_gmail',
    shortNavLabel: 'Buy Gmails',
    navSubtitle: 'Buy Approved Gmails @ ₹25/mail via UPI',
    filterGroup: 'buy',
    categoryPill: 'BUYER STORE',
    pillColor: 'border-sky-400/40 bg-sky-500/15 text-sky-300',
    iconBg: 'bg-sky-500/15 border-sky-400/30',
    iconColor: 'text-sky-400',
    btnGradient: 'from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500',
    accentHex: '#0ea5e9',
    topRibbon: '★ INSTANT UPI AUTO-VERIFY',
    title: 'Buy Approved Gmails',
    description:
      'Approved fresh Gmails sirf ₹25/Gmail par purchase karein. Live Razorpay-style UPI QR checkout & Buyer APK Vault sync.',
    bullets: [
      'Minimum 1 Gmail Order (₹25 Only)',
      'Auto-Verify UPI + Anti-Fraud UTR Lock',
      'Copy-Only Secured Buyer APK Vault',
    ],
    icon: ShoppingBag,
    tab: 'buyer_desk',
    overviewHeadline: 'Verified Fresh Gmails Kharidein — Razorpay-Style UPI QR Checkout & Secure Copy-Only Vault',
    whatIsIt:
      'Agar aapko business, testing ya automation ke liye quality-checked approved Gmail accounts chahiye, to aap Buyer Store se minimum 1 Gmail (₹25/Gmail) se lekar 500 Gmails tak order kar sakte hain. Har order live FamApp/UPI Auto-Verify Gateway aur Anti-Fraud UTR Lock se verified hota hai.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Buyer Account Upgrade (₹15 One-Time)',
        detail:
          'Pehli baar Buyer Store kholne par Razorpay-style UPI QR se ₹15 one-time Buyer Fee pay karein aur apna 12-Digit Buyer Security PIN set karein.',
      },
      {
        step: 'Step 2',
        title: 'Gmail Quantity Select Karein (Min 1)',
        detail:
          '1, 2, 5, 10, 25, 50, 100 ya custom quantity (1–500) chunein — total amount automatically ₹25 × Quantity calculate hota hai.',
      },
      {
        step: 'Step 3',
        title: 'Razorpay-Style UPI QR & UTR Auto-Verify',
        detail:
          'PhonePe, GPay, Paytm ya FamApp se exact amount pay karein. Gateway har few seconds me auto-check karta hai; zaroorat padne par 12-digit UTR dalkar instant verify kar sakte hain.',
      },
      {
        step: 'Step 4',
        title: 'Buyer APK Vault me Copy-Only Access',
        detail:
          'Admin verification ke turant baad saare purchased Gmails aur Passwords serial number wise aapke Buyer Portal aur OnlineEarningBuyer APK me unlock ho jaate hain.',
      },
    ],
    getMetrics: (_s, buyerCfg) => [
      { label: 'Rate Per Gmail', value: `₹${buyerCfg.unitPriceInr || 25} / Gmail` },
      { label: 'One-Time Upgrade Fee', value: `₹${buyerCfg.upgradeFeeInr || 15}` },
      { label: 'Minimum Order', value: '1 Gmail' },
      { label: 'Delivery Mode', value: 'Buyer Vault + APK' },
    ],
    previewMock: {
      heading: 'Inside Buyer Checkout & Vault Preview',
      rows: [
        { label: 'Package Selection', value: '1 to 500 Approved Gmails', badge: '₹25 / Mail' },
        { label: 'Checkout Gateway', value: 'UPI QR + PhonePe/GPay/Paytm Intent', badge: 'Auto-Verify' },
        { label: 'Fraud Protection', value: '12-Digit UTR Anti-Reuse Lock', badge: 'HMAC Signed' },
        { label: 'Vault Access', value: 'Copy-Only Numbered List + 12-Digit PIN', badge: 'Buyer APK' },
      ],
      footerHint: 'Login ke baad aap sidha Buy Gmail (Buyer Desk) par pahunch jayenge jahan payment QR & order history milta hai.',
    },
    importantRules: [
      'Ek hi UTR number dobara ya kisi aur order me use karne par system fraud block laga deta hai.',
      'Purchased Gmails ki full list Export/Download nahi hoti — sirf secured Copy-Only access Buyer APK/Portal me milta hai.',
      'Buyer APK (`v1.2.1`) login karne par 12-Digit PIN aur 1-time Face Capture mandatory hota hai.',
      'Agar UPI payment cut gaya ho aur order pending dikhe to Payments tab se turant UTR complaint & Re-Check kar sakte hain.',
    ],
    faqs: [
      {
        q: 'Kya main sirf 1 Gmail buy karke test kar sakta hoon?',
        a: 'Haan! Minimum order quantity 1 Gmail (₹25) rakhi gayi hai taaki aap pehle test kar sakein.',
      },
      {
        q: 'Payment karne ke baad agar verify me delay ho to kya karein?',
        a: 'Checkout modal ke andar hi 12-digit UTR enter karke Re-Check karein ya Payments & Complaints tab me proof ke saath dispute bhejein.',
      },
    ],
  },
  {
    id: 'special_login',
    shortNavLabel: 'Special Task',
    navSubtitle: '100-Box Daily Number Desk (Up to ₹200)',
    filterGroup: 'earn',
    categoryPill: 'DAILY TASK',
    pillColor: 'border-purple-400/40 bg-purple-500/15 text-purple-300',
    iconBg: 'bg-purple-500/15 border-purple-400/30',
    iconColor: 'text-purple-400',
    btnGradient: 'from-purple-600 to-violet-600 hover:from-purple-500 hover:to-violet-500',
    accentHex: '#a855f7',
    title: 'Special Login 100-Box Desk',
    description:
      'Official partner apps activate karke daily ₹200 100-Box Number Desk (#1–#100) unlock aur track karein.',
    bullets: [
      'Up to ₹200 Daily Desk Payout',
      'Unlocked 1–100 Interactive Grid',
      'Fast Approval & Password Access',
    ],
    icon: Sparkles,
    tab: 'special_login',
    overviewHeadline: '100-Box Interactive Number Desk (#1–#100) Unlock Karein aur Daily ₹200 Tak Kamayein',
    whatIsIt:
      'Special Login Task ek high-value daily milestone desk hai jahan aapko #1 se #100 tak numbers grid aur ek assigned access password milta hai. Partner login step complete karke jab desk approve hota hai to aap har completed box tick karke daily bonus claim kar sakte hain.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Special Task Access Request Bhejein',
        detail:
          'Dashboard me Special Login tab kholkar ek click me approval request submit karein.',
      },
      {
        step: 'Step 2',
        title: 'Admin Password & Assigned Box Range Paayein',
        detail:
          'Admin aapke request ko approve karke aapka dedicated login password aur active number boxes enable kar deta hai.',
      },
      {
        step: 'Step 3',
        title: '#1–#100 Grid Boxes Complete Karein',
        detail:
          'Assigned password aur instructions ke saath har daily number box par kaam complete karke box status mark karein.',
      },
      {
        step: 'Step 4',
        title: 'Daily Milestone Bonus Receive Karein',
        detail:
          'Target boxes complete hote hi ₹200 tak daily special payout directly wallet me add ho jaata hai.',
      },
    ],
    getMetrics: () => [
      { label: 'Daily Potential', value: 'Up to ₹200 / Day' },
      { label: 'Interactive Grid', value: '100 Boxes (#1–#100)' },
      { label: 'Access Control', value: 'Admin Password Unlocked' },
      { label: 'Progress Sync', value: 'Real-Time Cloud' },
    ],
    previewMock: {
      heading: 'Inside Workspace Preview — 100-Box Desk',
      rows: [
        { label: 'Approval Status', value: 'Request → Admin Approved', badge: 'Fast Review' },
        { label: 'Assigned Access Pass', value: 'Shown Directly on Desk', badge: 'Verified' },
        { label: 'Number Matrix Grid', value: 'Boxes #001 to #100 Clickable', badge: 'Interactive' },
        { label: 'Milestone Reward', value: '₹200 Daily Target Progress Bar', badge: 'Live Tracking' },
      ],
      footerHint: 'Login karte hi Special Login 100-Box Desk screen open ho jayegi.',
    },
    importantRules: [
      'Desk tabhi unlock hota hai jab Admin aapki Special Request ko Approved mark kar de.',
      'Assigned password aur numbers sirf aapke apni User ID ke liye valid hote hain.',
      'Boxes ko bina real work complete kiye random tick karne par verification hold lag sakta hai.',
    ],
    faqs: [
      {
        q: 'Kya har user Special Login Desk access kar sakta hai?',
        a: 'Haan, login karne ke baad Request submit karein; Admin approve karte hi password aur grid unlock ho jaata hai.',
      },
    ],
  },
  {
    id: 'image_task',
    shortNavLabel: 'Image Task',
    navSubtitle: 'Upload task proof screenshot & earn ₹15–₹50',
    filterGroup: 'earn',
    categoryPill: 'PROOF TASK',
    pillColor: 'border-amber-400/40 bg-amber-500/15 text-amber-300',
    iconBg: 'bg-amber-500/15 border-amber-400/30',
    iconColor: 'text-amber-400',
    btnGradient: 'from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500',
    accentHex: '#f59e0b',
    title: 'Image & Screenshot Task',
    description:
      'Gallery ya camera se direct task proof screenshot upload karke ₹15–₹50 per submission earn karein.',
    bullets: [
      '₹15 – ₹50 Verified Image Rewards',
      'Works on Web Portal & User APK',
      'IP, Device & Location Security Verified',
    ],
    icon: Camera,
    tab: 'tasks',
    taskCode: 'image_task',
    overviewHeadline: 'Task Complete Karke Real Screenshot/Photo Upload Karein — ₹15 se ₹50 Per Proof Paayein',
    whatIsIt:
      'Image & Screenshot Task me aapko portal par diye gaye campaign instructions follow karne hote hain aur proof ke roop me clear screenshot ya camera image upload karni hoti hai. Yeh task Web Portal aur User Android APK (`v1.1.3`) dono me seamless chalta hai.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Task Instructions Check Karein',
        detail:
          'Micro-Tasks → Image & Screenshot Task me jaakar current task details aur proof requirements padhein.',
      },
      {
        step: 'Step 2',
        title: 'Proof Screenshot / Photo Ready Karein',
        detail:
          'Kaam pura hone ke baad clear uncropped screenshot ya camera image capture karein jisme details saaf dikhein.',
      },
      {
        step: 'Step 3',
        title: 'Image Upload & Notes Submit Karein',
        detail:
          'Upload Proof button se photo choose karein (background me IP, Device aur GPS integrity check chalta hai) aur Submit karein.',
      },
      {
        step: 'Step 4',
        title: 'Verification & ₹15–₹50 Reward Credit',
        detail:
          'Admin proof image check karke approve karta hai aur reward amount turant Wallet me credit hota hai.',
      },
    ],
    getMetrics: () => [
      { label: 'Reward Per Proof', value: '₹15 – ₹50' },
      { label: 'Supported Upload', value: 'JPG / PNG / Camera' },
      { label: 'Platform Support', value: 'Web + User APK v1.1.3' },
      { label: 'Security Check', value: 'IP + Location Guard' },
    ],
    previewMock: {
      heading: 'Inside Image Upload Task Screen',
      rows: [
        { label: 'Task Proof Picker', value: 'Gallery Photo / Live Camera', badge: 'Instant Preview' },
        { label: 'Optional Proof Note', value: 'Username / Timestamp Note', badge: 'Optional' },
        { label: 'Anti-Spoof Check', value: 'Device & Network Guard', badge: 'Auto Verified' },
        { label: 'Payout Status', value: 'Pending → Approved (₹15–₹50)', badge: 'Wallet Credit' },
      ],
      footerHint: 'Login ke baad aap sidha Image & Screenshot Task composer par open honge.',
    },
    importantRules: [
      'Cropped, edited ya kisi aur user ka purana screenshot upload karne par immediate rejection milega.',
      'Background location/IP security verification fail hone par ya VPN ON hone par submission block hogi.',
    ],
    faqs: [
      {
        q: 'Kya phone se direct camera photo upload kar sakte hain?',
        a: 'Haan, Web browser aur User APK dono me Gallery aur Camera dono ka option milta hai.',
      },
    ],
  },
  {
    id: 'whatsapp_share',
    shortNavLabel: 'WhatsApp Share',
    navSubtitle: '+5 Share Counter & ₹25–₹300 Milestone Pay',
    filterGroup: 'earn',
    categoryPill: 'CAMPAIGNS',
    pillColor: 'border-teal-400/40 bg-teal-500/15 text-teal-300',
    iconBg: 'bg-teal-500/15 border-teal-400/30',
    iconColor: 'text-teal-400',
    btnGradient: 'from-teal-600 to-cyan-600 hover:from-teal-500 hover:to-cyan-500',
    accentHex: '#14b8a6',
    title: 'WhatsApp & Social Share',
    description:
      'Verified portal links doston & groups me +5 batches ke saath share karein aur ₹25–₹300 milestone payouts claim karein.',
    bullets: [
      '₹25 – ₹300 Milestone Payouts',
      '+5 Auto Counter & Screenshot Proof',
      'Instant Referral Sync Tracking',
    ],
    icon: Share2,
    tab: 'tasks',
    taskCode: 'whatsapp_share',
    overviewHeadline: 'WhatsApp Groups & Contacts me +5 Batches Share Karein — ₹25 se ₹300 Milestone Payouts',
    whatIsIt:
      'WhatsApp & Social Share campaign me aap apna referral-tagged portal link active groups aur friends ko share karte hain. Built-in +5 Batch Counter aapke progress track karta hai aur 25, 50, ya 100+ verified shares hone par cash milestone reward milta hai.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Campaign Share Message Open Karein',
        detail:
          'Micro-Tasks → WhatsApp & Social Share kholkar pre-formatted referral invite text copy ya direct Share dabayein.',
      },
      {
        step: 'Step 2',
        title: '+5 Batch Counter Track Karein',
        detail:
          'Har 5 genuine shares par "+5 Add Shares" button tap karke apna milestone progress aage badhayein.',
      },
      {
        step: 'Step 3',
        title: 'Target Milestone Screenshot Upload Karein',
        detail:
          '25 Shares (₹25), 50 Shares (₹50), ya 100+ Shares complete hone par chats ke clear proof screenshots attach karein.',
      },
      {
        step: 'Step 4',
        title: 'Cash Milestone + Referral Commission Paayein',
        detail:
          'Share proof verify hone par milestone payout to milta hi hai, saath me aapke link se join karne par extra Refer bonus bhi milta hai.',
      },
    ],
    getMetrics: () => [
      { label: 'Milestone Payouts', value: '₹25 – ₹300' },
      { label: 'Share Step Counter', value: '+5 Per Batch' },
      { label: '25 / 50 / 100 Targets', value: '₹25 / ₹50 / ₹100+' },
      { label: 'Bonus Synergy', value: 'Auto Referral Tracked' },
    ],
    previewMock: {
      heading: 'Inside WhatsApp Share Desk Preview',
      rows: [
        { label: 'Progress Meter', value: '0 / 100 Shares (+5 Increment)', badge: 'Live Bar' },
        { label: 'Invite Link', value: 'Personal Referral Code Auto-Attached', badge: '1-Tap Share' },
        { label: 'Proof Upload', value: 'Screenshot of Shared Chats', badge: 'Required' },
        { label: 'Dual Benefit', value: 'Campaign Payout + ₹2/Friend Refer', badge: '2x Earn' },
      ],
      footerHint: 'Login ke baad WhatsApp & Social Share counter direct open ho jayega.',
    },
    importantRules: [
      'Counter ko bina genuine WhatsApp chats me share kiye +5 click karne par fake claim reject ho jayega.',
      'Proof screenshot me group names aur recent shared timestamp clear dikhna chahiye.',
    ],
    faqs: [
      {
        q: 'Kya ek hi group me baar-baar share count hoga?',
        a: 'Nahi, genuine payouts ke liye alag-alag active groups aur genuine contacts me share proof dikhana zaroori hai.',
      },
    ],
  },
  {
    id: 'affiliate',
    shortNavLabel: 'Creator Affiliate',
    navSubtitle: '₹10 / 1,000 YouTube Shorts & Reels Views',
    filterGroup: 'earn',
    categoryPill: 'CREATOR PAY',
    pillColor: 'border-rose-400/40 bg-rose-500/15 text-rose-300',
    iconBg: 'bg-rose-500/15 border-rose-400/30',
    iconColor: 'text-rose-400',
    btnGradient: 'from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500',
    accentHex: '#f43f5e',
    title: 'Creator Affiliate Program',
    description:
      'OnlineEarning par YouTube Shorts ya Instagram Reels banakar ₹10 per 1,000 verified views tak earn karein.',
    bullets: [
      '₹500+ Potential Affiliate Earnings',
      '₹10 Per 1,000 Verified Views',
      'Unlocks at 6 Gmails & 2 Active Refers',
    ],
    icon: Video,
    tab: 'affiliate',
    overviewHeadline: 'YouTube Shorts & Instagram Reels Banayein — ₹10 Per 1,000 Genuine Views Direct Wallet Me',
    whatIsIt:
      'Content creators ke liye bana Affiliate Program jisme aap OnlineEarning app ya Buyer Store ka genuine review/tutorial Short ya Reel banakar publish karte hain aur har 1,000 verified views par ₹10 kamate hain.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Eligibility Criteria Unlock Karein',
        detail:
          'Portal par kam se kam 6 Verified Gmail Tasks aur 2 Active Referrals complete karte hi Creator Affiliate form khul jaata hai.',
      },
      {
        step: 'Step 2',
        title: 'Short Video / Tutorial Publish Karein',
        detail:
          'YouTube Shorts ya Instagram Reels par genuine tutorial post karein aur description me apna referral code/portal link daalein.',
      },
      {
        step: 'Step 3',
        title: 'Video Link Submit Karein',
        detail:
          'Creator Affiliate tab me jaakar apna published Video URL aur views count submit karein.',
      },
      {
        step: 'Step 4',
        title: 'Views Verification & Payout Credit',
        detail:
          'Verified organic views check hone ke baad ₹10 per 1K views ke hisaab se bonus directly Wallet me add ho jaata hai.',
      },
    ],
    getMetrics: () => [
      { label: 'View Payout Rate', value: '₹10 / 1,000 Views' },
      { label: 'Unlock Requirement', value: '6 Gmails + 2 Refers' },
      { label: 'Supported Platforms', value: 'YouTube Shorts / Reels' },
      { label: 'Potential Bonus', value: '₹500+ Per Video' },
    ],
    previewMock: {
      heading: 'Inside Creator Affiliate Hub Preview',
      rows: [
        { label: 'Unlock Meter', value: 'Verified Gmails (0/6) + Refers (0/2)', badge: 'Auto Tracked' },
        { label: 'Video URL Submission', value: 'YouTube Shorts / Instagram Reel Link', badge: '1-Click' },
        { label: 'Views Rate', value: '₹10 per 1,000 Real Views', badge: 'Verified' },
        { label: 'Combined Earn', value: 'Views Payout + Joining Referrals', badge: 'Creator Mode' },
      ],
      footerHint: 'Login karte hi aap sidha apna Creator Affiliate unlock progress check kar sakte hain.',
    },
    importantRules: [
      'Bot views ya fake view panels use karne par video disqualify aur affiliate access block kar diya jayega.',
      'Video YouTube/Instagram guidelines ke anuroop educational format me honi chahiye.',
    ],
    faqs: [
      {
        q: 'Eligibility kab unlock hoti hai?',
        a: 'Jaise hi aapke account me 6 approved Gmail submissions aur 2 verified referrals poore hote hain, Creator submission form active ho jaata hai.',
      },
    ],
  },
  {
    id: 'wallet_withdraw',
    shortNavLabel: 'Withdraw & Bonus',
    navSubtitle: 'Bank Withdraw ₹25+, Refer & Bonuses',
    filterGroup: 'wallet',
    categoryPill: 'WALLET & BONUS',
    pillColor: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300',
    iconBg: 'bg-emerald-500/15 border-emerald-400/30',
    iconColor: 'text-emerald-400',
    btnGradient: 'from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500',
    accentHex: '#22c55e',
    title: 'Bank Withdraw, Refer & Bonus',
    description:
      '₹25 se direct Indian Bank account me withdraw karein — plus ₹5 Signup, ₹3 Telegram Join & ₹2 3-Level Referral Bonus.',
    bullets: [
      'All Indian Banks + IFSC Auto Lookup',
      '25% Withdrawal Tax Transparency',
      '3-Level Friend Refer & Bonus Program',
    ],
    icon: Wallet,
    tab: 'wallet',
    overviewHeadline: 'Direct Bank Withdrawal (₹25 Se Shuru) + Signup, Telegram & 3-Level Friend Refer Bonus',
    whatIsIt:
      'Yahan aapki saari verified earnings aur bonuses (₹5 Signup Bonus, ₹3 Telegram Joining Bonus, ₹2 Per Verified Friend Referral) ikattha hote hain. Wallet me ₹25+ hone par aap apna Bank Account + IFSC jodkar direct payout request laga sakte hain.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Bonuses Activate Karein',
        detail:
          'Account banate hi ₹5 Signup Bonus milta hai, official Telegram join karke ₹3 Bonus claim karein, aur friends ko refer karke ₹2 per friend paayein.',
      },
      {
        step: 'Step 2',
        title: 'Indian Bank Details Save Karein',
        detail:
          'Sabhi Indian Banks (SBI, HDFC, ICICI, Airtel Payments Bank, Paytm Payments Bank, Jio Payments Bank, etc.) ke saath Account Number + IFSC Code save karein.',
      },
      {
        step: 'Step 3',
        title: 'Preset Amount (₹25, ₹50, ₹75, ₹100 ya >₹100) Chunein',
        detail:
          '25% withdrawal tax transparency ke saath check karein ki total wallet me withdrawal + tax balance maujood hai.',
      },
      {
        step: 'Step 4',
        title: 'Face Verification & Bank Payout',
        detail:
          'Withdrawal lagane par anti-fraud face check hota hai (duplicate/multi-account shield), phir 24–48h me Bank credit hota hai.',
      },
    ],
    getMetrics: (settings) => [
      { label: 'Min Bank Withdraw', value: `₹${settings.minWithdrawal || 25}` },
      { label: 'Signup + TG Bonus', value: `₹${settings.signupBonus ?? 5} + ₹${settings.telegramBonus ?? 3}` },
      { label: 'Refer Bonus', value: `₹${settings.referralBonus ?? 2} / Friend (3-Level)` },
      { label: 'Withdrawal Tax', value: '25% Transparent Shield' },
    ],
    previewMock: {
      heading: 'Inside Withdraw Funds & Bonus Ledger',
      rows: [
        { label: 'Preset Payouts', value: '₹25 • ₹50 • ₹75 • ₹100 • Custom (>₹100)', badge: 'Bank Only' },
        { label: 'Bank Account Lock', value: '1 Bank Detail = 1 Account Unique Lock', badge: 'Anti-Fraud' },
        { label: '25% Tax Calculator', value: 'Shows Exact Net + Tax Requirement', badge: 'Clear UI' },
        { label: 'Bonus Streams', value: 'Signup + Telegram + Admin Bonus + Refer', badge: 'Verified' },
      ],
      footerHint: 'Login karne ke baad sidha Withdraw Funds & Bank Setup page open ho jayega.',
    },
    importantRules: [
      'Ek Bank Account / IFSC ek user ke use karne ke baad kisi doosre account me allow nahi hoga.',
      'Withdrawal request lagane ke liye total wallet me Payout Amount + 25% Tax ke barabar balance hona zaroori hai.',
      'Har withdrawal ke waqt security face check hota hai taaki multi-account fraud roka ja sake.',
    ],
    faqs: [
      {
        q: 'Kya Airtel / Paytm / Fino Payments Bank chalega?',
        a: 'Haan, sabhi scheduled Indian commercial aur Payments Banks IFSC ke saath supported hain.',
      },
      {
        q: '25% Withdrawal Tax kaise kaam karta hai?',
        a: 'Jaise ₹100 withdraw karna ho to 25% tax (₹25) ke saath total ₹125 available wallet balance hona chahiye.',
      },
    ],
  },
  {
    id: 'payments_complaints',
    shortNavLabel: 'Payments',
    navSubtitle: 'Live UPI Ledger, Receipts & Dispute Help',
    filterGroup: 'buy',
    categoryPill: 'PAYMENTS & HELP',
    pillColor: 'border-sky-400/40 bg-sky-500/15 text-sky-300',
    iconBg: 'bg-sky-500/15 border-sky-400/30',
    iconColor: 'text-sky-400',
    btnGradient: 'from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500',
    accentHex: '#38bdf8',
    title: 'Payments & Complaints Desk',
    description:
      'Har transaction (Paid, Pending, Failed, Expired) live dekhein aur kisi bhi UPI/order issue par direct ticket raise karein.',
    bullets: [
      'Full Gateway & UTR Ledger Tracking',
      '1-Click Payment Dispute & Proof Upload',
      'HMAC Signed Verified Receipts',
    ],
    icon: CreditCard,
    tab: 'payments',
    overviewHeadline: 'Apne Saare UPI Payments, Pending Orders & Complaints Ek Jagah Track Aur Verify Karein',
    whatIsIt:
      'Payments & Complaints Desk aapka complete payment passbook hai. Buyer Upgrade ₹15 aur Gmail Purchases ke har order ka live status (`Paid`, `Pending`, `Failed`, `Expired`) aur verified receipts yahan dikhte hain — aur kisi problem par yahin se screenshot & UTR lagakar complaint raise kar sakte hain.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Live Payment Ledger Dekhein',
        detail:
          'Dashboard → Payments & Complaints me apna har FamApp/UPI Gateway Order ID, UTR, Amount aur Current Status dekhein.',
      },
      {
        step: 'Step 2',
        title: 'Pending/Failed Issue par Click Karein',
        detail:
          'Agar UPI app se paise debit ho gaye hon lekin order Pending ya Failed dikhe to us specific transaction ko choose karein.',
      },
      {
        step: 'Step 3',
        title: 'Reason, 12-Digit UTR & Proof Attach Karein',
        detail:
          'Issue reason ("Debited but Failed", "Pending > 2 min", ya "Other"), UTR number aur payment screenshot upload karke Submit karein.',
      },
      {
        step: 'Step 4',
        title: 'Admin Gateway Re-Check & Instant Fix',
        detail:
          'Admin apne Payment Dashboard par instant Re-Check button chalakar gateway se match verify karta hai aur aapka order complete karta hai.',
      },
    ],
    getMetrics: () => [
      { label: 'Auto Poll Expiry', value: '2 Minutes Fast Window' },
      { label: 'Tracked Statuses', value: 'Paid / Pending / Failed / Expired' },
      { label: 'Dispute Resolution', value: 'UTR + Screenshot + Re-Check' },
      { label: 'Receipt Security', value: 'HMAC Verified Signature' },
    ],
    previewMock: {
      heading: 'Inside Payments & Complaints Desk Preview',
      rows: [
        { label: 'Order History', value: 'TXN / Session ID / UTR / Amount', badge: 'Live Sync' },
        { label: 'Payment Dispute Form', value: 'Select Transaction → Reason → Attach Proof', badge: '1-Click' },
        { label: 'Background Recovery', value: 'Auto-Verifies Even After Closing QR', badge: 'Safe Guard' },
        { label: 'Ticket Status', value: 'Open → Gateway Re-Checked → Resolved', badge: 'Transparent' },
      ],
      footerHint: 'Login karne ke baad sidha Payments & Complaints Ledger khul jayega.',
    },
    importantRules: [
      'Payment complaint raise karte waqt sahi Transaction ID, 12-digit UTR aur clear UPI payment screenshot upload karein.',
      'Kisi aur person ka UTR lagane ya fake receipt edit karne par complaint automatically reject hogi.',
    ],
    faqs: [
      {
        q: 'QR band hone ya 2 minute expiry ke baad payment ho jaye to kya hoga?',
        a: 'Background auto-check + Admin Gateway Re-Check aapke UTR se payment verify kar leta hai; bas Payments tab me order select karke UTR submit karein.',
      },
    ],
  },
  {
    id: 'official_apks',
    shortNavLabel: 'Android APKs',
    navSubtitle: 'Download User APK (v1.1.3) or Buyer APK (v1.2.1)',
    filterGroup: 'apps',
    categoryPill: 'ANDROID APPS',
    pillColor: 'border-indigo-400/40 bg-indigo-500/15 text-indigo-300',
    iconBg: 'bg-indigo-500/15 border-indigo-400/30',
    iconColor: 'text-indigo-400',
    btnGradient: 'from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500',
    accentHex: '#6366f1',
    title: 'Official Android APKs',
    description:
      'Dedicated User App ya Buyer Vault App alag-alag download karein — har button sirf wahi single official APK download karta hai.',
    bullets: [
      `User App ${PORTAL_CONFIG.userApkVersion} (Tasks + Withdraw)`,
      `Buyer App ${PORTAL_CONFIG.buyerApkVersion} (Copy-Only Vault)`,
      'Atomic In-App OTA Updater Enabled',
    ],
    icon: Smartphone,
    isApkCard: true,
    overviewHeadline: 'Dedicated Official Android Apps — User Earning App (v1.1.3) aur Buyer Vault App (v1.2.1)',
    whatIsIt:
      'OnlineEarning ke paas Android users ke liye do alag-alag native Flutter APKs hain: (1) User App (`OnlineEarning_v1.1.3.apk`) jisme Tasks, Camera Proof, Bank Withdrawal aur Referral chalte hain; aur (2) Buyer App (`OnlineEarningBuyer_v1.2.1.apk`) jisme UPI Checkout, 12-Digit PIN, Face Shield aur Copy-Only Gmail Vault chalta hai.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Apne Role ka Exact Single APK Download Karein',
        detail:
          'Agar aap earn/task karte hain to User APK chunein; agar aap approved Buyer hain to Buyer APK chunein — har link sirf wahi 1 APK download karta hai.',
      },
      {
        step: 'Step 2',
        title: 'Android "Install Unknown Apps" Allow Karein',
        detail:
          'Download complete hone par APK tap karein aur Browser/File Manager ko "Allow from this source" permission dein.',
      },
      {
        step: 'Step 3',
        title: 'Apne Portal Account se Sign In Karein',
        detail:
          'Jo email/password aapne Website par register kiya hai, usi ek Single Login se Android App me bhi sidha login ho jaata hai.',
      },
      {
        step: 'Step 4',
        title: 'Future Updates In-App Auto-Install Honge',
        detail:
          'v1.1.3+ ke baad naya update aane par popup me "Update Now" dabate hi app ke andar atomic `.part` verifier automatic install kar dega.',
      },
    ],
    getMetrics: () => [
      { label: 'User Earning APK', value: `${PORTAL_CONFIG.userApkVersion} (Tasks & Bank)` },
      { label: 'Buyer Vault APK', value: `${PORTAL_CONFIG.buyerApkVersion} (PIN + Copy Vault)` },
      { label: 'Single APK Link', value: 'Zero Multi-Download Bug' },
      { label: 'OTA Engine', value: 'Atomic In-App Updater' },
    ],
    previewMock: {
      heading: 'Official Android Apps Comparison',
      rows: [
        { label: 'User APK (v1.1.3)', value: 'Gmail Tasks • Image Camera • Bank Withdraw • Refer', badge: 'Earning App' },
        { label: 'Buyer APK (v1.2.1)', value: '12-Digit PIN • Face Capture • UPI QR • Copy-Only Vault', badge: 'Buyer Only' },
        { label: 'Install Engine', value: 'Android 8–15 FileProvider + Intent Guard', badge: 'OTA Fixed' },
        { label: 'Profile Shield', value: 'Read-Only Verified Identity + Password Change', badge: 'Secure' },
      ],
      footerHint: 'Aap bina login kiye bhi yahan se directly apna official single APK download kar sakte hain.',
    },
    importantRules: [
      'Buyer APK use karne ke liye pehle Buyer Desk me ₹15 fee + Admin Approval hona zaroori hai.',
      'Purane `v1.0.3` / pre-`v1.1.2` User APK par OTA plugin missing tha — ek baar `v1.1.3` APK install karne ke baad aage sab updates automatic chalenge.',
    ],
    faqs: [
      {
        q: 'Kya Website aur Android App me alag account banana hoga?',
        a: 'Nahi! Ek hi Email/Google Login se Website, User APK aur Buyer Vault teeno sync rehte hain.',
      },
    ],
  },
  {
    id: 'refer_tree',
    shortNavLabel: 'Refer & Earn Tree',
    navSubtitle: '₹2 per friend referral across 3 levels',
    filterGroup: 'wallet',
    categoryPill: '3-LEVEL REFER',
    pillColor: 'border-cyan-400/40 bg-cyan-500/15 text-cyan-300',
    iconBg: 'bg-cyan-500/15 border-cyan-400/30',
    iconColor: 'text-cyan-400',
    btnGradient: 'from-cyan-600 to-sky-600 hover:from-cyan-500 hover:to-sky-500',
    accentHex: '#06b6d4',
    title: 'Refer & Earn 3-Level Tree',
    description:
      'Apne referral code se friends ko invite karein — har verified friend par ₹2 bonus aur 3-level team tree tracking paayein.',
    bullets: [
      '₹2 Per Verified Friend Referral',
      '3-Level Admin Verified Referral Tree',
      'Live Friend Contact & Status List',
    ],
    icon: Users,
    tab: 'refer',
    overviewHeadline: 'Doston Ko Invite Karein — 3-Level Referral Tree & ₹2 Per Active Friend Bonus',
    whatIsIt:
      'Refer & Earn section me aapko apna unique referral code aur invite link milta hai. Jab aapka friend login karke account verify karta hai, wo aapke 3-Level Referral Tree me show hota hai aur Admin verify karte hi ₹2 withdrawal balance me unlock ho jaata hai.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Personal Referral Link Copy Karein',
        detail:
          'Dashboard → Refer & Earn me jaakar apna unique referral code/link 1 click me copy karein.',
      },
      {
        step: 'Step 2',
        title: 'Friends & Groups Ko Invite Karein',
        detail:
          'Sign up karte waqt aapka friend aapka referral code enter karega ya direct referral link se join karega.',
      },
      {
        step: 'Step 3',
        title: 'Live Friend List & Pending Verification Track Karein',
        detail:
          'Joined friends aapke wallet ke Pending Verification section aur Referral Tree me contact detail ke saath turant dikh jaate hain.',
      },
      {
        step: 'Step 4',
        title: 'Admin Verify & Withdrawal Unlock',
        detail:
          'Genuine user verification complete hone par ₹2 referral bonus withdrawable balance me add ho jaata hai.',
      },
    ],
    getMetrics: (settings) => [
      { label: 'Per Verified Refer', value: `₹${settings.referralBonus ?? 2}` },
      { label: 'Tree Structure', value: '3-Level Network' },
      { label: 'Tracking', value: 'Friend Status + Verification' },
      { label: 'New User Bonus', value: `₹${settings.signupBonus ?? 5} Signup Bonus` },
    ],
    previewMock: {
      heading: 'Inside 3-Level Refer & Earn Tree',
      rows: [
        { label: 'Unique Invite Code', value: 'Auto-Generated Per User ID', badge: '1-Tap Copy' },
        { label: 'Friend Status', value: 'Joined (Pending Verify) → Verified ✅', badge: 'Live Tree' },
        { label: 'Creator Unlock Boost', value: '2 Active Refers helps unlock Affiliate', badge: 'Bonus Goal' },
        { label: 'Withdraw Unlock', value: 'Direct Bank Withdraw Eligible', badge: 'Verified Cash' },
      ],
      footerHint: 'Login karne ke baad sidha Refer & Earn Tree dashboard khul jayega.',
    },
    importantRules: [
      'Same phone / self-referrals karne par referral verification automatically cancel ho jaati hai.',
      'Referred friend ka verified active account hona zaroori hai taaki ₹2 withdrawable unlock ho sake.',
    ],
    faqs: [
      {
        q: 'Friend ke join karte hi paisa kahan dikhta hai?',
        a: 'Wallet & Refer list me balance turant show hota hai aur Admin verification check ke baad withdraw ho sakta hai.',
      },
    ],
  },
];

export const PORTAL_CARD_IDS = [
  'sell_gmail',
  'buy_gmail',
  'special_login',
  'image_task',
  'whatsapp_share',
  'affiliate',
  'wallet_withdraw',
  'payments_complaints',
  'official_apks',
] as const;

export const NAV_TOP_SERVICE_IDS = [
  'sell_gmail',
  'buy_gmail',
  'special_login',
  'wallet_withdraw',
  'payments_complaints',
] as const;

export const MORE_NAV_SERVICE_IDS = [
  'image_task',
  'whatsapp_share',
  'affiliate',
  'refer_tree',
  'official_apks',
] as const;

/** Locate a service spec by its catalog id. */
export function findServiceById(id?: string | null): PortalServiceSpec | null {
  if (!id) return null;
  return PORTAL_SERVICES.find((s) => s.id === id) || null;
}

/** Match an SSO Dashboard route back to its user-friendly service spec. */
export function findServiceByRoute(
  route?: { tab: DashboardTab; taskCode?: TaskDefinition['code'] } | null
): PortalServiceSpec | null {
  if (!route) return null;
  if (route.taskCode) {
    const byCode = PORTAL_SERVICES.find(
      (s) => s.tab === route.tab && s.taskCode === route.taskCode
    );
    if (byCode) return byCode;
  }
  return PORTAL_SERVICES.find((s) => s.tab === route.tab) || null;
}
