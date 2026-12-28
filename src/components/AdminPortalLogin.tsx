import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Fingerprint,
  Globe,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ADMIN_EMAIL } from '../firebase';
import {
  captureRdFinger,
  discoverRdService,
  type RdCaptureResult,
  type RdDeviceDetails,
} from '../services/rdService';
import {
  captureMfs100Finger,
  discoverMfs100Service,
  type Mfs100CaptureResult,
  type Mfs100DeviceInfo,
} from '../services/mfs100Service';
import { BrandMark } from './BrandMark';

export type AdminBiometricLoginCapture =
  | { kind: 'mfs100'; capture: Mfs100CaptureResult }
  | { kind: 'rd'; capture: RdCaptureResult };

type LoginTabMode = 'biometric' | 'otp_password';
type LangMode = 'en' | 'hi';

interface AdminPortalLoginProps {
  busy: boolean;
  currentNonAdminEmail?: string | null;
  onPasswordLogin: (email: string, password: string) => Promise<string | null>;
  onGoogleAdminLogin: (capturedBio?: AdminBiometricLoginCapture | null) => Promise<string | null>;
  onBiometricSessionUnlock?: (capturedBio: AdminBiometricLoginCapture) => Promise<string | null>;
  onSignOutCurrent?: () => Promise<void>;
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
  ctx.fillStyle = '#140f4b';
  ctx.fillRect(0, 0, w, h);

  // Subtle geometric interference lines
  for (let i = 0; i < 6; i += 1) {
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(139, 92, 246, 0.45)' : 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1.2;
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

  // Characters
  const step = (w - 22) / code.length;
  for (let i = 0; i < code.length; i += 1) {
    ctx.save();
    const x = 14 + i * step + step * 0.35;
    const y = h * 0.66 + (Math.random() * 6 - 3);
    const angle = (Math.random() - 0.5) * 0.45;
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.font = 'bold 21px "Courier New", monospace';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(code[i], 0, 0);
    ctx.restore();
  }
}

export const AdminPortalLogin: React.FC<AdminPortalLoginProps> = ({
  busy,
  currentNonAdminEmail,
  onPasswordLogin,
  onGoogleAdminLogin,
  onBiometricSessionUnlock,
  onSignOutCurrent,
  onBackPublic,
}) => {
  const [lang, setLang] = useState<LangMode>('en');
  const [tab, setTab] = useState<LoginTabMode>('biometric');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  // CAPTCHA state
  const [captchaCode, setCaptchaCode] = useState(() => makeCaptchaCode(5));
  const [captchaInput, setCaptchaInput] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Biometric MFS100 (8003/8004) + RD Discovery (11100-11105) & Capture state
  const [rdProbing, setRdProbing] = useState(false);
  const [rdCapturing, setRdCapturing] = useState(false);
  const [discoveredDevice, setDiscoveredDevice] = useState<RdDeviceDetails | null>(null);
  const [mfsDevice, setMfsDevice] = useState<Mfs100DeviceInfo | null>(null);
  const [rdModalOpen, setRdModalOpen] = useState(false);
  const [capturedBio, setCapturedBio] = useState<AdminBiometricLoginCapture | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isHi = lang === 'hi';

  const refreshCaptcha = useCallback(() => {
    const next = makeCaptchaCode(5);
    setCaptchaCode(next);
    setCaptchaInput('');
  }, []);

  useEffect(() => {
    if (tab === 'otp_password') {
      drawCaptchaCanvas(canvasRef.current, captchaCode);
    }
  }, [tab, captchaCode]);

  const handleReset = () => {
    setUsername('');
    setPassword('');
    setCaptchaInput('');
    setDiscoveredDevice(null);
    setMfsDevice(null);
    setCapturedBio(null);
    setErrorMsg(null);
    setInfoMsg(null);
    refreshCaptcha();
  };

  const handleVerifyBiometricDevice = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setRdProbing(true);
    try {
      // Try Mantra MFS100 Local Match SDK (ports 8003/8004) first
      const mfs = await discoverMfs100Service();
      if (mfs && mfs.ready) {
        setMfsDevice(mfs);
        setDiscoveredDevice(null);
        setCapturedBio(null);
        setRdModalOpen(true);
        setInfoMsg(
          isHi
            ? `MFS100 Local Match SDK तैयार है (${mfs.serialNo || 'USB'})। कृपया फिंगर कैप्चर करें।`
            : `MFS100 Local Match SDK ready (${mfs.serialNo || 'USB'}). Please capture finger.`
        );
        return;
      }

      const disc = await discoverRdService();
      const dev = disc.readyDevice || disc.notReadyDevice;
      if (!dev) {
        setDiscoveredDevice(null);
        setMfsDevice(mfs && !mfs.ready ? mfs : null);
        setErrorMsg(
          mfs && !mfs.ready
            ? `${mfs.make} ${mfs.model} mila (${mfs.baseUrl}), lekin status ${mfs.errorCode}: ${mfs.errorDescription}`
            : isHi
              ? 'Na MFS100 Client Service (8003/8004) aur na RD Service (11100–11105) mili. Scanner USB check karein.'
              : 'No MFS100 service (8003/8004) or RD Service (11100–11105) found. Check scanner USB & service.'
        );
        return;
      }
      if (dev.rdStatus !== 'READY') {
        setDiscoveredDevice(dev);
        setMfsDevice(null);
        setErrorMsg(
          isHi
            ? `${dev.vendor} RD Service mila (${dev.baseUrl}), lekin device READY nahi hai (${dev.rdStatus}).`
            : `${dev.vendor} RD Service found at ${dev.baseUrl}, but device status is ${dev.rdStatus}.`
        );
        return;
      }
      setMfsDevice(null);
      setDiscoveredDevice(dev);
      setCapturedBio(null);
      setRdModalOpen(true);
      setInfoMsg(
        isHi
          ? 'RD Service mil gaya. Kripya biometric capture karein.'
          : 'RD Service discovered. Please capture biometric.'
      );
    } finally {
      setRdProbing(false);
    }
  };

  const handleCaptureBiometric = async () => {
    if (!mfsDevice && !discoveredDevice) {
      await handleVerifyBiometricDevice();
      return;
    }
    setErrorMsg(null);
    setRdCapturing(true);
    try {
      if (mfsDevice) {
        const cap = await captureMfs100Finger(mfsDevice.baseUrl, 50, 15);
        if (!cap.success) {
          setErrorMsg(`MFS100 Capture Failed (${cap.errorCode}): ${cap.errorDescription}`);
          return;
        }
        setCapturedBio({ kind: 'mfs100', capture: cap });
        setInfoMsg(
          isHi
            ? `Finger Capture हो गई (Quality: ${cap.quality}%) • अब Login दबाएँ।`
            : `Finger photo & ISO captured (Quality: ${cap.quality}%). Click Login to verify.`
        );
        return;
      }

      if (discoveredDevice) {
        const cap = await captureRdFinger(discoveredDevice);
        if (!cap.success) {
          setErrorMsg(`Finger Capture Failed (${cap.errCode}): ${cap.errInfo}`);
          return;
        }
        setCapturedBio({ kind: 'rd', capture: cap });
        setInfoMsg(
          isHi
            ? `Biometric Capture Successful! Quality: ${cap.qScore || 'OK'}% • Ab Login button dabayein.`
            : `Biometric captured cleanly (Quality: ${cap.qScore || 'OK'}%). Click Login to proceed.`
        );
      }
    } finally {
      setRdCapturing(false);
    }
  };

  const handleBiometricLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const resolved = resolveAdminEmailInput(username);
    if (!resolved) {
      setErrorMsg(isHi ? 'Kripya Admin Username / Email daalein.' : 'Please enter Username / Admin Email.');
      return;
    }
    if (resolved !== ADMIN_EMAIL) {
      setErrorMsg(
        isHi
          ? 'Authorized Admin Username/Email sahi nahi hai.'
          : 'Invalid Admin Username. Only authorized Admin can log in here.'
      );
      return;
    }
    if (
      !capturedBio ||
      (capturedBio.kind === 'rd' ? !capturedBio.capture.success : !capturedBio.capture.success)
    ) {
      setErrorMsg(
        isHi
          ? 'Pehle Verify Biometric Device aur Capture Biometric poora karein.'
          : 'Please verify biometric device and capture your finger first.'
      );
      return;
    }

    setSubmitting(true);
    try {
      if (onBiometricSessionUnlock) {
        const directErr = await onBiometricSessionUnlock(capturedBio);
        if (directErr === null) return;
      }
      const err = await onGoogleAdminLogin(capturedBio);
      if (err) setErrorMsg(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordOtpLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const resolved = resolveAdminEmailInput(username);
    if (!resolved) {
      setErrorMsg(isHi ? 'Kripya Username daalein.' : 'Please enter Username / Email.');
      return;
    }
    if (resolved !== ADMIN_EMAIL) {
      setErrorMsg(
        isHi
          ? 'Sirf authorized Super Admin account hi yahan login kar sakta hai.'
          : 'Unauthorized account. Only Super Admin email is allowed here.'
      );
      return;
    }
    if (!password) {
      setErrorMsg(isHi ? 'Kripya Password daalein.' : 'Please enter Password.');
      return;
    }
    if (captchaInput.trim().toUpperCase() !== captchaCode) {
      setErrorMsg(
        isHi ? 'Captcha galat hai. Naya Captcha try karein.' : 'Invalid Captcha code. Please try again.'
      );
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
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#f2f4fb] text-slate-900">
      {/* Left Gradient Showcase Panel */}
      <div className="relative lg:w-1/2 min-h-[220px] lg:min-h-screen bg-gradient-to-br from-[#4f5bd5] via-[#5d4ce0] to-[#7c3aed] text-white flex flex-col items-center justify-center p-8 overflow-hidden select-none">
        <div className="pointer-events-none absolute -top-20 -right-16 w-72 h-72 rounded-full bg-white/10 blur-sm" />
        <div className="pointer-events-none absolute -bottom-24 -left-16 w-80 h-80 rounded-full bg-white/10 blur-sm" />

        <div className="relative z-10 flex flex-col items-center text-center max-w-md space-y-4">
          <div className="p-3 rounded-2xl bg-white/15 backdrop-blur border border-white/25 shadow-xl">
            <BrandMark className="w-16 h-16" />
          </div>
          <div className="space-y-1">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Online Earning Desk
            </h1>
            <p className="text-xs sm:text-sm text-indigo-100/90 font-medium">
              {isHi
                ? 'एडमिन कमांड सेंटर • बायोमेट्रिक एवं पासवर्ड प्रमाणीकरण'
                : 'Administration & Verification Command Center'}
            </p>
          </div>
          <div className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-white/15 border border-white/30 text-[11px] sm:text-xs font-bold tracking-[0.18em] uppercase shadow">
            <ShieldCheck className="w-4 h-4 text-emerald-300" />
            SECURE ADMIN PORTAL
          </div>
        </div>
      </div>

      {/* Right Login Card Area */}
      <div className="flex-1 flex flex-col items-center justify-center p-5 sm:p-10 bg-[#f3f5fc]">
        <div className="w-full max-w-[430px] rounded-3xl bg-white border border-indigo-100/90 shadow-[0_20px_60px_-15px_rgba(79,70,229,0.2)] p-6 sm:p-8 relative space-y-5">
          {/* Language Pill */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onBackPublic}
              className="text-[11px] font-semibold text-slate-400 hover:text-indigo-600 cursor-pointer"
            >
              ← {isHi ? 'वेबसाइट' : 'Public Site'}
            </button>
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'en' ? 'hi' : 'en'))}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 text-xs font-bold cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              {isHi ? 'English' : 'हिन्दी'}
            </button>
          </div>

          {/* Card Header */}
          <div className="flex flex-col items-center text-center space-y-2">
            <div className="w-16 h-16 rounded-full bg-indigo-50 border border-indigo-100 flex items-center justify-center shadow-inner">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#5b5ce6] to-[#7c3aed] flex items-center justify-center text-white shadow-md">
                <Lock className="w-5 h-5" />
              </div>
            </div>
            <div>
              <h2 className="text-2xl font-extrabold text-slate-900">
                {isHi ? 'स्वागत है' : 'Welcome'}
              </h2>
              <p className="text-xs text-slate-500">
                {isHi ? 'कृपया एडमिन लॉगिन करें' : 'Please login'}
              </p>
            </div>
          </div>

          {currentNonAdminEmail && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
              <div className="font-semibold">
                {isHi
                  ? `अभी आप User खाते (${currentNonAdminEmail}) से लॉगिन हैं।`
                  : `Currently signed in as regular user (${currentNonAdminEmail}).`}
              </div>
              {onSignOutCurrent && (
                <button
                  type="button"
                  onClick={onSignOutCurrent}
                  className="px-3 py-1 rounded-lg bg-amber-600 text-white font-bold text-[11px] cursor-pointer"
                >
                  {isHi ? 'User लॉगआउट करके Admin खोलें' : 'Sign Out User to Login as Admin'}
                </button>
              )}
            </div>
          )}

          {/* Segmented Tab Switcher: Biometric | OTP / Password */}
          <div className="grid grid-cols-2 p-1 rounded-full bg-[#eef0fa] border border-indigo-100">
            <button
              type="button"
              onClick={() => {
                setTab('biometric');
                setErrorMsg(null);
              }}
              className={`py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
                tab === 'biometric'
                  ? 'bg-gradient-to-r from-[#525ce5] to-[#6d48e5] text-white shadow-md'
                  : 'text-slate-600 hover:text-indigo-700'
              }`}
            >
              {isHi ? 'बायोमेट्रिक' : 'Biometric'}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('otp_password');
                setErrorMsg(null);
              }}
              className={`py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
                tab === 'otp_password'
                  ? 'bg-gradient-to-r from-[#525ce5] to-[#6d48e5] text-white shadow-md'
                  : 'text-slate-600 hover:text-indigo-700'
              }`}
            >
              {isHi ? 'OTP / पासवर्ड' : 'Password / OTP'}
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* TAB 1: BIOMETRIC LOGIN */}
          {tab === 'biometric' && (
            <form onSubmit={handleBiometricLogin} className="space-y-3.5">
              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-slate-700">
                  {isHi ? 'यूज़रनेम / ईमेल' : 'Username'} <span className="text-rose-500">*</span>
                </span>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={isHi ? 'Admin ईमेल या "admin" लिखें' : 'Enter Username or Admin Email'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-indigo-200/80 bg-[#f8f9fe] text-slate-900 text-xs focus:outline-none focus:border-indigo-500 focus:bg-white"
                />
              </label>

              {!mfsDevice && !discoveredDevice ? (
                <button
                  type="button"
                  disabled={rdProbing || submitting || busy}
                  onClick={handleVerifyBiometricDevice}
                  className="w-full py-2.5 rounded-xl bg-[#10b981] hover:bg-[#059669] disabled:opacity-55 text-white font-bold text-xs inline-flex items-center justify-center gap-2 shadow cursor-pointer"
                >
                  {rdProbing ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      {isHi ? 'बायोमेट्रिक सर्विस खोज रहे हैं...' : 'Checking Biometric Service...'}
                    </>
                  ) : (
                    <>
                      <Fingerprint className="w-4 h-4" />
                      {isHi ? 'बायोमेट्रिक डिवाइस जाँचें' : 'Verify Biometric Device'}
                    </>
                  )}
                </button>
              ) : (
                <div className="space-y-2.5">
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-[11px] font-medium text-indigo-800">
                    {infoMsg ||
                      (capturedBio
                        ? capturedBio.kind === 'mfs100'
                          ? `Captured MFS100 (Quality: ${capturedBio.capture.quality}%)`
                          : `Captured ${capturedBio.capture.device.vendor} (${capturedBio.capture.device.srno})`
                        : 'Biometric service ready. Please capture biometric.')}
                  </div>
                  {capturedBio?.kind === 'mfs100' && capturedBio.capture.bitmapDataUrl && (
                    <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-2.5">
                      <img
                        src={capturedBio.capture.bitmapDataUrl}
                        alt="Captured Finger"
                        className="w-12 h-14 rounded-lg border border-emerald-300 object-contain bg-slate-900 shrink-0"
                      />
                      <div className="text-[11px] text-emerald-900 space-y-0.5">
                        <div className="font-bold">Live Finger Captured</div>
                        <div>Quality: {capturedBio.capture.quality}% • NFIQ: {capturedBio.capture.nfiq || '—'}</div>
                      </div>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={rdCapturing || submitting || busy}
                    onClick={handleCaptureBiometric}
                    className={`w-full py-2.5 rounded-xl text-white font-bold text-xs inline-flex items-center justify-center gap-2 shadow cursor-pointer ${
                      capturedBio
                        ? 'bg-emerald-600 hover:bg-emerald-500'
                        : 'bg-[#1d4ed8] hover:bg-[#1e40af]'
                    }`}
                  >
                    {rdCapturing ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        {isHi ? 'फिंगर स्कैन हो रही है...' : 'Capturing Biometric...'}
                      </>
                    ) : capturedBio ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        {capturedBio.kind === 'mfs100'
                          ? isHi
                            ? `फिंगर कैप्चर हुई (Quality: ${capturedBio.capture.quality}%)`
                            : `Finger Captured (Quality: ${capturedBio.capture.quality}%)`
                          : isHi
                            ? `बायोमेट्रिक कैप्चर हो गया (Quality: ${capturedBio.capture.qScore || 'OK'}%)`
                            : `Biometric Captured (Quality: ${capturedBio.capture.qScore || 'OK'}%)`}
                      </>
                    ) : (
                      <>
                        <Fingerprint className="w-4 h-4" />
                        {isHi ? 'बायोमेट्रिक कैप्चर करें' : 'Capture Biometric'}
                      </>
                    )}
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleReset}
                  className="py-2.5 rounded-xl border border-indigo-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {isHi ? 'रीसेट' : 'Reset'}
                </button>
                <button
                  type="submit"
                  disabled={submitting || busy || !capturedBio?.capture.success}
                  className="py-2.5 rounded-xl bg-gradient-to-r from-[#525ce5] to-[#6d48e5] hover:opacity-95 disabled:opacity-50 text-white font-bold text-xs shadow-md cursor-pointer"
                >
                  {submitting || busy ? (isHi ? 'जाँच हो रही है...' : 'Verifying...') : isHi ? 'लॉगिन' : 'Login'}
                </button>
              </div>
            </form>
          )}

          {/* TAB 2: PASSWORD / OTP + CAPTCHA LOGIN */}
          {tab === 'otp_password' && (
            <form onSubmit={handlePasswordOtpLogin} className="space-y-3.5">
              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-slate-700">
                  {isHi ? 'यूज़रनेम / ईमेल' : 'Username'} <span className="text-rose-500">*</span>
                </span>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={isHi ? 'Admin ईमेल या "admin"' : 'Enter Username'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-indigo-200/80 bg-[#f8f9fe] text-slate-900 text-xs focus:outline-none focus:border-indigo-500 focus:bg-white"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-slate-700">
                  {isHi ? 'पासवर्ड' : 'Password'} <span className="text-rose-500">*</span>
                </span>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={isHi ? 'पासवर्ड दर्ज करें' : 'Enter password'}
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-indigo-200/80 bg-[#f8f9fe] text-slate-900 text-xs focus:outline-none focus:border-indigo-500 focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-indigo-600 cursor-pointer"
                    aria-label="Toggle password visibility"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>

              <div className="space-y-1.5">
                <span className="text-xs font-bold text-slate-700 block">
                  {isHi ? 'कैप्चा' : 'Captcha'} <span className="text-rose-500">*</span>
                </span>
                <div className="flex items-center gap-2">
                  <canvas
                    ref={canvasRef}
                    width={126}
                    height={40}
                    className="rounded-xl border border-indigo-200 shrink-0 shadow-inner"
                  />
                  <input
                    type="text"
                    value={captchaInput}
                    onChange={(e) => setCaptchaInput(e.target.value.toUpperCase())}
                    placeholder={isHi ? 'कैप्चा लिखें' : 'Enter Captcha'}
                    maxLength={6}
                    className="flex-1 min-w-0 px-3 py-2.5 rounded-xl border border-indigo-200/80 bg-[#f8f9fe] text-slate-900 text-xs font-mono uppercase focus:outline-none focus:border-indigo-500 focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={refreshCaptcha}
                    className="p-2.5 rounded-xl border border-indigo-200 bg-[#f8f9fe] hover:bg-indigo-50 text-indigo-600 cursor-pointer shrink-0"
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
                  className="py-2.5 rounded-xl border border-indigo-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {isHi ? 'रीसेट' : 'Reset'}
                </button>
                <button
                  type="submit"
                  disabled={submitting || busy}
                  className="py-2.5 rounded-xl bg-gradient-to-r from-[#525ce5] to-[#6d48e5] hover:opacity-95 disabled:opacity-55 text-white font-bold text-xs shadow-md cursor-pointer"
                >
                  {submitting || busy ? (isHi ? 'लॉगिन हो रहा है...' : 'Signing In...') : isHi ? 'लॉगिन' : 'Login'}
                </button>
              </div>

              <div className="pt-1 text-center">
                <button
                  type="button"
                  disabled={submitting || busy}
                  onClick={async () => {
                    setErrorMsg(null);
                    setSubmitting(true);
                    try {
                      const err = await onGoogleAdminLogin(null);
                      if (err) setErrorMsg(err);
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                  className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {isHi
                    ? 'Google Admin Account से सीधे साइन-इन करें'
                    : 'Continue with Admin Google Sign-In'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* RD / MFS100 Found Confirmation Modal (Screenshot 2) */}
      {rdModalOpen && (mfsDevice || discoveredDevice) && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-xs rounded-2xl bg-white p-6 text-center shadow-2xl border border-slate-100 space-y-3 relative">
            <button
              type="button"
              onClick={() => setRdModalOpen(false)}
              className="absolute top-3 right-3 text-slate-400 hover:text-slate-700 cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="mx-auto w-14 h-14 rounded-full border-2 border-emerald-200 bg-emerald-50 flex items-center justify-center text-emerald-500">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-extrabold text-slate-800">
              {mfsDevice
                ? isHi
                  ? 'MFS100 Local Service मिल गई'
                  : 'MFS100 Local Service Found'
                : isHi
                  ? 'RD Service मिल गया'
                  : 'RD Service Found'}
            </h3>
            <p className="text-xs text-slate-500">
              {mfsDevice
                ? isHi
                  ? `MFS100 Local Match डिवाइस (${mfsDevice.serialNo || 'USB'}) तैयार है।`
                  : `Biometric device is ready. (${mfsDevice.make} ${mfsDevice.model})`
                : isHi
                  ? `Biometric device (${discoveredDevice!.vendor} ${discoveredDevice!.mi}) तैयार है।`
                  : `Biometric device is ready. (${discoveredDevice!.vendor} ${discoveredDevice!.mi || 'L1'})`}
            </p>
            <button
              type="button"
              onClick={() => setRdModalOpen(false)}
              className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
            >
              {isHi ? 'ठीक है — फिंगर कैप्चर करें' : 'OK — Continue to Capture'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
