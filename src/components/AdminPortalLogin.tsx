import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { ADMIN_EMAIL } from '../firebase';
import { BrandMark } from './BrandMark';

type LangMode = 'en' | 'hi';

interface AdminPortalLoginProps {
  busy: boolean;
  currentNonAdminEmail?: string | null;
  onPasswordLogin: (email: string, password: string) => Promise<string | null>;
  onGoogleLogin: () => Promise<string | null>;
  onSignOutUser?: () => Promise<void>;
  onBackPublic: () => void;
}

const CAPTCHA_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCaptchaCode(len = 5): string {
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += CAPTCHA_CHARS[Math.floor(Math.random() * CAPTCHA_CHARS.length)];
  }
  return out;
}

function resolveAdminEmailInput(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (!clean) return '';
  if (clean === 'admin' || clean === 'superadmin') return ADMIN_EMAIL;
  return clean;
}

function drawCaptchaCanvas(canvas: HTMLCanvasElement | null, code: string) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 6; i += 1) {
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(56, 189, 248, 0.55)' : 'rgba(167, 139, 250, 0.5)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(Math.random() * 20, Math.random() * h);
    ctx.bezierCurveTo(
      w * 0.35,
      Math.random() * h,
      w * 0.65,
      Math.random() * h,
      w - Math.random() * 15,
      Math.random() * h
    );
    ctx.stroke();
  }

  const step = (w - 20) / code.length;
  for (let i = 0; i < code.length; i += 1) {
    ctx.save();
    const x = 14 + i * step + step * 0.35;
    const y = h * 0.68 + (Math.random() * 6 - 3);
    const angle = (Math.random() - 0.5) * 0.4;
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.font = 'bold 21px "Courier New", monospace';
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.fillText(code[i], 0, 0);
    ctx.restore();
  }
}

export const AdminPortalLogin: React.FC<AdminPortalLoginProps> = ({
  busy,
  currentNonAdminEmail,
  onPasswordLogin,
  onGoogleLogin,
  onSignOutUser,
  onBackPublic,
}) => {
  const [lang, setLang] = useState<LangMode>('en');
  const [emailInput, setEmailInput] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  const [captchaCode, setCaptchaCode] = useState(() => makeCaptchaCode(5));
  const [captchaInput, setCaptchaInput] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isHi = lang === 'hi';

  const refreshCaptcha = useCallback(() => {
    setCaptchaCode(makeCaptchaCode(5));
    setCaptchaInput('');
  }, []);

  useEffect(() => {
    drawCaptchaCanvas(canvasRef.current, captchaCode);
  }, [captchaCode]);

  const handleReset = () => {
    setEmailInput('');
    setPassword('');
    setCaptchaInput('');
    setErrorMsg(null);
    refreshCaptcha();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const resolved = resolveAdminEmailInput(emailInput);
    if (!resolved) {
      setErrorMsg(isHi ? 'Kripya Admin Gmail daalein.' : 'Please enter Admin Gmail.');
      return;
    }
    if (resolved !== ADMIN_EMAIL) {
      setErrorMsg(
        isHi
          ? 'Authorized Admin Gmail sahi nahi hai.'
          : 'Unauthorized Gmail. Only Super Admin can log in here.'
      );
      return;
    }
    if (!password) {
      setErrorMsg(isHi ? 'Kripya Password daalein.' : 'Please enter Password.');
      return;
    }
    if (captchaInput.trim().toUpperCase() !== captchaCode) {
      setErrorMsg(isHi ? 'Captcha galat hai. Phir se try karein.' : 'Invalid Captcha code.');
      refreshCaptcha();
      return;
    }

    setSubmitting(true);
    try {
      const err = await onPasswordLogin(resolved, password);
      if (err) {
        setErrorMsg(err);
        refreshCaptcha();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#030a17] text-white">
      {/* Left Dark Gradient Showcase */}
      <div className="relative lg:w-1/2 min-h-[210px] lg:min-h-screen bg-gradient-to-br from-[#07112b] via-[#131d47] to-[#271659] border-b lg:border-b-0 lg:border-r border-indigo-400/25 flex flex-col items-center justify-center p-8 overflow-hidden select-none">
        <div className="pointer-events-none absolute -top-24 -right-20 w-80 h-80 rounded-full bg-sky-500/15 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-20 w-80 h-80 rounded-full bg-violet-500/20 blur-2xl" />

        <div className="relative z-10 flex flex-col items-center text-center max-w-md space-y-4">
          <div className="p-3 rounded-2xl bg-slate-900/70 border border-sky-400/35 shadow-[0_0_30px_rgba(56,189,248,0.22)]">
            <BrandMark className="w-16 h-16" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Online Earning Desk
            </h1>
            <p className="text-xs sm:text-sm text-sky-200 font-medium">
              {isHi
                ? 'एडमिन कमांड सेंटर • Gmail, Password एवं Google सुरक्षा लॉगिन'
                : 'Administration & Verification Command Center'}
            </p>
          </div>
          <div className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-slate-900/80 border border-emerald-400/40 text-xs font-extrabold tracking-[0.18em] uppercase text-emerald-300 shadow-lg">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            SECURE ADMIN PORTAL
          </div>
        </div>
      </div>

      {/* Right High-Contrast Dark Card */}
      <div className="flex-1 flex flex-col items-center justify-center p-5 sm:p-10 bg-[#030a17]">
        <div className="w-full max-w-[440px] rounded-3xl bg-[#071226] border border-sky-400/35 shadow-[0_24px_80px_rgba(2,132,199,0.22)] p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBackPublic}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-600 text-sky-200 text-xs font-bold cursor-pointer"
            >
              ← {isHi ? 'वेबसाइट' : 'Public Site'}
            </button>
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'en' ? 'hi' : 'en'))}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/50 text-sky-200 text-xs font-bold cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-sky-300" />
              {isHi ? 'English' : 'हिन्दी'}
            </button>
          </div>

          <div className="flex flex-col items-center text-center space-y-2.5">
            <div className="w-16 h-16 rounded-full bg-sky-500/15 border border-sky-400/40 flex items-center justify-center shadow-[0_0_24px_rgba(56,189,248,0.2)]">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#0284C7] to-[#6366F1] flex items-center justify-center text-white shadow-lg">
                <Lock className="w-5 h-5" />
              </div>
            </div>
            <div>
              <h2 className="text-2xl font-extrabold text-white">
                {isHi ? 'Admin लॉगिन' : 'Admin Sign In'}
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                {isHi
                  ? 'Gmail + Password से लॉगिन करें (Face Lock OTP APK में उपलब्ध है)'
                  : 'Sign in with Super Admin Gmail & Password or Google'}
              </p>
            </div>
          </div>

          {currentNonAdminEmail && (
            <div className="rounded-xl border border-amber-400/50 bg-amber-950/40 p-3 text-xs text-amber-200 space-y-2">
              <div className="font-semibold">
                {isHi
                  ? `अभी आप User खाते (${currentNonAdminEmail}) से लॉगिन हैं।`
                  : `Signed in as regular User (${currentNonAdminEmail}). Admin access blocked.`}
              </div>
              {onSignOutUser && (
                <button
                  type="button"
                  onClick={onSignOutUser}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs cursor-pointer"
                >
                  {isHi ? 'User लॉगआउट करें' : 'Sign Out User Account'}
                </button>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/55 bg-rose-950/45 p-3 text-xs text-rose-200 flex items-start gap-2 font-medium">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-sky-200 block">
                {isHi ? 'Admin Gmail' : 'Admin Gmail'} <span className="text-rose-400">*</span>
              </span>
              <input
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="sunnyroy121521@gmail.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#030a17] border-2 border-sky-400/35 text-white placeholder:text-slate-400 text-xs focus:outline-none focus:border-sky-400"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-sky-200 block">
                {isHi ? 'पासवर्ड' : 'Password'} <span className="text-rose-400">*</span>
              </span>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isHi ? 'अपना पासवर्ड दर्ज करें' : 'Enter password'}
                  className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-[#030a17] border-2 border-sky-400/35 text-white placeholder:text-slate-400 text-xs focus:outline-none focus:border-sky-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-300 hover:text-white cursor-pointer"
                  aria-label="Toggle password visibility"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>

            <div className="space-y-1.5">
              <span className="text-xs font-bold text-sky-200 block">
                {isHi ? 'कैप्चा' : 'Captcha'} <span className="text-rose-400">*</span>
              </span>
              <div className="flex items-center gap-2">
                <canvas
                  ref={canvasRef}
                  width={126}
                  height={40}
                  className="rounded-xl border border-sky-400/40 shrink-0"
                />
                <input
                  type="text"
                  value={captchaInput}
                  onChange={(e) => setCaptchaInput(e.target.value.toUpperCase())}
                  placeholder={isHi ? 'कैप्चा' : 'Enter Captcha'}
                  maxLength={6}
                  className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-[#030a17] border-2 border-sky-400/35 text-white placeholder:text-slate-400 text-xs font-mono uppercase focus:outline-none focus:border-sky-400"
                />
                <button
                  type="button"
                  onClick={refreshCaptcha}
                  className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-sky-300 cursor-pointer shrink-0"
                  title="Refresh Captcha"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={handleReset}
                className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {isHi ? 'रीसेट' : 'Reset'}
              </button>
              <button
                type="submit"
                disabled={submitting || busy}
                className="py-2.5 rounded-xl bg-gradient-to-r from-[#0284C7] via-[#4f46e5] to-[#7c3aed] hover:brightness-110 disabled:opacity-60 text-white font-extrabold text-xs shadow-lg border border-indigo-400/40 cursor-pointer"
              >
                {submitting || busy ? (isHi ? 'लॉगिन हो रहा है...' : 'Signing In...') : isHi ? 'लॉगिन' : 'Login'}
              </button>
            </div>

            <div className="flex items-center gap-3 text-[11px] text-slate-400 pt-1">
              <div className="flex-1 h-px bg-slate-700" />
              <span>OR</span>
              <div className="flex-1 h-px bg-slate-700" />
            </div>

            <button
              type="button"
              disabled={submitting || busy}
              onClick={async () => {
                setErrorMsg(null);
                setSubmitting(true);
                try {
                  const err = await onGoogleLogin();
                  if (err) setErrorMsg(err);
                } finally {
                  setSubmitting(false);
                }
              }}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-bold text-xs inline-flex items-center justify-center gap-2 border border-emerald-400/40 shadow cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              {isHi ? 'Google Admin Gmail से लॉगिन करें' : 'Continue with Admin Google Account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
