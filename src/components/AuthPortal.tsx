import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, KeyRound, Mail, Phone, ShieldCheck } from 'lucide-react';
import { RecaptchaVerifier, signInWithPhoneNumber, type ConfirmationResult } from 'firebase/auth';
import { auth } from '../firebase';
import type { AuthMode } from '../types';
import { BrandMark } from './BrandMark';

interface AuthPortalProps {
  initialMode: AuthMode;
  onBack: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onGoogleSignIn: (referralCode: string) => Promise<string | null>;
  onEmailAuth: (
    mode: 'login' | 'signup',
    email: string,
    password: string,
    name: string,
    referralCode: string
  ) => Promise<string | null>;
  onPasswordReset?: (email: string) => Promise<string | null>;
  busy: boolean;
  pendingServiceTitle?: string;
}

export function stripIndianPrefix(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) return digits.slice(2, 12);
  if (digits.length > 10 && digits.startsWith('0')) return digits.slice(1, 11);
  return digits.slice(0, 10);
}

export const AuthPortal: React.FC<AuthPortalProps> = ({
  initialMode,
  onBack,
  isDark,
  onToggleTheme,
  onGoogleSignIn,
  onEmailAuth,
  onPasswordReset,
  busy,
  pendingServiceTitle,
}) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>(
    initialMode === 'signup' ? 'signup' : initialMode === 'forgot' ? 'forgot' : 'login'
  );
  const [resetBusy, setResetBusy] = useState(false);
  const [method, setMethod] = useState<'google' | 'email' | 'phone'>('google');
  const [referralCode, setReferralCode] = useState('');
  const [name, setName] = useState('');
  const [rememberMe, setRememberMe] = useState<boolean>(() => {
    try {
      return localStorage.getItem('oe_remember_checked') === '1';
    } catch {
      return false;
    }
  });
  const [email, setEmail] = useState<string>(() => {
    try {
      return localStorage.getItem('oe_remember_checked') === '1'
        ? localStorage.getItem('oe_remember_email') || ''
        : '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState<string>(() => {
    try {
      return localStorage.getItem('oe_remember_checked') === '1'
        ? localStorage.getItem('oe_remember_pass') || ''
        : '';
    } catch {
      return '';
    }
  });
  const [showPass, setShowPass] = useState(false);
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpConfirm, setOtpConfirm] = useState<ConfirmationResult | null>(null);
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);

  useEffect(() => {
    setMode(initialMode === 'signup' ? 'signup' : initialMode === 'forgot' ? 'forgot' : 'login');
  }, [initialMode]);

  useEffect(() => {
    return () => {
      try {
        recaptchaRef.current?.clear();
      } catch {
        // ignore
      }
    };
  }, []);

  const handleGoogleClick = async () => {
    setError(null);
    setInfo(null);
    const err = await onGoogleSignIn(referralCode.trim());
    if (err) setError(err);
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (mode === 'forgot') {
      if (!email.trim() || !/\S+@\S+\.\S+/.test(email.trim())) {
        setError('Please enter a valid registered email address.');
        return;
      }
      if (!onPasswordReset) {
        setError('Password reset service unavailable right now.');
        return;
      }
      setResetBusy(true);
      try {
        const err = await onPasswordReset(email.trim());
        if (err) {
          setError(err);
        } else {
          setInfo(
            `Password reset link sent to ${email.trim()}. Check Inbox & Spam folder, then log in with your new password.`
          );
        }
      } finally {
        setResetBusy(false);
      }
      return;
    }
    if (!email.trim() || !password) {
      setError('Please enter both email address and password.');
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    const err = await onEmailAuth(
      mode,
      email.trim(),
      password,
      name.trim(),
      referralCode.trim()
    );
    if (err) setError(err);
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const clean = stripIndianPrefix(phone);
    if (clean.length !== 10) {
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }
    setPhoneBusy(true);
    try {
      if (!recaptchaRef.current) {
        recaptchaRef.current = new RecaptchaVerifier(auth, 'oe-recaptcha-container', {
          size: 'invisible',
        });
      }
      const result = await signInWithPhoneNumber(auth, `+91${clean}`, recaptchaRef.current);
      setOtpConfirm(result);
      setInfo(`OTP sent to +91 ${clean}. Enter the 6-digit code below.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send OTP.';
      setError(
        msg.includes('operation-not-allowed')
          ? 'Phone OTP sign-in is not yet enabled in Firebase Console. Use Continue with Google or enable Phone Auth under Authentication → Sign-in method.'
          : msg
      );
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpConfirm) return;
    setError(null);
    setPhoneBusy(true);
    try {
      if (referralCode.trim()) {
        sessionStorage.setItem('oe_pending_ref', referralCode.trim());
      }
      await otpConfirm.confirm(otp.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid OTP code.');
    } finally {
      setPhoneBusy(false);
    }
  };

  return (
    <div
      id="view-auth"
      className="min-h-screen flex flex-col bg-[#030a17] dark:bg-[#060d1b] text-white dark:text-slate-100"
    >
      <header className="h-16 px-4 border-b border-sky-400/25 dark:border-sky-400/20 bg-[#060d1b] dark:bg-[#061121]">
        <div className="max-w-[1240px] mx-auto h-full flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-200 dark:text-slate-200 hover:text-white dark:hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Home
          </button>
          <div className="flex items-center gap-2">
            <span className="gpe-brand-logo-slot inline-flex">
              <BrandMark className="h-10 w-auto" />
            </span>
          </div>
        </div>
      </header>

      <div className="flex-1 flex flex-col items-center justify-center p-4 py-8 relative overflow-hidden">
        {/* Subtle ambient radial glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_15%_15%,rgba(14,165,233,0.12),transparent_40%),radial-gradient(circle_at_85%_85%,rgba(168,85,247,0.14),transparent_40%)]"
        />

        {/* Top Brand Banner */}
        <div className="relative z-10 text-center space-y-2 mb-5">
          <div className="inline-flex items-center gap-2 font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
            <span className="text-white">Online</span>
            <span className="text-amber-400">Earning</span>
          </div>
          <p className="text-xs text-slate-300">
            Professional Work From Home &amp; Micro-Task Platform
          </p>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-xs font-semibold">
            <ShieldCheck className="w-3.5 h-3.5" /> Secure Member Access
          </div>
          {pendingServiceTitle && (
            <div className="max-w-md mx-auto mt-2 px-3.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-400/35 text-sky-200 text-xs font-bold">
              Direct Launch Ready: Signing in opens <span className="text-white underline">{pendingServiceTitle}</span> immediately.
            </div>
          )}
        </div>

        <div className="relative z-10 oe-theme-card w-full max-w-md bg-[#060d1b] border border-sky-400/30 rounded-xl p-6 sm:p-7 space-y-5 shadow-[0_20px_50px_-15px_rgba(2,132,199,0.3)]">
          {/* Login / Register Mode Switch */}
          {mode !== 'forgot' ? (
            <div className="grid grid-cols-2 p-1 rounded-lg bg-[#030a17] border border-sky-400/20">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setInfo(null);
                }}
                className={`py-2 text-xs font-bold rounded-md transition-all cursor-pointer ${
                  mode === 'login'
                    ? 'bg-gradient-to-r from-[#0284C7] to-[#6366F1] text-white shadow-md'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Log In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                  setInfo(null);
                }}
                className={`py-2 text-xs font-bold rounded-md transition-all cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-gradient-to-r from-[#0284C7] to-[#6366F1] text-white shadow-md'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Sign Up
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
                setInfo(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Log In
            </button>
          )}

          <div className="space-y-1">
            <h1 className="font-display text-2xl font-extrabold text-white dark:text-white">
              {mode === 'signup'
                ? 'Create Your Account'
                : mode === 'forgot'
                ? 'Reset Your Password'
                : 'Welcome Back'}
            </h1>
            <p className="text-xs text-slate-300 dark:text-slate-400">
              {mode === 'forgot'
                ? 'Enter your registered email address and we will email a secure Firebase password reset link.'
                : 'Sign in with Google or Email & Password to sync your OnlineEarning wallet.'}
            </p>
          </div>

          {/* Auth Method Tabs */}
          {mode !== 'forgot' && (
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'google', label: 'Google', icon: KeyRound },
                  { id: 'email', label: 'Email', icon: Mail },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setMethod(item.id);
                      setError(null);
                      setInfo(null);
                    }}
                    className={`h-9 rounded border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      method === item.id
                        ? 'bg-[#0284C7] text-white border-[#0284C7]'
                        : 'bg-[#030a17] border-sky-400/25 text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {error && (
            <div className="p-3 rounded bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-700/50 text-xs font-semibold text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {info && (
            <div className="p-3 rounded bg-teal-50 dark:bg-teal-900/30 border border-teal-200 dark:border-teal-700/50 text-xs font-semibold text-teal-800 dark:text-teal-200">
              {info}
            </div>
          )}

          {mode === 'signup' && (
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
                Referral Code (Optional)
              </span>
              <input
                type="text"
                maxLength={24}
                value={referralCode}
                onChange={(e) =>
                  setReferralCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                }
                placeholder="e.g. SUNNY482"
                className="w-full h-10 px-3 rounded bg-[#030a17] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 text-sm font-mono-nums text-white dark:text-white"
              />
            </label>
          )}

          {method === 'google' && mode !== 'forgot' && (
            <div className="space-y-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleClick}
                className="w-full h-11 px-4 rounded bg-[#09090B] hover:bg-slate-800 dark:bg-[#060d1b] dark:hover:bg-[#030a17] text-white dark:text-white text-sm font-semibold inline-flex items-center justify-center gap-3 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                  <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                </svg>
                <span>
                  {busy
                    ? 'Connecting to Google...'
                    : mode === 'signup'
                    ? 'Register with Google'
                    : 'Continue with Google'}
                </span>
              </button>
              {mode === 'login' && (
                <button
                  type="button"
                  onClick={() => {
                    setMethod('email');
                    setMode('forgot');
                    setError(null);
                    setInfo(null);
                  }}
                  className="w-full text-center text-xs font-semibold text-sky-400 hover:text-sky-300 cursor-pointer py-1"
                >
                  Forgot Email Password? Reset via Email Link →
                </button>
              )}
            </div>
          )}

          {(method === 'email' || mode === 'forgot') && (
            <form onSubmit={handleEmailSubmit} className="space-y-3">
              {mode === 'signup' && (
                <label className="block space-y-1">
                  <span className="text-xs font-semibold">Full Name</span>
                  <input
                    required
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full h-10 px-3 rounded bg-[#030a17] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 text-sm"
                  />
                </label>
              )}
              <label className="block space-y-1">
                <span className="text-xs font-semibold">Email Address</span>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full h-10 px-3 rounded bg-[#030a17] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 text-sm"
                />
              </label>
              {mode !== 'forgot' && (
                <>
                  <label className="block space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">Password</span>
                      {mode === 'login' && (
                        <button
                          type="button"
                          onClick={() => {
                            setMode('forgot');
                            setError(null);
                            setInfo(null);
                          }}
                          className="text-xs font-semibold text-sky-400 hover:text-sky-300 cursor-pointer"
                        >
                          Forgot Password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        required
                        type={showPass ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter password"
                        className="w-full h-10 pl-3 pr-10 rounded bg-[#030a17] border border-sky-400/25 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((v) => !v)}
                        aria-label={showPass ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-300 hover:text-white cursor-pointer"
                      >
                        {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setRememberMe(checked);
                        try {
                          if (checked) {
                            localStorage.setItem('oe_remember_checked', '1');
                            localStorage.setItem('oe_remember_email', email);
                            localStorage.setItem('oe_remember_pass', password);
                          } else {
                            localStorage.removeItem('oe_remember_checked');
                            localStorage.removeItem('oe_remember_email');
                            localStorage.removeItem('oe_remember_pass');
                          }
                        } catch {
                          // ignore
                        }
                      }}
                      className="w-4 h-4 rounded border-sky-400/40 accent-[#0284C7] cursor-pointer"
                    />
                    <span>Remember me (save details for 1-click login)</span>
                  </label>
                </>
              )}
              <button
                type="submit"
                disabled={busy || resetBusy}
                className="w-full h-11 rounded-lg bg-gradient-to-r from-[#F43F5E] via-[#EC4899] to-[#8B5CF6] hover:opacity-95 text-white text-sm font-bold cursor-pointer disabled:opacity-60 shadow-lg"
              >
                {mode === 'forgot'
                  ? resetBusy
                    ? 'Sending Reset Link...'
                    : 'Send Password Reset Link →'
                  : busy
                  ? 'Please wait...'
                  : mode === 'signup'
                  ? 'Create Account →'
                  : 'Log In →'}
              </button>
            </form>
          )}

          {method === 'phone' && (
            <div className="space-y-3">
              {!otpConfirm ? (
                <form onSubmit={handleSendOtp} className="space-y-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold">
                      10-Digit Mobile Number (+91/0 auto-stripped)
                    </span>
                    <input
                      required
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(stripIndianPrefix(e.target.value))}
                      placeholder="9876543210"
                      className="w-full h-10 px-3 rounded bg-[#030a17] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 text-sm font-mono-nums"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={phoneBusy}
                    className="w-full h-11 rounded bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {phoneBusy ? 'Sending OTP...' : 'Send OTP Code'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold">Enter 6-Digit OTP</span>
                    <input
                      required
                      type="text"
                      maxLength={6}
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full h-10 px-3 rounded bg-[#030a17] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 text-sm font-mono-nums tracking-widest"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={phoneBusy}
                    className="w-full h-11 rounded bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {phoneBusy ? 'Verifying...' : 'Verify OTP & Continue'}
                  </button>
                </form>
              )}
              <div id="oe-recaptcha-container" />
            </div>
          )}

          <p className="text-[11px] text-slate-400 dark:text-slate-400 leading-relaxed text-center pt-2 border-t border-sky-400/20 dark:border-sky-400/20">
            Admin Command Center unlocks automatically when signed in with the verified administrator account.
          </p>
        </div>
      </div>
    </div>
  );
};
