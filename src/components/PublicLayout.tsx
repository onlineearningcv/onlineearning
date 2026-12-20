import React, { useState } from 'react';
import { Menu, Moon, Sun, X } from 'lucide-react';
import type { AppSettings, AppView, AuthMode } from '../types';
import { BrandMark } from './BrandMark';

interface PublicLayoutProps {
  currentView: AppView;
  onNavigate: (view: AppView) => void;
  onOpenAuth: (mode: AuthMode) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  settings: AppSettings;
  isAuthenticated: boolean;
  onOpenDashboard: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: { view: AppView; label: string }[] = [
  { view: 'landing', label: 'Home' },
  { view: 'services', label: 'Tasks' },
  { view: 'notices', label: 'Notice Board' },
  { view: 'faq', label: 'FAQ' },
  { view: 'contact', label: 'Contact' },
];

export const PublicLayout: React.FC<PublicLayoutProps> = ({
  currentView,
  onNavigate,
  onOpenAuth,
  isDark,
  onToggleTheme,
  settings,
  isAuthenticated,
  onOpenDashboard,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNav = (view: AppView) => {
    setMobileMenuOpen(false);
    onNavigate(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#1E293B] dark:bg-[#001A2E] dark:text-slate-100 transition-colors">
      {/* Top Utility Strip matching onlineearning.cv */}
      <div className="bg-[#0F172A] text-slate-200 text-xs py-1.5 px-4 border-b border-slate-800">
        <div className="max-w-[1240px] mx-auto flex items-center justify-between gap-4">
          <span className="font-medium truncate">
            Official Digital Micro-Task &amp; Earning Portal
          </span>
          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-slate-200 whitespace-nowrap font-mono-nums">
              <span className="font-bold text-amber-300">NEW {settings.appVersion}</span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-400">{settings.versionDate}</span>
            </span>
            <button
              type="button"
              onClick={() => handleNav('contact')}
              className="text-teal-300 hover:text-teal-200 underline underline-offset-2 whitespace-nowrap cursor-pointer"
            >
              Support
            </button>
          </div>
        </div>
      </div>

      {/* Clean 3-Zone Sticky Navigation Bar */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#061121]/95 backdrop-blur border-b border-[#CBD5E1] dark:border-sky-400/20">
        <div className="max-w-[1240px] mx-auto px-4 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => handleNav('landing')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] rounded"
          >
            <span className="gpe-brand-logo-slot inline-flex items-center justify-center shrink-0">
              <BrandMark className="w-8 h-8 shrink-0" rotate />
            </span>
            <span className="font-display font-extrabold text-lg tracking-tight text-[#0F172A] dark:text-white">
              Online<span className="text-[#0D9488] dark:text-teal-400">Earning</span>
            </span>
          </button>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav aria-label="Main Navigation" className="hidden md:flex items-center gap-6 text-sm font-medium">
            {NAV_ITEMS.map((item) => {
              const active = currentView === item.view;
              return (
                <button
                  key={item.view}
                  type="button"
                  onClick={() => handleNav(item.view)}
                  className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-[#0D9488] text-[#0F172A] dark:text-white dark:border-teal-400 font-semibold'
                      : 'border-transparent text-[#475569] hover:text-[#0F172A] dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary Action + Theme Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle Day or Night Mode"
              title="Toggle Day/Night Mode"
              className="h-9 px-2.5 rounded-md border border-[#CBD5E1] dark:border-sky-400/30 text-[#334155] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-sky-950/60 transition-colors inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span className="hidden lg:inline">{isDark ? 'Day' : 'Night'}</span>
            </button>

            {isAuthenticated ? (
              <button
                type="button"
                onClick={onOpenDashboard}
                className="h-9 px-4 rounded-md bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Dashboard
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="hidden sm:inline-flex h-9 px-3.5 rounded-md border border-[#CBD5E1] dark:border-sky-400/30 text-[#0F172A] dark:text-white hover:bg-slate-50 dark:hover:bg-sky-950/60 text-xs sm:text-sm font-semibold items-center transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup')}
                  className="h-9 px-4 rounded-md bg-[#0F172A] hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Register
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle Menu"
              className="md:hidden h-9 w-9 inline-flex items-center justify-center rounded-md border border-[#CBD5E1] dark:border-sky-400/30 text-[#0F172A] dark:text-white cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#CBD5E1] dark:border-sky-400/20 bg-white dark:bg-[#061121] px-4 py-3 space-y-1">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.view}
                type="button"
                onClick={() => handleNav(item.view)}
                className={`block w-full text-left px-3 py-2.5 rounded-md text-sm font-medium ${
                  currentView === item.view
                    ? 'bg-[#0D9488]/10 text-[#0D9488] dark:text-teal-300 font-semibold'
                    : 'text-[#334155] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-sky-950/60'
                }`}
              >
                {item.label}
              </button>
            ))}
            {!isAuthenticated && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('login');
                }}
                className="sm:hidden block w-full text-left px-3 py-2.5 rounded-md text-sm font-semibold text-[#0F172A] dark:text-white hover:bg-slate-100 dark:hover:bg-sky-950/60"
              >
                Login to Dashboard
              </button>
            )}
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      {/* Multi-Column Navy Footer matching onlineearning.cv */}
      <footer className="bg-[#0F172A] text-[#CBD5E1] py-12 px-4 border-t border-slate-800">
        <div className="max-w-[1240px] mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-sm">
          <div>
            <h3 className="text-white font-display font-bold text-base mb-2">
              OnlineEarning · onlineearning.cv
            </h3>
            <p className="text-xs leading-relaxed text-slate-400">
              Transparent digital micro-task &amp; verified earning platform with UPI, Bank Transfer, Gift Voucher, and Mobile Recharge payouts.
            </p>
          </div>
          <div>
            <h3 className="text-white font-display font-semibold mb-2.5">Services</h3>
            <ul className="space-y-1.5 text-xs">
              <li>
                <button type="button" onClick={() => handleNav('services')} className="hover:text-white transition-colors cursor-pointer">
                  Micro-Tasks
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleNav('services')} className="hover:text-white transition-colors cursor-pointer">
                  Special Login Task
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleNav('services')} className="hover:text-white transition-colors cursor-pointer">
                  Creator Affiliate
                </button>
              </li>
            </ul>
          </div>
          <div>
            <h3 className="text-white font-display font-semibold mb-2.5">Important Links</h3>
            <ul className="space-y-1.5 text-xs">
              <li>
                <button type="button" onClick={() => handleNav('about')} className="hover:text-white transition-colors cursor-pointer">
                  About Us
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleNav('notices')} className="hover:text-white transition-colors cursor-pointer">
                  Notice Board
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleNav('faq')} className="hover:text-white transition-colors cursor-pointer">
                  FAQ
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleNav('privacy')} className="hover:text-white transition-colors cursor-pointer">
                  Privacy Policy
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleNav('terms')} className="hover:text-white transition-colors cursor-pointer">
                  Terms of Service
                </button>
              </li>
            </ul>
          </div>
          <div>
            <h3 className="text-white font-display font-semibold mb-2.5">Contact</h3>
            <p className="text-xs text-slate-300">
              Support:{' '}
              <button
                type="button"
                onClick={() => handleNav('contact')}
                className="text-teal-300 hover:underline cursor-pointer"
              >
                Contact Desk
              </button>
            </p>
            <p className="text-xs text-slate-400 mt-1.5">Domain: https://onlineearning.cv</p>
            <p className="text-xs text-slate-400 mt-1">Email: onlineearning.cv@gmail.com</p>
          </div>
        </div>
        <div className="max-w-[1240px] mx-auto border-t border-slate-800 mt-8 pt-5 text-center text-xs text-slate-400">
          Copyright &copy; 2026 OnlineEarning (onlineearning.cv). All Rights Reserved.
        </div>
      </footer>
    </div>
  );
};
