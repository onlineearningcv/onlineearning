import React, { useEffect, useState } from 'react';
import { Bell, Bot, ExternalLink, Send, ShieldAlert, Wrench, WifiOff, X } from 'lucide-react';
import { PORTAL_CONFIG } from '../store/portalStore';
import type { NoticeItem } from '../types';

function botAnswer(raw: string): string {
  const q = raw.toLowerCase();
  if (/creat|register|signup|sign up|account|acount|kaise bana|new id/.test(q)) {
    return 'To create an OnlineEarning account: click "Register" at the top right, sign in with Google or enter your Name, Email, Mobile Number & Password, then complete your profile to unlock tasks & wallet.';
  }
  if (/login|sign in|signin|password|forgot|reset/.test(q)) {
    return 'Click "Login" at the top right and sign in with Google, Email/Password, or Mobile OTP. If you forgot your password, use "Forgot Password?" on the Login screen.';
  }
  if (/withdraw|upi|bank|voucher|recharge|payout|min|nikal|paise/.test(q)) {
    return 'Fixed payout boxes start at ₹100 (UPI / Voucher / Recharge) and ₹112 (Bank Transfer). Approved payouts settle within 24–48 hours with anti-double-withdrawal ledger protection.';
  }
  if (/special|100|box|200/.test(q)) {
    return 'Open Special Login Task from your dashboard sidebar, install the partner apps, and submit the request form. Once approved, the 100-Box Table (#1–#100) unlocks daily ₹200 earning.';
  }
  if (/gmail|dup|duplicate|copy/.test(q)) {
    return 'In Fresh Gmail Account Creation, copy all 4 generated fields to unlock Submit. Duplicate Gmail IDs across accounts are flagged and rejected.';
  }
  if (/task|earn|kaam|whatsapp|instagram|work/.test(q)) {
    return 'Go to Dashboard → Micro-Tasks to see available tasks (Gmail Creation, WhatsApp Share, Instagram, Special Login). Follow the steps, submit proof, and once Admin approves, the reward is credited to your wallet.';
  }
  if (/pending|approve|reject|status|time|kab/.test(q)) {
    return 'Task submissions and withdrawals are reviewed by Admin within 24–48 hours. You can track live status (Pending / Approved / Rejected) in Dashboard → History.';
  }
  if (/otp|mobile|phone|verify/.test(q)) {
    return 'Open "Verify Mobile No (OTP)" inside your dashboard sidebar. Enter your 10-digit number (+91/0 is auto-stripped) and complete verification.';
  }
  if (/refer|affiliate|video|reel|short/.test(q)) {
    return 'Refer friends to earn ₹5 per verified referral (2 tasks). Creator Affiliate unlocks at 6 verified Gmails + 2 active referrals, paying ₹10 per 1,000 views.';
  }
  if (/telegram|support|help|contact|email/.test(q)) {
    return `You can raise a ticket inside Support Desk, email onlineearning.cv@gmail.com, or join Telegram: ${PORTAL_CONFIG.tgSupport}`;
  }
  return 'I can help with: Account Register/Login, Micro-Tasks, Withdrawals (min ₹100/₹112), Special Login 100-Box Desk, Mobile OTP, Referrals & Creator Affiliate. Try asking e.g. "How to create account" or "Minimum withdrawal".';
}

export const FloatingSupportBot: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<{ role: 'bot' | 'user'; text: string }[]>([
    {
      role: 'bot',
      text: 'Hi! Ask me about OnlineEarning tasks, withdrawals (min ₹100/₹112), Special Login Task, or mobile OTP.',
    },
  ]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    const q = input.trim();
    if (!q) return;
    setMessages((prev) => [
      ...prev,
      { role: 'user', text: q },
      { role: 'bot', text: botAnswer(q) },
    ]);
    setInput('');
  };

  return (
    <div className="no-print fixed bottom-5 right-5 z-40 flex flex-col items-end gap-2">
      {open && (
        <div
          role="dialog"
          aria-label="OnlineEarning Support Bot"
          className="w-[310px] max-w-[calc(100vw-2.5rem)] h-[360px] flex flex-col rounded border border-sky-400/25 bg-[#060d1b] shadow-2xl dark:border-sky-400/30 dark:bg-[#061121] overflow-hidden"
        >
          <div className="px-3.5 py-2.5 bg-[#09090B] dark:bg-slate-900 text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Bot className="w-4 h-4 shrink-0" />
              <span className="text-xs font-semibold truncate">OnlineEarning Help Bot</span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close Support Bot"
              className="p-1 rounded hover:bg-[#060d1b]/10 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 p-3 space-y-2 overflow-y-auto oe-scroll text-xs">
            {messages.map((m, i) => (
              <div
                key={i}
                className={`p-2.5 rounded leading-relaxed ${
                  m.role === 'user'
                    ? 'ml-8 bg-[#09090B] text-white dark:bg-sky-600'
                    : 'mr-5 bg-[#030a17] text-white border border-sky-400/20 dark:bg-slate-900 dark:text-slate-100 dark:border-slate-700'
                }`}
              >
                {m.text}
              </div>
            ))}
          </div>

          <div className="px-3 py-1.5 border-t border-sky-400/20 dark:border-slate-800 bg-[#030a17] dark:bg-[#060d1b] flex items-center justify-between text-[11px]">
            <a
              href={PORTAL_CONFIG.tgChannel}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#0D9488] dark:text-teal-400 hover:underline"
            >
              Telegram <ExternalLink className="w-3 h-3" />
            </a>
            <span className="text-slate-400 dark:text-slate-400 font-mono-nums">{PORTAL_CONFIG.appVersion}</span>
          </div>

          <form
            onSubmit={handleSend}
            className="p-2 border-t border-sky-400/20 dark:border-slate-800 flex gap-1.5 bg-[#060d1b] dark:bg-[#061121]"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask a question..."
              className="flex-1 h-8 px-2.5 rounded border border-sky-400/25 dark:border-slate-700 bg-[#030a17] dark:bg-[#060d1b] text-xs text-white dark:text-white focus:outline-none focus:ring-1 focus:ring-[#0D9488]"
            />
            <button
              type="submit"
              aria-label="Send message"
              className="h-8 w-8 rounded bg-[#09090B] hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 text-white inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? 'Close Support Bot' : 'Open Support Bot'}
        title="OnlineEarning Help Bot"
        className="oe-bot-float w-12 h-12 rounded-full bg-[#09090B] text-white border border-slate-700 shadow-lg hover:bg-slate-800 dark:bg-[#060d1b] dark:text-white dark:border-slate-300 inline-flex items-center justify-center cursor-pointer transition-colors"
      >
        {open ? <X className="w-5 h-5" /> : <Bot className="w-5 h-5" />}
      </button>
    </div>
  );
};

// Keep legacy export name mapped cleanly to the new compact bot
export const TelegramFloatingWidget = FloatingSupportBot;

interface InAppUpdatePopupProps {
  currentVersion: string;
}

export const InAppUpdatePopup: React.FC<InAppUpdatePopupProps> = ({ currentVersion }) => {
  const [show, setShow] = useState(false);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (!currentVersion) return;
    // Show In-App Update popup ONLY inside the native Android APK (never on normal web browsers)
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    const isNativeApk = Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
    if (!isNativeApk) return;
    try {
      const seen = localStorage.getItem('oe_app_version_seen');
      if (!seen) {
        localStorage.setItem('oe_app_version_seen', currentVersion);
        return;
      }
      if (seen !== currentVersion) {
        setShow(true);
      }
    } catch {
      // ignore
    }
  }, [currentVersion]);

  if (!show) return null;

  const handleUpdateNow = () => {
    setUpdating(true);
    try {
      localStorage.setItem('oe_app_version_seen', currentVersion);
      if ('caches' in window) {
        caches.keys().then((keys) => keys.forEach((k) => caches.delete(k)));
      }
    } catch {
      // ignore
    }
    window.setTimeout(() => {
      window.location.reload();
    }, 600);
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-xl border border-emerald-400/40 bg-[#060d1b] p-5 text-center space-y-4 shadow-2xl">
        <div className="mx-auto w-12 h-12 rounded-full bg-gradient-to-br from-emerald-500 to-teal-500 flex items-center justify-center text-white text-xl font-extrabold shadow-lg">
          ↑
        </div>
        <div className="space-y-1">
          <h3 className="text-base font-extrabold text-white">Update Available</h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            A new version (<span className="font-bold text-emerald-300">{currentVersion}</span>) of Online Earning is ready. Tap below to update instantly.
          </p>
        </div>
        <div className="space-y-2">
          <button
            type="button"
            disabled={updating}
            onClick={handleUpdateNow}
            className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
          >
            {updating ? 'Updating App...' : 'Update Now'}
          </button>
          <a
            href={`https://github.com/onlineearningcv/onlineearning/releases/download/latest-apk/OnlineEarning_${PORTAL_CONFIG.userApkVersion}.apk`}
            download={`OnlineEarning_${PORTAL_CONFIG.userApkVersion}.apk`}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-2 rounded-lg border border-sky-400/35 bg-[#030a17] hover:bg-sky-950/50 text-sky-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            Download Latest APK <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <button
            type="button"
            onClick={() => {
              try {
                localStorage.setItem('oe_app_version_seen', currentVersion);
              } catch {
                // ignore
              }
              setShow(false);
            }}
            className="w-full py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
          >
            Later
          </button>
        </div>
      </div>
    </div>
  );
};

interface TelegramJoinPopupProps {
  channelUrl?: string;
  groupUrl?: string;
}

export const TelegramJoinPopup: React.FC<TelegramJoinPopupProps> = ({
  channelUrl = PORTAL_CONFIG.tgChannel,
  groupUrl = PORTAL_CONFIG.tgSupport,
}) => {
  const [visible, setVisible] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('oe_tg_popup_dismissed') !== '1';
    } catch {
      return true;
    }
  });

  if (!visible) return null;

  const dismiss = () => {
    try {
      sessionStorage.setItem('oe_tg_popup_dismissed', '1');
    } catch {
      // ignore
    }
    setVisible(false);
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-xl border border-sky-400/40 bg-[#060d1b] p-5 text-center space-y-4 shadow-2xl">
        <div className="mx-auto w-12 h-12 rounded-full bg-gradient-to-br from-[#0284C7] to-[#38BDF8] flex items-center justify-center text-white shadow-lg">
          <Send className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h3 className="text-base font-extrabold text-white">Join Official Telegram</h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            Get instant task alerts, payment proofs, new rates, and fast admin support on Telegram.
          </p>
        </div>
        <div className="space-y-2">
          <a
            href={channelUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={dismiss}
            className="w-full py-2.5 rounded-lg bg-[#0284C7] hover:bg-sky-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
          >
            Join Telegram Channel <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <a
            href={groupUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={dismiss}
            className="w-full py-2 rounded-lg border border-sky-400/35 bg-[#030a17] hover:bg-sky-950/50 text-sky-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            Join Support Group <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <button
            type="button"
            onClick={dismiss}
            className="w-full py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
          >
            Maybe Later
          </button>
        </div>
      </div>
    </div>
  );
};

interface NotificationCenterModalProps {
  open: boolean;
  onClose: () => void;
  notices: NoticeItem[];
}

export const NotificationCenterModal: React.FC<NotificationCenterModalProps> = ({
  open,
  onClose,
  notices,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="oe-theme-card max-h-[85vh] w-full max-w-lg overflow-hidden rounded border border-slate-200 bg-[#060d1b] shadow-2xl dark:border-slate-700 dark:bg-slate-900 flex flex-col">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <Bell className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <span>Notification Center ({notices.length})</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-500 hover:bg-[#030a17] dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close Notifications"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="divide-y divide-slate-200 overflow-y-auto p-2 dark:divide-slate-800 oe-scroll">
          {notices.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No notifications right now.
            </p>
          ) : (
            notices.map((n) => (
              <div key={n.id} className="p-3.5 hover:bg-[#030a17] dark:hover:bg-slate-800/40">
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-semibold uppercase text-sky-700 dark:text-sky-400">
                    {n.category.replace('_', ' ')}
                  </span>
                  <span className="font-mono-nums">{n.date}</span>
                </div>
                {n.title && (
                  <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">{n.title}</p>
                )}
                <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {n.message}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export type ScreenPreviewMode = 'none' | 'maintenance' | 'hosting_off' | 'suspended';

interface BigScreenPreviewModalProps {
  mode: ScreenPreviewMode;
  reason?: string;
  onClose: () => void;
}

export const BigScreenPreviewModal: React.FC<BigScreenPreviewModalProps> = ({
  mode,
  reason = 'UNUSUAL ACTIVITY DETECTED',
  onClose,
}) => {
  if (mode === 'none') return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/95 p-6 text-white">
      <div className="w-full max-w-2xl rounded-xl border border-white/15 bg-slate-900/90 p-8 text-center shadow-2xl">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#060d1b]/10">
          {mode === 'maintenance' && <Wrench className="h-8 w-8 text-amber-400" />}
          {mode === 'hosting_off' && <WifiOff className="h-8 w-8 text-rose-400" />}
          {mode === 'suspended' && <ShieldAlert className="h-8 w-8 text-rose-400" />}
        </div>

        <p className="mt-5 text-xs font-semibold uppercase tracking-widest text-slate-400">
          {mode === 'maintenance'
            ? 'System Upgrade Mode Preview'
            : mode === 'hosting_off'
            ? 'Public Hosting Kill-Switch Preview'
            : 'Suspension Reason By Admin'}
        </p>

        <h1
          className={`mt-2 font-display text-3xl sm:text-4xl font-black tracking-tight ${
            mode === 'maintenance' ? 'text-amber-300' : 'text-rose-400'
          }`}
        >
          {mode === 'maintenance'
            ? 'Website Under Maintenance — Upgrading System'
            : mode === 'hosting_off'
            ? 'Website Hosting Temporarily Turned Off'
            : reason}
        </h1>

        <p className="mx-auto mt-4 max-w-lg text-sm leading-relaxed text-slate-300">
          {mode === 'maintenance'
            ? 'We are upgrading servers, task verification, and payout systems for a smoother experience. Your wallet balance and data remain 100% safe.'
            : mode === 'hosting_off'
            ? 'This website is currently offline because Public Hosting has been turned OFF by the Administrator. Please check back later or contact support on Telegram.'
            : 'Your account has been temporarily restricted for review. Contact Official Telegram Support with your registered Email ID to submit an appeal.'}
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <a
            href={PORTAL_CONFIG.tgSupport}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Telegram Support
          </a>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-white/25 px-4 py-2 text-xs font-semibold text-white hover:bg-[#060d1b]/10 cursor-pointer"
          >
            Exit Preview
          </button>
        </div>
      </div>
    </div>
  );
};
