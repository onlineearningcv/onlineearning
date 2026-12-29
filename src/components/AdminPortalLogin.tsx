import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Fingerprint,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ADMIN_EMAIL } from '../firebase';
import {
  captureMfs100Finger,
  discoverMfs100Service,
  matchMfs100LiveFinger,
  verifyAgainstSavedMfs100Fingers,
  type Mfs100CaptureResult,
  type Mfs100DeviceInfo,
  type Mfs100ShotEvaluation,
} from '../services/mfs100Service';
import type { AdminBiometricConfig } from '../types';
import { BrandMark } from './BrandMark';

type LoginTabMode = 'biometric' | 'otp_password';
type LangMode = 'en' | 'hi';

interface AdminPortalLoginProps {
  stage: 'step1_credentials' | 'step2_verify';
  busy: boolean;
  verifiedAdminEmail?: string;
  currentNonAdminEmail?: string | null;
  bioConfig?: AdminBiometricConfig;
  // Stage 1 actions
  onStep1PasswordSignIn: (email: string, password: string) => Promise<string | null>;
  onStep1GoogleSignIn: () => Promise<string | null>;
  onSignOutUser?: () => Promise<void>;
  onBackPublic: () => void;
  // Stage 2 actions (MFS100 2-of-3 Image+ISO verification / Password fallback)
  onStage2BiometricUnlock?: (
    serialNo: string,
    fingerSlotLabel: string,
    matchedMfsFingerId: string,
    matchSummary: string
  ) => Promise<void> | void;
  onStage2PasswordReauth?: (password: string) => Promise<string | null>;
  onStage2GoogleReauth?: () => Promise<string | null>;
  onAdminLogout?: () => void;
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
  stage,
  busy,
  verifiedAdminEmail,
  currentNonAdminEmail,
  bioConfig,
  onStep1PasswordSignIn,
  onStep1GoogleSignIn,
  onSignOutUser,
  onBackPublic,
  onStage2BiometricUnlock,
  onStage2PasswordReauth,
  onStage2GoogleReauth,
  onAdminLogout,
}) => {
  const [lang, setLang] = useState<LangMode>('en');
  const [tab, setTab] = useState<LoginTabMode>('biometric');

  const [emailInput, setEmailInput] = useState(verifiedAdminEmail || '');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  const [captchaCode, setCaptchaCode] = useState(() => makeCaptchaCode(5));
  const [captchaInput, setCaptchaInput] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // MFS100 discovery, capture & 3-shot image+ISO match state
  const [mfsProbing, setMfsProbing] = useState(false);
  const [mfsCapturing, setMfsCapturing] = useState(false);
  const [mfsDevice, setMfsDevice] = useState<Mfs100DeviceInfo | null>(null);
  const [mfsModalOpen, setMfsModalOpen] = useState(false);
  const [capturedBio, setCapturedBio] = useState<Mfs100CaptureResult | null>(null);
  const [shotScorecard, setShotScorecard] = useState<Mfs100ShotEvaluation[] | null>(null);
  const [verifyStage, setVerifyStage] = useState<string | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isHi = lang === 'hi';

  useEffect(() => {
    if (verifiedAdminEmail) {
      setEmailInput(verifiedAdminEmail);
    }
  }, [verifiedAdminEmail]);

  const refreshCaptcha = useCallback(() => {
    const next = makeCaptchaCode(5);
    setCaptchaCode(next);
    setCaptchaInput('');
  }, []);

  useEffect(() => {
    if (stage === 'step1_credentials' || tab === 'otp_password') {
      drawCaptchaCanvas(canvasRef.current, captchaCode);
    }
  }, [stage, tab, captchaCode]);

  const handleReset = () => {
    if (stage === 'step1_credentials') setEmailInput('');
    setPassword('');
    setCaptchaInput('');
    setMfsDevice(null);
    setCapturedBio(null);
    setShotScorecard(null);
    setErrorMsg(null);
    setInfoMsg(null);
    refreshCaptcha();
  };

  // ---------- STAGE 1: Gmail + Password + CAPTCHA / Google ----------
  const handleStep1Submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const resolved = resolveAdminEmailInput(emailInput);
    if (!resolved) {
      setErrorMsg(isHi ? 'Kripya apna Admin Gmail daalein.' : 'Please enter Admin Gmail address.');
      return;
    }
    if (resolved !== ADMIN_EMAIL) {
      setErrorMsg(
        isHi
          ? 'Yeh sahi Admin Gmail nahi hai. Sirf authorized Admin login kar sakte hain.'
          : 'Invalid Admin Gmail. Only authorized Admin can access this portal.'
      );
      return;
    }
    if (!password) {
      setErrorMsg(isHi ? 'Kripya Password daalein.' : 'Please enter Password.');
      return;
    }
    if (captchaInput.trim().toUpperCase() !== captchaCode) {
      setErrorMsg(isHi ? 'Captcha galat hai.' : 'Invalid Captcha. Try again.');
      refreshCaptcha();
      return;
    }
    setSubmitting(true);
    try {
      const err = await onStep1PasswordSignIn(resolved, password);
      if (err) {
        setErrorMsg(err);
        refreshCaptcha();
      } else {
        setPassword('');
        setCaptchaInput('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  // ---------- STAGE 2: MFS100 Verify + BG-Removed Capture + 2-of-3 Unlock ----------
  const handleVerifyMfs100Device = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setMfsProbing(true);
    try {
      const mfs = await discoverMfs100Service();
      if (!mfs) {
        setMfsDevice(null);
            setErrorMsg(
              isHi
                ? 'Finger Verification Client Service (8003/8004) नहीं मिली। फिंगर स्कैनर कनेक्ट करके सर्विस चालू करें।'
                : 'Finger Verification Client Service (8003/8004) not found. Connect finger scanner and start service.'
            );
        return;
      }
      if (!mfs.ready) {
        setMfsDevice(mfs);
        setErrorMsg(
          `Finger scanner mila (${mfs.baseUrl}), lekin scanner READY nahi hai (${mfs.errorCode}: ${mfs.errorDescription}).`
        );
        return;
      }
      setMfsDevice(mfs);
      setCapturedBio(null);
      setShotScorecard(null);
      setMfsModalOpen(true);
      setInfoMsg(
        isHi
          ? `फिंगर स्कैनर तैयार है (${mfs.serialNo || 'USB'})। कृपया फिंगर कैप्चर करें (BG Remove + Auto-Align)।`
          : `Finger scanner ready (${mfs.serialNo || 'USB'}). Please capture finger.`
      );
    } finally {
      setMfsProbing(false);
    }
  };

  const handleCaptureMfs100 = async () => {
    if (!mfsDevice || !mfsDevice.ready) {
      await handleVerifyMfs100Device();
      return;
    }
    setErrorMsg(null);
    setShotScorecard(null);
    setMfsCapturing(true);
    try {
      const cap = await captureMfs100Finger(mfsDevice.baseUrl, 15);
      if (!cap.success) {
        setErrorMsg(`Finger Capture Failed (${cap.errorCode}): ${cap.errorDescription}`);
        return;
      }
      setCapturedBio(cap);
      setInfoMsg(
        isHi
          ? `Finger कैप्चर हुई (BG Removed • Aligned ${cap.alignmentAngleDeg}°)। अब Verify & Unlock दबाएँ।`
          : `Finger captured (BG Removed • Auto-Aligned ${cap.alignmentAngleDeg}°). Click Verify & Unlock.`
      );
    } finally {
      setMfsCapturing(false);
    }
  };

  const handleStage2BiometricLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!capturedBio || !capturedBio.success) {
      setErrorMsg(
        isHi
          ? 'Pehle Verify Finger Scanner aur Capture Finger poora karein.'
          : 'Please verify Finger scanner and capture finger first.'
      );
      return;
    }

    const mfsFingers = bioConfig?.mfs100Fingers || [];
    if (!mfsFingers.length) {
      setErrorMsg('Database me koi saved Finger Verification profile nahi hai.');
      return;
    }

    setSubmitting(true);
    setVerifyStage('Starting Dual-Layer Biometric Verification...');
    try {
      const res = await verifyAgainstSavedMfs100Fingers(
        capturedBio.baseUrl,
        capturedBio,
        mfsFingers,
        (stageMsg) => setVerifyStage(stageMsg)
      );
      setShotScorecard(res.shotResults);

      if (!res.matched || !res.matchedFinger) {
        setErrorMsg(
          res.error ||
            '❌ WRONG FINGER! Teeno shots se 2/3 match nahi mila — Login Rejected.'
        );
        return;
      }

      const summary = `${res.matchedFinger.fingerSlotLabel} (${res.passedCount}/${res.totalShots} • Img ${res.avgImageScorePct}%)`;
      await onStage2BiometricUnlock?.(
        capturedBio.serialNo || mfsDevice?.serialNo || 'MFS100',
        res.matchedFinger.fingerSlotLabel,
        res.matchedFinger.id,
        summary
      );
    } finally {
      setSubmitting(false);
      setVerifyStage(null);
    }
  };

  const handleDirectLiveMatch = async () => {
    setErrorMsg(null);
    setShotScorecard(null);
    if (!mfsDevice || !mfsDevice.ready) {
      await handleVerifyMfs100Device();
      return;
    }
    const mfsFingers = bioConfig?.mfs100Fingers || [];
    if (!mfsFingers.length) {
      setErrorMsg('Database me koi saved Finger Verification profile nahi hai.');
      return;
    }
    setSubmitting(true);
    setVerifyStage('Step 1/3: Scanning finger directly on hardware (/match)...');
    try {
      let liveSdkMatchedFinger: (typeof mfsFingers)[number] | null = null;
      for (const f of mfsFingers) {
        const tmpl = f.samples?.[0]?.isoTemplate || f.isoTemplate;
        if (!tmpl) continue;
        const mRes = await matchMfs100LiveFinger(mfsDevice.baseUrl, tmpl, 12);
        if (mRes.ok && mRes.matched) {
          liveSdkMatchedFinger = f;
          break;
        }
      }
      if (!liveSdkMatchedFinger) {
        setErrorMsg('❌ Direct Live Match (/match) failed — Wrong finger placed on scanner.');
        return;
      }
      setVerifyStage('Step 2/3: Running BG-Removal & Ridge Alignment Texture Check...');
      const cap = await captureMfs100Finger(mfsDevice.baseUrl, 12);
      if (!cap.success) {
        setErrorMsg(`Texture Capture Failed (${cap.errorCode}): ${cap.errorDescription}`);
        return;
      }
      setCapturedBio(cap);
      const dualRes = await verifyAgainstSavedMfs100Fingers(
        cap.baseUrl,
        cap,
        [liveSdkMatchedFinger],
        (stageMsg) => setVerifyStage(`Step 3/3: ${stageMsg}`)
      );
      setShotScorecard(dualRes.shotResults);
      if (!dualRes.matched || !dualRes.matchedFinger) {
        setErrorMsg(
          dualRes.error ||
            '❌ Texture Alignment Check fail — Finger image stored shots se match nahi hui.'
        );
        return;
      }
      const summary = `${dualRes.matchedFinger.fingerSlotLabel} (SDK+Texture ${dualRes.passedCount}/${dualRes.totalShots} • ${dualRes.avgImageScorePct}%)`;
      await onStage2BiometricUnlock?.(
        cap.serialNo || mfsDevice.serialNo || 'MFS100',
        dualRes.matchedFinger.fingerSlotLabel,
        dualRes.matchedFinger.id,
        summary
      );
    } finally {
      setSubmitting(false);
      setVerifyStage(null);
    }
  };

  const handleStage2PasswordOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const resolved = resolveAdminEmailInput(emailInput);
    if (!resolved || resolved !== ADMIN_EMAIL) {
      setErrorMsg(isHi ? 'Valid Admin Gmail daalein.' : 'Enter valid Admin Gmail.');
      return;
    }
    if (!password) {
      setErrorMsg(isHi ? 'Password daalein.' : 'Enter password.');
      return;
    }
    if (captchaInput.trim().toUpperCase() !== captchaCode) {
      setErrorMsg(isHi ? 'Captcha galat hai.' : 'Invalid Captcha. Try again.');
      refreshCaptcha();
      return;
    }
    setSubmitting(true);
    try {
      const err = onStage2PasswordReauth ? await onStage2PasswordReauth(password) : null;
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
      {/* Left Dark Showcase Panel */}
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
              {stage === 'step1_credentials'
                ? isHi
                  ? 'चरण 1: पहले सही Admin Gmail और Password से लॉगिन करें'
                  : 'Step 1: Sign in with Admin Gmail & Password first'
                : isHi
                  ? 'चरण 2: Finger Verification (3-Shot Match) या Password से अनलॉक करें'
                  : 'Step 2: Unlock via Finger Verification or Password'}
            </p>
          </div>
          <div className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-slate-900/80 border border-emerald-400/40 text-xs font-extrabold tracking-[0.18em] uppercase text-emerald-300 shadow-lg">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            SECURE ADMIN PORTAL
          </div>
        </div>
      </div>

      {/* Right Dark Card */}
      <div className="flex-1 flex flex-col items-center justify-center p-5 sm:p-10 bg-[#030a17]">
        <div className="w-full max-w-[445px] rounded-3xl bg-[#071226] border border-sky-400/35 shadow-[0_24px_80px_rgba(2,132,199,0.22)] p-6 sm:p-8 space-y-5">
          {/* Top Bar */}
          <div className="flex items-center justify-between gap-2">
            {stage === 'step2_verify' && onAdminLogout ? (
              <button
                type="button"
                onClick={onAdminLogout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600/25 hover:bg-rose-600 border border-rose-400/50 text-rose-200 hover:text-white text-xs font-bold cursor-pointer transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                {isHi ? 'लॉगआउट' : 'Admin Logout'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onBackPublic}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-600 text-sky-200 text-xs font-bold cursor-pointer"
              >
                ← {isHi ? 'वेबसाइट' : 'Public Site'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'en' ? 'hi' : 'en'))}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/50 text-sky-200 text-xs font-bold cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-sky-300" />
              {isHi ? 'English' : 'हिन्दी'}
            </button>
          </div>

          {/* Welcome Header */}
          <div className="flex flex-col items-center text-center space-y-2.5">
            <div className="w-16 h-16 rounded-full bg-sky-500/15 border border-sky-400/40 flex items-center justify-center shadow-[0_0_24px_rgba(56,189,248,0.2)]">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#0284C7] to-[#6366F1] flex items-center justify-center text-white shadow-lg">
                <Lock className="w-5 h-5" />
              </div>
            </div>
            <div>
              <h2 className="text-2xl font-extrabold text-white">
                {stage === 'step1_credentials'
                  ? isHi
                    ? 'Admin Gmail लॉगिन'
                    : 'Admin Sign In'
                  : isHi
                    ? 'फिंगर बायोमेट्रिक वेरिफिकेशन'
                    : 'Finger Verification'}
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                {stage === 'step1_credentials'
                  ? isHi
                    ? 'सही Gmail और Password डालें, उसके बाद फिंगर वेरिफिकेशन विंडो खुलेगी'
                    : 'Enter Admin Gmail & Password first'
                  : isHi
                    ? 'फिंगर वेरिफिकेशन (3 me 2 match rule) या Password/CAPTCHA चुनें'
                    : 'Verify via Finger Verification (2-of-3 Image+ISO Match) or Password'}
              </p>
            </div>
          </div>

          {/* Warning if logged in as normal non-admin user */}
          {stage === 'step1_credentials' && currentNonAdminEmail && (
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

          {/* Verified Admin Badge in Stage 2 */}
          {stage === 'step2_verify' && verifiedAdminEmail && (
            <div className="rounded-xl border border-emerald-400/40 bg-emerald-950/35 px-3 py-2 text-xs text-emerald-200 flex items-center justify-between gap-2">
              <span className="truncate font-semibold">
                ✅ Gmail Verified: <strong className="text-white">{verifiedAdminEmail}</strong>
              </span>
              <span className="px-2 py-0.5 rounded bg-emerald-500/25 text-emerald-300 text-[10px] font-bold shrink-0">
                Finger Auth
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/55 bg-rose-950/45 p-3 text-xs text-rose-200 flex items-start gap-2 font-medium">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          {stage === 'step1_credentials' ? (
            <form onSubmit={handleStep1Submit} className="space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-sky-200 block">
                  {isHi ? 'Admin Gmail पता' : 'Admin Gmail'} <span className="text-rose-400">*</span>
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
                    placeholder={isHi ? 'अपना पासवर्ड दर्ज करें' : 'Enter your password'}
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
                  {isHi ? 'कैप्चा कोड' : 'Security Captcha'} <span className="text-rose-400">*</span>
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

              <button
                type="submit"
                disabled={submitting || busy}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-[#0284C7] via-[#4f46e5] to-[#7c3aed] hover:brightness-110 disabled:opacity-60 text-white font-extrabold text-xs tracking-wide shadow-lg border border-indigo-400/40 cursor-pointer"
              >
                {submitting || busy
                  ? isHi
                    ? 'Gmail और Password जाँचा जा रहा है...'
                    : 'Verifying Gmail & Password...'
                  : isHi
                    ? 'लॉगिन करें →'
                    : 'Sign In to Admin Portal →'}
              </button>

              <div className="flex items-center gap-3 text-[11px] text-slate-400">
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
                    const err = await onStep1GoogleSignIn();
                    if (err) setErrorMsg(err);
                  } finally {
                    setSubmitting(false);
                  }
                }}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-bold text-xs inline-flex items-center justify-center gap-2 border border-emerald-400/40 shadow cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                {isHi ? 'Google Admin Gmail से साइन-इन करें' : 'Continue with Admin Google Account'}
              </button>
            </form>
          ) : (
            <>
              <div className="grid grid-cols-2 p-1 rounded-full bg-[#030a17] border border-sky-400/35">
                <button
                  type="button"
                  onClick={() => {
                    setTab('biometric');
                    setErrorMsg(null);
                  }}
                  className={`py-2.5 rounded-full text-xs transition-all cursor-pointer ${
                    tab === 'biometric'
                      ? 'bg-gradient-to-r from-[#0284C7] to-[#6366F1] text-white font-extrabold shadow-lg'
                      : 'text-slate-300 hover:text-white font-bold'
                  }`}
                >
                  {isHi ? 'फिंगर वेरिफिकेशन' : 'Finger Verification'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('otp_password');
                    setErrorMsg(null);
                  }}
                  className={`py-2.5 rounded-full text-xs transition-all cursor-pointer ${
                    tab === 'otp_password'
                      ? 'bg-gradient-to-r from-[#0284C7] to-[#6366F1] text-white font-extrabold shadow-lg'
                      : 'text-slate-300 hover:text-white font-bold'
                  }`}
                >
                  {isHi ? 'पासवर्ड / कैप्चा' : 'Password / CAPTCHA'}
                </button>
              </div>

              {tab === 'biometric' && (
                <form onSubmit={handleStage2BiometricLogin} className="space-y-3.5">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-bold text-sky-200 block">
                      {isHi ? 'Admin Gmail' : 'Admin Gmail'} <span className="text-rose-400">*</span>
                    </span>
                    <input
                      type="text"
                      value={emailInput}
                      readOnly={Boolean(verifiedAdminEmail)}
                      onChange={(e) => setEmailInput(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#030a17] border-2 border-sky-400/35 text-white text-xs font-mono focus:outline-none focus:border-sky-400"
                    />
                  </label>

                  {!mfsDevice || !mfsDevice.ready ? (
                    <button
                      type="button"
                      disabled={mfsProbing || submitting || busy}
                      onClick={handleVerifyMfs100Device}
                      className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-extrabold text-xs inline-flex items-center justify-center gap-2 shadow-lg border border-emerald-400/40 cursor-pointer"
                    >
                      {mfsProbing ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          {isHi ? 'फिंगर सर्विस खोज रहे हैं...' : 'Checking Finger Service...'}
                        </>
                      ) : (
                        <>
                          <Fingerprint className="w-4 h-4" />
                          {isHi ? 'फिंगर स्कैनर जाँचें' : 'Verify Finger Scanner'}
                        </>
                      )}
                    </button>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="rounded-xl border border-sky-400/40 bg-sky-950/40 px-3 py-2 text-xs font-medium text-sky-200">
                        {infoMsg || 'Finger scanner ready. Capture live finger (Auto BG-Removed + Aligned).'}
                      </div>

                      {capturedBio?.bitmapDataUrl && (
                        <div className="flex items-center gap-3 rounded-xl border border-emerald-400/45 bg-emerald-950/35 p-2.5">
                          <img
                            src={capturedBio.bitmapDataUrl}
                            alt="BG Removed Aligned Finger"
                            className="w-12 h-16 rounded-lg border border-emerald-400/50 object-contain bg-[#020817] shrink-0"
                          />
                          <div className="text-xs text-emerald-200 space-y-0.5">
                            <div className="font-extrabold text-white">BG Removed &amp; Auto-Aligned</div>
                            <div>
                              Tilt Corrected: {capturedBio.alignmentAngleDeg}° • Quality: {capturedBio.quality}%
                            </div>
                          </div>
                        </div>
                      )}

                      {shotScorecard && shotScorecard.length > 0 && (
                        <div className="grid grid-cols-3 gap-1.5">
                          {shotScorecard.map((sr) => (
                            <div
                              key={sr.shotNumber}
                              className={`px-2 py-1 rounded text-center text-[10px] font-bold border ${
                                sr.passed
                                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                                  : 'border-rose-400/40 bg-rose-500/15 text-rose-200'
                              }`}
                            >
                              Shot {sr.shotNumber}: {sr.passed ? '✅' : '❌'} {sr.imageScorePct}%
                            </div>
                          ))}
                        </div>
                      )}

                      {verifyStage && (
                        <div className="rounded-xl border border-indigo-400/50 bg-indigo-950/60 px-3 py-2 text-[11px] font-semibold text-indigo-200 flex items-center gap-2">
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-400 shrink-0" />
                          <span>{verifyStage}</span>
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-2">
                        <button
                          type="button"
                          disabled={mfsCapturing || submitting || busy}
                          onClick={handleCaptureMfs100}
                          className={`w-full py-3 rounded-xl text-white font-extrabold text-xs inline-flex items-center justify-center gap-2 shadow-lg border cursor-pointer ${
                            capturedBio
                              ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/50'
                              : 'bg-sky-600 hover:bg-sky-500 border-sky-400/50'
                          }`}
                        >
                          {mfsCapturing ? (
                            <>
                              <RefreshCw className="w-4 h-4 animate-spin" />
                              {isHi ? 'फिंगर स्कैन व BG Remove हो रहा है...' : 'Capturing & Auto-Aligning...'}
                            </>
                          ) : capturedBio ? (
                            <>
                              <CheckCircle2 className="w-4 h-4" />
                              {isHi ? 'फिंगर कैप्चर हुई — Verify & Unlock दबाएँ' : 'Finger Captured — Re-Scan'}
                            </>
                          ) : (
                            <>
                              <Fingerprint className="w-4 h-4" />
                              {isHi ? 'फिंगर कैप्चर करें' : 'Capture Finger'}
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={mfsCapturing || submitting || busy}
                          onClick={handleDirectLiveMatch}
                          className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 disabled:opacity-50 text-white font-bold text-[11px] inline-flex items-center justify-center gap-1.5 border border-emerald-400/40 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {isHi ? 'डायरेक्ट SDK + इमेज डुअल वेरीफाई' : 'One-Click Direct Dual Verify (/match + Texture)'}
                        </button>
                      </div>
                    </div>
                  )}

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
                      disabled={submitting || busy || !capturedBio?.success}
                      className="py-2.5 rounded-xl bg-gradient-to-r from-[#0284C7] via-[#4f46e5] to-[#7c3aed] hover:brightness-110 disabled:bg-slate-800 disabled:bg-none disabled:text-slate-400 disabled:border-slate-700 text-white font-extrabold text-xs shadow-lg border border-indigo-400/40 cursor-pointer"
                    >
                      {submitting || busy
                        ? isHi
                          ? '3 Shots Verify हो रहे हैं...'
                          : 'Matching 3 Shots...'
                        : isHi
                          ? 'लॉगिन करें'
                          : 'Verify & Unlock'}
                    </button>
                  </div>
                </form>
              )}

              {tab === 'otp_password' && (
                <form onSubmit={handleStage2PasswordOtpSubmit} className="space-y-3.5">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-bold text-sky-200 block">
                      {isHi ? 'Admin Gmail' : 'Username'} <span className="text-rose-400">*</span>
                    </span>
                    <input
                      type="text"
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
                        placeholder={isHi ? 'पासवर्ड दर्ज करें' : 'Enter password'}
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
                      {submitting || busy
                        ? isHi
                          ? 'जाँच हो रही है...'
                          : 'Verifying...'
                        : isHi
                          ? 'लॉगिन करें'
                          : 'Login & Unlock'}
                    </button>
                  </div>

                  {onStage2GoogleReauth && (
                    <div className="pt-1 text-center">
                      <button
                        type="button"
                        disabled={submitting || busy}
                        onClick={async () => {
                          setErrorMsg(null);
                          if (captchaInput.trim().toUpperCase() !== captchaCode) {
                            setErrorMsg(
                              isHi ? 'Pehle upar sahi Captcha bharein.' : 'Please solve Captcha above first.'
                            );
                            return;
                          }
                          setSubmitting(true);
                          try {
                            const err = await onStage2GoogleReauth();
                            if (err) setErrorMsg(err);
                          } finally {
                            setSubmitting(false);
                          }
                        }}
                        className="text-xs font-bold text-sky-300 hover:text-sky-200 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        {isHi
                          ? 'Google Admin Account se Re-Verify karein'
                          : 'Re-Verify via Admin Google Account'}
                      </button>
                    </div>
                  )}
                </form>
              )}
            </>
          )}
        </div>
      </div>

      {/* Confirmation Modal: MFS100 Scanner Found */}
      {mfsModalOpen && mfsDevice && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xs rounded-2xl bg-[#071226] p-6 text-center shadow-2xl border border-emerald-400/50 space-y-3 relative text-white">
            <button
              type="button"
              onClick={() => setMfsModalOpen(false)}
              className="absolute top-3 right-3 text-slate-300 hover:text-white cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="mx-auto w-14 h-14 rounded-full border-2 border-emerald-400/50 bg-emerald-500/20 flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-extrabold text-white">
              {isHi ? 'Finger Verification मिल गया' : 'Finger Scanner Found'}
            </h3>
            <p className="text-xs text-slate-300">
              {isHi
                ? `फिंगर वेरिफिकेशन डिवाइस (${mfsDevice.serialNo || 'USB'}) तैयार है।`
                : `Finger verification biometric device is ready (${mfsDevice.make} ${mfsDevice.model}).`}
            </p>
            <button
              type="button"
              onClick={() => setMfsModalOpen(false)}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold border border-emerald-400/40 cursor-pointer"
            >
              {isHi ? 'ठीक है — फिंगर कैप्चर करें' : 'OK — Continue to Capture'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
