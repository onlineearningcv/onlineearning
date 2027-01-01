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
  isUpcoming?: boolean;
  upcomingRewardText?: string;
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
    navSubtitle: 'Submit fresh Gmail accounts & earn ₹14–₹35',
    categoryPill: 'SELL GMAIL',
    pillColor: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300',
    iconBg: 'bg-emerald-500/15 border-emerald-400/30',
    iconColor: 'text-emerald-400',
    btnGradient: 'from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500',
    accentHex: '#10b981',
    topRibbon: '₹14 – ₹35 / ACCOUNT',
    title: 'Sell Fresh Gmail Accounts',
    description:
      'Generate guided identities, copy strong passwords, submit newly created Gmail accounts, and earn verified instant payouts.',
    bullets: [
      '₹14 – ₹35 Per Verified Account',
      '60s Security Guard & Duplicate Block',
      'Live Quality Review & Instant Credit',
    ],
    icon: Mail,
    tab: 'tasks',
    taskCode: 'smart_gmail',
    overviewHeadline: 'Create Fresh Gmail Accounts Using Guided Profiles and Earn ₹14–₹35 Per Verified Submission',
    whatIsIt:
      'This is the flagship digital micro-task portal on OnlineEarning. Inside your workspace, the system automatically generates a unique profile name, fixed year-2000 DOB, suggested Gmail address, and strong encrypted password. Simply copy those credentials, register the account cleanly, and submit it for quality verification and instant wallet credit.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Copy Guided Identity & Password',
        detail:
          'Open Dashboard → Micro-Tasks → "Fresh Gmail Account Creation" to copy the generated Name, fixed DOB (2000), suggested email, and password.',
      },
      {
        step: 'Step 2',
        title: 'Register the Gmail Account Cleanly',
        detail:
          'Use an incognito window or mobile device without 2-Step Verification enabled to create the account with the exact copied credentials.',
      },
      {
        step: 'Step 3',
        title: 'Complete the 60-Second Security Timer',
        detail:
          'A mandatory 60-second anti-spam cooldown begins when credentials are copied. Once elapsed, enter the created address and click Submit.',
      },
      {
        step: 'Step 4',
        title: 'Verification & Instant Wallet Credit',
        detail:
          'Once automated duplicate screening and quality review confirm the submission, ₹14 to ₹35 is credited directly to your wallet.',
      },
    ],
    getMetrics: () => [
      { label: 'Payout Per Verified Account', value: '₹14 – ₹35' },
      { label: 'Security Cooldown', value: '60 Seconds' },
      { label: 'Duplicate Protection', value: 'Real-Time Auto-Block' },
      { label: 'Payout Eligibility', value: 'Instant Upon Confirmation' },
    ],
    previewMock: {
      heading: 'Inside Workspace Preview — Guided Account Generator',
      rows: [
        { label: 'Generated Identity Name', value: 'Aarav Verma (DOB: 2000)', badge: '1-Click Copy' },
        { label: 'Suggested Email Address', value: 'aarav.verma2000.xx@gmail.com', badge: 'Unique Check' },
        { label: 'Generated Password', value: 'Strong 12-Character Encrypted', badge: 'Auto-Secured' },
        { label: 'Integrity Shield', value: '60s Timer + Network/Device Guard', badge: 'Active' },
      ],
      footerHint: 'Signing in takes you straight into this live credential generator workspace.',
    },
    importantRules: [
      'Submitting duplicate Gmail addresses triggers immediate rejection and account flagging.',
      'VPN or proxy connections are blocked during submissions — always connect from a standard residential network.',
      'Profile verification (Full Name, Email, and 10-digit Mobile) is mandatory after your first two submissions.',
      'Fake or uncreated Gmail submissions lead to permanent suspension.',
    ],
    faqs: [
      {
        q: 'How many accounts can I submit per day?',
        a: 'You may submit as many genuine fresh Gmail accounts as you create cleanly while respecting the 60-second verification interval per task.',
      },
      {
        q: 'When can I withdraw my task earnings?',
        a: 'As soon as your submission is verified and credited, earnings become available in your wallet for Bank withdrawal starting at ₹25.',
      },
    ],
  },
  {
    id: 'buy_gmail',
    shortNavLabel: 'Buy Gmails',
    navSubtitle: 'Purchase Pre-Verified Gmails @ ₹25 via UPI',
    categoryPill: 'BUYER STORE',
    pillColor: 'border-sky-400/40 bg-sky-500/15 text-sky-300',
    iconBg: 'bg-sky-500/15 border-sky-400/30',
    iconColor: 'text-sky-400',
    btnGradient: 'from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500',
    accentHex: '#0ea5e9',
    topRibbon: '★ INSTANT UPI AUTO-VERIFY',
    title: 'Buy Verified Gmail Accounts',
    description:
      'Purchase quality-verified fresh Gmail accounts from ₹25 each with Razorpay-style UPI QR checkout and secure Buyer APK Vault delivery.',
    bullets: [
      'Minimum 1 Account Order (₹25 Only)',
      'Auto-Verify UPI + Anti-Fraud UTR Lock',
      'Copy-Only Secured Buyer APK Vault',
    ],
    icon: ShoppingBag,
    tab: 'buyer_desk',
    overviewHeadline: 'Purchase Pre-Verified Gmail Accounts with Instant UPI Auto-Verification & Secured Vault Delivery',
    whatIsIt:
      'The Buyer Store provides businesses, marketers, and developers with quality-checked, newly verified Gmail accounts starting at just 1 account (₹25/account) up to bulk batches of 500. Orders run through an automated UPI QR verification gateway backed by strict 12-digit UTR anti-fraud locks.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Activate Buyer Membership (₹15 One-Time)',
        detail:
          'Pay the one-time ₹15 Buyer Upgrade Fee via the Razorpay-style UPI checkout modal and configure your personal 12-digit Buyer Security PIN.',
      },
      {
        step: 'Step 2',
        title: 'Select Account Quantity (Min 1)',
        detail:
          'Pick preset packs (1, 2, 5, 10, 25, 50, 100) or enter any custom quantity up to 500 accounts at ₹25 per verified account.',
      },
      {
        step: 'Step 3',
        title: 'Pay via UPI QR & Automated Verification',
        detail:
          'Complete payment using PhonePe, Google Pay, Paytm, or FamApp. Background polling verifies transactions automatically; 12-digit UTR claim is built in.',
      },
      {
        step: 'Step 4',
        title: 'Access Credentials Inside Buyer Vault',
        detail:
          'Once authorized, your purchased email addresses and passwords unlock sequentially inside your Buyer Portal and encrypted Buyer APK Vault.',
      },
    ],
    getMetrics: (_s, buyerCfg) => [
      { label: 'Unit Cost', value: `₹${buyerCfg.unitPriceInr || 25} / Account` },
      { label: 'One-Time Activation Fee', value: `₹${buyerCfg.upgradeFeeInr || 15}` },
      { label: 'Minimum Order', value: '1 Verified Account' },
      { label: 'Fulfillment Channel', value: 'Buyer Portal + Vault APK' },
    ],
    previewMock: {
      heading: 'Inside Buyer Checkout & Vault Preview',
      rows: [
        { label: 'Order Quantity', value: '1 to 500 Pre-Verified Accounts', badge: '₹25 / Unit' },
        { label: 'Checkout Gateway', value: 'UPI QR + PhonePe / GPay / Paytm', badge: 'Auto-Verify' },
        { label: 'Anti-Fraud Shield', value: 'Single-Use 12-Digit UTR Lock', badge: 'HMAC Signed' },
        { label: 'Credential Delivery', value: 'Copy-Only Vault + 12-Digit PIN', badge: 'Buyer APK' },
      ],
      footerHint: 'Signing in opens the Buy Verified Gmail Accounts checkout desk directly.',
    },
    importantRules: [
      'Reusing an existing 12-digit UTR across multiple orders triggers an immediate anti-fraud lock.',
      'Bulk download or export is disabled to protect delivery integrity; credentials stay copy-only inside your Buyer Vault.',
      'Buyer APK access requires your 12-digit security PIN and mandatory one-time facial verification.',
      'If UPI funds are debited while an order stays Pending, submit your UTR proof directly under Payments & Complaints for instant Re-Check.',
    ],
    faqs: [
      {
        q: 'Can I place a single-account test order first?',
        a: 'Yes! Minimum order quantity starts at just 1 account (₹25) so you can verify quality before ordering in bulk.',
      },
      {
        q: 'What if my UPI payment is debited after the 2-minute countdown?',
        a: 'Enter your 12-digit UTR inside the checkout drawer to trigger immediate verification, or attach your screenshot under the Payments tab for rapid resolution.',
      },
    ],
  },
  {
    id: 'special_login',
    shortNavLabel: 'Special Task',
    navSubtitle: '100-Box Daily Number Desk (Up to ₹200/Day)',
    categoryPill: 'DAILY TASK',
    pillColor: 'border-purple-400/40 bg-purple-500/15 text-purple-300',
    iconBg: 'bg-purple-500/15 border-purple-400/30',
    iconColor: 'text-purple-400',
    btnGradient: 'from-purple-600 to-violet-600 hover:from-purple-500 hover:to-violet-500',
    accentHex: '#a855f7',
    title: 'Special Login 100-Box Desk',
    description:
      'Activate partner check-ins and track progress across the interactive #1–#100 Number Desk to earn up to ₹200 daily.',
    bullets: [
      'Up to ₹200 Daily Desk Rewards',
      'Interactive #1–#100 Slot Grid',
      'Fast Authorization & Passkey Access',
    ],
    icon: Sparkles,
    tab: 'special_login',
    overviewHeadline: 'Unlock the Interactive 100-Box Number Matrix (#1–#100) and Earn Up to ₹200 Daily',
    whatIsIt:
      'The Special Login Desk is an advanced daily progression workspace featuring 100 numbered check-in slots (#1 to #100) and a dedicated desk passkey. After receiving desk authorization, complete partner check-ins and mark completed slots to unlock daily bonus tiers.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Submit Desk Activation Request',
        detail:
          'Open the Special Login Task tab inside your dashboard and submit a one-click authorization request.',
      },
      {
        step: 'Step 2',
        title: 'Receive Desk Passkey & Number Slots',
        detail:
          'Once authorized by the portal administrator, your dedicated access password and unlocked slot range appear automatically.',
      },
      {
        step: 'Step 3',
        title: 'Complete Slots #001 Through #100',
        detail:
          'Follow the partner login instructions for each active slot and toggle boxes complete inside the 100-Box matrix.',
      },
      {
        step: 'Step 4',
        title: 'Claim Daily ₹200 Milestone Credit',
        detail:
          'Hitting daily tier benchmarks credits up to ₹200 straight into your verified balance.',
      },
    ],
    getMetrics: () => [
      { label: 'Daily Reward Cap', value: 'Up to ₹200 / Day' },
      { label: 'Workspace Matrix', value: '100 Slots (#1–#100)' },
      { label: 'Access Security', value: 'Assigned Desk Passkey' },
      { label: 'Progress Sync', value: 'Real-Time Cloud Save' },
    ],
    previewMock: {
      heading: 'Inside Workspace Preview — 100-Box Matrix',
      rows: [
        { label: 'Desk Authorization', value: 'One-Click Request → Admin Authorized', badge: 'Fast Review' },
        { label: 'Assigned Passkey', value: 'Displayed Live on Your Desk', badge: 'Encrypted' },
        { label: 'Number Slot Grid', value: 'Interactive #001 to #100 Checkboxes', badge: 'Live Sync' },
        { label: 'Milestone Bonus', value: 'Up to ₹200 Daily Target Tracker', badge: 'Instant Progress' },
      ],
      footerHint: 'Signing in launches the Special Login 100-Box Desk directly.',
    },
    importantRules: [
      'Your assigned passkey and slot allocation remain bound exclusively to your registered User ID.',
      'Checking slots off without completing the corresponding partner activity triggers verification holds.',
    ],
    faqs: [
      {
        q: 'Who is eligible to request Special Login access?',
        a: 'Every registered member can submit an activation request inside the Special Login tab for administrator authorization.',
      },
    ],
  },
  {
    id: 'image_task',
    shortNavLabel: 'Image Task',
    navSubtitle: 'Submit verified proof screenshots & earn ₹15–₹50',
    categoryPill: 'PROOF TASK',
    pillColor: 'border-amber-400/40 bg-amber-500/15 text-amber-300',
    iconBg: 'bg-amber-500/15 border-amber-400/30',
    iconColor: 'text-amber-400',
    btnGradient: 'from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500',
    accentHex: '#f59e0b',
    title: 'Image & Screenshot Verification',
    description:
      'Upload high-clarity task proof screenshots from gallery or camera on Web or Android APK to earn ₹15–₹50 per submission.',
    bullets: [
      '₹15 – ₹50 Verified Proof Rewards',
      'Seamless Web & User APK Support',
      'IP, Device & Location Security Guard',
    ],
    icon: Camera,
    tab: 'tasks',
    taskCode: 'image_task',
    overviewHeadline: 'Upload Unedited Screenshot Proofs and Earn ₹15–₹50 Per Verified Submission',
    whatIsIt:
      'Image & Screenshot Verification tasks let you complete active digital assignments and attach clear visual proof directly from your desktop browser, phone gallery, or Android APK camera with instant status tracking.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Review Active Task Brief',
        detail:
          'Open Micro-Tasks → Image & Screenshot Verification to inspect the active campaign requirements.',
      },
      {
        step: 'Step 2',
        title: 'Capture Clear Uncropped Proof',
        detail:
          'Finish the required assignment and take a full, unedited screenshot or camera photo clearly displaying the completion screen.',
      },
      {
        step: 'Step 3',
        title: 'Attach Image & Submit Proof',
        detail:
          'Select your proof file and add an optional note. Background security telemetry verifies device integrity before submission.',
      },
      {
        step: 'Step 4',
        title: 'Quality Review & ₹15–₹50 Credit',
        detail:
          'Once reviewed and confirmed authentic, your ₹15–₹50 payout credits directly into your withdrawable wallet.',
      },
    ],
    getMetrics: () => [
      { label: 'Reward Range', value: '₹15 – ₹50 / Proof' },
      { label: 'Accepted Media', value: 'JPG / PNG / Camera' },
      { label: 'Device Support', value: 'Web Portal + User APK' },
      { label: 'Fraud Shield', value: 'IP + Location Verified' },
    ],
    previewMock: {
      heading: 'Inside Image Proof Submission Screen',
      rows: [
        { label: 'Media Selector', value: 'Gallery File / Direct Camera Capture', badge: 'Instant Preview' },
        { label: 'Submission Note', value: 'Handle or Timestamp Reference', badge: 'Optional' },
        { label: 'Security Check', value: 'VPN Block + Device Telemetry', badge: 'Auto Verified' },
        { label: 'Review Pipeline', value: 'Pending → Verified (₹15–₹50)', badge: 'Wallet Credit' },
      ],
      footerHint: 'Signing in opens the Image Proof submission composer immediately.',
    },
    importantRules: [
      'Cropped, manipulated, or recycled screenshots from other accounts are automatically rejected.',
      'Submissions attempted over active VPNs or proxy connections will be blocked.',
    ],
    faqs: [
      {
        q: 'Can I upload directly from my Android phone camera?',
        a: 'Yes! Both the mobile browser portal and our native User Android APK support direct camera capture and gallery upload.',
      },
    ],
  },
  {
    id: 'whatsapp_share',
    shortNavLabel: 'WhatsApp Share',
    navSubtitle: '+5 Share Batch Counter & ₹25–₹300 Payouts',
    categoryPill: 'CAMPAIGNS',
    pillColor: 'border-teal-400/40 bg-teal-500/15 text-teal-300',
    iconBg: 'bg-teal-500/15 border-teal-400/30',
    iconColor: 'text-teal-400',
    btnGradient: 'from-teal-600 to-cyan-600 hover:from-teal-500 hover:to-cyan-500',
    accentHex: '#14b8a6',
    title: 'WhatsApp & Social Share',
    description:
      'Promote verified portal invitations across groups and contacts in +5 batches to unlock ₹25–₹300 milestone rewards.',
    bullets: [
      '₹25 – ₹300 Milestone Payouts',
      '+5 Smart Counter & Proof Upload',
      'Synchronized Referral Tracking',
    ],
    icon: Share2,
    tab: 'tasks',
    taskCode: 'whatsapp_share',
    overviewHeadline: 'Share Portal Invitations Across Active Groups & Contacts — Earn ₹25 to ₹300 Milestones',
    whatIsIt:
      'Social Share Campaigns reward members for distributing verified referral invitations across WhatsApp contacts and active communities. A synchronized +5 batch counter tracks progress toward 25, 50, and 100+ share milestones.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Copy Personalized Campaign Invite',
        detail:
          'Open Micro-Tasks → WhatsApp & Social Share to copy or share your pre-tagged referral invite link.',
      },
      {
        step: 'Step 2',
        title: 'Log Batches with +5 Counter',
        detail:
          'After delivering each batch of 5 genuine shares, click "+5 Shares" to advance your live campaign meter.',
      },
      {
        step: 'Step 3',
        title: 'Upload Milestone Chat Proofs',
        detail:
          'Upon reaching 25 (₹25), 50 (₹50), or 100+ (up to ₹300) shares, upload clear screenshots displaying recipient groups.',
      },
      {
        step: 'Step 4',
        title: 'Dual Milestone + Referral Rewards',
        detail:
          'Collect milestone cash payouts once verified, alongside ₹2 bonuses whenever invited friends register and verify.',
      },
    ],
    getMetrics: () => [
      { label: 'Campaign Milestones', value: '₹25 – ₹300' },
      { label: 'Increment Step', value: '+5 Per Batch' },
      { label: 'Tier Targets', value: '25 / 50 / 100 Shares' },
      { label: 'Extra Synergy', value: 'Auto Referral Sync' },
    ],
    previewMock: {
      heading: 'Inside Social Share Campaign Tracker',
      rows: [
        { label: 'Campaign Meter', value: '0 / 100 Shares (+5 Increment)', badge: 'Live Bar' },
        { label: 'Referral Invite URL', value: 'Unique Invite Code Auto-Embedded', badge: '1-Tap Copy' },
        { label: 'Verification Proof', value: 'Multi-Chat Delivery Screenshots', badge: 'Required' },
        { label: 'Combined Reward', value: 'Milestone Cash + ₹2/Friend Bonus', badge: 'Double Earn' },
      ],
      footerHint: 'Signing in launches the WhatsApp & Social Share tracker immediately.',
    },
    importantRules: [
      'Incrementing the share counter repeatedly without real WhatsApp distribution results in claim rejection.',
      'Screenshots must clearly display distinct active groups or recipient timestamps.',
    ],
    faqs: [
      {
        q: 'Do repeated shares inside the same group count?',
        a: 'No — milestone verification requires distribution across distinct active groups or individual contacts.',
      },
    ],
  },
  {
    id: 'affiliate',
    shortNavLabel: 'Creator Affiliate',
    navSubtitle: '₹10 per 1,000 Shorts & Reels views',
    categoryPill: 'CREATOR PAY',
    pillColor: 'border-rose-400/40 bg-rose-500/15 text-rose-300',
    iconBg: 'bg-rose-500/15 border-rose-400/30',
    iconColor: 'text-rose-400',
    btnGradient: 'from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500',
    accentHex: '#f43f5e',
    title: 'Creator Affiliate Program',
    description:
      'Publish educational YouTube Shorts or Instagram Reels reviewing OnlineEarning tools and earn ₹10 per 1,000 verified views.',
    bullets: [
      '₹500+ Creator Bonus Potential',
      '₹10 Per 1,000 Verified Views',
      'Unlocks at 6 Verified Accounts & 2 Refers',
    ],
    icon: Video,
    tab: 'affiliate',
    overviewHeadline: 'Produce YouTube Shorts & Instagram Reels — Earn ₹10 Per 1,000 Genuine Organic Views',
    whatIsIt:
      'Built for digital creators and educators, the Affiliate Program pays ₹10 per 1,000 real views on tutorial YouTube Shorts or Instagram Reels showcasing OnlineEarning workflows and verified store tools.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Complete Creator Unlock Criteria',
        detail:
          'Verify 6 Gmail tasks and invite 2 active referrals to automatically unlock your Affiliate Submission Console.',
      },
      {
        step: 'Step 2',
        title: 'Publish Educational Video Content',
        detail:
          'Post an informative Short or Reel following platform guidelines with your personal invite code in the description.',
      },
      {
        step: 'Step 3',
        title: 'Submit Published Video URL',
        detail:
          'Paste your YouTube Shorts or Instagram Reel link and current view count inside the Creator Affiliate dashboard.',
      },
      {
        step: 'Step 4',
        title: 'Organic Audit & Direct Credit',
        detail:
          'After confirming organic view metrics, earnings calculate at ₹10 per 1,000 verified views and credit straight to your wallet.',
      },
    ],
    getMetrics: () => [
      { label: 'View Payout Rate', value: '₹10 / 1,000 Views' },
      { label: 'Unlock Benchmark', value: '6 Tasks + 2 Refers' },
      { label: 'Supported Channels', value: 'YouTube Shorts / Reels' },
      { label: 'Earning Potential', value: '₹500+ Per Campaign' },
    ],
    previewMock: {
      heading: 'Inside Creator Affiliate Workspace',
      rows: [
        { label: 'Eligibility Tracker', value: 'Verified Accounts (0/6) + Refers (0/2)', badge: 'Live Meter' },
        { label: 'Content URL Intake', value: 'YouTube Shorts / Instagram Reel URL', badge: '1-Click Submit' },
        { label: 'Audit Formula', value: '₹10 per 1,000 Verified Views', badge: 'Transparent' },
        { label: 'Dual Income', value: 'View Revenue + Referral Tree Bonus', badge: 'Creator Tier' },
      ],
      footerHint: 'Signing in takes you straight to your Creator Affiliate eligibility meter.',
    },
    importantRules: [
      'Bot-driven views or synthetic engagement services trigger permanent campaign disqualification.',
      'All published videos must comply with YouTube and Instagram community guidelines.',
    ],
    faqs: [
      {
        q: 'When does the Creator Affiliate submission form unlock?',
        a: 'It unlocks automatically once your account achieves 6 verified Gmail submissions and 2 active referrals.',
      },
    ],
  },
  {
    id: 'wallet_withdraw',
    shortNavLabel: 'Withdraw & Bonus',
    navSubtitle: 'Bank Withdrawals ₹25+, Referrals & Bonuses',
    categoryPill: 'WALLET & BONUS',
    pillColor: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300',
    iconBg: 'bg-emerald-500/15 border-emerald-400/30',
    iconColor: 'text-emerald-400',
    btnGradient: 'from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500',
    accentHex: '#22c55e',
    title: 'Bank Withdraw, Refer & Bonus',
    description:
      'Withdraw directly to Indian bank accounts starting at ₹25 — plus ₹5 Signup, ₹3 Telegram Join & ₹2 3-Level Referral Bonuses.',
    bullets: [
      'All Indian Banks + IFSC Auto Verification',
      '25% Transparent Withdrawal Shield',
      '3-Level Referral & Loyalty Bonus Hub',
    ],
    icon: Wallet,
    tab: 'wallet',
    overviewHeadline: 'Direct Bank Payouts Starting at ₹25 + Signup, Telegram & 3-Level Referral Rewards',
    whatIsIt:
      'Manage all verified task income, ₹5 Signup Bonus, ₹3 Telegram Join reward, and ₹2 multi-level referral earnings inside one unified wallet. Once your balance covers a payout preset plus 25% tax shield, withdraw straight to any Indian Bank or Payments Bank account.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Collect Welcome & Community Bonuses',
        detail:
          'Receive an instant ₹5 Signup Bonus upon onboarding, claim ₹3 by joining official Telegram channels, and earn ₹2 per verified referral.',
      },
      {
        step: 'Step 2',
        title: 'Bind Your Indian Bank & IFSC',
        detail:
          'Save your Bank Account and IFSC Code (major national banks plus Airtel, Paytm, Fino & Jio Payments Banks supported).',
      },
      {
        step: 'Step 3',
        title: 'Choose Payout Tier (₹25–₹100 or >₹100)',
        detail:
          'Pick ₹25, ₹50, ₹75, ₹100, or custom amounts above ₹100 while ensuring balance covers payout + 25% tax reserve.',
      },
      {
        step: 'Step 4',
        title: 'Facial Identity Check & Bank Settlement',
        detail:
          'Each withdrawal triggers a fast anti-fraud face check before routing payouts directly to your bound bank account within 24–48 hours.',
      },
    ],
    getMetrics: (settings) => [
      { label: 'Minimum Withdrawal', value: `₹${settings.minWithdrawal || 25}` },
      { label: 'Welcome + Community', value: `₹${settings.signupBonus ?? 5} + ₹${settings.telegramBonus ?? 3}` },
      { label: 'Referral Bonus', value: `₹${settings.referralBonus ?? 2} / Friend (3-Tier)` },
      { label: 'Payout Tax Shield', value: '25% Transparent' },
    ],
    previewMock: {
      heading: 'Inside Withdraw Funds & Rewards Ledger',
      rows: [
        { label: 'Withdrawal Tiers', value: '₹25 • ₹50 • ₹75 • ₹100 • Custom (>₹100)', badge: 'Bank Only' },
        { label: 'Account Lock Guard', value: '1 Bank Account = 1 User Profile Lock', badge: 'Anti-Fraud' },
        { label: '25% Tax Preview', value: 'Auto-Computes Total Required Balance', badge: 'Clear UI' },
        { label: 'Reward Streams', value: 'Tasks + Signup + Telegram + Referrals', badge: 'Verified' },
      ],
      footerHint: 'Signing in opens your Withdraw Funds & Bank Management console directly.',
    },
    importantRules: [
      'Each bank account and IFSC pair is permanently bound to one user profile to prevent multi-account abuse.',
      'Wallet balance must equal Requested Withdrawal + 25% Tax Reserve before submission.',
      'Facial check matches against registered identity across withdrawal requests to block duplicate accounts.',
    ],
    faqs: [
      {
        q: 'Are Payments Banks like Airtel, Paytm, or Jio Payments Bank supported?',
        a: 'Yes, every scheduled Indian commercial bank and RBI-licensed Payments Bank with a valid IFSC code is supported.',
      },
      {
        q: 'How is the 25% withdrawal tax reserve calculated?',
        a: 'For example, withdrawing ₹100 deducts a 25% tax reserve (₹25), so ₹125 total wallet balance is required.',
      },
    ],
  },
  {
    id: 'payments_complaints',
    shortNavLabel: 'Payments',
    navSubtitle: 'Live UPI Ledger, Receipts & Dispute Help',
    categoryPill: 'PAYMENTS & HELP',
    pillColor: 'border-sky-400/40 bg-sky-500/15 text-sky-300',
    iconBg: 'bg-sky-500/15 border-sky-400/30',
    iconColor: 'text-sky-400',
    btnGradient: 'from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500',
    accentHex: '#38bdf8',
    title: 'Payments & Complaints Desk',
    description:
      'Monitor every transaction (Paid, Pending, Failed, Expired) in real time and submit UTR/proof tickets for rapid resolution.',
    bullets: [
      'Complete UPI & UTR Ledger History',
      '1-Click Payment Dispute & Proof Upload',
      'HMAC Signed Verified Receipts',
    ],
    icon: CreditCard,
    tab: 'payments',
    overviewHeadline: 'Real-Time UPI Payment Passbook, Order Reconciliation & Instant Dispute Resolution',
    whatIsIt:
      'Track every ₹15 Buyer Activation and Verified Account purchase in one transparent ledger. Whether an order is Paid, Pending, Failed, or Expired, review HMAC-signed receipts or raise a 1-click UTR dispute ticket with screenshot proof.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Inspect Live Payment Passbook',
        detail:
          'Navigate to Dashboard → Payments & Complaints to inspect Order IDs, UTR references, amounts, and live statuses.',
      },
      {
        step: 'Step 2',
        title: 'Select Unresolved / Debited Orders',
        detail:
          'If UPI funds cleared from your bank while the order remains Pending or Failed, choose that specific transaction from your ledger.',
      },
      {
        step: 'Step 3',
        title: 'Attach 12-Digit UTR & Proof Image',
        detail:
          'Choose an issue reason ("Debited but Failed", "Pending > 2 min", etc.), input the 12-digit UTR, and attach your UPI screenshot.',
      },
      {
        step: 'Step 4',
        title: 'Gateway Re-Check & Instant Settlement',
        detail:
          'Administrators run an immediate Gateway Re-Check match against the UPI ledger to settle your order promptly.',
      },
    ],
    getMetrics: () => [
      { label: 'Auto-Poll Window', value: '2 Minutes Rapid Check' },
      { label: 'Recorded Statuses', value: 'Paid / Pending / Failed / Expired' },
      { label: 'Dispute System', value: 'UTR + Proof + Gateway Re-Check' },
      { label: 'Receipt Integrity', value: 'HMAC Verified Signature' },
    ],
    previewMock: {
      heading: 'Inside Payments & Complaints Desk',
      rows: [
        { label: 'Transaction Ledger', value: 'Order ID / UTR / Amount / Live State', badge: 'Cloud Synced' },
        { label: 'Dispute Submission', value: 'Select Order → Reason → Upload Proof', badge: '1-Click' },
        { label: 'Background Recovery', value: 'Continues Verifying After Modal Close', badge: 'Resilient' },
        { label: 'Resolution Pipeline', value: 'Open → Gateway Re-Checked → Settled', badge: 'Audit Log' },
      ],
      footerHint: 'Signing in opens your Payments Ledger & Dispute Ticket Console directly.',
    },
    importantRules: [
      'Always provide the exact Transaction ID, authentic 12-digit UTR, and clear payment screenshot when filing a dispute.',
      'Duplicate, forged, or third-party UTR claims trigger automatic rejection.',
    ],
    faqs: [
      {
        q: 'What if I completed payment right after the 2-minute QR window expired?',
        a: 'Background auto-verify and Admin Gateway Re-Check still reconcile your payment automatically — submit the UTR under Payments if needed.',
      },
    ],
  },
  {
    id: 'official_apks',
    shortNavLabel: 'Android APKs',
    navSubtitle: `Download Official App (${PORTAL_CONFIG.userApkVersion}) or Buyer APK (${PORTAL_CONFIG.buyerApkVersion})`,
    categoryPill: 'ANDROID APPS',
    pillColor: 'border-indigo-400/40 bg-indigo-500/15 text-indigo-300',
    iconBg: 'bg-indigo-500/15 border-indigo-400/30',
    iconColor: 'text-indigo-400',
    btnGradient: 'from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500',
    accentHex: '#6366f1',
    title: 'Official Android Applications',
    description:
      'Download dedicated native Android apps for earning tasks or Buyer Vault management — each link fetches only its specific APK.',
    bullets: [
      `Official App ${PORTAL_CONFIG.userApkVersion} (Tasks + Spin + Bank Payouts)`,
      `Buyer App ${PORTAL_CONFIG.buyerApkVersion} (PIN + Copy-Only Vault)`,
      'Atomic In-App OTA Updater Built In',
    ],
    icon: Smartphone,
    isApkCard: true,
    overviewHeadline: `Dedicated Native Flutter Android APKs — Official App (${PORTAL_CONFIG.userApkVersion}) & Buyer Vault App (${PORTAL_CONFIG.buyerApkVersion})`,
    whatIsIt:
      `OnlineEarning ships two purpose-built Android apps: the Official App (\`${PORTAL_CONFIG.appFileName}\`) engineered for Gmail tasks, Spin & Win, 30-Day Streak, camera proof uploads, and Bank withdrawals; and the Buyer App (\`${PORTAL_CONFIG.buyerApkFileName}\`) fortified with 12-digit PIN lock, face shield, UPI checkout, and copy-only vault access.`,
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Download Your Specific Role APK',
        detail:
          'Choose Official App for daily earning tasks or Buyer APK for verified account orders — each link downloads strictly that single APK.',
      },
      {
        step: 'Step 2',
        title: 'Allow Android Unknown Sources',
        detail:
          'Tap the downloaded package and grant "Install Unknown Apps" permission for your browser or file manager.',
      },
      {
        step: 'Step 3',
        title: 'Sign In With Your Unified Account',
        detail:
          'Use the exact same Email or Google account from the web portal — wallet, tasks, and orders sync instantaneously.',
      },
      {
        step: 'Step 4',
        title: 'Automatic Future OTA Updates',
        detail:
          'Future releases download and launch inside the Official App automatically via our atomic `.part` verifier.',
      },
    ],
    getMetrics: () => [
      { label: 'Official Member APK', value: `${PORTAL_CONFIG.userApkVersion} (Tasks & Payouts)` },
      { label: 'Buyer Vault APK', value: `${PORTAL_CONFIG.buyerApkVersion} (PIN + Vault)` },
      { label: 'Single-APK Routing', value: 'Isolated Direct Links' },
      { label: 'Update Mechanism', value: 'Atomic In-App OTA' },
    ],
    previewMock: {
      heading: 'Official Android Suite Specifications',
      rows: [
        { label: `Official App (${PORTAL_CONFIG.userApkVersion})`, value: 'Tasks · Spin & Win · Streak · Receipts · Bank', badge: 'Official App' },
        { label: `Buyer APK (${PORTAL_CONFIG.buyerApkVersion})`, value: '12-Digit PIN • Face Shield • UPI QR • Copy Vault', badge: 'Buyer Only' },
        { label: 'Installer Architecture', value: 'Android 8–15 FileProvider + Intent Guard', badge: 'OTA Fixed' },
        { label: 'Account Protection', value: 'Read-Only Locked Profile + Password Reset', badge: 'Secure' },
      ],
      footerHint: 'Direct single-APK downloads are available immediately without signing in.',
    },
    importantRules: [
      'Buyer APK access requires completing the ₹15 activation fee and administrator Buyer authorization first.',
      `Upgrade to ${PORTAL_CONFIG.userApkVersion} Official App so future in-app OTA updates operate seamlessly.`,
    ],
    faqs: [
      {
        q: 'Do I need a separate registration for Android apps?',
        a: 'No! One unified account synchronizes across the Website, User App, and Buyer Vault.',
      },
    ],
  },
  {
    id: 'refer_tree',
    shortNavLabel: 'Refer & Earn Tree',
    navSubtitle: '₹2 per active referral across 3 tiers',
    categoryPill: '3-LEVEL REFER',
    pillColor: 'border-cyan-400/40 bg-cyan-500/15 text-cyan-300',
    iconBg: 'bg-cyan-500/15 border-cyan-400/30',
    iconColor: 'text-cyan-400',
    btnGradient: 'from-cyan-600 to-sky-600 hover:from-cyan-500 hover:to-sky-500',
    accentHex: '#06b6d4',
    title: 'Refer & Earn 3-Level Tree',
    description:
      'Invite colleagues and friends with your personal referral code to track 3-tier team activity and earn ₹2 per verified signup.',
    bullets: [
      '₹2 Per Verified Friend Referral',
      '3-Level Network Verification Tree',
      'Live Friend Status & Contact Tracking',
    ],
    icon: Users,
    tab: 'refer',
    overviewHeadline: 'Grow Your 3-Level Referral Network — Track Team Members & Earn ₹2 Per Verified Referral',
    whatIsIt:
      'Every account receives a permanent referral code and sharing link. As invited peers register and verify their accounts, your 3-level referral tree displays live onboarding statuses and credits ₹2 per verified member into your withdrawable balance.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Copy Your Personal Referral Code',
        detail:
          'Open Dashboard → Refer & Earn to copy your unique invite link and referral code with one click.',
      },
      {
        step: 'Step 2',
        title: 'Invite Friends & Creators',
        detail:
          'Invited members sign up through your link or input your referral code during onboarding.',
      },
      {
        step: 'Step 3',
        title: 'Monitor Pending Tree Verification',
        detail:
          'Joined friends appear instantaneously inside your referral tree and wallet verification queue.',
      },
      {
        step: 'Step 4',
        title: 'Unlock Verified Referral Cash',
        detail:
          'Once administrator verification confirms authentic activity, ₹2 per referral unlocks for direct bank withdrawal.',
      },
    ],
    getMetrics: (settings) => [
      { label: 'Per Verified Referral', value: `₹${settings.referralBonus ?? 2}` },
      { label: 'Tree Depth', value: '3-Level Architecture' },
      { label: 'Member Tracking', value: 'Status + Contact Overview' },
      { label: 'Onboarding Incentive', value: `₹${settings.signupBonus ?? 5} Welcome Bonus` },
    ],
    previewMock: {
      heading: 'Inside 3-Level Referral Console',
      rows: [
        { label: 'Unique Invite Code', value: 'Auto-Assigned Per User Profile', badge: '1-Tap Copy' },
        { label: 'Member Status', value: 'Onboarded → Verified ✅', badge: 'Live Tree' },
        { label: 'Affiliate Boost', value: '2 Active Refers Unlocks Creator Tier', badge: 'Bonus Goal' },
        { label: 'Withdrawal Status', value: 'Eligible for Bank Settlement', badge: 'Verified Cash' },
      ],
      footerHint: 'Signing in opens your 3-Level Refer & Earn Network Console directly.',
    },
    importantRules: [
      'Self-referrals or duplicate accounts created on the same device automatically fail verification.',
      'Referred members must complete profile verification before referral credits unlock for bank withdrawal.',
    ],
    faqs: [
      {
        q: 'Where do referral earnings show up when a friend registers?',
        a: 'They appear immediately inside both your Wallet Verification Queue and your 3-Level Referral Tree, unlocking once confirmed.',
      },
    ],
  },
  {
    id: 'facebook_upcoming',
    shortNavLabel: 'Facebook (Soon)',
    navSubtitle: 'Upcoming work • Earn ₹5–₹9 per account',
    categoryPill: 'COMING SOON',
    pillColor: 'border-indigo-400/45 bg-indigo-500/15 text-indigo-200',
    iconBg: 'bg-indigo-500/15 border-indigo-400/35',
    iconColor: 'text-indigo-400',
    btnGradient: 'from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500',
    accentHex: '#6366f1',
    topRibbon: 'COMING SOON • EARN ₹5–₹9',
    title: 'Facebook Account Creation',
    description:
      'Facebook account creation work is coming soon! Earn up to ₹5 to ₹9 per verified Facebook account.',
    bullets: [
      'Upcoming Task — Launching Shortly',
      'Earn Up to ₹5 – ₹9 Per Facebook Account',
      'Guided Setup & Fast Admin Verification',
    ],
    icon: Users,
    isUpcoming: true,
    upcomingRewardText: 'Earn ₹5 – ₹9 / Facebook Account',
    overviewHeadline: 'Facebook Account Creation Task — Coming Soon (Earn Up to ₹5 to ₹9 Per Facebook Account)',
    whatIsIt:
      'Facebook Account Creation is an upcoming OnlineEarning micro-task opening soon. This preview notice informs members about the upcoming launch and expected ₹5 to ₹9 reward tier per verified Facebook account.',
    workflowSteps: [
      {
        step: 'Step 1',
        title: 'Task Launching Soon',
        detail: 'Submissions are currently locked while final quality & payout checks finish.',
      },
      {
        step: 'Step 2',
        title: 'Earn ₹5 to ₹9 Per Account',
        detail: 'Verified Facebook account submissions will earn up to ₹5 to ₹9 per approved account.',
      },
      {
        step: 'Step 3',
        title: 'Guided Profile Details',
        detail: 'Just like Email Task, unique names and strong passwords will be provided once live.',
      },
      {
        step: 'Step 4',
        title: 'Telegram Alert On Launch',
        detail: 'Enable Telegram channel alerts to get notified the moment Facebook Account Creation opens.',
      },
    ],
    getMetrics: () => [
      { label: 'Task Status', value: 'Coming Soon', badge: 'Upcoming' },
      { label: 'Expected Payout', value: '₹5 – ₹9 / Account', badge: 'Per Account' },
      { label: 'Availability', value: 'Preview Only', badge: 'Locked' },
      { label: 'Current Active Tasks', value: 'Email + WH Share', badge: 'Live Now' },
    ],
    previewMock: {
      heading: 'Upcoming Task Notice',
      rows: [
        { label: 'Task Name', value: 'Facebook Account Creation', badge: 'Coming Soon' },
        { label: 'Reward Rate', value: 'Up to ₹5 – ₹9 per Facebook account', badge: '₹5–₹9' },
      ],
      footerHint: 'This task is coming soon — watch Official Announcements for launch day.',
    },
    importantRules: [
      'Facebook Account Creation is not accepting submissions yet (Coming Soon preview only).',
      'Only Email Task and WhatsApp Share Task are currently active for submissions.',
    ],
    faqs: [
      {
        q: 'When will Facebook Account Creation start and how much will it pay?',
        a: 'It is marked Coming Soon in Upcoming Work and will pay up to ₹5 to ₹9 per verified Facebook account once launched.',
      },
    ],
  },
];

export const PORTAL_CARD_IDS = [
  'sell_gmail',
  'whatsapp_share',
  'facebook_upcoming',
  'buy_gmail',
  'affiliate',
  'wallet_withdraw',
  'payments_complaints',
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
