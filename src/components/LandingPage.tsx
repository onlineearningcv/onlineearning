import React, { useMemo } from 'react';
import {
  ArrowRight,
  Bell,
  BookOpen,
  Check,
  Download,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  PORTAL_CARD_IDS,
  PORTAL_SERVICES,
  findServiceById,
  type PortalServiceSpec,
} from '../data/portalServices';
import { PORTAL_CONFIG } from '../store/portalStore';
import type { AppSettings, AppView, AuthMode, BuyerStoreConfig, NoticeItem } from '../types';
import { ServiceGuideView } from './ServiceGuideView';

interface LandingPageProps {
  notices: NoticeItem[];
  settings: AppSettings;
  buyerStoreConfig: BuyerStoreConfig;
  previewServiceId: string | null;
  onNavigate: (view: AppView) => void;
  onOpenAuth: (mode: AuthMode) => void;
  isAuthenticated: boolean;
  onOpenDashboard: () => void;
  onSelectService: (service: PortalServiceSpec) => void;
  onClearPreviewService: () => void;
  onSwitchPreviewService: (service: PortalServiceSpec) => void;
  onAuthFromServiceGuide: (service: PortalServiceSpec, mode: AuthMode) => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  notices,
  settings,
  buyerStoreConfig,
  previewServiceId,
  onNavigate,
  onOpenAuth,
  isAuthenticated,
  onOpenDashboard,
  onSelectService,
  onClearPreviewService,
  onSwitchPreviewService,
  onAuthFromServiceGuide,
}) => {
  const activePreviewService = useMemo(
    () => findServiceById(previewServiceId),
    [previewServiceId]
  );

  const portalCards = useMemo(
    () =>
      PORTAL_CARD_IDS.map((id) => PORTAL_SERVICES.find((s) => s.id === id)).filter(
        (s): s is PortalServiceSpec => Boolean(s)
      ),
    []
  );

  const whatsNew = useMemo(() => notices.filter((n) => n.category === 'whats_new'), [notices]);
  const notifications = useMemo(
    () => notices.filter((n) => n.category === 'notification'),
    [notices]
  );

  const marqueeText = useMemo(() => {
    const live = notices
      .slice(0, 3)
      .map((n) => `${n.title ? `${n.title}: ` : ''}${n.message}`)
      .filter((msg) => !/cheap price|apply for buyer/i.test(msg))
      .join('  •  ');
    const base =
      `Welcome to OnlineEarning Verified Portals (${settings.appVersion}) — Click any card to inspect workflow steps, live payouts, and rules before signing in.`;
    return live ? `${base}  •  ${live}` : base;
  }, [notices, settings.appVersion]);

  const userApkUrl = `https://github.com/onlineearningcv/onlineearning/releases/download/latest-apk/${PORTAL_CONFIG.appFileName}`;
  const buyerApkUrl = `https://github.com/onlineearningcv/onlineearning/releases/download/latest-buyer-apk/${PORTAL_CONFIG.buyerApkFileName}`;

  return (
    <div className="bg-[#030a17] text-white min-h-screen">
      {/* Amber Scrolling Notice Strip */}
      <div className="border-b border-sky-400/20 bg-gradient-to-r from-[#d97706] via-[#f59e0b] to-[#d97706] text-slate-950">
        <div className="max-w-[1360px] mx-auto px-3 sm:px-5 h-9 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-1 min-w-0 overflow-hidden">
            <span className="px-2 py-0.5 rounded bg-slate-950 text-amber-300 text-[10px] font-black tracking-wider shrink-0">
              NOTICE
            </span>
            <div className="overflow-hidden whitespace-nowrap flex-1">
              <p className="text-xs font-bold inline-block animate-[marquee_30s_linear_infinite] hover:[animation-play-state:paused]">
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
            1,400+ Active Portals
          </button>
        </div>
      </div>

      {/* When Visitor Clicks Any Service Before Login -> Full Service Details & How-It-Works Guide */}
      {activePreviewService ? (
        <ServiceGuideView
          service={activePreviewService}
          settings={settings}
          buyerStoreConfig={buyerStoreConfig}
          isAuthenticated={isAuthenticated}
          onBackHome={onClearPreviewService}
          onSwitchService={onSwitchPreviewService}
          onAuthAndOpen={onAuthFromServiceGuide}
          onDirectOpenService={onSelectService}
        />
      ) : (
        /* Portal Command Hub (Clean High-Impact 3-Column Dark-Navy Grid) */
        <section className="max-w-[1360px] mx-auto px-3 sm:px-5 pt-6 pb-12 space-y-6">
          {/* Executive Hub Heading Bar (Replaces Cluttered Filter Pills) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-400/30 text-sky-300 text-[11px] font-extrabold tracking-wide uppercase">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Verified Service Suite
              </span>
              <h1 className="font-display text-lg sm:text-xl font-black tracking-tight text-white">
                Explore Official Earning &amp; Buyer Portals
              </h1>
            </div>

            <div className="flex items-center gap-2 text-[11px] bg-[#081327] border border-emerald-400/30 px-3 py-1.5 rounded-lg">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-slate-200 font-semibold">
                {isAuthenticated
                  ? 'Signed In ✅ — Select any portal card to launch directly'
                  : 'Click any service card to view its full guide, payouts, and rules before signing in'}
              </span>
            </div>
          </div>

          {/* 3-Column Dark-Navy Portal Card Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 pt-1">
            {portalCards.map((card) => {
              const Icon = card.icon;
              return (
                <article
                  key={card.id}
                  className="relative rounded-2xl border border-sky-400/20 bg-gradient-to-b from-[#0b1730] to-[#071022] p-5 flex flex-col justify-between shadow-xl hover:border-sky-400/50 hover:-translate-y-0.5 transition-all group"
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

                  {card.isUpcoming ? (
                    <div className="mt-5 w-full py-2.5 px-4 rounded-xl border border-amber-400/45 bg-amber-500/15 text-amber-200 text-xs font-extrabold flex items-center justify-between">
                      <span>⏳ {card.upcomingRewardText || 'Coming Soon'}</span>
                      <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-slate-950/60 text-amber-300">
                        Upcoming
                      </span>
                    </div>
                  ) : card.isApkCard ? (
                    <div className="mt-5 space-y-2">
                      <div className="grid grid-cols-2 gap-2">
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
                      <button
                        type="button"
                        onClick={() => onSelectService(card)}
                        className="w-full py-2 px-3 rounded-xl border border-indigo-400/35 bg-[#09152c] hover:bg-indigo-950/60 text-indigo-200 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5" /> APK Install Guide &amp; Features
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectService(card)}
                      className={`mt-5 w-full py-2.5 px-4 rounded-xl bg-gradient-to-r ${card.btnGradient} text-white text-xs font-extrabold flex items-center justify-between shadow-md cursor-pointer transition-all`}
                    >
                      <span>
                        {isAuthenticated
                          ? 'Open Service Directly'
                          : 'How It Works & Service Details'}
                      </span>
                      <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                    </button>
                  )}
                </article>
              );
            })}
          </div>

          {/* Live Notice Board & Unified Access Summary Strip */}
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
                  Unified Single Sign-On Access ({settings.appVersion})
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  One Email or Google login connects you seamlessly across{' '}
                  <strong>Gmail Creation Tasks</strong>,{' '}
                  <strong>Buy Verified Gmail Accounts (₹25/Account)</strong>,{' '}
                  <strong>Special Login 100-Box Desk</strong>, and{' '}
                  <strong>Direct Bank Payouts + Bonus Rewards</strong> without repeated logins.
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
      )}
    </div>
  );
};
