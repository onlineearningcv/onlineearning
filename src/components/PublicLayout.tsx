import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  LayoutGrid,
  LogIn,
  Menu,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  MORE_NAV_SERVICE_IDS,
  NAV_TOP_SERVICE_IDS,
  PORTAL_SERVICES,
  findServiceById,
  type PortalServiceSpec,
} from '../data/portalServices';
import type { AppSettings, AppView, AuthMode } from '../types';
import { BrandMark } from './BrandMark';

interface PublicLayoutProps {
  currentView: AppView;
  activeServiceId?: string | null;
  onNavigate: (view: AppView) => void;
  onOpenAuth: (mode: AuthMode) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  settings: AppSettings;
  isAuthenticated: boolean;
  onOpenDashboard: () => void;
  onSelectService?: (service: PortalServiceSpec) => void;
  children: React.ReactNode;
}

const INFO_MORE_ITEMS: Array<{ id: string; label: string; sub: string; view: AppView }> = [
  { id: 'notices', label: 'Notice Board', sub: 'Live announcements & updates', view: 'notices' },
  { id: 'faq', label: 'FAQ & Rules', sub: 'Payouts, limits & answers', view: 'faq' },
  { id: 'contact', label: 'Contact & Support', sub: 'Help desk & official Telegram', view: 'contact' },
];

function formatIstClock(d: Date): { time: string; date: string } {
  const time = d
    .toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    })
    .toLowerCase();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return { time, date: `${dd}/${mm}/${yyyy}` };
}

export const PublicLayout: React.FC<PublicLayoutProps> = ({
  currentView,
  activeServiceId,
  onNavigate,
  onOpenAuth,
  settings,
  isAuthenticated,
  onOpenDashboard,
  onSelectService,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [nowClock, setNowClock] = useState(() => formatIstClock(new Date()));

  useEffect(() => {
    const id = window.setInterval(() => setNowClock(formatIstClock(new Date())), 1000);
    return () => window.clearInterval(id);
  }, []);

  const topServices = NAV_TOP_SERVICE_IDS.map((id) => findServiceById(id)).filter(
    (s): s is PortalServiceSpec => Boolean(s)
  );
  const moreServices = MORE_NAV_SERVICE_IDS.map((id) => findServiceById(id)).filter(
    (s): s is PortalServiceSpec => Boolean(s)
  );

  const handleNav = (view: AppView) => {
    setMobileMenuOpen(false);
    setMoreOpen(false);
    onNavigate(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleServicePick = (svc: PortalServiceSpec) => {
    setMobileMenuOpen(false);
    setMoreOpen(false);
    if (onSelectService) {
      onSelectService(svc);
      return;
    }
    if (isAuthenticated) onOpenDashboard();
    else onOpenAuth('login');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#030a17] text-white transition-colors">
      {/* Sticky Command Header: All Services Top-Left + Mini Login/Register Top-Right */}
      <header className="sticky top-0 z-40 border-b border-sky-400/20 bg-[#070f20]/95 backdrop-blur-md">
        <div className="max-w-[1360px] mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
          {/* TOP-LEFT ZONE: Brand Logo + ALL Services Quick Navigation */}
          <div className="flex items-center gap-2 lg:gap-4 min-w-0">
            <button
              type="button"
              onClick={() => handleNav('landing')}
              className="flex items-center gap-2 text-left cursor-pointer shrink-0 group"
            >
              <BrandMark className="w-8 h-8" />
              <div className="leading-tight">
                <div className="font-display font-black text-sm sm:text-base tracking-tight text-white flex items-center gap-1.5">
                  ONLINE EARNING
                </div>
                <div className="text-[9.5px] font-semibold text-sky-400 tracking-wide hidden sm:block">
                  ALL PORTALS HUB • {settings.appVersion}
                </div>
              </div>
            </button>

            {/* Desktop Top-Left All-Services Bar */}
            <nav
              aria-label="Top-Left All Services Navigation"
              className="hidden md:flex items-center gap-1 pl-2 border-l border-sky-400/20 relative"
            >
              <button
                type="button"
                onClick={() => handleNav('landing')}
                className={`px-2.5 py-1.5 rounded-lg text-[11.5px] font-bold transition-all cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
                  currentView === 'landing' && !activeServiceId
                    ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                    : 'text-slate-300 hover:text-white hover:bg-white/5 border border-transparent'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5 text-sky-400" />
                All Portals
              </button>

              {topServices.map((svc) => {
                const Icon = svc.icon;
                const isActive = currentView === 'landing' && activeServiceId === svc.id;
                return (
                  <button
                    key={svc.id}
                    type="button"
                    onClick={() => handleServicePick(svc)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11.5px] font-bold transition-all cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
                      isActive
                        ? 'bg-sky-500/25 text-white border border-sky-400/50'
                        : 'text-slate-300 hover:text-white hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${svc.iconColor}`} />
                    {svc.shortNavLabel}
                  </button>
                );
              })}

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMoreOpen((v) => !v)}
                  className="px-2.5 py-1.5 rounded-lg text-[11.5px] font-bold text-slate-200 hover:text-white hover:bg-white/5 border border-sky-400/20 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  All Services <ChevronDown className="w-3.5 h-3.5 text-sky-400" />
                </button>

                {moreOpen && (
                  <div
                    className="absolute left-0 top-10 w-72 rounded-xl border border-sky-400/30 bg-[#081327] shadow-2xl p-1.5 z-50 space-y-0.5"
                    onMouseLeave={() => setMoreOpen(false)}
                  >
                    {moreServices.map((svc) => (
                      <button
                        key={svc.id}
                        type="button"
                        onClick={() => handleServicePick(svc)}
                        className="w-full text-left px-3 py-2 rounded-lg hover:bg-sky-500/15 transition-colors cursor-pointer"
                      >
                        <div className="text-xs font-bold text-white">{svc.shortNavLabel}</div>
                        <div className="text-[10px] text-slate-400">{svc.navSubtitle}</div>
                      </button>
                    ))}
                    <div className="border-t border-sky-400/15 my-1" />
                    {INFO_MORE_ITEMS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleNav(m.view)}
                        className="w-full text-left px-3 py-2 rounded-lg hover:bg-sky-500/15 transition-colors cursor-pointer"
                      >
                        <div className="text-xs font-bold text-slate-200">{m.label}</div>
                        <div className="text-[10px] text-slate-400">{m.sub}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </nav>
          </div>

          {/* TOP-RIGHT CORNER ZONE: Live Clock + SECURE Pill + Mini Corner Login/Register */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden xl:flex flex-col items-end text-right leading-tight mr-1">
              <span className="font-mono text-[11.5px] font-bold text-amber-300">
                {nowClock.time}
              </span>
              <span className="font-mono text-[9.5px] text-slate-400">{nowClock.date}</span>
            </div>

            <span className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[10px] font-extrabold tracking-wider">
              <ShieldCheck className="w-3 h-3" /> SECURE
            </span>

            {isAuthenticated ? (
              <button
                type="button"
                onClick={onOpenDashboard}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold cursor-pointer whitespace-nowrap shadow-sm"
              >
                Open Workspace →
              </button>
            ) : (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="px-2.5 py-1.5 rounded-lg border border-sky-400/35 bg-[#0b1933] hover:bg-sky-900/50 text-sky-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <LogIn className="w-3 h-3" /> Login
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup')}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shadow-sm"
                >
                  <UserPlus className="w-3 h-3" /> Register
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle services menu"
              className="md:hidden p-1.5 rounded-lg border border-sky-400/25 text-slate-200 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile All-Services Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-sky-400/20 bg-[#061121] px-3 py-3 space-y-1 max-h-[70vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => handleNav('landing')}
              className="block w-full text-left px-3 py-2 rounded-lg text-xs font-bold text-sky-300 hover:bg-sky-500/15 cursor-pointer"
            >
              All Portals Hub
            </button>
            {PORTAL_SERVICES.map((svc) => (
              <button
                key={svc.id}
                type="button"
                onClick={() => handleServicePick(svc)}
                className="block w-full text-left px-3 py-2 rounded-lg text-xs font-bold text-slate-200 hover:bg-sky-500/15 cursor-pointer"
              >
                {svc.shortNavLabel} — <span className="text-slate-400 font-normal">{svc.navSubtitle}</span>
              </button>
            ))}
            {INFO_MORE_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.view)}
                className="block w-full text-left px-3 py-2 rounded-lg text-xs font-bold text-slate-300 hover:bg-sky-500/15 cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      {/* Clean Unified Navy Footer */}
      <footer className="bg-[#060d1b] text-[#CBD5E1] py-10 px-4 border-t border-sky-400/20">
        <div className="max-w-[1360px] mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-sm">
          <div>
            <h3 className="text-white font-display font-bold text-base mb-2">
              OnlineEarning Portal Hub
            </h3>
            <p className="text-xs leading-relaxed text-slate-400">
              Single Sign-On digital portal hub — Sell Fresh Gmails, Buy Approved Gmails (₹25), Special Login Tasks, Bank Withdrawals, and Official Android Apps in one place.
            </p>
          </div>
          <div>
            <h3 className="text-white font-display font-semibold mb-2.5">Portals</h3>
            <ul className="space-y-1.5 text-xs">
              {['sell_gmail', 'buy_gmail', 'special_login', 'wallet_withdraw'].map((id) => {
                const svc = findServiceById(id);
                if (!svc) return null;
                return (
                  <li key={svc.id}>
                    <button
                      type="button"
                      onClick={() => handleServicePick(svc)}
                      className="hover:text-white cursor-pointer"
                    >
                      {svc.title}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          <div>
            <h3 className="text-white font-display font-semibold mb-2.5">Resources</h3>
            <ul className="space-y-1.5 text-xs">
              <li>
                <button type="button" onClick={() => handleNav('about')} className="hover:text-white cursor-pointer">
                  About Us
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleNav('notices')} className="hover:text-white cursor-pointer">
                  Notice Board
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleNav('faq')} className="hover:text-white cursor-pointer">
                  FAQ
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleNav('privacy')} className="hover:text-white cursor-pointer">
                  Privacy Policy
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleNav('terms')} className="hover:text-white cursor-pointer">
                  Terms of Service
                </button>
              </li>
            </ul>
          </div>
          <div>
            <h3 className="text-white font-display font-semibold mb-2.5">Support</h3>
            <p className="text-xs text-slate-400">
              Email:{' '}
              <a href="mailto:onlineearning.cv@gmail.com" className="text-sky-300 underline">
                onlineearning.cv@gmail.com
              </a>
            </p>
            <p className="text-xs text-slate-500 mt-3">
              &copy; {new Date().getFullYear()} OnlineEarning ({settings.appVersion}). Single Login SSO Active.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
};
