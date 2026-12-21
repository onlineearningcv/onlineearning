import React, { useState } from 'react';
import { ArrowRight, Check, Mail, PlayCircle, Share2, Star, Video } from 'lucide-react';
import type { AppSettings, AppView, AuthMode, NoticeItem } from '../types';

interface LandingPageProps {
  notices: NoticeItem[];
  settings: AppSettings;
  onNavigate: (view: AppView) => void;
  onOpenAuth: (mode: AuthMode) => void;
  isAuthenticated: boolean;
  onOpenDashboard: () => void;
}

const HERO_IMG = '/hero_earning_desk.jpg';
const CREATOR_IMG = '/src/assets/images/creator_affiliate_studio_1797776168136.jpg';

const CATEGORIES = [
  {
    index: '01',
    icon: Mail,
    title: 'Gmail Micro-Tasks',
    description: 'Create fresh accounts using guided details and submit proof for verification.',
    rate: '₹14 – ₹35 / task',
    accent: 'text-[#2563EB] dark:text-sky-400',
    iconBg: 'bg-blue-50 dark:bg-sky-900/40',
  },
  {
    index: '02',
    icon: Star,
    title: 'Special Login Task',
    description: 'Install official partner apps and unlock up to 100 daily number boxes.',
    rate: 'Daily ₹200',
    accent: 'text-[#D97706] dark:text-amber-400',
    iconBg: 'bg-amber-50 dark:bg-amber-900/30',
  },
  {
    index: '03',
    icon: Share2,
    title: 'WhatsApp & Social',
    description: 'Share verified campaigns and upload screenshot proof for milestone payouts.',
    rate: '₹25 – ₹300',
    accent: 'text-[#0D9488] dark:text-teal-400',
    iconBg: 'bg-teal-50 dark:bg-teal-900/30',
  },
  {
    index: '04',
    icon: Video,
    title: 'Creator Affiliate',
    description: 'Publish Reels or Shorts about the platform and earn per 1,000 verified views.',
    rate: 'Up to ₹500+',
    accent: 'text-white dark:text-indigo-300',
    iconBg: 'bg-[#030a17] dark:bg-indigo-900/30',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  notices,
  settings,
  onNavigate,
  onOpenAuth,
  isAuthenticated,
  onOpenDashboard,
}) => {
  const [heroErr, setHeroErr] = useState(false);
  const [heroLoaded, setHeroLoaded] = useState(false);
  const [creatorErr, setCreatorErr] = useState(false);

  const whatsNew = notices.filter((n) => n.category === 'whats_new');
  const notifications = notices.filter((n) => n.category === 'notification');
  const appUpdates = notices.filter((n) => n.category === 'app_update');

  const scrollToTasks = () => {
    const el = document.getElementById('public-services-grid');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div>
      {/* Refined Split Hero Section */}
      <section className="max-w-[1240px] mx-auto px-4 pt-10 pb-8 lg:pt-14 lg:pb-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
            <p className="text-xs font-semibold text-[#0D9488] dark:text-teal-400 tracking-wide">
              Official portal release · {settings.appVersion} · {settings.versionDate}
            </p>

            <h1
              className="font-display font-extrabold text-white dark:text-white leading-[1.08] tracking-tight"
              style={{ fontSize: 'clamp(2.15rem, 3.8vw, 3.4rem)', textWrap: 'balance' }}
            >
              Complete Simple Digital Tasks. Track Daily Earnings. Withdraw Securely.
            </h1>

            <p className="text-[15px] sm:text-base text-slate-300 dark:text-slate-300 leading-relaxed max-w-xl">
              Join verified micro-task workflows, check real-time official notices, and withdraw approved earnings via UPI, Bank Transfer, Gift Vouchers, or Mobile Recharge.
            </p>

            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="button"
                onClick={scrollToTasks}
                className="h-11 px-5 rounded-md bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-2"
              >
                Explore Available Tasks <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => (isAuthenticated ? onOpenDashboard() : onOpenAuth('login'))}
                className="h-11 px-5 rounded-md border border-sky-400/25 dark:border-sky-400/30 bg-[#060d1b] dark:bg-[#060d1b] hover:bg-[#030a17] dark:hover:bg-[#092646] text-white dark:text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                {isAuthenticated ? 'Go to Dashboard' : 'Login to Dashboard'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-[#059669] dark:text-emerald-400 pt-2">
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" /> Transparent Task Rules
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" /> Real-time Notice Board
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" /> Fast Support
              </span>
            </div>
          </div>

          {/* Right Editorial Media Anchor */}
          <div className="lg:col-span-6 relative rounded-xl overflow-hidden border border-sky-400/25 dark:border-sky-400/25 bg-[#0F172A] min-h-[280px] lg:min-h-[380px]">
            {!heroErr ? (
              <>
                {!heroLoaded && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-br from-[#060d1b] via-[#0c2340] to-[#060d1b] animate-pulse flex flex-col items-center justify-center gap-3 p-6"
                  >
                    <div className="w-10 h-10 rounded-full border-3 border-sky-500/25 border-t-teal-400 animate-spin" />
                    <span className="text-xs font-medium text-slate-300">Loading workspace preview...</span>
                  </div>
                )}
                <img
                  src={HERO_IMG}
                  alt="Member completing verified digital micro-tasks from a laptop desk"
                  loading="eager"
                  decoding="async"
                  fetchPriority="high"
                  referrerPolicy="no-referrer"
                  onLoad={() => setHeroLoaded(true)}
                  onError={() => setHeroErr(true)}
                  className={`w-full h-full object-cover lg:h-full transition-opacity duration-300 ${
                    heroLoaded ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              </>
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-[#0F172A] via-[#062138] to-[#0D9488]/40">
                <Mail className="w-10 h-10 text-teal-300 mb-3" />
                <p className="font-display text-lg font-bold text-white">OnlineEarning Member Desk</p>
                <p className="text-xs text-slate-300 mt-1">Verified micro-tasks and live payout tracking</p>
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/45 to-transparent p-5 sm:p-6">
              <p className="text-xs font-medium text-teal-300">
                Min withdrawal ₹{settings.minWithdrawal} · Fixed payout boxes
              </p>
              <p className="font-display text-base sm:text-lg font-bold text-white mt-0.5">
                Live wallet, tasks, and notices synced to your account.
              </p>
            </div>
          </div>
        </div>

        {/* Full-Width 4-Column Trust Metrics Strip */}
        <div className="mt-8 grid grid-cols-2 lg:grid-cols-4 bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-[#E2E8F0] dark:divide-sky-400/20">
          <div className="p-5 sm:p-6">
            <p className="font-mono-nums text-2xl sm:text-3xl font-bold text-white dark:text-white tracking-tight">
              1,400+
            </p>
            <p className="text-xs font-medium text-slate-300 dark:text-slate-400 mt-1">
              Registered Users
            </p>
          </div>
          <div className="p-5 sm:p-6 border-l border-sky-400/20 dark:border-sky-400/20 lg:border-l-0">
            <p className="font-mono-nums text-2xl sm:text-3xl font-bold text-[#0D9488] dark:text-teal-400 tracking-tight">
              ₹10 – ₹500
            </p>
            <p className="text-xs font-medium text-slate-300 dark:text-slate-400 mt-1">
              Per Task Tier
            </p>
          </div>
          <div className="p-5 sm:p-6">
            <p className="font-mono-nums text-2xl sm:text-3xl font-bold text-[#2563EB] dark:text-sky-400 tracking-tight">
              24 Hours
            </p>
            <p className="text-xs font-medium text-slate-300 dark:text-slate-400 mt-1">
              Avg Payout Time
            </p>
          </div>
          <div className="p-5 sm:p-6 border-l border-sky-400/20 dark:border-sky-400/20 lg:border-l-0">
            <p className="font-mono-nums text-2xl sm:text-3xl font-bold text-[#059669] dark:text-emerald-400 tracking-tight">
              100% SSL
            </p>
            <p className="text-xs font-medium text-slate-300 dark:text-slate-400 mt-1">
              Verified Portal
            </p>
          </div>
        </div>
      </section>

      {/* 3-Column Official Notice Board (Live Firebase Synced) */}
      <section className="max-w-[1240px] mx-auto px-4 py-10 lg:py-12">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white dark:text-white tracking-tight">
              Official Notice Board &amp; Live Updates
            </h2>
            <p className="text-sm text-slate-300 dark:text-slate-400 mt-1">
              Real-time announcements, payout schedules, and portal release notes.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('notices')}
            className="text-sm font-semibold text-[#0D9488] dark:text-teal-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            All Notices <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Column 1: What's New */}
          <div className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-xl overflow-hidden flex flex-col">
            <div className="bg-[#2563EB] text-white font-display font-bold px-5 py-3 text-sm flex items-center justify-between">
              <span>What&apos;s New</span>
              <span className="font-mono-nums text-xs opacity-90">{whatsNew.length}</span>
            </div>
            <ul className="p-5 space-y-3 text-sm divide-y divide-slate-100 dark:divide-sky-400/15 flex-1">
              {whatsNew.length === 0 ? (
                <li className="text-xs text-slate-400 dark:text-slate-400">
                  No new announcements yet.
                </li>
              ) : (
                whatsNew.slice(0, 4).map((item) => (
                  <li key={item.id} className="pt-3 first:pt-0">
                    <div className="flex items-center gap-2 text-xs text-slate-400 dark:text-slate-400 mb-1">
                      <span className="font-mono-nums">{item.date}</span>
                      {item.isNew && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#DC2626] dark:text-rose-400">New</span>
                        </>
                      )}
                    </div>
                    <p className="text-slate-100 dark:text-slate-200 leading-snug">{item.message}</p>
                  </li>
                ))
              )}
            </ul>
            <button
              type="button"
              onClick={() => onNavigate('notices')}
              className="w-full text-left px-5 py-3 bg-[#030a17] dark:bg-[#030a17] border-t border-sky-400/20 dark:border-sky-400/20 text-xs font-semibold text-[#2563EB] dark:text-sky-400 hover:underline cursor-pointer"
            >
              View All Notices →
            </button>
          </div>

          {/* Column 2: Notifications */}
          <div className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-xl overflow-hidden flex flex-col">
            <div className="bg-[#0D9488] text-white font-display font-bold px-5 py-3 text-sm flex items-center justify-between">
              <span>Notifications</span>
              <span className="font-mono-nums text-xs opacity-90">{notifications.length}</span>
            </div>
            <ul className="p-5 space-y-3 text-sm divide-y divide-slate-100 dark:divide-sky-400/15 flex-1">
              {notifications.length === 0 ? (
                <li className="text-xs text-slate-400 dark:text-slate-400">
                  No notifications posted yet.
                </li>
              ) : (
                notifications.slice(0, 4).map((item) => (
                  <li key={item.id} className="pt-3 first:pt-0">
                    <div className="flex items-center gap-2 text-xs text-slate-400 dark:text-slate-400 mb-1">
                      <span className="font-mono-nums">{item.date}</span>
                      {item.isNew && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#0D9488] dark:text-teal-400">Active</span>
                        </>
                      )}
                    </div>
                    <p className="text-slate-100 dark:text-slate-200 leading-snug">{item.message}</p>
                  </li>
                ))
              )}
            </ul>
            <button
              type="button"
              onClick={() => onNavigate('notices')}
              className="w-full text-left px-5 py-3 bg-[#030a17] dark:bg-[#030a17] border-t border-sky-400/20 dark:border-sky-400/20 text-xs font-semibold text-[#0D9488] dark:text-teal-400 hover:underline cursor-pointer"
            >
              View All →
            </button>
          </div>

          {/* Column 3: Latest App Updates */}
          <div className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-xl overflow-hidden flex flex-col">
            <div className="bg-[#D97706] text-white font-display font-bold px-5 py-3 text-sm flex items-center justify-between">
              <span>Latest App Updates</span>
              <span className="font-mono-nums text-xs opacity-90">{appUpdates.length}</span>
            </div>
            <ul className="p-5 space-y-3 text-sm divide-y divide-slate-100 dark:divide-sky-400/15 flex-1">
              {appUpdates.length === 0 ? (
                <li className="text-xs text-slate-400 dark:text-slate-400">
                  No release updates published yet.
                </li>
              ) : (
                appUpdates.slice(0, 4).map((item) => (
                  <li key={item.id} className="pt-3 first:pt-0">
                    <div className="flex items-center gap-2 text-xs text-slate-400 dark:text-slate-400 mb-1">
                      <span className="font-semibold text-white dark:text-white">
                        {item.title || 'Update'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-nums">{item.date}</span>
                    </div>
                    <p className="text-slate-100 dark:text-slate-200 leading-snug">{item.message}</p>
                  </li>
                ))
              )}
            </ul>
            <button
              type="button"
              onClick={() => onNavigate('notices')}
              className="w-full text-left px-5 py-3 bg-[#030a17] dark:bg-[#030a17] border-t border-sky-400/20 dark:border-sky-400/20 text-xs font-semibold text-[#D97706] dark:text-amber-400 hover:underline cursor-pointer"
            >
              Version History →
            </button>
          </div>
        </div>
      </section>

      {/* Available Task Categories */}
      <section id="public-services-grid" className="max-w-[1240px] mx-auto px-4 py-10">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white dark:text-white tracking-tight">
              Available Task Categories
            </h2>
            <p className="text-sm text-slate-300 dark:text-slate-400 mt-1">
              Choose tasks that match your schedule and withdraw starting at ₹{settings.minWithdrawal}.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('services')}
            className="text-sm font-semibold text-[#0D9488] dark:text-teal-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            Browse Full Catalog <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            return (
              <button
                key={cat.title}
                type="button"
                onClick={() => (isAuthenticated ? onOpenDashboard() : onOpenAuth('signup'))}
                className="text-left bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-xl p-5 flex flex-col justify-between hover:border-[#0D9488] dark:hover:border-teal-400 transition-colors cursor-pointer group"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className={`w-10 h-10 rounded-lg ${cat.iconBg} flex items-center justify-center`}>
                      <Icon className={`w-5 h-5 ${cat.accent}`} />
                    </div>
                    <span className="font-mono-nums text-xs font-semibold text-[#94A3B8] dark:text-slate-500">
                      {cat.index}
                    </span>
                  </div>
                  <h3 className="font-display text-base font-bold text-white dark:text-white group-hover:text-[#0D9488] dark:group-hover:text-teal-300 transition-colors">
                    {cat.title}
                  </h3>
                  <p className="text-sm text-slate-300 dark:text-slate-300 leading-relaxed">
                    {cat.description}
                  </p>
                </div>
                <div className="font-mono-nums text-xs font-bold text-[#059669] dark:text-emerald-400 mt-5 pt-3 border-t border-sky-400/20 dark:border-sky-400/15 flex items-center justify-between">
                  <span>{cat.rate}</span>
                  <ArrowRight className="w-3.5 h-3.5 opacity-60 group-hover:translate-x-0.5 transition-transform" />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Creator Affiliate Showcase Split */}
      <section className="max-w-[1240px] mx-auto px-4 py-10">
        <div className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-5 relative bg-[#0F172A] min-h-[240px]">
            {!creatorErr ? (
              <img
                src={CREATOR_IMG}
                alt="Minimalist smartphone tripod desk setup for creator reels and shorts"
                referrerPolicy="no-referrer"
                onError={() => setCreatorErr(true)}
                className="w-full h-full object-cover lg:h-full"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-[#0F172A]">
                <PlayCircle className="w-12 h-12 text-teal-400" />
              </div>
            )}
          </div>
          <div className="lg:col-span-7 p-6 sm:p-8 lg:p-10 flex flex-col justify-center space-y-4">
            <p className="text-xs font-semibold text-[#2563EB] dark:text-sky-400">
              Creator Affiliate Program · YouTube Shorts &amp; Instagram Reels
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white dark:text-white tracking-tight" style={{ textWrap: 'balance' }}>
              Earn ₹10 Per 1,000 Verified Views
            </h2>
            <p className="text-sm text-slate-300 dark:text-slate-300 leading-relaxed max-w-xl">
              Share honest walkthroughs or task guides on Reels and Shorts. Once you complete 6 verified Gmail tasks and 2 active referrals, video submission unlocks automatically inside your dashboard.
            </p>
            <div className="grid grid-cols-3 gap-4 pt-3 border-t border-sky-400/20 dark:border-sky-400/20 max-w-lg">
              <div>
                <p className="font-mono-nums text-lg font-bold text-white dark:text-white">6</p>
                <p className="text-[11px] text-slate-400 dark:text-slate-400">Verified Gmails</p>
              </div>
              <div>
                <p className="font-mono-nums text-lg font-bold text-white dark:text-white">2</p>
                <p className="text-[11px] text-slate-400 dark:text-slate-400">Active Referrals</p>
              </div>
              <div>
                <p className="font-mono-nums text-lg font-bold text-[#0D9488] dark:text-teal-400">₹10/1k</p>
                <p className="text-[11px] text-slate-400 dark:text-slate-400">Verified Views</p>
              </div>
            </div>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => (isAuthenticated ? onOpenDashboard() : onOpenAuth('signup'))}
                className="h-10 px-5 rounded-md bg-[#0F172A] hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                {isAuthenticated ? 'Check Affiliate Progress' : 'Join Affiliate Program'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Clean How Payouts Work Strip */}
      <section className="max-w-[1240px] mx-auto px-4 pt-4 pb-16">
        <div className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-xl p-6 lg:p-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white dark:text-white">
                How Payouts Work
              </h2>
              <p className="text-sm text-slate-300 dark:text-slate-400 mt-0.5">
                Three clear steps from task submission to wallet withdrawal.
              </p>
            </div>
            <button
              type="button"
              onClick={() => (isAuthenticated ? onOpenDashboard() : onOpenAuth('signup'))}
              className="px-4 py-2.5 rounded-md bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold transition-colors whitespace-nowrap self-start md:self-auto cursor-pointer"
            >
              {isAuthenticated ? 'Open Earner Desk' : 'Create Free Account'}
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-5 border-t border-sky-400/20 dark:border-sky-400/20">
            <div>
              <p className="font-mono-nums text-xs font-bold text-[#0D9488] dark:text-teal-400">01</p>
              <h3 className="font-display text-base font-bold text-white dark:text-white mt-1">
                Pick a Verified Task
              </h3>
              <p className="text-sm text-slate-300 dark:text-slate-300 mt-1.5 leading-relaxed">
                Follow guided credentials for Gmail tasks, check off daily boxes, or share WhatsApp campaigns.
              </p>
            </div>
            <div>
              <p className="font-mono-nums text-xs font-bold text-[#2563EB] dark:text-sky-400">02</p>
              <h3 className="font-display text-base font-bold text-white dark:text-white mt-1">
                Desk Review &amp; Approval
              </h3>
              <p className="text-sm text-slate-300 dark:text-slate-300 mt-1.5 leading-relaxed">
                Track every submission live inside your history tab as pending rewards move to available balance.
              </p>
            </div>
            <div>
              <p className="font-mono-nums text-xs font-bold text-[#D97706] dark:text-amber-400">03</p>
              <h3 className="font-display text-base font-bold text-white dark:text-white mt-1">
                Withdraw via 4 Methods
              </h3>
              <p className="text-sm text-slate-300 dark:text-slate-300 mt-1.5 leading-relaxed">
                Select fixed boxes from ₹100 to ₹1,000 for UPI, Bank Transfer, Gift Vouchers, or Mobile Recharge.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Comprehensive SEO Guide & Q&A Section (OnlineEarning) */}
      <section className="max-w-[1240px] mx-auto px-4 sm:px-6 pb-14 space-y-6">
        <div className="bg-[#060d1b] border border-sky-400/25 rounded p-6 sm:p-8 space-y-6">
          <div className="space-y-2 border-b border-sky-400/20 pb-4">
            <p className="text-xs font-semibold text-teal-400 uppercase tracking-wider">
              OnlineEarning Knowledge Base · Zero Investment Guide
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
              How to Earn Money Online Without Investment on OnlineEarning
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              OnlineEarning (onlineearning.cv) is a verified digital micro-task and work-from-home earning portal designed for students, part-time earners, freelancers, and mobile users across India. You can start earning real money online with zero investment, no registration fees, and transparent fixed payout boxes starting at ₹100 via UPI, Bank Transfer, Gift Vouchers, and Mobile Recharge.
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-5 text-sm text-slate-300 leading-relaxed">
            <div className="space-y-2 bg-[#030a17] border border-sky-400/20 rounded p-4">
              <h3 className="font-display font-bold text-white">1. What is OnlineEarning and how does it work?</h3>
              <p>
                OnlineEarning connects everyday users with simple, verified digital micro-tasks such as fresh Gmail account creation, WhatsApp share campaigns, Instagram engagement tasks, Special Login 100-Box daily tasks, and Creator Affiliate video promotions. Every task clearly displays its reward range, step-by-step instructions, and verification rules before you begin. Once you submit proof, our review team verifies it and credits the approved amount directly to your OnlineEarning wallet.
              </p>
            </div>
            <div className="space-y-2 bg-[#030a17] border border-sky-400/20 rounded p-4">
              <h3 className="font-display font-bold text-white">2. How to earn money without investment on OnlineEarning?</h3>
              <p>
                Creating an account on OnlineEarning is 100% free. You never have to pay any joining fee, security deposit, or upgrade charge. Simply register with Google, Email, or Mobile OTP, complete your profile, and open the Micro-Tasks section in your dashboard. By completing daily tasks consistently, referring friends, and unlocking the Special Login 100-Box Desk (₹200/day), you can build steady zero-investment income from your phone or laptop.
              </p>
            </div>
            <div className="space-y-2 bg-[#030a17] border border-sky-400/20 rounded p-4">
              <h3 className="font-display font-bold text-white">3. How much can students and beginners earn daily?</h3>
              <p>
                Beginners on OnlineEarning typically earn ₹10 to ₹45 per verified Gmail task, ₹5 to ₹15 per WhatsApp or Instagram task, and up to ₹200 daily on the Special Login 100-Box Desk. Active users who combine micro-tasks with the Refer &amp; Earn program (₹5 per verified referral) and Creator Affiliate Reels/Shorts (₹10 per 1,000 verified views) can comfortably reach ₹100 to ₹500+ per day without any prior technical skills.
              </p>
            </div>
            <div className="space-y-2 bg-[#030a17] border border-sky-400/20 rounded p-4">
              <h3 className="font-display font-bold text-white">4. How do withdrawals work on OnlineEarning?</h3>
              <p>
                OnlineEarning uses anti-double-withdrawal ledger protection and fixed payout boxes to keep every transaction safe. You can withdraw starting at ₹100 via UPI (Paytm, PhonePe, Google Pay), Gift Vouchers, or Mobile Recharge, and starting at ₹112 via direct Bank Transfer (IMPS/NEFT). Approved withdrawal requests are processed within 24–48 hours, and you can track live status inside Dashboard → History.
              </p>
            </div>
            <div className="space-y-2 bg-[#030a17] border border-sky-400/20 rounded p-4">
              <h3 className="font-display font-bold text-white">5. Is OnlineEarning safe, genuine, and mobile-friendly?</h3>
              <p>
                Yes. OnlineEarning operates with 100% SSL encryption, Firebase Authentication, Mobile OTP verification, and transparent admin-reviewed task queues. Whether you use an Android smartphone, iPhone, or desktop browser, the OnlineEarning portal works smoothly without requiring any heavy downloads. All official notices, rate updates, and support tickets are visible in real time.
              </p>
            </div>
            <div className="space-y-2 bg-[#030a17] border border-sky-400/20 rounded p-4">
              <h3 className="font-display font-bold text-white">6. How to avoid task rejection on OnlineEarning?</h3>
              <p>
                Always follow the exact task instructions, copy all generated credentials properly, and never submit duplicate Gmail IDs or fake screenshots. If a submission is rejected, OnlineEarning shows the exact admin remark in your History tab so you can fix the mistake on your next submission.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
