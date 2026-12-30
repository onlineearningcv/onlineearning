import React from 'react';
import {
  LogIn,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import {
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

export const PublicLayout: React.FC<PublicLayoutProps> = ({
  onNavigate,
  onOpenAuth,
  settings,
  isAuthenticated,
  onOpenDashboard,
  onSelectService,
  children,
}) => {
  const handleNav = (view: AppView) => {
    onNavigate(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleServicePick = (svc: PortalServiceSpec) => {
    if (onSelectService) {
      onSelectService(svc);
      return;
    }
    if (isAuthenticated) onOpenDashboard();
    else onOpenAuth('login');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#030a17] text-white transition-colors">
      {/* Uncluttered Enterprise Header: Clean Brand Logo Left + SECURE | Login | Register Right */}
      <header className="sticky top-0 z-40 border-b border-sky-400/20 bg-[#070f20]/95 backdrop-blur-md">
        <div className="max-w-[1360px] mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => handleNav('landing')}
            className="flex items-center gap-2.5 text-left cursor-pointer shrink-0 group"
          >
            <BrandMark className="w-8 h-8" />
            <div className="leading-tight">
              <div className="font-display font-black text-sm sm:text-base tracking-tight text-white">
                ONLINE EARNING
              </div>
              <div className="text-[9.5px] font-semibold text-sky-400 tracking-wider uppercase hidden sm:block">
                Verified Digital Portals • {settings.appVersion}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[10.5px] font-extrabold tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5" /> SECURE
            </span>

            {isAuthenticated ? (
              <button
                type="button"
                onClick={onOpenDashboard}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer whitespace-nowrap shadow-sm"
              >
                Open Workspace →
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="px-3 py-1.5 rounded-lg border border-sky-400/35 bg-[#0b1933] hover:bg-sky-900/50 text-sky-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <LogIn className="w-3.5 h-3.5" /> Login
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup')}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-sm"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Register
                </button>
              </div>
            )}
          </div>
        </div>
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
              Unified single sign-on portal suite — Sell Fresh Gmails, Buy Verified Gmail Accounts (₹25), Special Login Tasks, Direct Bank Payouts, and Official Android Apps in one secure platform.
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
              &copy; {new Date().getFullYear()} OnlineEarning ({settings.appVersion}). Single Sign-On Active.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
};
