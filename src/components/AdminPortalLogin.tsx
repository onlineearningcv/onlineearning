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
  captureMantraL0RdFinger,
  discoverMantraL0RdService,
  type MantraL0RdCaptureResult,
  type MantraL0RdDeviceDetails,
} from '../services/mantraL0RdService';
import {
  captureMfs100Finger,
  discoverMfs100Service,
  verifyAgainstSavedMfs100Fingers,
  type Mfs100CaptureResult,
  type Mfs100DeviceInfo,
} from '../services/mfs100Service';
import { nowLabel } from '../store/portalStore';
import type { AdminBiometricConfig, RegisteredMantraL0Device } from '../types';
import { BrandMark } from './BrandMark';

export type AdminBiometricLoginCapture =
  | { kind: 'mfs100'; capture: Mfs100CaptureResult }
  | { kind: 'rd_l0'; capture: MantraL0RdCaptureResult };

type LoginTabMode = 'biometric' | 'otp_password';
type LangMode = 'en' | 'hi';

interface AdminPortalLoginProps {
  stage: 'step1_credentials' | 'step2_verify';
  busy: boolean;
  verifiedAdminEmail?: string;
  currentNonAdminEmail?: string | null;
  bioConfig?: AdminBiometricConfig;
  // Stage 1 actions (before Firebase Admin Auth succeeds)
  onStep1PasswordSignIn: (email: string, password: string) => Promise<string | null>;
  onStep1GoogleSignIn: () => Promise<string | null>;
  onSignOutUser?: () => Promise<void>;
  onBackPublic: () => void;
  // Stage 2 actions (Mantra L0 verification / Password fallback)
  onStage2BiometricUnlock?: (
    device: RegisteredMantraL0Device,
    pidDigest: string,
    matchedMfsFingerId?: string | null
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

function matchesRegisteredL0Device(
  live: MantraL0RdDeviceDetails,
  reg: RegisteredMantraL0Device
): boolean {
  const liveSr = (live.srno || '').trim().toUpperCase();
  const liveDc = (live.dc || '').trim().toUpperCase();
  const regSr = (reg.srno || '').trim().toUpperCase();
  const regDc = (reg.dc || '').trim().toUpperCase();
  if (regSr && liveSr && regSr === liveSr) return true;
  if (regDc && liveDc && regDc === liveDc) return true;
  return false;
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

  // Mantra L0 discovery & capture state
  const [rdProbing, setRdProbing] = useState(false);
  const [rdCapturing, setRdCapturing] = useState(false);
  const [discoveredRd, setDiscoveredRd] = useState<MantraL0RdDeviceDetails | null>(null);
  const [mfsDevice, setMfsDevice] = useState<Mfs100DeviceInfo | null>(null);
  const [rdModalOpen, setRdModalOpen] = useState(false);
  const [capturedBio, setCapturedBio] = useState<AdminBiometricLoginCapture | null>(null);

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
    setDiscoveredRd(null);
    setMfsDevice(null);
    setCapturedBio(null);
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

  // ---------- STAGE 2: Mantra L0 Device Verify + Capture + Unlock ----------
  const handleVerifyMantraL0Device = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setRdProbing(true);
    try {
      const mfs = await discoverMfs100Service();
      if (mfs && mfs.ready) {
        setMfsDevice(mfs);
        setDiscoveredRd(null);
        setCapturedBio(null);
        setRdModalOpen(true);
        setInfoMsg(
          isHi
            ? `Mantra MFS100 L0 SDK तैयार है (${mfs.serialNo || 'USB'})। कृपया फिंगर कैप्चर करें।`
            : `Mantra MFS100 L0 SDK ready (${mfs.serialNo || 'USB'}). Please capture finger.`
        );
        return;
      }

      const disc = await discoverMantraL0RdService();
      const dev = disc.readyDevice || disc.notReadyDevice;
      if (!dev) {
        setDiscoveredRd(null);
        setMfsDevice(mfs && !mfs.ready ? mfs : null);
        setErrorMsg(
          mfs && !mfs.ready
            ? `MFS100 mila (${mfs.baseUrl}), lekin status ${mfs.errorCode}: ${mfs.errorDescription}`
            : isHi
              ? 'Na Mantra MFS100 Service (8003/8004) aur na Mantra L0 RD Service (11100–11105) mili. MFS100 USB lagakar service chalu karein.'
              : 'No Mantra MFS100 Service (8003/8004) or Mantra L0 RD Service (11100–11105) found. Connect scanner and start service.'
        );
        return;
      }
      if (dev.rdStatus !== 'READY') {
        setDiscoveredRd(dev);
        setMfsDevice(null);
        setErrorMsg(
          isHi
            ? `${dev.vendor} L0 RD Service mila (${dev.baseUrl}), lekin device READY nahi hai (${dev.rdStatus}).`
            : `${dev.vendor} L0 RD Service found at ${dev.baseUrl}, status is ${dev.rdStatus}.`
        );
        return;
      }
      setMfsDevice(null);
      setDiscoveredRd(dev);
      setCapturedBio(null);
      setRdModalOpen(true);
      setInfoMsg(
        isHi
          ? 'Mantra L0 RD Service mil gaya. Ab Capture Biometric dabayein.'
          : 'Mantra L0 RD Service discovered. Please capture biometric.'
      );
    } finally {
      setRdProbing(false);
    }
  };

  const handleCaptureMantraL0 = async () => {
    if (!mfsDevice && !discoveredRd) {
      await handleVerifyMantraL0Device();
      return;
    }
    setErrorMsg(null);
    setRdCapturing(true);
    try {
      if (mfsDevice) {
        const minQ = bioConfig?.mfs100MinQuality ?? 50;
        const cap = await captureMfs100Finger(mfsDevice.baseUrl, minQ, 15);
        if (!cap.success) {
          setErrorMsg(`MFS100 Capture Failed (${cap.errorCode}): ${cap.errorDescription}`);
          return;
        }
        setCapturedBio({ kind: 'mfs100', capture: cap });
        setInfoMsg(
          isHi
            ? `Finger कैप्चर हुई (Quality: ${cap.quality}%)। अब Verify & Login दबाएँ।`
            : `Finger captured (Quality: ${cap.quality}%). Click Verify & Login now.`
        );
        return;
      }

      if (discoveredRd) {
        const cap = await captureMantraL0RdFinger(discoveredRd);
        if (!cap.success) {
          setErrorMsg(`Mantra L0 Capture Failed (${cap.errCode}): ${cap.errInfo}`);
          return;
        }
        setCapturedBio({ kind: 'rd_l0', capture: cap });
        setInfoMsg(
          isHi
            ? `Mantra L0 कैप्चर हुआ (Quality: ${cap.qScore || 'OK'}%)। अब Verify & Login दबाएँ।`
            : `Mantra L0 captured (Quality: ${cap.qScore || 'OK'}%). Click Verify & Login now.`
        );
      }
    } finally {
      setRdCapturing(false);
    }
  };

  const handleStage2BiometricLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!capturedBio || !capturedBio.capture.success) {
      setErrorMsg(
        isHi
          ? 'Pehle Verify Mantra L0 Device aur Capture Biometric poora karein.'
          : 'Please verify Mantra L0 device and capture finger first.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const cfg = bioConfig;
      const mfsFingers = cfg?.mfs100Fingers || [];
      const mfsRequired = Boolean((cfg?.requireMfs100Match ?? true) && mfsFingers.length > 0);

      // 1) MFS100 ISO 1:1 Match (Rejects Wrong Finger!)
      if (mfsRequired) {
        if (capturedBio.kind !== 'mfs100') {
          setErrorMsg('MFS100 ISO 1:1 Lock active hai — MFS100ClientService (8003/8004) se finger scan karein.');
          return;
        }
        const minQ = cfg?.mfs100MinQuality ?? 50;
        if (capturedBio.capture.quality < minQ) {
          setErrorMsg(`Finger quality (${capturedBio.capture.quality}%) minimum ${minQ}% se kam hai.`);
          return;
        }
        const vr = await verifyAgainstSavedMfs100Fingers(
          capturedBio.capture.baseUrl,
          capturedBio.capture.isoTemplate,
          mfsFingers
        );
        if (!vr.matched || !vr.matchedFinger) {
          setErrorMsg(
            vr.error ||
              '❌ WRONG FINGER! Yeh finger saved Admin ISO template se match nahi hui — Login Rejected.'
          );
          return;
        }
        await onStage2BiometricUnlock?.(
          {
            id: `MFS100-${capturedBio.capture.serialNo || 'LOCAL'}`,
            label: `${capturedBio.capture.make} ${capturedBio.capture.model}`,
            fingerSlotLabel: vr.matchedFinger.fingerSlotLabel,
            srno: capturedBio.capture.serialNo || 'MFS100',
            dc: capturedBio.capture.baseUrl,
            dpId: 'MFS100-LOCAL',
            mi: capturedBio.capture.model || 'MFS100',
            rdsId: 'MFS100ClientService',
            rdsVer: '1.0',
            vendor: 'Mantra MFS100',
            lastQuality: String(capturedBio.capture.quality),
            registeredAt: nowLabel(),
            lastVerifiedAt: nowLabel(),
          },
          `mfs_${vr.matchedFinger.id}`,
          vr.matchedFinger.id
        );
        return;
      }

      // 2) Mantra L0 RD Service Hardware Serial Match
      if (capturedBio.kind === 'rd_l0') {
        const cap = capturedBio.capture;
        const devices = cfg?.devices || [];
        if (devices.length > 0) {
          const matchedDev = devices.find((d) => matchesRegisteredL0Device(cap.device, d));
          if (!matchedDev) {
            setErrorMsg(
              'Hardware Mismatch! Connected Mantra L0 device Admin Database mein registered nahi hai.'
            );
            return;
          }
          await onStage2BiometricUnlock?.(
            {
              ...matchedDev,
              lastQuality: cap.qScore || matchedDev.lastQuality,
              lastNmPoints: cap.nmPoints || matchedDev.lastNmPoints,
              fTypeUsed: cap.fTypeUsed || matchedDev.fTypeUsed,
              lastPidDigest: cap.pidDigest || matchedDev.lastPidDigest,
            },
            cap.pidDigest
          );
          return;
        }
      }

      await onStage2BiometricUnlock?.(
        {
          id: 'MANTRA-L0-SCAN',
          label: 'Mantra MFS100 L0',
          srno: capturedBio.kind === 'mfs100' ? capturedBio.capture.serialNo : capturedBio.capture.device.srno,
          dc: '',
          dpId: 'MANTRA',
          mi: 'MFS100',
          rdsId: 'MANTRA.L0',
          rdsVer: '1.0',
          vendor: 'Mantra MFS100',
          registeredAt: nowLabel(),
          lastVerifiedAt: nowLabel(),
        },
        capturedBio.kind === 'rd_l0' ? capturedBio.capture.pidDigest : 'mfs_verified'
      );
    } finally {
      setSubmitting(false);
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
                  ? 'चरण 2: अब Mantra L0 (MFS100) Biometric या Password से अनलॉक करें'
                  : 'Step 2: Complete Mantra L0 (MFS100) Biometric or Password Verification'}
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
                    ? 'Mantra L0 वेरिफिकेशन'
                    : 'Mantra L0 Verification'}
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                {stage === 'step1_credentials'
                  ? isHi
                    ? 'सही Gmail और Password डालें, उसके बाद Mantra L0 Biometric विंडो खुलेगी'
                    : 'Enter Admin Gmail & Password first'
                  : isHi
                    ? 'नीचे से Mantra L0 Biometric या Password/CAPTCHA से एडमिन डेस्क खोलें'
                    : 'Choose Mantra L0 Biometric or Password / CAPTCHA below'}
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
                MANTRA L0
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
                  {isHi ? 'Mantra L0 बायोमेट्रिक' : 'Mantra L0 Biometric'}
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

                  {!mfsDevice && !discoveredRd ? (
                    <button
                      type="button"
                      disabled={rdProbing || submitting || busy}
                      onClick={handleVerifyMantraL0Device}
                      className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-extrabold text-xs inline-flex items-center justify-center gap-2 shadow-lg border border-emerald-400/40 cursor-pointer"
                    >
                      {rdProbing ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          {isHi ? 'Mantra L0 सर्विस खोज रहे हैं...' : 'Checking Mantra L0 Service...'}
                        </>
                      ) : (
                        <>
                          <Fingerprint className="w-4 h-4" />
                          {isHi ? 'Mantra L0 डिवाइस जाँचें' : 'Verify Mantra L0 Device'}
                        </>
                      )}
                    </button>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="rounded-xl border border-sky-400/40 bg-sky-950/40 px-3 py-2 text-xs font-medium text-sky-200">
                        {infoMsg ||
                          (capturedBio
                            ? capturedBio.kind === 'mfs100'
                              ? `Captured MFS100 (Quality: ${capturedBio.capture.quality}%)`
                              : `Captured ${capturedBio.capture.device.vendor} (${capturedBio.capture.device.srno})`
                            : 'Mantra L0 service discovered. Please capture finger.')}
                      </div>

                      {capturedBio?.kind === 'mfs100' && capturedBio.capture.bitmapDataUrl && (
                        <div className="flex items-center gap-3 rounded-xl border border-emerald-400/45 bg-emerald-950/35 p-2.5">
                          <img
                            src={capturedBio.capture.bitmapDataUrl}
                            alt="Captured Finger"
                            className="w-12 h-14 rounded-lg border border-emerald-400/50 object-contain bg-black shrink-0"
                          />
                          <div className="text-xs text-emerald-200 space-y-0.5">
                            <div className="font-extrabold text-white">Live Finger Photo Captured</div>
                            <div>
                              Quality: {capturedBio.capture.quality}% • NFIQ: {capturedBio.capture.nfiq || '—'}
                            </div>
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={rdCapturing || submitting || busy}
                        onClick={handleCaptureMantraL0}
                        className={`w-full py-3 rounded-xl text-white font-extrabold text-xs inline-flex items-center justify-center gap-2 shadow-lg border cursor-pointer ${
                          capturedBio
                            ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/50'
                            : 'bg-sky-600 hover:bg-sky-500 border-sky-400/50'
                        }`}
                      >
                        {rdCapturing ? (
                          <>
                            <RefreshCw className="w-4 h-4 animate-spin" />
                            {isHi ? 'फिंगर स्कैन हो रही है...' : 'Capturing Finger...'}
                          </>
                        ) : capturedBio ? (
                          <>
                            <CheckCircle2 className="w-4 h-4" />
                            {capturedBio.kind === 'mfs100'
                              ? isHi
                                ? `फिंगर कैप्चर हुई (Quality: ${capturedBio.capture.quality}%)`
                                : `Finger Captured (Quality: ${capturedBio.capture.quality}%)`
                              : isHi
                                ? `Mantra L0 कैप्चर हुआ (Quality: ${capturedBio.capture.qScore || 'OK'}%)`
                                : `Mantra L0 Captured (Quality: ${capturedBio.capture.qScore || 'OK'}%)`}
                          </>
                        ) : (
                          <>
                            <Fingerprint className="w-4 h-4" />
                            {isHi ? 'फिंगर कैप्चर करें' : 'Capture Biometric'}
                          </>
                        )}
                      </button>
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
                      disabled={submitting || busy || !capturedBio?.capture.success}
                      className="py-2.5 rounded-xl bg-gradient-to-r from-[#0284C7] via-[#4f46e5] to-[#7c3aed] hover:brightness-110 disabled:bg-slate-800 disabled:bg-none disabled:text-slate-400 disabled:border-slate-700 text-white font-extrabold text-xs shadow-lg border border-indigo-400/40 cursor-pointer"
                    >
                      {submitting || busy
                        ? isHi
                          ? 'जाँच हो रही है...'
                          : 'Verifying...'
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

      {/* Confirmation Modal: Mantra L0 Found */}
      {rdModalOpen && (mfsDevice || discoveredRd) && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xs rounded-2xl bg-[#071226] p-6 text-center shadow-2xl border border-emerald-400/50 space-y-3 relative text-white">
            <button
              type="button"
              onClick={() => setRdModalOpen(false)}
              className="absolute top-3 right-3 text-slate-300 hover:text-white cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="mx-auto w-14 h-14 rounded-full border-2 border-emerald-400/50 bg-emerald-500/20 flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-extrabold text-white">
              {mfsDevice
                ? isHi
                  ? 'Mantra MFS100 L0 Service मिल गई'
                  : 'MFS100 L0 Service Found'
                : isHi
                  ? 'Mantra L0 RD Service मिल गया'
                  : 'Mantra L0 RD Service Found'}
            </h3>
            <p className="text-xs text-slate-300">
              {mfsDevice
                ? isHi
                  ? `MFS100 L0 डिवाइस (${mfsDevice.serialNo || 'USB'}) तैयार है।`
                  : `Biometric device is ready. (${mfsDevice.make} ${mfsDevice.model})`
                : isHi
                  ? `Biometric device (${discoveredRd!.vendor} ${discoveredRd!.mi}) तैयार है।`
                  : `Biometric device is ready. (${discoveredRd!.vendor} ${discoveredRd!.mi || 'MFS100 L0'})`}
            </p>
            <button
              type="button"
              onClick={() => setRdModalOpen(false)}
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
