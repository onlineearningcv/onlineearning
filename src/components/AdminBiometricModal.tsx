import React, { useState } from 'react';
import {
  CheckCircle2,
  Fingerprint,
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
import type { AdminBiometricConfig, RegisteredL1Device } from '../types';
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
  onUnlock: (device: RegisteredL1Device, pidDigest: string) => Promise<void> | void;
  onLogout: () => void;
}

export const AdminBiometricGate: React.FC<AdminBiometricGateProps> = ({
  adminEmail,
  config,
  onUnlock,
  onLogout,
}) => {
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState(
    'Connect your registered Mantra / Morpho L1 RD Service USB device and tap Scan Finger.'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [detected, setDetected] = useState<RdDeviceDetails | null>(null);

  const handleScanUnlock = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg('Scanning localhost RD Service ports (11100–11105)...');
    try {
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
        `${dev.vendor} (${dev.mi || 'L1'}) ready! Ab device ki RED light par finger rakhein...`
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
        `Verified ${verifiedDev.label} (Quality: ${cap.qScore || 'OK'}). Unlocking Admin Command Center...`
      );
      await onUnlock(verifiedDev, cap.pidDigest);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'L1 Biometric scan failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#030a17] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-emerald-400/35 bg-[#060d1b] p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center text-emerald-400">
              <Fingerprint className="w-7 h-7" />
            </div>
            <div>
              <h1 className="font-display text-lg font-extrabold text-white">
                Admin L1 Biometric Lock
              </h1>
              <p className="text-xs text-slate-400 truncate max-w-[230px]">{adminEmail}</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[10px] font-bold">
            <Lock className="w-3 h-3" /> LOCKED
          </span>
        </div>

        <div className="rounded-lg border border-sky-400/20 bg-[#030a17] p-3 space-y-2 text-xs">
          <div className="text-[11px] font-bold text-sky-300 uppercase tracking-wider">
            Registered Admin L1 Hardware ({config.devices.length})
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
                Scanning Finger on L1 Device...
              </>
            ) : (
              <>
                <Fingerprint className="w-4 h-4" />
                Scan Finger &amp; Unlock Admin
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
  const [probing, setProbing] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [detected, setDetected] = useState<RdDeviceDetails | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [deviceLabel, setDeviceLabel] = useState('');
  const [lastProof, setLastProof] = useState<string | null>(null);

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

      const newEntry: RegisteredL1Device = {
        id: `L1-${serial.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`,
        label: deviceLabel.trim() || `${d.vendor} ${d.mi || 'L1'}`,
        srno: d.srno || serial,
        dc: d.dc || serial,
        dpId: d.dpId || d.vendor,
        mi: d.mi || 'L1',
        rdsId: d.rdsId || '',
        rdsVer: d.rdsVer || '',
        vendor: d.vendor,
        lastQuality: cap.qScore || 'OK',
        registeredAt: nowLabel(),
        lastVerifiedAt: nowLabel(),
      };

      const filteredExisting = config.devices.filter(
        (x) =>
          (x.srno || '').toUpperCase() !== newEntry.srno.toUpperCase() &&
          (x.dc || '').toUpperCase() !== newEntry.dc.toUpperCase()
      );

      await onSaveConfig({
        enforceOnLogin: true,
        devices: [newEntry, ...filteredExisting],
        updatedAt: nowLabel(),
        lastVerifiedAt: nowLabel(),
        lastVerifiedDeviceSrno: newEntry.srno,
      });

      setDetected(d);
      setLastProof(
        `Registered & Saved to Firestore! Serial: ${newEntry.srno} • Quality: ${cap.qScore || 'OK'} • Digest: ${cap.pidDigest}`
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
            <Fingerprint className="w-4 h-4" /> Mantra / Morpho L1 Biometric Admin Lock
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Localhost RD Service (127.0.0.1:11100–11105) se apni L1 device ka exact Serial Number &amp; live finger proof Cloud Firestore mein save karein.
          </p>
        </div>
        <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-sky-400/30 bg-[#030a17] font-bold cursor-pointer">
          <input
            type="checkbox"
            checked={config.enforceOnLogin}
            disabled={config.devices.length === 0}
            onChange={(e) =>
              onSaveConfig({
                ...config,
                enforceOnLogin: e.target.checked,
                updatedAt: nowLabel(),
              })
            }
          />
          <span>Enforce L1 Scan on Login</span>
        </label>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block space-y-1">
          <span className="font-semibold text-slate-300">Device Nickname (Label)</span>
          <input
            value={deviceLabel}
            onChange={(e) => setDeviceLabel(e.target.value)}
            placeholder="e.g. Sunny PC Mantra L1"
            className="w-full px-3 py-2 rounded border border-sky-400/25 bg-[#030a17] text-white"
          />
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <button
            type="button"
            disabled={probing || capturing}
            onClick={handleDetectDevice}
            className="px-3.5 py-2 rounded bg-[#0284C7] hover:bg-sky-500 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Usb className="w-3.5 h-3.5" />
            {probing ? 'Scanning Ports...' : '1. Detect Localhost L1'}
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
        <div className="font-bold text-slate-300">
          Saved L1 Devices in Database ({config.devices.length})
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
                <div className="space-y-0.5">
                  <div className="font-bold text-white flex items-center gap-2">
                    <span>{d.label}</span>
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-bold">
                      {d.vendor} • {d.mi}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-sky-300">
                    Serial: {d.srno} • DC: {d.dc}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Registered: {d.registeredAt}
                    {d.lastVerifiedAt ? ` • Last Scan: ${d.lastVerifiedAt}` : ''}
                    {d.lastQuality ? ` • Quality: ${d.lastQuality}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const remaining = config.devices.filter((x) => x.id !== d.id);
                    onSaveConfig({
                      ...config,
                      enforceOnLogin: remaining.length > 0 ? config.enforceOnLogin : false,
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
  );
};
