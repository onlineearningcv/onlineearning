import React, { useState } from 'react';
import {
  CheckCircle2,
  Fingerprint,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Usb,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  captureMantraL0RdFinger,
  discoverMantraL0RdService,
  type MantraL0RdDeviceDetails,
} from '../services/mantraL0RdService';
import {
  captureMfs100Finger,
  discoverMfs100Service,
  verifyAgainstSavedMfs100Fingers,
  type Mfs100DeviceInfo,
} from '../services/mfs100Service';
import { nowLabel } from '../store/portalStore';
import type {
  AdminBiometricConfig,
  RegisteredMantraL0Device,
  RegisteredMfs100Finger,
} from '../types';

function maskSerial(raw: string): string {
  const s = (raw || '').trim();
  if (s.length <= 4) return s || '—';
  return `${'•'.repeat(Math.max(4, s.length - 4))}${s.slice(-4)}`;
}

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
  const mfsFingers = config.mfs100Fingers || [];
  const devices = config.devices || [];

  // MFS100 Local Client Service (Ports 8003/8004 — Finger Photo + 1:1 ISO Wrong-Finger Reject)
  const [mfsBusy, setMfsBusy] = useState(false);
  const [mfsInfo, setMfsInfo] = useState<Mfs100DeviceInfo | null>(null);
  const [mfsError, setMfsError] = useState<string | null>(null);
  const [mfsProof, setMfsProof] = useState<string | null>(null);
  const [mfsPreviewImg, setMfsPreviewImg] = useState<string | null>(null);
  const [mfsSlotLabel, setMfsSlotLabel] = useState('Right Thumb (Admin)');
  const [mfsMinQuality, setMfsMinQuality] = useState(config.mfs100MinQuality ?? 50);
  const [mfsTestOutcome, setMfsTestOutcome] = useState<{
    matched: boolean;
    imgUrl?: string;
    quality: number;
    message: string;
  } | null>(null);

  // Mantra L0 RD Service (Ports 11100–11105 — Hardware Register Fallback)
  const [rdProbing, setRdProbing] = useState(false);
  const [rdCapturing, setRdCapturing] = useState(false);
  const [detectedRd, setDetectedRd] = useState<MantraL0RdDeviceDetails | null>(null);
  const [rdError, setRdError] = useState<string | null>(null);
  const [rdProof, setRdProof] = useState<string | null>(null);
  const [deviceLabel, setDeviceLabel] = useState('Mantra MFS100 L0 Admin PC');
  const [rdSlotLabel, setRdSlotLabel] = useState('Right Thumb (Admin)');

  const handleDetectMfs100 = async () => {
    setMfsBusy(true);
    setMfsError(null);
    setMfsProof(null);
    try {
      const dev = await discoverMfs100Service();
      setMfsInfo(dev);
      if (!dev) {
        setMfsError(
          'Mantra MFS100 Client Service (ports 8003/8004) nahi mili. MFS100ClientService Windows par start karein (ya niche Mantra L0 RD Service 11100 use karein).'
        );
        return;
      }
      if (!dev.ready) {
        setMfsError(
          `Service mili (${dev.baseUrl}), lekin scanner READY nahi hai (${dev.errorCode}: ${dev.errorDescription}). MFS100 USB cable check karein.`
        );
        return;
      }
      setMfsProof(
        `MFS100 READY at ${dev.baseUrl} • Serial: ${dev.serialNo || 'OK'} • ${dev.make} ${dev.model}`
      );
      onToast('Mantra MFS100 Client Service READY!');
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
          'Pehle Mantra MFS100 Client Service (8003/8004) start karein aur MFS100 scanner USB plug karein.'
        );
        return;
      }

      onToast('MFS100 light ON hui — ab apni Admin finger scanner par rakhein...');
      const cap = await captureMfs100Finger(dev.baseUrl, mfsMinQuality, 15);
      if (cap.bitmapDataUrl) {
        setMfsPreviewImg(cap.bitmapDataUrl);
      }
      if (!cap.success) {
        setMfsError(`Capture Failed (${cap.errorCode}): ${cap.errorDescription}`);
        return;
      }

      const stamped = nowLabel();
      const email = auth.currentUser?.email || 'sunnyroy121521@gmail.com';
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
        `✅ MFS100 Finger Photo & ISO Template Saved! Slot: ${mfsSlotLabel} • Quality: ${cap.quality}% • NFIQ: ${cap.nfiq || '—'}`
      );
      onToast(`${mfsSlotLabel} captured & saved for 1:1 Wrong-Finger blocking!`);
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
          : '❌ WRONG FINGER REJECTED! Yeh finger saved Admin ISO template se match nahi hui.',
      });
    } finally {
      setMfsBusy(false);
    }
  };

  const handleDetectRdL0 = async () => {
    setRdProbing(true);
    setRdError(null);
    setRdProof(null);
    try {
      const disc = await discoverMantraL0RdService();
      const dev = disc.readyDevice || disc.notReadyDevice;
      if (!dev) {
        setDetectedRd(null);
        setRdError(
          'Mantra L0 RD Service localhost ports (11100–11105) par nahi mili. USB plug lagakar Mantra L0 RD Service start karein.'
        );
        return;
      }
      setDetectedRd(dev);
      if (dev.rdStatus !== 'READY') {
        setRdError(
          `${dev.vendor} service mili (${dev.baseUrl}), status: ${dev.rdStatus}. Scanner USB check karein.`
        );
      } else {
        setRdProof(`${dev.vendor} READY at ${dev.baseUrl} • Serial: ${dev.srno || dev.dc || 'OK'}`);
        onToast(`${dev.vendor} READY (${dev.baseUrl})`);
      }
    } finally {
      setRdProbing(false);
    }
  };

  const handleRegisterRdL0 = async () => {
    setRdCapturing(true);
    setRdError(null);
    setRdProof(null);
    try {
      let dev = detectedRd;
      if (!dev || dev.rdStatus !== 'READY') {
        const disc = await discoverMantraL0RdService();
        dev = disc.readyDevice;
        setDetectedRd(dev || disc.notReadyDevice);
      }
      if (!dev || dev.rdStatus !== 'READY') {
        setRdError('Pehle Mantra MFS100 L0 USB device READY state mein connect karein.');
        return;
      }

      onToast(`${dev.vendor} light ON hui — ab finger scanner par rakhein...`);
      const cap = await captureMantraL0RdFinger(dev);
      if (!cap.success) {
        setRdError(`Capture Failed (${cap.errCode}): ${cap.errInfo}`);
        return;
      }

      const d = cap.device;
      const serial = (d.srno || d.dc || '').trim();
      if (!serial) {
        setRdError('Device Serial Number (srno/dc) capture XML mein nahi mila.');
        return;
      }

      const email = auth.currentUser?.email || 'sunnyroy121521@gmail.com';
      const stamped = nowLabel();
      const newEntry: RegisteredMantraL0Device = {
        id: `MANTRA_L0_${serial.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`,
        label: deviceLabel.trim() || `${d.vendor} (${serial})`,
        fingerSlotLabel: rdSlotLabel,
        srno: d.srno || serial,
        dc: d.dc || serial,
        dpId: d.dpId || 'MANTRA',
        mi: d.mi || 'MFS100',
        rdsId: d.rdsId || 'MANTRA.L0',
        rdsVer: d.rdsVer || '1.0',
        vendor: d.vendor,
        lastQuality: cap.qScore || 'OK',
        lastNmPoints: cap.nmPoints || '—',
        fTypeUsed: cap.fTypeUsed,
        lastPidDigest: cap.pidDigest,
        registeredByEmail: email,
        registeredAt: stamped,
        lastVerifiedAt: stamped,
      };

      const filtered = devices.filter(
        (x) =>
          (x.srno || '').toUpperCase() !== newEntry.srno.toUpperCase() &&
          (x.dc || '').toUpperCase() !== newEntry.dc.toUpperCase()
      );

      await onSaveConfig({
        ...config,
        enforceOnLogin: true,
        devices: [newEntry, ...filtered],
        updatedAt: stamped,
        lastVerifiedAt: stamped,
        lastVerifiedDeviceSrno: newEntry.srno,
        lastPidDigest: cap.pidDigest,
        lastVerifiedQuality: cap.qScore || 'OK',
        lastVerifiedNmPoints: cap.nmPoints || '—',
      });

      setDetectedRd(d);
      setRdProof(
        `✅ Mantra L0 Hardware Registered! Serial: ${newEntry.srno} • Quality: ${cap.qScore || 'OK'} • Minutiae: ${cap.nmPoints || '—'}`
      );
      onToast(`${newEntry.vendor} device Cloud Database mein register ho gaya!`);
    } catch (err) {
      setRdError(err instanceof Error ? err.message : 'Mantra L0 registration fail hua.');
    } finally {
      setRdCapturing(false);
    }
  };

  return (
    <div className="rounded-xl border border-emerald-400/35 bg-[#060d1b] p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-emerald-300 flex items-center gap-2">
            <Fingerprint className="w-4 h-4" /> Mantra L0 (MFS100) Biometric Lock Setup
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Localhost aur live website dono ke liye Mantra MFS100 L0 biometric verification setup aur 1:1 finger match.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-sky-400/30 bg-[#030a17] font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={config.enforceOnLogin}
              disabled={devices.length === 0 && mfsFingers.length === 0}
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
              checked={Boolean(config.requireMfs100Match ?? mfsFingers.length > 0)}
              disabled={mfsFingers.length === 0}
              onChange={(e) =>
                onSaveConfig({
                  ...config,
                  requireMfs100Match: e.target.checked,
                  updatedAt: nowLabel(),
                })
              }
            />
            <span>Strict 1:1 MFS100 Match</span>
          </label>
        </div>
      </div>

      {/* SECTION 1: MANTRA MFS100 LOCAL CLIENT SERVICE (8003/8004 — FINGER PHOTO + 1:1 MATCH) */}
      <div className="rounded-xl border border-emerald-400/45 bg-emerald-950/20 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs sm:text-sm font-extrabold text-emerald-300 flex items-center gap-1.5">
              <Fingerprint className="w-4 h-4" /> Mantra MFS100 L0 Local Client (Finger Photo + Wrong-Finger Block)
            </h4>
            <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
              Ports <span className="font-mono text-emerald-300">8003/8004</span> par chalne wali{' '}
              <b>MFS100ClientService</b> se finger photo (<b>BitmapData</b>) + <b>ISO Template</b> save karta hai aur login par{' '}
              <b>1:1 Verify</b> karke <b>Wrong Finger ko reject</b> karta hai.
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
            {typeof window !== 'undefined' && window.location.protocol === 'https:' && (
              <div className="pl-6 text-[11px] text-amber-200">
                Live HTTPS website par{' '}
                <a
                  href="https://localhost:8003/mfs100/info"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline text-sky-300 font-bold"
                >
                  https://localhost:8003/mfs100/info
                </a>{' '}
                open karke local SSL certificate allow karein.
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
              <div className="text-[11px] font-normal opacity-90">
                Live Scan Quality: {mfsTestOutcome.quality}%
              </div>
            </div>
          </div>
        )}

        {mfsFingers.length > 0 && (
          <div className="space-y-1.5">
            <div className="font-bold text-emerald-200 text-[11px]">
              Saved Admin MFS100 Fingers ({mfsFingers.length})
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
                      <div className="text-[10px] text-emerald-300 font-mono">
                        Quality: {f.quality}% • Serial: {maskSerial(f.serialNo)}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        Saved: {f.registeredAt}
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
                          remaining.length > 0 || devices.length > 0 ? config.enforceOnLogin : false,
                        mfs100Fingers: remaining,
                        updatedAt: nowLabel(),
                      });
                      onToast(`Removed ${f.fingerSlotLabel}`);
                    }}
                    className="p-1.5 rounded border border-rose-500/40 bg-rose-600/15 hover:bg-rose-600 text-rose-300 hover:text-white cursor-pointer shrink-0"
                    title="Delete saved finger"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* SECTION 2: MANTRA L0 RD SERVICE (PORTS 11100–11105) */}
      <div className="rounded-xl border border-sky-400/35 bg-[#030a17] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs sm:text-sm font-extrabold text-sky-300 flex items-center gap-1.5">
              <Usb className="w-4 h-4" /> Mantra L0 RD Service (Ports 11100–11105)
            </h4>
            <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
              Agar aapke PC par sirf <b>Mantra MFS100 L0 RD Service</b> (11100) chal rahi hai to yahan se MFS100 hardware register karein. Wrong-finger rejection ke liye upar MFS100ClientService (8003/8004) bhi chalu rakhein.
            </p>
          </div>
          {detectedRd && (
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                detectedRd.rdStatus === 'READY'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                  : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
              }`}
            >
              {detectedRd.vendor} • {detectedRd.rdStatus}
            </span>
          )}
        </div>

        <div className="grid sm:grid-cols-3 gap-2.5">
          <label className="block space-y-1">
            <span className="font-semibold text-slate-300">Device Label</span>
            <input
              type="text"
              value={deviceLabel}
              onChange={(e) => setDeviceLabel(e.target.value)}
              className="w-full px-3 py-2 rounded border border-sky-400/25 bg-[#060d1b] text-white"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-semibold text-slate-300">Finger Slot Label</span>
            <select
              value={rdSlotLabel}
              onChange={(e) => setRdSlotLabel(e.target.value)}
              className="w-full px-3 py-2 rounded border border-sky-400/25 bg-[#060d1b] text-white"
            >
              <option value="Right Thumb (Admin)">Right Thumb (Admin)</option>
              <option value="Right Index Finger">Right Index Finger</option>
              <option value="Left Thumb (Admin)">Left Thumb (Admin)</option>
              <option value="Left Index Finger">Left Index Finger</option>
            </select>
          </label>
          <div className="flex flex-wrap items-end gap-2">
            <button
              type="button"
              disabled={rdProbing || rdCapturing}
              onClick={handleDetectRdL0}
              className="px-3 py-2 rounded bg-[#0284C7] hover:bg-sky-500 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {rdProbing && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              1. Detect L0 RD
            </button>
            <button
              type="button"
              disabled={rdProbing || rdCapturing}
              onClick={handleRegisterRdL0}
              className="px-3 py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold cursor-pointer"
            >
              {rdCapturing ? 'Scanning...' : '2. Scan & Save L0'}
            </button>
          </div>
        </div>

        {rdError && (
          <div className="p-2.5 rounded border border-rose-500/40 bg-rose-950/35 text-rose-200 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{rdError}</span>
          </div>
        )}

        {rdProof && (
          <div className="p-2.5 rounded border border-emerald-500/40 bg-emerald-950/35 text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{rdProof}</span>
          </div>
        )}

        {devices.length > 0 && (
          <div className="space-y-1.5">
            <div className="font-bold text-sky-200 text-[11px]">
              Registered Mantra L0 RD Devices ({devices.length})
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              {devices.map((d) => (
                <div
                  key={d.id}
                  className="rounded-lg border border-sky-400/25 bg-[#060d1b] p-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-bold text-white truncate">{d.label}</div>
                    <div className="text-[10px] text-sky-300 font-mono">
                      SRNO: {maskSerial(d.srno)} • MI: {d.mi || 'MFS100'}
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {d.fingerSlotLabel || 'Admin'} • Quality: {d.lastQuality || 'OK'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const remaining = devices.filter((x) => x.id !== d.id);
                      onSaveConfig({
                        ...config,
                        enforceOnLogin:
                          remaining.length > 0 || mfsFingers.length > 0 ? config.enforceOnLogin : false,
                        devices: remaining,
                        updatedAt: nowLabel(),
                      });
                      onToast(`Removed ${d.label}`);
                    }}
                    className="p-1.5 rounded border border-rose-500/40 bg-rose-600/15 hover:bg-rose-600 text-rose-300 hover:text-white cursor-pointer shrink-0"
                    title="Delete registered L0 device"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
