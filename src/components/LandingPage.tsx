import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bell,
  Camera,
  Check,
  CreditCard,
  Download,
  Mail,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Video,
  Wallet,
} from 'lucide-react';
import { PORTAL_CONFIG } from '../store/portalStore';
import type {
  AppSettings,
  AppView,
  AuthMode,
  DashboardTab,
  NoticeItem,
  TaskDefinition,
} from '../types';

interface LandingPageProps {
  notices: NoticeItem[];
  settings: AppSettings;
  onNavigate: (view: AppView) => void;
  onOpenAuth: (mode: AuthMode) => void;
  isAuthenticated: boolean;
  onOpenDashboard: () => void;
  onOpenServiceFeature?: (tab: DashboardTab, taskCode?: TaskDefinition['code']) => void;
}

type PortalBoxCategory = 'all' | 'earn' | 'buy' | 'wallet' | 'apps';

interface PortalBoxItem {
  id: string;
  filterGroup: Exclude<PortalBoxCategory, 'all'>;
  categoryPill: string;
  pillColor: string;
  iconBg: string;
  iconColor: string;
  btnGradient: string;
  topRibbon?: string;
  title: string;
  description: string;
  bullets: [string, string, string];
  icon: React.ComponentType<{ className?: string }>;
  tab?: DashboardTab;
  taskCode?: TaskDefinition['code'];
  isApkCard?: boolean;
}

const PORTAL_CARDS: PortalBoxItem[] = [
  {
    id: 'sell_gmail',
    filterGroup: 'earn',
    categoryPill: 'SELL GMAIL',
    pillColor: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300',
    iconBg: 'bg-emerald-500/15 border-emerald-400/30',
    iconColor: 'text-emerald-400',
    btnGradient: 'from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500',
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
  },
  {
    id: 'buy_gmail',
    filterGroup: 'buy',
    categoryPill: 'BUYER STORE',
    pillColor: 'border-sky-400/40 bg-sky-500/15 text-sky-300',
    iconBg: 'bg-sky-500/15 border-sky-400/30',
    iconColor: 'text-sky-400',
    btnGradient: 'from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500',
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
  },
  {
    id: 'special_login',
    filterGroup: 'earn',
    categoryPill: 'DAILY TASK',
    pillColor: 'border-purple-400/40 bg-purple-500/15 text-purple-300',
    iconBg: 'bg-purple-500/15 border-purple-400/30',
    iconColor: 'text-purple-400',
    btnGradient: 'from-purple-600 to-violet-600 hover:from-purple-500 hover:to-violet-500',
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
  },
  {
    id: 'image_task',
    filterGroup: 'earn',
    categoryPill: 'PROOF TASK',
    pillColor: 'border-amber-400/40 bg-amber-500/15 text-amber-300',
    iconBg: 'bg-amber-500/15 border-amber-400/30',
    iconColor: 'text-amber-400',
    btnGradient: 'from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500',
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
  },
  {
    id: 'whatsapp_share',
    filterGroup: 'earn',
    categoryPill: 'CAMPAIGNS',
    pillColor: 'border-teal-400/40 bg-teal-500/15 text-teal-300',
    iconBg: 'bg-teal-500/15 border-teal-400/30',
    iconColor: 'text-teal-400',
    btnGradient: 'from-teal-600 to-cyan-600 hover:from-teal-500 hover:to-cyan-500',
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
  },
  {
    id: 'affiliate',
    filterGroup: 'earn',
    categoryPill: 'CREATOR PAY',
    pillColor: 'border-rose-400/40 bg-rose-500/15 text-rose-300',
    iconBg: 'bg-rose-500/15 border-rose-400/30',
    iconColor: 'text-rose-400',
    btnGradient: 'from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500',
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
  },
  {
    id: 'wallet_withdraw',
    filterGroup: 'wallet',
    categoryPill: 'WALLET & BONUS',
    pillColor: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300',
    iconBg: 'bg-emerald-500/15 border-emerald-400/30',
    iconColor: 'text-emerald-400',
    btnGradient: 'from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500',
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
  },
  {
    id: 'payments_complaints',
    filterGroup: 'buy',
    categoryPill: 'PAYMENTS & HELP',
    pillColor: 'border-sky-400/40 bg-sky-500/15 text-sky-300',
    iconBg: 'bg-sky-500/15 border-sky-400/30',
    iconColor: 'text-sky-400',
    btnGradient: 'from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500',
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
  },
  {
    id: 'official_apks',
    filterGroup: 'apps',
    categoryPill: 'ANDROID APPS',
    pillColor: 'border-indigo-400/40 bg-indigo-500/15 text-indigo-300',
    iconBg: 'bg-indigo-500/15 border-indigo-400/30',
    iconColor: 'text-indigo-400',
    btnGradient: 'from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500',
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
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  notices,
  settings,
  onNavigate,
  onOpenAuth,
  isAuthenticated,
  onOpenDashboard,
  onOpenServiceFeature,
}) => {
  const [filter, setFilter] = useState<PortalBoxCategory>('all');

  const whatsNew = useMemo(() => notices.filter((n) => n.category === 'whats_new'), [notices]);
  const notifications = useMemo(
    () => notices.filter((n) => n.category === 'notification'),
    [notices]
  );

  const marqueeText = useMemo(() => {
    const live = notices
      .slice(0, 4)
      .map((n) => `${n.title ? `${n.title}: ` : ''}${n.message}`)
      .join('  •  ');
    const base =
      `Welcome to OnlineEarning Secure Portals (${settings.appVersion}) — One Login accesses Sell Gmail (₹14–₹35), Buy Approved Gmails (₹25), Special Login Task (₹200), Wallet & Payments!`;
    return live ? `${base}  •  ${live}` : base;
  }, [notices, settings.appVersion]);

  const visibleCards = useMemo(
    () => (filter === 'all' ? PORTAL_CARDS : PORTAL_CARDS.filter((c) => c.filterGroup === filter)),
    [filter]
  );

  const handleOpenCard = (card: PortalBoxItem) => {
    if (card.tab && onOpenServiceFeature) {
      onOpenServiceFeature(card.tab, card.taskCode);
      return;
    }
    if (isAuthenticated) {
      onOpenDashboard();
    } else {
      onOpenAuth('login');
    }
  };

  const userApkUrl = `https://github.com/onlineearningcv/onlineearning/releases/download/latest-apk/${PORTAL_CONFIG.appFileName}`;
  const buyerApkUrl = `https://github.com/onlineearningcv/onlineearning/releases/download/latest-buyer-apk/${PORTAL_CONFIG.buyerApkFileName}`;

  return (
    <div className="bg-[#030a17] text-white min-h-screen">
      {/* Amber Scrolling Notice Strip + Green Online Counter Pill (NEXOVIRA Style) */}
      <div className="border-b border-sky-400/20 bg-gradient-to-r from-[#d97706] via-[#f59e0b] to-[#d97706] text-slate-950">
        <div className="max-w-[1360px] mx-auto px-3 sm:px-5 h-9 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-1 min-w-0 overflow-hidden">
            <span className="px-2 py-0.5 rounded bg-slate-950 text-amber-300 text-[10px] font-black tracking-wider shrink-0">
              NOTICE
            </span>
            <div className="overflow-hidden whitespace-nowrap flex-1">
              <p className="text-xs font-bold inline-block animate-[marquee_28s_linear_infinite] hover:[animation-play-state:paused]">
                🔔 {marqueeText}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('notices')}
            className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#061224] border border-emerald-400/40 text-emerald-300 text-[10.5px] font-extrabold cursor-pointer"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            1,400+ Active Portal
          </button>
        </div>
      </div>

      {/* Portal Command Hub (Direct Card Grid — Homepage Hero Removed!) */}
      <section className="max-w-[1360px] mx-auto px-3 sm:px-5 pt-6 pb-12 space-y-6">
        {/* Compact SSO Status + Category Filter Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All Portals (${PORTAL_CARDS.length})` },
                { id: 'earn', label: 'Sell / Earn Tasks' },
                { id: 'buy', label: 'Buy Gmails & Pay' },
                { id: 'wallet', label: 'Withdraw & Bonus' },
                { id: 'apps', label: 'Android APKs' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors cursor-pointer ${
                  filter === f.id
                    ? 'bg-sky-600 text-white shadow'
                    : 'bg-[#081327] border border-sky-400/20 text-slate-300 hover:border-sky-400/45 hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-[11px] bg-[#081327] border border-emerald-400/30 px-3 py-1.5 rounded-lg">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-slate-200 font-semibold">
              {isAuthenticated
                ? 'Single Sign-On Active ✅ — Tap any box below to open directly'
                : '1 Login = Unlocks Every Box (Sell Gmail, Buy Gmail, Wallet & Tasks)'}
            </span>
          </div>
        </div>

        {/* 3-Column Dark-Navy NEXOVIRA Portal Card Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 pt-1">
          {visibleCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.id}
                className="relative rounded-2xl border border-sky-400/20 bg-gradient-to-b from-[#0b1730] to-[#071022] p-5 flex flex-col justify-between shadow-xl hover:border-sky-400/50 transition-all group"
              >
                {card.topRibbon && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 text-[10px] font-black tracking-wide shadow-md whitespace-nowrap">
                    {card.topRibbon}
                  </div>
                )}

                <div className="space-y-3.5 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`w-10 h-10 rounded-xl border ${card.iconBg} flex items-center justify-center`}
                    >
                      <Icon className={`w-5 h-5 ${card.iconColor}`} />
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold tracking-wider ${card.pillColor}`}
                    >
                      {card.categoryPill}
                    </span>
                  </div>

                  <div>
                    <h2 className="font-display text-lg font-extrabold text-white tracking-tight">
                      {card.title}
                    </h2>
                    <p className="text-xs text-slate-300 leading-relaxed mt-1">
                      {card.description}
                    </p>
                  </div>

                  <ul className="space-y-1.5 pt-1 text-xs text-slate-200">
                    {card.bullets.map((b) => (
                      <li key={b} className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {card.isApkCard ? (
                  <div className="mt-5 grid grid-cols-2 gap-2">
                    <a
                      href={userApkUrl}
                      download={PORTAL_CONFIG.appFileName}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow"
                    >
                      <Download className="w-3.5 h-3.5" /> User APK ({PORTAL_CONFIG.userApkVersion})
                    </a>
                    <a
                      href={buyerApkUrl}
                      download={PORTAL_CONFIG.buyerApkFileName}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:brightness-110 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow"
                    >
                      <Download className="w-3.5 h-3.5" /> Buyer APK ({PORTAL_CONFIG.buyerApkVersion})
                    </a>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleOpenCard(card)}
                    className={`mt-5 w-full py-2.5 px-4 rounded-xl bg-gradient-to-r ${card.btnGradient} text-white text-xs font-extrabold flex items-center justify-between shadow-md cursor-pointer transition-all`}
                  >
                    <span>
                      {isAuthenticated ? 'Open Portal Now' : 'Login & Open Portal'}
                    </span>
                    <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Live Notice Board Compact Strip */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4">
          <div className="rounded-xl border border-sky-400/20 bg-[#081327] p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-amber-400" />
                Live Notices &amp; Platform News
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('notices')}
                className="text-xs font-bold text-sky-300 hover:underline cursor-pointer"
              >
                All Notices →
              </button>
            </div>
            <div className="space-y-2 text-xs">
              {(whatsNew.length > 0 ? whatsNew : notifications).slice(0, 3).map((item) => (
                <div
                  key={item.id}
                  className="p-2.5 rounded-lg bg-[#040c1a] border border-sky-400/15 flex items-start justify-between gap-2"
                >
                  <p className="text-slate-200 leading-snug">{item.message}</p>
                  <span className="font-mono text-[10px] text-slate-400 shrink-0">{item.date}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-emerald-400/25 bg-[#081327] p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <h3 className="font-display text-sm font-extrabold text-white">
                Unified Single Login Access ({settings.appVersion})
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Ek hi Email / Google Login se aap <strong>Gmail Sell Tasks</strong>,{' '}
                <strong>Approved Gmail Buyer Store (₹25/Gmail)</strong>,{' '}
                <strong>Special Login 100-Box Desk</strong>, aur <strong>Bank Withdrawal + Bonus Program</strong> sabhi boxes bina dubara login kiye access kar sakte hain.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  isAuthenticated ? onOpenDashboard() : onOpenAuth('signup')
                }
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer"
              >
                {isAuthenticated ? 'Open Full Workspace →' : 'Create Free Account →'}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('faq')}
                className="px-4 py-2 rounded-lg border border-sky-400/30 bg-[#040c1a] text-sky-200 text-xs font-bold cursor-pointer"
              >
                Read Portal FAQ
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
