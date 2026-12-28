import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Fingerprint,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Usb,
} from 'lucide-react';
import {
  captureRdFinger,
  discoverRdService,
  type RdDeviceDetails,
} from '../services/rdService';
import {
  captureMfs100Finger,
  discoverMfs100Service,
  verifyAgainstSavedMfs100Fingers,
  type Mfs100DeviceInfo,
} from '../services/mfs100Service';
import {
  isWebAuthnSupported,
  registerAdminPasskey,
  verifyAdminPasskey,
} from '../services/webAuthnService';
import { auth } from '../firebase';
import type {
  AdminBiometricConfig,
  RegisteredL1Device,
  RegisteredMfs100Finger,
  RegisteredPasskey,
} from '../types';
import { nowLabel } from '../store/portalStore';

function matchesRegisteredDevice(
  live: RdDeviceDetails,
  reg: RegisteredL1Device
): boolean {
  const liveSr = (live.srno || '').trim().toUpperCase();
  const liveDc = (live.dc || '').trim().toUpperCase();
  const regSr = (reg.srno || '').trim().toUpperCase();
  const regDc = (reg.dc || '').trim().toUpperCase();
  if (regSr && liveSr && regSr === liveSr) return true;
  if (regDc && liveDc && regDc === liveDc) return true;
  return false;
}

function maskSerial(raw: string): string {
  const s = (raw || '').trim();
  if (s.length <= 4) return s || '—';
  return `${'•'.repeat(Math.max(4, s.length - 4))}${s.slice(-4)}`;
}

interface AdminBiometricGateProps {
  adminEmail: string;
  config: AdminBiometricConfig;
  onUnlock: (
    device: RegisteredL1Device,
    pidDigest: string,
    matchedPasskey?: RegisteredPasskey | null,
    matchedMfsFingerId?: string | null
  ) => Promise<void> | void;
  onLogout: () => void;
}

export const AdminBiometricGate: React.FC<AdminBiometricGateProps> = ({
  adminEmail,
  config,
  onUnlock,
  onLogout,
}) => {
  const currentHost =
    typeof window !== 'undefined' ? window.location.hostname || 'localhost' : 'localhost';
  const allPasskeys = config.passkeys || [];
  const hostPasskeys = allPasskeys.filter((p) => !p.rpId || p.rpId === currentHost);
  const mfsFingers = config.mfs100Fingers || [];
  const mfsRequired = Boolean((config.requireMfs100Match ?? true) && mfsFingers.length > 0);
  const hasDevices = config.devices.length > 0;
  const passkeyRequired = Boolean(config.requirePasskeyWithL1 && hostPasskeys.length > 0);
  const otherHostPasskeyOnly = Boolean(
    config.requirePasskeyWithL1 && allPasskeys.length > 0 && hostPasskeys.length === 0
  );

  const [busy, setBusy] = useState(false);
  const [passkeyOk, setPasskeyOk] = useState<RegisteredPasskey | null>(null);
  const [liveFingerImg, setLiveFingerImg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState(
    mfsRequired
      ? `MFS100 Local Finger Match Active (Min Quality: ${config.mfs100MinQuality ?? 50}%). Apni enrolled finger scanner par rakhein — wrong finger reject ho jayegi.`
      : passkeyRequired && hasDevices
        ? 'Double Lock Active: Pehle Personal Passkey (Windows Hello / Finger) verify hoga, phir Mantra/Morpho L1 scan hoga.'
        : passkeyRequired
          ? 'Personal Biometric Passkey verify karke Admin Command Center unlock karein.'
          : 'Connect your registered Mantra / Morpho L1 RD Service USB device and tap Scan Finger.'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [detected, setDetected] = useState<RdDeviceDetails | null>(null);

  const handleScanUnlock = async () => {
    setBusy(true);
    setErrorMsg(null);
    setLiveFingerImg(null);
    try {
      // Step 1: Verify Personal Biometric Passkey IMMEDIATELY on user click so Chrome user gesture never expires
      let verifiedPasskey = passkeyOk;
      if (passkeyRequired && !verifiedPasskey) {
        setStatusMsg('Personal Biometric Passkey (Windows Hello / Fingerprint / PIN) verify karein...');
        const pkRes = await verifyAdminPasskey(hostPasskeys);
        if (!pkRes.ok || !pkRes.matched) {
          setErrorMsg(pkRes.error || 'Personal Passkey verification fail ho gaya.');
          return;
        }
        verifiedPasskey = pkRes.matched;
        setPasskeyOk(verifiedPasskey);
      }

      // Mode A: MFS100 Local 1:1 ISO Template Matching (Rejects Wrong Finger!)
      if (mfsRequired) {
        setStatusMsg('Mantra MFS100 Local Client Service (ports 8003/8004) khoj rahe hain...');
        const mfs = await discoverMfs100Service();
        if (!mfs) {
          setErrorMsg(
            'Mantra MFS100 Client Service nahi mili (8003/8004). Windows par MFS100 Client Service start karein.'
          );
          return;
        }
        if (!mfs.ready) {
          setErrorMsg(`MFS100 Service mila lekin device ready nahi hai (${mfs.errorCode}: ${mfs.errorDescription}).`);
          return;
        }

        const minQ = config.mfs100MinQuality ?? 50;
        setStatusMsg(`MFS100 ready! Ab scanner par apni enrolled finger rakhein (Min Quality: ${minQ}%)...`);
        const cap = await captureMfs100Finger(mfs.baseUrl, minQ, 15);
        if (cap.bitmapDataUrl) {
          setLiveFingerImg(cap.bitmapDataUrl);
        }
        if (!cap.success) {
          setErrorMsg(`MFS100 Capture Failed (${cap.errorCode}): ${cap.errorDescription}`);
          return;
        }

        setStatusMsg(`Finger captured (Quality: ${cap.quality}%). Stored Admin ISO template se match ho raha hai...`);
        const vr = await verifyAgainstSavedMfs100Fingers(mfs.baseUrl, cap.isoTemplate, mfsFingers);
        if (!vr.matched || !vr.matchedFinger) {
          setErrorMsg(
            vr.error ||
              '❌ WRONG FINGER! Yeh finger saved Admin ISO template se match nahi hui — Access Denied.'
          );
          return;
        }

        setStatusMsg(
          `✅ MATCHED (${vr.matchedFinger.fingerSlotLabel}, Quality: ${cap.quality}%)! Unlocking Admin Panel...`
        );
        await onUnlock(
          {
            id: `MFS100-${cap.serialNo || 'LOCAL'}`,
            label: `${cap.make} ${cap.model} (ISO Match)`,
            fingerSlotLabel: vr.matchedFinger.fingerSlotLabel,
            srno: cap.serialNo || 'MFS100',
            dc: cap.baseUrl,
            dpId: 'MFS100-LOCAL',
            mi: cap.model || 'MFS100',
            rdsId: 'MFS100ClientService',
            rdsVer: '1.0',
            vendor: 'Mantra',
            lastQuality: String(cap.quality),
            registeredAt: nowLabel(),
            lastVerifiedAt: nowLabel(),
          },
          `mfs_${vr.matchedFinger.id}`,
          verifiedPasskey,
          vr.matchedFinger.id
        );
        return;
      }

      // Mode B: Passkey-only mode (if L1 devices & MFS100 list are empty)
      if (!hasDevices && verifiedPasskey) {
        setStatusMsg(`Passkey (${verifiedPasskey.label}) verified! Unlocking Admin Command Center...`);
        await onUnlock(
          {
            id: 'PASSKEY-ONLY',
            label: verifiedPasskey.label,
            srno: 'WEBAUTHN-PASSKEY',
            dc: verifiedPasskey.rpId,
            dpId: 'FIDO2',
            mi: 'Passkey',
            rdsId: 'WebAuthn',
            rdsVer: '2.0',
            vendor: 'L1 Device',
            registeredAt: verifiedPasskey.registeredAt,
            lastVerifiedAt: nowLabel(),
          },
          `pk_${verifiedPasskey.id}`,
          verifiedPasskey
        );
        return;
      }

      // Mode C: Localhost Mantra / Morpho L1 Hardware Scan
      setStatusMsg(
        passkeyRequired
          ? 'Step 2/2: Passkey verified! Ab localhost L1 RD Service ports (11100–11105) scan ho rahe hain...'
          : 'Scanning localhost RD Service ports (11100–11105)...'
      );
      const disc = await discoverRdService();
      const dev = disc.readyDevice || disc.notReadyDevice;
      if (!dev) {
        setDetected(null);
        setErrorMsg(
          'Mantra / Morpho L1 RD Service nahi mila. Windows par RD Service chalu karein aur device lagakar dubara try karein.'
        );
        return;
      }
      setDetected(dev);
      if (dev.rdStatus !== 'READY') {
        setErrorMsg(
          `${dev.vendor} RD Service mila (${dev.baseUrl}), lekin device status "${dev.rdStatus}" hai. USB device check karke READY hone par scan karein.`
        );
        return;
      }

      const preMatched = config.devices.find((d) => matchesRegisteredDevice(dev, d));
      if (!preMatched && dev.srno) {
        setErrorMsg(
          `Hardware Mismatch! Connected ${dev.vendor} device (${maskSerial(dev.srno)}) Admin Database mein registered nahi hai.`
        );
        return;
      }

      setStatusMsg(
        `${dev.vendor} (${dev.mi || 'L1'}) ready! Ab device ki RED light par apni finger rakhein...`
      );
      const cap = await captureRdFinger(dev);
      if (!cap.success) {
        setErrorMsg(`Finger Capture Failed (${cap.errCode}): ${cap.errInfo}`);
        return;
      }

      const verifiedDev = config.devices.find((d) => matchesRegisteredDevice(cap.device, d));
      if (!verifiedDev) {
        setErrorMsg(
          `Captured device serial (${maskSerial(cap.device.srno || cap.device.dc)}) does not match any registered Admin L1 device in Firestore.`
        );
        return;
      }

      setStatusMsg(
        `Verified ${verifiedDev.label}${verifiedPasskey ? ` + ${verifiedPasskey.label}` : ''} (Quality: ${cap.qScore || 'OK'}). Unlocking Admin Command Center...`
      );
      const enrichedDev: RegisteredL1Device = {
        ...verifiedDev,
        lastQuality: cap.qScore || verifiedDev.lastQuality,
        lastNmPoints: cap.nmPoints || verifiedDev.lastNmPoints,
        fTypeUsed: cap.fTypeUsed || verifiedDev.fTypeUsed,
        lastPidDigest: cap.pidDigest || verifiedDev.lastPidDigest,
      };
      await onUnlock(enrichedDev, cap.pidDigest, verifiedPasskey);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Biometric verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#030a17] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-emerald-400/35 bg-[#060d1b] p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center text-emerald-400">
              <Fingerprint className="w-7 h-7" />
            </div>
            <div>
              <h1 className="font-display text-lg font-extrabold text-white">
                {passkeyRequired ? 'Admin Double Biometric Lock' : 'Admin L1 Biometric Lock'}
              </h1>
              <p className="text-xs text-slate-400 truncate max-w-[230px]">{adminEmail}</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[10px] font-bold">
            <Lock className="w-3 h-3" /> LOCKED
          </span>
        </div>

        {passkeyRequired && (
          <div className="rounded-lg border border-violet-400/35 bg-violet-950/20 p-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-violet-300 uppercase tracking-wider flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5" /> Step 1: Personal Passkey ({hostPasskeys.length})
              </span>
              {passkeyOk ? (
                <span className="text-[10px] font-bold text-emerald-300 bg-emerald-500/15 px-2 py-0.5 rounded-full">
                  VERIFIED ✅
                </span>
              ) : (
                <span className="text-[10px] font-bold text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded-full">
                  REQUIRED
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-300">
              {passkeyOk
                ? `Passkey "${passkeyOk.label}" verified! Ab L1 hardware scan karein.`
                : 'Kisi aur ki finger rokne ke liye Windows Hello / Phone Fingerprint Passkey verify hoga.'}
            </p>
          </div>
        )}

        {otherHostPasskeyOnly && (
          <div className="rounded-lg border border-amber-400/35 bg-amber-950/20 p-2.5 text-[11px] text-amber-200 leading-relaxed">
            Passkey "{allPasskeys[0].rpId}" domain par bana hai. Unlock ke baad Admin Finger Setup mein "{currentHost}" ke liye bhi ek Passkey add karein.
          </div>
        )}

        {hasDevices && !passkeyRequired && !otherHostPasskeyOnly && (
          <div className="rounded-lg border border-amber-400/45 bg-amber-950/30 p-2.5 text-[11px] text-amber-200 leading-relaxed">
            ⚠️ <strong>Passkey Not Registered:</strong> Abhi sirf L1 hardware serial check ho raha hai, isliye L1 sensor par kisi bhi finger se scan pass ho sakta hai. Unlock ke baad <strong>Admin Finger Setup → Step A (Register My Passkey)</strong> zaroor ON karein!
          </div>
        )}

        {hasDevices && (
          <div className="rounded-lg border border-sky-400/20 bg-[#030a17] p-3 space-y-2 text-xs">
            <div className="text-[11px] font-bold text-sky-300 uppercase tracking-wider">
              {passkeyRequired ? 'Step 2: ' : ''}Registered Admin L1 Hardware ({config.devices.length})
            </div>
            {config.devices.map((d) => (
              <div
                key={d.id}
                className="flex items-center justify-between gap-2 rounded bg-[#071528] border border-sky-400/20 px-2.5 py-1.5"
              >
                <div>
                  <div className="font-bold text-white">{d.label}</div>
                  <div className="text-[10px] text-slate-400 font-mono">
                    {d.vendor} • {d.mi || 'L1'} • Serial: {maskSerial(d.srno || d.dc)}
                  </div>
                </div>
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              </div>
            ))}
          </div>
        )}

        <div className="rounded-lg border border-slate-700/80 bg-slate-900/50 p-3 text-xs text-slate-200 leading-relaxed">
          {statusMsg}
        </div>

        {detected && (
          <div className="rounded-lg border border-emerald-400/25 bg-emerald-950/20 px-3 py-2 text-[11px] font-mono text-emerald-200 space-y-0.5">
            <div>RD URL: {detected.baseUrl} ({detected.rdStatus})</div>
            <div>Vendor: {detected.vendor} • Model: {detected.mi || '—'}</div>
            <div>Serial: {maskSerial(detected.srno || detected.dc)}</div>
          </div>
        )}

        {liveFingerImg && (
          <div className="rounded-lg border border-sky-400/35 bg-[#030a17] p-3 flex items-center gap-3">
            <img
              src={liveFingerImg}
              alt="Scanned Finger"
              className="w-16 h-20 rounded-lg border border-sky-400/40 object-contain bg-black shrink-0"
            />
            <div className="text-[11px] text-slate-300 space-y-1">
              <div className="font-bold text-white">Live Captured Finger Preview</div>
              <div className="text-slate-400">
                Saved Admin MFS100 ISO template ({mfsFingers.length} enrolled) se match check kiya ja raha hai.
              </div>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/35 p-3 text-xs text-rose-200 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={handleScanUnlock}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-55 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer"
          >
            {busy ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                Verifying Biometric...
              </>
            ) : mfsRequired ? (
              <>
                <Fingerprint className="w-4 h-4" />
                Scan Finger (1:1 ISO Match &amp; Unlock)
              </>
            ) : passkeyRequired && !passkeyOk ? (
              <>
                <KeyRound className="w-4 h-4" />
                {hasDevices
                  ? 'Verify Passkey & Scan L1 Finger'
                  : 'Verify Personal Passkey & Unlock'}
              </>
            ) : (
              <>
                <Fingerprint className="w-4 h-4" />
                {passkeyOk ? 'Step 2: Scan L1 Finger & Unlock' : 'Scan Finger & Unlock Admin'}
              </>
            )}
          </button>

          {window.location.protocol === 'https:' && (
            <p className="text-[11px] text-slate-400 text-center leading-relaxed">
              Live HTTPS par RD Service error aaye to pehle{' '}
              <a
                href="https://127.0.0.1:11100/rd/info"
                target="_blank"
                rel="noopener noreferrer"
                className="text-sky-300 underline"
              >
                https://127.0.0.1:11100
              </a>{' '}
              kholkar localhost SSL allow karein, ya local portal se scan karein.
            </p>
          )}

          <button
            type="button"
            onClick={onLogout}
            className="w-full py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-semibold text-slate-300 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out Admin Account
          </button>
        </div>
      </div>
    </div>
  );
};

interface AdminBiometricManagerProps {
  config: AdminBiometricConfig;
  onSaveConfig: (next: AdminBiometricConfig) => Promise<void>;
  onToast: (msg: string) => void;
}

export const AdminBiometricManager: React.FC<AdminBiometricManagerProps> = ({
  config,
  onSaveConfig,
  onToast,
}) => {
  const currentHost =
    typeof window !== 'undefined' ? window.location.hostname || 'localhost' : 'localhost';
  const passkeys = config.passkeys || [];
  const hostPasskeys = passkeys.filter((p) => !p.rpId || p.rpId === currentHost);

  const [probing, setProbing] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [detected, setDetected] = useState<RdDeviceDetails | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [deviceLabel, setDeviceLabel] = useState('');
  const [fingerSlotLabel, setFingerSlotLabel] = useState('Right Thumb (Admin)');
  const [lastProof, setLastProof] = useState<string | null>(null);
  const [lastCapturedInfo, setLastCapturedInfo] = useState<{
    fingerSlotLabel: string;
    quality: string;
    nmPoints: string;
    fTypeUsed: '2' | '0';
    pidDigest: string;
    srno: string;
    dc: string;
    vendor: string;
    mi: string;
    dpId: string;
    rdsId: string;
    rdsVer: string;
    capturedAt: string;
    email: string;
  } | null>(null);

  const [passkeyLabel, setPasskeyLabel] = useState('');
  const [pkBusy, setPkBusy] = useState(false);
  const [pkStatus, setPkStatus] = useState<{ supported: boolean; platformAvailable: boolean } | null>(null);
  const [pkError, setPkError] = useState<string | null>(null);
  const [pkProof, setPkProof] = useState<string | null>(null);

  // Option 2: Mantra MFS100 Local Client Service (Port 8003/8004) state
  const mfsFingers = config.mfs100Fingers || [];
  const [mfsInfo, setMfsInfo] = useState<Mfs100DeviceInfo | null>(null);
  const [mfsBusy, setMfsBusy] = useState(false);
  const [mfsError, setMfsError] = useState<string | null>(null);
  const [mfsProof, setMfsProof] = useState<string | null>(null);
  const [mfsMinQuality, setMfsMinQuality] = useState<number>(config.mfs100MinQuality ?? 50);
  const [mfsSlotLabel, setMfsSlotLabel] = useState('Right Thumb (Admin)');
  const [mfsPreviewImg, setMfsPreviewImg] = useState<string | null>(null);
  const [mfsTestOutcome, setMfsTestOutcome] = useState<{
    matched: boolean;
    message: string;
    imgUrl?: string;
    quality: number;
  } | null>(null);

  useEffect(() => {
    setMfsMinQuality(config.mfs100MinQuality ?? 50);
  }, [config.mfs100MinQuality]);

  const handleDetectMfs100 = async () => {
    setMfsBusy(true);
    setMfsError(null);
    setMfsProof(null);
    try {
      const dev = await discoverMfs100Service();
      setMfsInfo(dev);
      if (!dev) {
        setMfsError(
          'Mantra MFS100 Client Service (ports 8003/8004) nahi mili. Agar aapke paas MFS100 L0 hai to MFS100ClientService Windows par start karein.'
        );
        return;
      }
      if (!dev.ready) {
        setMfsError(
          `Service mili (${dev.baseUrl}), lekin scanner READY nahi hai (${dev.errorCode}: ${dev.errorDescription}). MFS100 USB cable check karein.`
        );
        return;
      }
      setMfsProof(`MFS100 READY at ${dev.baseUrl} • Serial: ${dev.serialNo || 'OK'} • ${dev.make} ${dev.model}`);
      onToast('MFS100 Local Client Service READY!');
    } finally {
      setMfsBusy(false);
    }
  };

  const handleCaptureEnrollMfs100 = async () => {
    setMfsBusy(true);
    setMfsError(null);
    setMfsProof(null);
    setMfsTestOutcome(null);
    try {
      let dev = mfsInfo;
      if (!dev || !dev.ready) {
        dev = await discoverMfs100Service();
        setMfsInfo(dev);
      }
      if (!dev || !dev.ready) {
        setMfsError(
          'Pehle Mantra MFS100 Client Service (8003/8004) start karein aur scanner USB plug karein.'
        );
        return;
      }

      onToast('MFS100 scanner light on — ab Admin ki finger scanner par rakhein...');
      const cap = await captureMfs100Finger(dev.baseUrl, mfsMinQuality, 15);
      if (cap.bitmapDataUrl) {
        setMfsPreviewImg(cap.bitmapDataUrl);
      }
      if (!cap.success) {
        setMfsError(`Capture Failed (${cap.errorCode}): ${cap.errorDescription}`);
        return;
      }

      const stamped = nowLabel();
      const email = auth.currentUser?.email || 'superadmin@onlineearning.cv';
      const entry: RegisteredMfs100Finger = {
        id: `MFS_${Date.now().toString(36)}`,
        label: `${cap.make} ${cap.model} (${cap.serialNo || 'USB'})`,
        fingerSlotLabel: mfsSlotLabel,
        serialNo: cap.serialNo || dev.serialNo || 'MFS100',
        make: cap.make,
        model: cap.model,
        isoTemplate: cap.isoTemplate,
        ansiTemplate: cap.ansiTemplate || undefined,
        previewPngDataUrl: cap.bitmapDataUrl,
        quality: cap.quality,
        nfiq: cap.nfiq,
        registeredByEmail: email,
        registeredAt: stamped,
        lastVerifiedAt: stamped,
      };

      const nextList = [entry, ...mfsFingers.filter((f) => f.fingerSlotLabel !== mfsSlotLabel)].slice(0, 6);
      await onSaveConfig({
        ...config,
        enforceOnLogin: true,
        requireMfs100Match: true,
        mfs100MinQuality: mfsMinQuality,
        mfs100Fingers: nextList,
        updatedAt: stamped,
        lastVerifiedAt: stamped,
        lastVerifiedDeviceSrno: entry.serialNo,
        lastVerifiedQuality: String(cap.quality),
      });

      setMfsProof(
        `✅ Finger Photo & ISO Template Saved! Slot: ${mfsSlotLabel} • Quality: ${cap.quality}% • NFIQ: ${cap.nfiq || '—'}`
      );
      onToast(`${mfsSlotLabel} captured & saved for 1:1 Wrong Finger blocking!`);
    } catch (err) {
      setMfsError(err instanceof Error ? err.message : 'MFS100 enroll fail ho gaya.');
    } finally {
      setMfsBusy(false);
    }
  };

  const handleTestVerifyMfs100 = async () => {
    setMfsBusy(true);
    setMfsError(null);
    setMfsTestOutcome(null);
    try {
      let dev = mfsInfo;
      if (!dev || !dev.ready) {
        dev = await discoverMfs100Service();
        setMfsInfo(dev);
      }
      if (!dev || !dev.ready) {
        setMfsError('MFS100 service READY nahi hai.');
        return;
      }

      onToast('Test Scan: Ab scanner par Right ya Wrong finger rakhkar test karein...');
      const cap = await captureMfs100Finger(dev.baseUrl, mfsMinQuality, 15);
      if (!cap.success) {
        setMfsError(`Test Capture Failed (${cap.errorCode}): ${cap.errorDescription}`);
        return;
      }

      const vr = await verifyAgainstSavedMfs100Fingers(dev.baseUrl, cap.isoTemplate, mfsFingers);
      setMfsTestOutcome({
        matched: vr.matched,
        imgUrl: cap.bitmapDataUrl,
        quality: cap.quality,
        message: vr.matched
          ? `✅ MATCHED! Yeh saved finger (${vr.matchedFinger?.fingerSlotLabel}) se 100% verify ho gayi.`
          : `❌ WRONG FINGER REJECTED! Yeh finger saved Admin ISO template se match nahi hui.`,
      });
    } finally {
      setMfsBusy(false);
    }
  };

  useEffect(() => {
    isWebAuthnSupported().then((cap) => {
      setPkStatus({ supported: cap.supported && cap.secureContext, platformAvailable: cap.platformAvailable });
    });
  }, []);

  const handleRegisterPasskey = async () => {
    setPkBusy(true);
    setPkError(null);
    setPkProof(null);
    try {
      const email = auth.currentUser?.email || 'superadmin@onlineearning.cv';
      const label = passkeyLabel.trim() || `Admin Finger (${currentHost})`;
      const entry = await registerAdminPasskey(email, label);
      const nextPasskeys = [entry, ...passkeys.filter((p) => p.rawIdB64 !== entry.rawIdB64)];
      await onSaveConfig({
        ...config,
        enforceOnLogin: true,
        requirePasskeyWithL1: true,
        passkeys: nextPasskeys,
        updatedAt: nowLabel(),
        lastVerifiedPasskeyLabel: entry.label,
      });
      setPasskeyLabel('');
      setPkProof(`Personal Passkey "${entry.label}" (${entry.rpId}) register & Double-Lock ON ho gaya!`);
      onToast(`Personal Passkey registered (${entry.rpId})!`);
    } catch (err) {
      setPkError(err instanceof Error ? err.message : 'Passkey registration failed.');
    } finally {
      setPkBusy(false);
    }
  };

  const handleTestPasskey = async () => {
    setPkBusy(true);
    setPkError(null);
    setPkProof(null);
    try {
      const res = await verifyAdminPasskey(passkeys);
      if (!res.ok || !res.matched) {
        setPkError(res.error || 'Passkey test failed.');
        return;
      }
      setPkProof(`Passkey "${res.matched.label}" 100% VERIFIED! Kisi aur ki finger ab reject hogi.`);
      onToast('Passkey verified cleanly!');
    } finally {
      setPkBusy(false);
    }
  };

  const handleDetectDevice = async () => {
    setProbing(true);
    setProbeError(null);
    setLastProof(null);
    try {
      const disc = await discoverRdService();
      const dev = disc.readyDevice || disc.notReadyDevice;
      if (!dev) {
        setDetected(null);
        setProbeError(
          'Koi Mantra / Morpho RD Service localhost ports (11100–11105) par nahi mili. Device USB lagakar RD Service start karein.'
        );
        return;
      }
      setDetected(dev);
      if (!deviceLabel.trim()) {
        setDeviceLabel(`${dev.vendor} ${dev.mi || 'L1'} Admin PC`);
      }
      if (dev.rdStatus !== 'READY') {
        setProbeError(
          `${dev.vendor} service detected at ${dev.baseUrl}, status: ${dev.rdStatus}. USB plug-in check karein.`
        );
      } else {
        onToast(`${dev.vendor} L1 device READY (${dev.baseUrl})`);
      }
    } finally {
      setProbing(false);
    }
  };

  const handleRegisterWithFinger = async () => {
    setCapturing(true);
    setProbeError(null);
    try {
      let dev = detected;
      if (!dev || dev.rdStatus !== 'READY') {
        const disc = await discoverRdService();
        dev = disc.readyDevice;
        setDetected(dev || disc.notReadyDevice);
      }
      if (!dev || dev.rdStatus !== 'READY') {
        setProbeError('Pehle Mantra ya Morpho L1 USB device READY state mein connect karein.');
        return;
      }

      onToast(`${dev.vendor} light on hui — ab apni finger scanner par rakhein...`);
      const cap = await captureRdFinger(dev);
      if (!cap.success) {
        setProbeError(`Finger Capture Failed (${cap.errCode}): ${cap.errInfo}`);
        return;
      }

      const d = cap.device;
      const serial = (d.srno || d.dc || '').trim();
      if (!serial) {
        setProbeError('Device Serial Number (srno/dc) capture XML mein nahi mila.');
        return;
      }

      const enrolledEmail = auth.currentUser?.email || 'superadmin@onlineearning.cv';
      const stamped = nowLabel();
      const chosenFinger = fingerSlotLabel.trim() || 'Right Thumb (Admin)';
      const newEntry: RegisteredL1Device = {
        id: `L1-${serial.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`,
        label: deviceLabel.trim() || `${d.vendor} ${d.mi || 'L1'}`,
        fingerSlotLabel: chosenFinger,
        srno: d.srno || serial,
        dc: d.dc || serial,
        dpId: d.dpId || d.vendor,
        mi: d.mi || 'L1',
        rdsId: d.rdsId || '',
        rdsVer: d.rdsVer || '',
        vendor: d.vendor,
        lastQuality: cap.qScore || 'OK',
        lastNmPoints: cap.nmPoints || '—',
        fTypeUsed: cap.fTypeUsed,
        lastPidDigest: cap.pidDigest,
        registeredByEmail: enrolledEmail,
        registeredAt: stamped,
        lastVerifiedAt: stamped,
      };

      const filteredExisting = config.devices.filter(
        (x) =>
          (x.srno || '').toUpperCase() !== newEntry.srno.toUpperCase() &&
          (x.dc || '').toUpperCase() !== newEntry.dc.toUpperCase()
      );

      await onSaveConfig({
        ...config,
        enforceOnLogin: true,
        devices: [newEntry, ...filteredExisting],
        updatedAt: stamped,
        lastVerifiedAt: stamped,
        lastVerifiedDeviceSrno: newEntry.srno,
        lastPidDigest: cap.pidDigest,
        lastVerifiedQuality: cap.qScore || 'OK',
        lastVerifiedNmPoints: cap.nmPoints || '—',
      });

      setDetected(d);
      setLastCapturedInfo({
        fingerSlotLabel: chosenFinger,
        quality: cap.qScore || 'OK',
        nmPoints: cap.nmPoints || '—',
        fTypeUsed: cap.fTypeUsed,
        pidDigest: cap.pidDigest,
        srno: newEntry.srno,
        dc: newEntry.dc,
        vendor: newEntry.vendor,
        mi: newEntry.mi,
        dpId: newEntry.dpId,
        rdsId: newEntry.rdsId,
        rdsVer: newEntry.rdsVer,
        capturedAt: stamped,
        email: enrolledEmail,
      });
      setLastProof(
        `Registered & Saved to Firestore! Serial: ${newEntry.srno} • Finger: ${chosenFinger} • Quality: ${cap.qScore || 'OK'} • Minutiae: ${cap.nmPoints || '—'}`
      );
      onToast(`${newEntry.vendor} L1 device Cloud Database mein register ho gaya!`);
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div className="rounded-xl border border-emerald-400/35 bg-[#060d1b] p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-emerald-300 flex items-center gap-2">
            <Fingerprint className="w-4 h-4" /> Mantra / Morpho L1 + Personal Passkey Lock
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Double Security: L1 Hardware Device Serial + Aapka Personal WebAuthn Passkey (Windows Hello / Phone Finger).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-sky-400/30 bg-[#030a17] font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={config.enforceOnLogin}
              disabled={config.devices.length === 0 && passkeys.length === 0 && mfsFingers.length === 0}
              onChange={(e) =>
                onSaveConfig({
                  ...config,
                  enforceOnLogin: e.target.checked,
                  updatedAt: nowLabel(),
                })
              }
            />
            <span>Enforce Lock on Login</span>
          </label>
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-emerald-400/40 bg-emerald-950/30 text-emerald-200 font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(config.requireMfs100Match ?? (mfsFingers.length > 0))}
              disabled={mfsFingers.length === 0}
              onChange={(e) =>
                onSaveConfig({
                  ...config,
                  requireMfs100Match: e.target.checked,
                  updatedAt: nowLabel(),
                })
              }
            />
            <span>MFS100 ISO 1:1 Match</span>
          </label>
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-violet-400/40 bg-[#0b0820] text-violet-200 font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(config.requirePasskeyWithL1)}
              disabled={passkeys.length === 0}
              onChange={(e) =>
                onSaveConfig({
                  ...config,
                  requirePasskeyWithL1: e.target.checked,
                  updatedAt: nowLabel(),
                })
              }
            />
            <span>Require Personal Passkey</span>
          </label>
        </div>
      </div>

      {/* OPTION 2: MANTRA MFS100 LOCAL CLIENT SERVICE (REAL PHOTO + ISO TEMPLATE 1:1 MATCH) */}
      <div className="rounded-xl border border-emerald-400/45 bg-emerald-950/20 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs sm:text-sm font-extrabold text-emerald-300 flex items-center gap-1.5">
              <Fingerprint className="w-4 h-4" /> Option 2 — Mantra MFS100 Local Finger Match (Finger Photo + Wrong Finger Block)
            </h4>
            <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
              Ports <span className="font-mono text-emerald-300">8003/8004</span> par chalne wali <b>MFS100ClientService</b> se asli finger photo (<b>BitmapData</b>) + <b>ISO Template</b> save karta hai aur login par <b>1:1 Verify</b> karke <b>Wrong Finger ko reject</b> karta hai.
            </p>
          </div>
          {mfsInfo && (
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                mfsInfo.ready
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                  : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
              }`}
            >
              {mfsInfo.ready ? `MFS100 READY (${mfsInfo.serialNo || 'USB'})` : `Not Ready (${mfsInfo.errorCode})`}
            </span>
          )}
        </div>

        <div className="grid sm:grid-cols-3 gap-2.5">
          <label className="block space-y-1">
            <span className="font-semibold text-slate-300">Admin Finger Slot</span>
            <select
              value={mfsSlotLabel}
              onChange={(e) => setMfsSlotLabel(e.target.value)}
              className="w-full px-3 py-2 rounded border border-emerald-400/30 bg-[#030a17] text-white"
            >
              <option value="Right Thumb (Admin)">Right Thumb (Admin)</option>
              <option value="Right Index Finger">Right Index Finger</option>
              <option value="Left Thumb (Admin)">Left Thumb (Admin)</option>
              <option value="Left Index Finger">Left Index Finger</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="font-semibold text-slate-300">Minimum Finger Quality ({mfsMinQuality}%)</span>
            <input
              type="number"
              min={25}
              max={95}
              value={mfsMinQuality}
              onChange={(e) => setMfsMinQuality(Math.max(25, Math.min(95, Number(e.target.value) || 50)))}
              onBlur={() => {
                if (mfsFingers.length > 0 && mfsMinQuality !== config.mfs100MinQuality) {
                  onSaveConfig({ ...config, mfs100MinQuality: mfsMinQuality, updatedAt: nowLabel() });
                }
              }}
              className="w-full px-3 py-2 rounded border border-emerald-400/30 bg-[#030a17] text-white font-mono"
            />
          </label>
          <div className="flex flex-wrap items-end gap-2">
            <button
              type="button"
              disabled={mfsBusy}
              onClick={handleDetectMfs100}
              className="px-3 py-2 rounded bg-[#0284C7] hover:bg-sky-500 disabled:opacity-50 text-white font-bold cursor-pointer"
            >
              1. Detect MFS100
            </button>
            <button
              type="button"
              disabled={mfsBusy}
              onClick={handleCaptureEnrollMfs100}
              className="px-3 py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold cursor-pointer"
            >
              {mfsBusy ? 'Scanning...' : '2. Capture & Save Finger'}
            </button>
          </div>
        </div>

        {mfsFingers.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={mfsBusy}
              onClick={handleTestVerifyMfs100}
              className="px-3.5 py-2 rounded border border-emerald-400/45 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Fingerprint className="w-3.5 h-3.5" />
              Test Live Match (Right vs Wrong Finger Check)
            </button>
          </div>
        )}

        {mfsError && (
          <div className="p-2.5 rounded border border-rose-500/40 bg-rose-950/35 text-rose-200 space-y-1">
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{mfsError}</span>
            </div>
            {window.location.protocol === 'https:' && (
              <div className="pl-6 text-[11px] text-amber-200">
                Live HTTPS site (`onlineearning.cv`) ke liye ek baar{' '}
                <a
                  href="https://localhost:8003/mfs100/info"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline text-sky-300 font-bold"
                >
                  https://localhost:8003/mfs100/info
                </a>{' '}
                open karke local SSL allow karein, aur check karein ki Windows Services me <b>Mantra MFS100 Client Service</b> chal rahi hai.
              </div>
            )}
          </div>
        )}

        {mfsProof && (
          <div className="p-2.5 rounded border border-emerald-500/40 bg-emerald-950/35 text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{mfsProof}</span>
          </div>
        )}

        {mfsPreviewImg && (
          <div className="rounded-lg border border-emerald-400/35 bg-[#030a17] p-3 flex items-center gap-3">
            <img
              src={mfsPreviewImg}
              alt="Enrolled Admin Finger"
              className="w-16 h-20 rounded-lg border border-emerald-400/45 object-contain bg-black shrink-0"
            />
            <div className="text-[11px] space-y-1">
              <div className="font-bold text-emerald-300">Captured Admin Finger Photo (Saved in DB)</div>
              <div className="text-slate-300">
                Slot: <strong>{mfsSlotLabel}</strong> • Min Quality: <strong>{mfsMinQuality}%</strong>
              </div>
            </div>
          </div>
        )}

        {mfsTestOutcome && (
          <div
            className={`rounded-lg border p-3 flex items-center gap-3 ${
              mfsTestOutcome.matched
                ? 'border-emerald-400/50 bg-emerald-950/35 text-emerald-200'
                : 'border-rose-500/50 bg-rose-950/40 text-rose-200'
            }`}
          >
            {mfsTestOutcome.imgUrl && (
              <img
                src={mfsTestOutcome.imgUrl}
                alt="Test Finger Scan"
                className="w-14 h-18 rounded border border-white/20 object-contain bg-black shrink-0"
              />
            )}
            <div className="text-xs font-bold space-y-0.5">
              <div>{mfsTestOutcome.message}</div>
              <div className="text-[11px] font-normal opacity-90">Live Scan Quality: {mfsTestOutcome.quality}%</div>
            </div>
          </div>
        )}

        {mfsFingers.length > 0 && (
          <div className="space-y-1.5">
            <div className="font-bold text-emerald-200 text-[11px]">
              Saved Admin Fingers with Photo &amp; ISO Template ({mfsFingers.length})
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              {mfsFingers.map((f) => (
                <div
                  key={f.id}
                  className="rounded-lg border border-emerald-400/25 bg-[#030a17] p-2.5 flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {f.previewPngDataUrl ? (
                      <img
                        src={f.previewPngDataUrl}
                        alt={f.fingerSlotLabel}
                        className="w-12 h-14 rounded border border-emerald-400/35 object-contain bg-black shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-14 rounded border border-emerald-400/25 bg-emerald-950/30 flex items-center justify-center shrink-0">
                        <Fingerprint className="w-6 h-6 text-emerald-400" />
                      </div>
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-bold text-white truncate">{f.fingerSlotLabel}</div>
                      <div className="text-[10px] font-mono text-emerald-300">
                        Quality: {f.quality}% {f.nfiq ? `• NFIQ: ${f.nfiq}` : ''} • SN: {f.serialNo}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        Saved: {f.registeredAt}
                        {f.lastVerifiedAt ? ` • Last Match: ${f.lastVerifiedAt}` : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const remaining = mfsFingers.filter((x) => x.id !== f.id);
                      onSaveConfig({
                        ...config,
                        requireMfs100Match: remaining.length > 0 ? config.requireMfs100Match : false,
                        enforceOnLogin:
                          remaining.length > 0 ||
                          config.devices.length > 0 ||
                          (passkeys.length > 0 && Boolean(config.requirePasskeyWithL1))
                            ? config.enforceOnLogin
                            : false,
                        mfs100Fingers: remaining,
                        updatedAt: nowLabel(),
                      });
                      onToast(`Removed saved finger ${f.fingerSlotLabel}`);
                    }}
                    className="px-2 py-1 rounded bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white font-bold cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Why Passkey Double-Lock Banner */}
      <div className="rounded-lg border border-violet-400/35 bg-violet-950/25 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-extrabold text-violet-300 flex items-center gap-1.5">
              <KeyRound className="w-4 h-4" /> Step A — Personal Biometric Passkey (Stops Any Other Finger!)
            </h4>
            <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
              STQC L1 scanners (Mantra/Morpho) UIDAI hardware chip ke andar finger encrypt karte hain, isliye bina paid Aadhaar API ke L1 akela finger match nahi karta. Yahan apna <b>Windows Hello Fingerprint / Phone Passkey</b> jodein — ab koi dusra vyakti aapke L1 device par finger lagakar bhi unlock nahi kar payega!
            </p>
          </div>
          {pkStatus && (
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                pkStatus.supported
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                  : 'bg-rose-500/15 text-rose-300 border border-rose-400/30'
              }`}
            >
              {pkStatus.supported
                ? pkStatus.platformAvailable
                  ? `Passkey Ready (${currentHost})`
                  : `WebAuthn Ready (${currentHost})`
                : 'Browser Unsupported'}
            </span>
          )}
        </div>

        <div className="grid sm:grid-cols-2 gap-2.5">
          <input
            value={passkeyLabel}
            onChange={(e) => setPasskeyLabel(e.target.value)}
            placeholder={`Passkey label (e.g. Sunny PC ${currentHost})`}
            className="w-full px-3 py-2 rounded border border-violet-400/30 bg-[#030a17] text-white"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pkBusy}
              onClick={handleRegisterPasskey}
              className="px-3.5 py-2 rounded bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {pkBusy ? 'Waiting for Biometric...' : 'Register My Passkey'}
            </button>
            {hostPasskeys.length > 0 && (
              <button
                type="button"
                disabled={pkBusy}
                onClick={handleTestPasskey}
                className="px-3 py-2 rounded border border-violet-400/40 hover:bg-violet-500/20 text-violet-200 font-bold cursor-pointer"
              >
                Test Passkey
              </button>
            )}
          </div>
        </div>

        {pkError && (
          <div className="p-2 rounded border border-rose-500/40 bg-rose-950/35 text-rose-200 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{pkError}</span>
          </div>
        )}
        {pkProof && (
          <div className="p-2 rounded border border-emerald-500/40 bg-emerald-950/35 text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{pkProof}</span>
          </div>
        )}

        {passkeys.length > 0 ? (
          <div className="space-y-1.5">
            <div className="font-bold text-slate-300 text-[11px]">
              Saved Personal Passkeys ({passkeys.length}) — Current domain: <span className="text-violet-300">{currentHost}</span>
            </div>
            {passkeys.map((pk) => {
              const isCurrentHost = !pk.rpId || pk.rpId === currentHost;
              return (
                <div
                  key={pk.id}
                  className="rounded-lg border border-violet-400/25 bg-[#030a17] p-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <div className="font-bold text-white flex items-center gap-2">
                      <span>{pk.label}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          isCurrentHost
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        Domain: {pk.rpId || 'any'} {isCurrentHost ? '(Active Here)' : '(Other Domain)'}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Registered: {pk.registeredAt}
                      {pk.lastVerifiedAt ? ` • Last Verified: ${pk.lastVerifiedAt}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const remaining = passkeys.filter((x) => x.id !== pk.id);
                      onSaveConfig({
                        ...config,
                        requirePasskeyWithL1: remaining.length > 0 ? config.requirePasskeyWithL1 : false,
                        enforceOnLogin:
                          config.devices.length > 0 || remaining.length > 0 ? config.enforceOnLogin : false,
                        passkeys: remaining,
                        updatedAt: nowLabel(),
                      });
                      onToast(`Removed Passkey ${pk.label}`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-2.5 rounded border border-dashed border-violet-400/25 text-slate-400 text-[11px]">
            Abhi koi Personal Passkey saved nahi hai. Upar "Register My Passkey" dabakar Windows Hello Fingerprint / PIN ya Phone Passkey add karein. (Note: Agar aap localhost aur onlineearning.cv dono use karte hain to dono par ek-ek Passkey add kar sakte hain.)
          </div>
        )}
      </div>

      <div className="pt-1 border-t border-slate-800 space-y-3">
        <div className="font-extrabold text-sky-300 text-xs flex items-center gap-1.5">
          <Usb className="w-3.5 h-3.5" /> Step B — Mantra / Morpho L1 Hardware &amp; Admin Finger Capture (127.0.0.1:11100–11105)
        </div>

      <div className="grid sm:grid-cols-3 gap-3">
        <label className="block space-y-1">
          <span className="font-semibold text-slate-300">Device Nickname (Label)</span>
          <input
            value={deviceLabel}
            onChange={(e) => setDeviceLabel(e.target.value)}
            placeholder="e.g. Sunny PC Mantra L1"
            className="w-full px-3 py-2 rounded border border-sky-400/25 bg-[#030a17] text-white"
          />
        </label>
        <label className="block space-y-1">
          <span className="font-semibold text-slate-300">Admin Finger Slot</span>
          <select
            value={fingerSlotLabel}
            onChange={(e) => setFingerSlotLabel(e.target.value)}
            className="w-full px-3 py-2 rounded border border-sky-400/25 bg-[#030a17] text-white"
          >
            <option value="Right Thumb (Admin)">Right Thumb (Admin)</option>
            <option value="Right Index Finger">Right Index Finger</option>
            <option value="Left Thumb (Admin)">Left Thumb (Admin)</option>
            <option value="Left Index Finger">Left Index Finger</option>
            <option value="Custom Admin Finger">Custom Admin Finger</option>
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <button
            type="button"
            disabled={probing || capturing}
            onClick={handleDetectDevice}
            className="px-3.5 py-2 rounded bg-[#0284C7] hover:bg-sky-500 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Usb className="w-3.5 h-3.5" />
            {probing ? 'Scanning Ports...' : '1. Detect L1'}
          </button>
          <button
            type="button"
            disabled={capturing || probing}
            onClick={handleRegisterWithFinger}
            className="px-3.5 py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Fingerprint className="w-3.5 h-3.5" />
            {capturing ? 'Scan Finger Now...' : '2. Capture Finger & Save DB'}
          </button>
        </div>
      </div>

      {lastCapturedInfo && (
        <div className="rounded-xl border border-emerald-400/40 bg-emerald-950/25 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-11 h-11 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300">
                <Fingerprint className="w-7 h-7" />
              </div>
              <div>
                <div className="font-extrabold text-emerald-300 text-xs">
                  Admin Finger Captured (L1 Telemetry Preview)
                </div>
                <div className="text-[11px] text-slate-300">
                  Enrolled Finger: <strong className="text-white">{lastCapturedInfo.fingerSlotLabel}</strong> • {lastCapturedInfo.capturedAt}
                </div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-300 font-bold text-[10px]">
              STQC L1 Hardware Proof Saved
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
            <div className="rounded border border-emerald-500/25 bg-[#030a17] p-2">
              <span className="text-slate-400 block text-[10px]">Finger Quality</span>
              <span className="text-emerald-300 font-bold">{lastCapturedInfo.quality}%</span>
            </div>
            <div className="rounded border border-emerald-500/25 bg-[#030a17] p-2">
              <span className="text-slate-400 block text-[10px]">Minutiae Points</span>
              <span className="text-white font-bold">{lastCapturedInfo.nmPoints}</span>
            </div>
            <div className="rounded border border-emerald-500/25 bg-[#030a17] p-2">
              <span className="text-slate-400 block text-[10px]">PID Format</span>
              <span className="text-sky-300 font-bold">fType={lastCapturedInfo.fTypeUsed}</span>
            </div>
            <div className="rounded border border-emerald-500/25 bg-[#030a17] p-2">
              <span className="text-slate-400 block text-[10px]">Scanner</span>
              <span className="text-white font-bold">{lastCapturedInfo.vendor} {lastCapturedInfo.mi}</span>
            </div>
          </div>

          <div className="rounded border border-emerald-500/20 bg-[#030a17] px-3 py-2 text-[10px] font-mono text-slate-300 space-y-0.5 break-all">
            <div>Hardware Serial: <span className="text-sky-300">{lastCapturedInfo.srno}</span> • DC: {lastCapturedInfo.dc}</div>
            <div>RD Service: {lastCapturedInfo.rdsId || '—'} ({lastCapturedInfo.rdsVer || '—'}) • Provider: {lastCapturedInfo.dpId}</div>
            <div>PID Proof Digest: <span className="text-emerald-300">{lastCapturedInfo.pidDigest}</span></div>
            <div>Enrolled By: {lastCapturedInfo.email}</div>
          </div>

          <div className="rounded border border-amber-400/30 bg-amber-950/20 p-2 text-[11px] text-amber-200 leading-relaxed">
            <strong>Important (L1 Privacy Lock):</strong> Mantra/Morpho L1 hardware UIDAI keys ke andar finger image (BMP) aur raw ISO template lock rakhta hai, isliye browser par photo ya 50% local finger similarity check L1 scan se impossible hai. Dusre logo ki finger rokne ke liye upar <strong>Step A (Personal Passkey)</strong> zaroor register karein!
          </div>
        </div>
      )}

      {detected && (
        <div className="rounded-lg border border-sky-400/30 bg-[#030a17] p-3 grid sm:grid-cols-3 gap-2 font-mono text-[11px]">
          <div>
            <span className="text-slate-400 block">RD Service Endpoint</span>
            <span className={detected.rdStatus === 'READY' ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>
              {detected.baseUrl} ({detected.rdStatus})
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Vendor / Model</span>
            <span className="text-white font-bold">
              {detected.vendor} • {detected.mi || '—'} ({detected.dpId || '—'})
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Hardware Serial (srno)</span>
            <span className="text-sky-300 font-bold break-all">
              {detected.srno || detected.dc || 'N/A'}
            </span>
          </div>
        </div>
      )}

      {probeError && (
        <div className="p-2.5 rounded border border-rose-500/40 bg-rose-950/35 text-rose-200 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{probeError}</span>
        </div>
      )}

      {lastProof && (
        <div className="p-2.5 rounded border border-emerald-500/40 bg-emerald-950/35 text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{lastProof}</span>
        </div>
      )}

      <div className="space-y-2">
        <div className="font-bold text-slate-300 flex flex-wrap items-center justify-between gap-2">
          <span>Saved Admin Finger &amp; L1 Devices in Database ({config.devices.length})</span>
          {config.lastVerifiedAt && (
            <span className="text-[10px] font-mono text-emerald-300">
              Last Login Unlock: {config.lastVerifiedAt}
              {config.lastVerifiedPasskeyLabel ? ` • Passkey: ${config.lastVerifiedPasskeyLabel}` : ''}
              {config.lastVerifiedQuality ? ` • Quality: ${config.lastVerifiedQuality}%` : ''}
            </span>
          )}
        </div>
        {config.devices.length === 0 ? (
          <div className="p-3 rounded border border-dashed border-sky-400/25 text-slate-400 text-center">
            Abhi koi Mantra ya Morpho L1 device database mein register nahi hai. Upar steps 1 &amp; 2 follow karein.
          </div>
        ) : (
          <div className="space-y-2">
            {config.devices.map((d) => (
              <div
                key={d.id}
                className="rounded-lg border border-sky-400/20 bg-[#030a17] p-3 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="space-y-1">
                  <div className="font-bold text-white flex flex-wrap items-center gap-2">
                    <span>{d.label}</span>
                    {d.fingerSlotLabel && (
                      <span className="px-2 py-0.5 rounded bg-violet-500/20 text-violet-200 text-[10px] font-bold">
                        {d.fingerSlotLabel}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-bold">
                      {d.vendor} • {d.mi}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-sky-300">
                    Serial: {d.srno} • DC: {d.dc}
                  </div>
                  <div className="text-[10px] font-mono text-slate-300 flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>Quality: {d.lastQuality || '—'}%</span>
                    <span>Minutiae: {d.lastNmPoints || '—'}</span>
                    <span>Format: fType={d.fTypeUsed || '2'}</span>
                    {d.lastPidDigest && <span>Proof: {d.lastPidDigest}</span>}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Registered: {d.registeredAt}
                    {d.registeredByEmail ? ` (${d.registeredByEmail})` : ''}
                    {d.lastVerifiedAt ? ` • Last Scan: ${d.lastVerifiedAt}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const remaining = config.devices.filter((x) => x.id !== d.id);
                    onSaveConfig({
                      ...config,
                      enforceOnLogin:
                        remaining.length > 0 || (passkeys.length > 0 && Boolean(config.requirePasskeyWithL1))
                          ? config.enforceOnLogin
                          : false,
                      devices: remaining,
                      updatedAt: nowLabel(),
                    });
                    onToast(`Removed L1 device ${d.label}`);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white font-bold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      </div>
    </div>
  );
};
