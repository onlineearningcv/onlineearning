import React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  HelpCircle,
  LayoutGrid,
  LogIn,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { PORTAL_SERVICES, type PortalServiceSpec } from '../data/portalServices';
import { PORTAL_CONFIG } from '../store/portalStore';
import type { AppSettings, AuthMode, BuyerStoreConfig } from '../types';

interface ServiceGuideViewProps {
  service: PortalServiceSpec;
  settings: AppSettings;
  buyerStoreConfig: BuyerStoreConfig;
  isAuthenticated: boolean;
  onBackHome: () => void;
  onSwitchService: (service: PortalServiceSpec) => void;
  onAuthAndOpen: (service: PortalServiceSpec, mode: AuthMode) => void;
  onDirectOpenService: (service: PortalServiceSpec) => void;
}

export const ServiceGuideView: React.FC<ServiceGuideViewProps> = ({
  service,
  settings,
  buyerStoreConfig,
  isAuthenticated,
  onBackHome,
  onSwitchService,
  onAuthAndOpen,
  onDirectOpenService,
}) => {
  const Icon = service.icon;
  const metrics = service.getMetrics(settings, buyerStoreConfig);
  const userApkUrl = `https://github.com/onlineearningcv/onlineearning/releases/download/latest-apk/${PORTAL_CONFIG.appFileName}`;
  const buyerApkUrl = `https://github.com/onlineearningcv/onlineearning/releases/download/latest-buyer-apk/${PORTAL_CONFIG.buyerApkFileName}`;

  return (
    <div className="bg-[#030a17] text-white min-h-screen">
      <div className="max-w-[1200px] mx-auto px-3 sm:px-5 py-6 space-y-6">
        {/* Top Breadcrumb + Quick Switcher */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-400/30 bg-[#081327] hover:bg-sky-900/40 text-sky-200 text-xs font-bold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to All Portals
            </button>

            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 text-emerald-300 text-[11px] font-bold">
              <ShieldCheck className="w-3.5 h-3.5" /> Complete Service Guide • {settings.appVersion}
            </span>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <span className="text-[10.5px] font-bold text-slate-400 shrink-0 mr-1 inline-flex items-center gap-1">
              <LayoutGrid className="w-3 h-3 text-sky-400" /> Explore Portals:
            </span>
            {PORTAL_SERVICES.map((svc) => {
              const active = svc.id === service.id;
              return (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => onSwitchService(svc)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'bg-sky-600 text-white shadow'
                      : 'bg-[#081327] border border-sky-400/20 text-slate-300 hover:border-sky-400/50 hover:text-white'
                  }`}
                >
                  {svc.shortNavLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Hero Service Overview & Action Card */}
        <section className="relative rounded-2xl border border-sky-400/25 bg-gradient-to-br from-[#0b1833] via-[#09142b] to-[#060f22] p-5 sm:p-7 shadow-2xl space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5">
            <div className="space-y-3 flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <div className={`w-11 h-11 rounded-xl border ${service.iconBg} flex items-center justify-center`}>
                  <Icon className={`w-6 h-6 ${service.iconColor}`} />
                </div>
                <span className={`px-2.5 py-0.5 rounded-full border text-[10.5px] font-extrabold tracking-wider ${service.pillColor}`}>
                  {service.categoryPill}
                </span>
                {service.topRibbon && (
                  <span className="px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 text-[10.5px] font-black">
                    {service.topRibbon}
                  </span>
                )}
              </div>

              <h1 className="font-display text-2xl sm:text-3xl font-black tracking-tight text-white">
                {service.title}
              </h1>
              <p className="text-sm font-semibold text-sky-200">{service.overviewHeadline}</p>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-3xl">
                {service.whatIsIt}
              </p>
            </div>

            {/* Action Panel */}
            <div className="lg:w-80 shrink-0 rounded-xl border border-sky-400/25 bg-[#050d1d] p-4 space-y-3">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                {isAuthenticated ? 'Session Active ✅' : 'Launch Workspace'}
              </div>

              {service.isUpcoming ? (
                <div className="w-full py-3 px-4 rounded-xl border border-amber-400/45 bg-amber-500/15 text-amber-200 text-xs font-black text-center space-y-1">
                  <div>⏳ Coming Soon — Upcoming Work</div>
                  <div className="text-[11px] font-bold text-white">
                    {service.upcomingRewardText || 'Earn ₹5 – ₹9 / Facebook Account'}
                  </div>
                </div>
              ) : service.isApkCard ? (
                <div className="space-y-2">
                  <a
                    href={userApkUrl}
                    download={PORTAL_CONFIG.appFileName}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow"
                  >
                    <Download className="w-4 h-4" /> Download User APK ({PORTAL_CONFIG.userApkVersion})
                  </a>
                  <a
                    href={buyerApkUrl}
                    download={PORTAL_CONFIG.buyerApkFileName}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:brightness-110 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow"
                  >
                    <Download className="w-4 h-4" /> Download Buyer APK ({PORTAL_CONFIG.buyerApkVersion})
                  </a>
                  {!isAuthenticated && (
                    <button
                      type="button"
                      onClick={() => onAuthAndOpen(service, 'login')}
                      className="w-full py-2 px-3 rounded-lg border border-sky-400/30 bg-[#09162e] hover:bg-sky-900/40 text-sky-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5" /> Web Account Sign In
                    </button>
                  )}
                </div>
              ) : isAuthenticated ? (
                <button
                  type="button"
                  onClick={() => onDirectOpenService(service)}
                  className={`w-full py-3 px-4 rounded-xl bg-gradient-to-r ${service.btnGradient} text-white text-xs font-black flex items-center justify-between shadow-lg cursor-pointer`}
                >
                  <span>Open {service.shortNavLabel} Now</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => onAuthAndOpen(service, 'login')}
                    className={`w-full py-3 px-4 rounded-xl bg-gradient-to-r ${service.btnGradient} text-white text-xs font-black flex items-center justify-between shadow-lg cursor-pointer`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <LogIn className="w-4 h-4" /> Sign In &amp; Open {service.shortNavLabel}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAuthAndOpen(service, 'signup')}
                    className="w-full py-2.5 px-4 rounded-xl border border-emerald-400/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" /> Create Free Account &amp; Launch
                  </button>
                  <p className="text-[10.5px] text-slate-400 leading-snug text-center">
                    After authentication, your browser navigates straight into <strong>{service.title}</strong>.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* 4-Column Highlights */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-sky-400/15">
            {metrics.map((m) => (
              <div
                key={m.label}
                className="rounded-xl border border-sky-400/20 bg-[#050e1f] px-3.5 py-2.5"
              >
                <div className="text-[10.5px] font-semibold text-slate-400">{m.label}</div>
                <div className="text-xs sm:text-sm font-extrabold text-white mt-0.5">{m.value}</div>
              </div>
            ))}
          </div>
        </section>

        {/* How It Works Step-by-Step Grid */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-extrabold text-white">
              How It Works — 4-Step Workflow Guide
            </h2>
            <span className="text-[11px] font-bold text-sky-300">Guided Onboarding</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {service.workflowSteps.map((s) => (
              <div
                key={s.step}
                className="rounded-xl border border-sky-400/20 bg-[#081327] p-4 space-y-2 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <span
                    className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black text-slate-950"
                    style={{ backgroundColor: service.accentHex }}
                  >
                    {s.step}
                  </span>
                  <h3 className="font-display text-sm font-extrabold text-white leading-snug">
                    {s.title}
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">{s.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Inside Preview Mock + Security Policies */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Workspace Preview Mock */}
          <div className="rounded-2xl border border-sky-400/20 bg-[#081327] p-5 space-y-3">
            <h2 className="font-display text-base font-extrabold text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              {service.previewMock.heading}
            </h2>
            <div className="space-y-2">
              {service.previewMock.rows.map((r) => (
                <div
                  key={r.label}
                  className="rounded-xl border border-sky-400/15 bg-[#040b18] px-3.5 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[10.5px] font-semibold text-slate-400">{r.label}</div>
                    <div className="text-xs font-bold text-white truncate">{r.value}</div>
                  </div>
                  {r.badge && (
                    <span className="shrink-0 px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-400/30 text-sky-200 text-[10px] font-extrabold">
                      {r.badge}
                    </span>
                  )}
                </div>
              ))}
            </div>
            <p className="text-[11px] text-emerald-300 font-medium pt-1">
              ✨ {service.previewMock.footerHint}
            </p>
          </div>

          {/* Security Policies & Terms */}
          <div className="rounded-2xl border border-amber-400/25 bg-[#081327] p-5 space-y-3 flex flex-col justify-between">
            <div className="space-y-3">
              <h2 className="font-display text-base font-extrabold text-white flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                Security Policies &amp; Operational Rules
              </h2>
              <ul className="space-y-2">
                {service.importantRules.map((rule) => (
                  <li
                    key={rule}
                    className="rounded-xl border border-amber-400/15 bg-[#040b18] px-3.5 py-2.5 text-xs text-slate-200 leading-relaxed flex items-start gap-2"
                  >
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
            </div>

            {service.faqs.length > 0 && (
              <div className="pt-3 border-t border-sky-400/15 space-y-2">
                <div className="text-xs font-extrabold text-sky-300 flex items-center gap-1.5">
                  <HelpCircle className="w-3.5 h-3.5" /> Frequently Asked Questions
                </div>
                {service.faqs.map((f) => (
                  <div key={f.q} className="rounded-lg bg-[#040b18] p-3 space-y-1">
                    <div className="text-xs font-bold text-white">Q: {f.q}</div>
                    <div className="text-[11.5px] text-slate-300 leading-relaxed">{f.a}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Bottom Ready-to-Start CTA Strip */}
        {!service.isApkCard && (
          <div className="rounded-2xl border border-emerald-400/30 bg-gradient-to-r from-[#07152a] to-[#0a1d2e] p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-extrabold text-white">
                {isAuthenticated
                  ? `You are ready to work inside ${service.title}!`
                  : `Ready to start with ${service.shortNavLabel}?`}
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">
                {isAuthenticated
                  ? 'Click below to launch your active workspace tab immediately.'
                  : 'One unified account unlocks this workspace immediately upon signing in.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={() => onDirectOpenService(service)}
                  className={`px-5 py-2.5 rounded-xl bg-gradient-to-r ${service.btnGradient} text-white text-xs font-black inline-flex items-center gap-2 shadow cursor-pointer`}
                >
                  Open {service.shortNavLabel} Directly <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onAuthAndOpen(service, 'login')}
                    className={`px-5 py-2.5 rounded-xl bg-gradient-to-r ${service.btnGradient} text-white text-xs font-black inline-flex items-center gap-2 shadow cursor-pointer`}
                  >
                    <LogIn className="w-4 h-4" /> Sign In &amp; Open Directly
                  </button>
                  <button
                    type="button"
                    onClick={() => onAuthAndOpen(service, 'signup')}
                    className="px-4 py-2.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" /> Register Now
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
