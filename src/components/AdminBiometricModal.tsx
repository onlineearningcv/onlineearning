import React, { useState } from 'react';
import {
  CheckCircle2,
  Fingerprint,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  captureMfs100Finger,
  compareAlignedFingerImages,
  discoverMfs100Service,
  verifyAgainstSavedMfs100Fingers,
  verifyMfs100Template,
  type Mfs100DeviceInfo,
  type Mfs100ThreeShotMatchResult,
} from '../services/mfs100Service';
import { nowLabel } from '../store/portalStore';
import type {
  AdminBiometricConfig,
  Mfs100FingerSample,
  RegisteredMfs100Finger,
} from '../types';

function maskSerial(raw: string): string {
  const s = (raw || '').trim();
  if (s.length <= 4) return s || '—';
  return `${'•'.repeat(Math.max(4, s.length - 4))}${s.slice(-4)}`;
}

const SHOT_GUIDES: Record<1 | 2 | 3, { title: string; subtitle: string }> = {
  1: {
    title: 'Shot 1/3: Seedha Finger Rakhein',
    subtitle: 'Apni finger MFS100 sensor ke bilkul beech me seedha rakhein (Auto BG Remove + Align).',
  },
  2: {
    title: 'Shot 2/3: Halka Angle Badalkar Rakhein',
    subtitle: 'Wahi finger uthakar thoda angle badalkar dubara rakhein — Shot 1 se same-finger check hoga.',
  },
  3: {
    title: 'Shot 3/3: Final Confirm Press Karein',
    subtitle: 'Teesri baar confirm scan karein taaki 3-shot image + ISO template save ho sake.',
  },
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
  const mfsFingers = config.mfs100Fingers || [];

  const [mfsBusy, setMfsBusy] = useState(false);
  const [mfsInfo, setMfsInfo] = useState<Mfs100DeviceInfo | null>(null);
  const [mfsError, setMfsError] = useState<string | null>(null);
  const [mfsProof, setMfsProof] = useState<string | null>(null);
  const [mfsSlotLabel, setMfsSlotLabel] = useState('Right Thumb (Admin)');

  // 3-shot enrollment buffer (same finger captured 3 times, BG removed + Auto-Aligned)
  const [enrolledShots, setEnrolledShots] = useState<Mfs100FingerSample[]>([]);
  const [lastSerial, setLastSerial] = useState('');
  const [lastMake, setLastMake] = useState('Mantra');
  const [lastModel, setLastModel] = useState('MFS100');

  // Test live match result (checks all 3 stored shots, passes if >= 2/3 match)
  const [testOutcome, setTestOutcome] = useState<{
    result: Mfs100ThreeShotMatchResult;
    liveImgUrl?: string;
    alignmentDeg: number;
  } | null>(null);

  const nextShotNum = (enrolledShots.length + 1) as 1 | 2 | 3;
  const currentGuide = SHOT_GUIDES[Math.min(3, Math.max(1, nextShotNum)) as 1 | 2 | 3];

  const handleDetectMfs100 = async () => {
    setMfsBusy(true);
    setMfsError(null);
    setMfsProof(null);
    try {
      const dev = await discoverMfs100Service();
      setMfsInfo(dev);
      if (!dev) {
        setMfsError(
          'Mantra MFS100 Client Service (ports 8003/8004) nahi mili. MFS100ClientService Windows par start karein.'
        );
        return;
      }
      if (!dev.ready) {
        setMfsError(
          `Service mili (${dev.baseUrl}), lekin scanner READY nahi hai (${dev.errorCode}: ${dev.errorDescription}). MFS100 USB check karein.`
        );
        return;
      }
      setMfsProof(
        `MFS100 READY at ${dev.baseUrl} • Serial: ${dev.serialNo || 'OK'} • ${dev.make} ${dev.model}`
      );
      onToast('Mantra MFS100 Ready for 3-Shot Enrollment!');
    } finally {
      setMfsBusy(false);
    }
  };

  const handleCaptureNextShot = async () => {
    if (enrolledShots.length >= 3) return;
    setMfsBusy(true);
    setMfsError(null);
    setMfsProof(null);
    setTestOutcome(null);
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

      const shotNum = (enrolledShots.length + 1) as 1 | 2 | 3;
      onToast(`${SHOT_GUIDES[shotNum].title} — MFS100 sensor par finger rakhein...`);
      const cap = await captureMfs100Finger(dev.baseUrl, 15);
      if (!cap.success) {
        setMfsError(`Shot ${shotNum}/3 Capture Failed (${cap.errorCode}): ${cap.errorDescription}`);
        return;
      }

      // Ensure Shots 2 & 3 are the SAME finger as Shot 1 (stops accidental wrong-finger mixing during setup)
      if (enrolledShots.length > 0) {
        const refShot = enrolledShots[0];
        const isoCheck = await verifyMfs100Template(dev.baseUrl, cap.isoTemplate, refShot.isoTemplate);
        const imgSim =
          refShot.ridgeFeatureB64 && cap.ridgeFeatureB64
            ? compareAlignedFingerImages(cap.ridgeFeatureB64, refShot.ridgeFeatureB64)
            : 100;
        if (!isoCheck.ok || !isoCheck.matched || imgSim < 42) {
          setMfsError(
            `Shot ${shotNum}/3 reject hua! Yeh Shot 1 wali finger se match nahi ho rahi (Image: ${imgSim}%). Wahi ${mfsSlotLabel} finger dubara rakhein.`
          );
          return;
        }
      }

      const sample: Mfs100FingerSample = {
        shotNumber: shotNum,
        isoTemplate: cap.isoTemplate,
        ansiTemplate: cap.ansiTemplate || undefined,
        cleanPngDataUrl: cap.bitmapDataUrl,
        ridgeFeatureB64: cap.ridgeFeatureB64,
        quality: cap.quality,
        nfiq: cap.nfiq,
      };

      const nextShots = [...enrolledShots, sample];
      setEnrolledShots(nextShots);
      setLastSerial(cap.serialNo || dev.serialNo || 'MFS100');
      setLastMake(cap.make || dev.make || 'Mantra');
      setLastModel(cap.model || dev.model || 'MFS100');

      if (nextShots.length < 3) {
        setMfsProof(
          `Shot ${shotNum}/3 captured (BG Removed • Auto-Aligned ${cap.alignmentAngleDeg}°). Ab ${SHOT_GUIDES[(shotNum + 1) as 2 | 3].title}!`
        );
        return;
      }

      // All 3 shots captured! Save into Firestore admins/biometricLock
      const stamped = nowLabel();
      const email = auth.currentUser?.email || 'sunnyroy121521@gmail.com';
      const avgQual = Math.round(nextShots.reduce((a, s) => a + s.quality, 0) / nextShots.length);
      const entry: RegisteredMfs100Finger = {
        id: `MFS3_${Date.now().toString(36)}`,
        label: `${cap.make || lastMake} ${cap.model || lastModel} (3-Shot)`,
        fingerSlotLabel: mfsSlotLabel,
        serialNo: cap.serialNo || lastSerial || dev.serialNo || 'MFS100',
        make: cap.make || lastMake,
        model: cap.model || lastModel,
        isoTemplate: nextShots[0].isoTemplate,
        ansiTemplate: nextShots[0].ansiTemplate,
        previewPngDataUrl: nextShots[0].cleanPngDataUrl,
        ridgeFeatureB64: nextShots[0].ridgeFeatureB64,
        samples: nextShots,
        quality: avgQual,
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
        mfs100Fingers: nextList,
        updatedAt: stamped,
        lastVerifiedAt: stamped,
        lastVerifiedDeviceSrno: entry.serialNo,
        lastVerifiedQuality: `${avgQual}% (3-Shot)`,
      });

      setMfsProof(
        `✅ All 3 Shots Saved! ${mfsSlotLabel} (BG Removed + Auto-Aligned + 2-of-3 Image/ISO Match Active)`
      );
      onToast(`${mfsSlotLabel} 3-Shot enrollment complete & saved!`);
      setEnrolledShots([]);
    } catch (err) {
      setMfsError(err instanceof Error ? err.message : 'MFS100 capture fail ho gaya.');
    } finally {
      setMfsBusy(false);
    }
  };

  const handleTestVerifyAll3 = async () => {
    setMfsBusy(true);
    setMfsError(null);
    setTestOutcome(null);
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

      onToast('Test Scan: Ab scanner par Right ya Wrong finger rakhein (All 3 shots check honge)...');
      const cap = await captureMfs100Finger(dev.baseUrl, 15);
      if (!cap.success) {
        setMfsError(`Test Capture Failed (${cap.errorCode}): ${cap.errorDescription}`);
        return;
      }

      const result = await verifyAgainstSavedMfs100Fingers(dev.baseUrl, cap, mfsFingers);
      setTestOutcome({
        result,
        liveImgUrl: cap.bitmapDataUrl,
        alignmentDeg: cap.alignmentAngleDeg,
      });
    } finally {
      setMfsBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-emerald-400/35 bg-[#060d1b] p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-emerald-300 flex items-center gap-2">
            <Fingerprint className="w-4 h-4" /> Mantra MFS100 3-Shot Biometric Lock (BG Removed + Auto-Align)
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Ek hi finger ko 3 baar scan karke save karein. Login par scanner background hatakar (Remove BG + Auto-Align) teeno shots se match hota hai — <b>3 me 2+ match</b> par unlock!
          </p>
        </div>
        <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-sky-400/30 bg-[#030a17] font-bold cursor-pointer">
          <input
            type="checkbox"
            checked={config.enforceOnLogin}
            disabled={mfsFingers.length === 0}
            onChange={(e) =>
              onSaveConfig({
                ...config,
                enforceOnLogin: e.target.checked,
                updatedAt: nowLabel(),
              })
            }
          />
          <span>Enforce MFS100 Lock on Login</span>
        </label>
      </div>

      {/* 3-SHOT ENROLLMENT WIZARD */}
      <div className="rounded-xl border border-emerald-400/45 bg-emerald-950/20 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs sm:text-sm font-extrabold text-emerald-300 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" /> Step-by-Step 3-Shot Same-Finger Setup
            </h4>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Ports <span className="font-mono text-emerald-300">8003/8004</span> (MFS100ClientService) •{' '}
              <b>No manual quality filter</b> — automatic BG Removal, Moment Axis Auto-Align &amp; 2-of-3 Quorum Verification.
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

        {/* Finger slot + controls */}
        <div className="flex flex-wrap items-end gap-2.5">
          <label className="block space-y-1 min-w-[200px] flex-1">
            <span className="font-semibold text-slate-300">Admin Finger Slot</span>
            <select
              value={mfsSlotLabel}
              disabled={enrolledShots.length > 0 || mfsBusy}
              onChange={(e) => setMfsSlotLabel(e.target.value)}
              className="w-full px-3 py-2 rounded border border-emerald-400/30 bg-[#030a17] text-white"
            >
              <option value="Right Thumb (Admin)">Right Thumb (Admin)</option>
              <option value="Right Index Finger">Right Index Finger</option>
              <option value="Left Thumb (Admin)">Left Thumb (Admin)</option>
              <option value="Left Index Finger">Left Index Finger</option>
            </select>
          </label>
          <button
            type="button"
            disabled={mfsBusy}
            onClick={handleDetectMfs100}
            className="px-3.5 py-2 rounded bg-[#0284C7] hover:bg-sky-500 disabled:opacity-50 text-white font-bold cursor-pointer"
          >
            1. Detect MFS100
          </button>
          <button
            type="button"
            disabled={mfsBusy}
            onClick={handleCaptureNextShot}
            className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold cursor-pointer"
          >
            {mfsBusy
              ? 'Scanning & Aligning...'
              : `2. Scan ${SHOT_GUIDES[Math.min(3, enrolledShots.length + 1) as 1 | 2 | 3].title.split(':')[0]}`}
          </button>
          {enrolledShots.length > 0 && (
            <button
              type="button"
              disabled={mfsBusy}
              onClick={() => {
                setEnrolledShots([]);
                setMfsProof(null);
                setMfsError(null);
              }}
              className="px-3 py-2 rounded border border-slate-600 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset Shots
            </button>
          )}
        </div>

        {/* Active Guided Instruction Banner */}
        <div className="rounded-lg border border-sky-400/35 bg-[#030a17] p-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-extrabold text-sky-300">{currentGuide.title}</div>
            <div className="text-[11px] text-slate-300 mt-0.5">{currentGuide.subtitle}</div>
          </div>
          <span className="px-2.5 py-1 rounded bg-sky-500/20 border border-sky-400/40 text-sky-200 font-mono font-bold">
            Progress: {enrolledShots.length} / 3
          </span>
        </div>

        {/* 3 Visual Aligned Slots */}
        <div className="grid grid-cols-3 gap-2.5">
          {([1, 2, 3] as const).map((shotNo) => {
            const shot = enrolledShots[shotNo - 1];
            const isNext = enrolledShots.length + 1 === shotNo;
            return (
              <div
                key={shotNo}
                className={`rounded-lg border p-2.5 flex flex-col items-center justify-center text-center gap-1.5 min-h-[118px] ${
                  shot
                    ? 'border-emerald-400/60 bg-emerald-950/30'
                    : isNext
                      ? 'border-sky-400/60 bg-sky-950/25'
                      : 'border-slate-700 bg-[#030a17]'
                }`}
              >
                {shot?.cleanPngDataUrl ? (
                  <img
                    src={shot.cleanPngDataUrl}
                    alt={`Shot ${shotNo} BG Removed`}
                    className="w-16 h-20 object-contain rounded border border-emerald-400/35 bg-[#020817]"
                  />
                ) : (
                  <div className="w-12 h-14 rounded border border-dashed border-slate-600 flex items-center justify-center text-slate-500">
                    <Fingerprint className="w-6 h-6" />
                  </div>
                )}
                <div className="text-[10px] font-bold text-white">
                  Shot {shotNo}/3 {shot ? '✅' : isNext ? '• Next' : ''}
                </div>
              </div>
            );
          })}
        </div>

        {mfsFingers.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={mfsBusy}
              onClick={handleTestVerifyAll3}
              className="px-3.5 py-2 rounded border border-emerald-400/45 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Fingerprint className="w-3.5 h-3.5" />
              Test Live Match (Checks All 3 Shots • 2/3 Pass Rule)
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

        {testOutcome && (
          <div
            className={`rounded-lg border p-3 space-y-2 ${
              testOutcome.result.matched
                ? 'border-emerald-400/50 bg-emerald-950/35 text-emerald-200'
                : 'border-rose-500/50 bg-rose-950/40 text-rose-200'
            }`}
          >
            <div className="flex items-center gap-3">
              {testOutcome.liveImgUrl && (
                <img
                  src={testOutcome.liveImgUrl}
                  alt="Aligned Live Finger"
                  className="w-14 h-18 rounded border border-white/25 object-contain bg-[#020817] shrink-0"
                />
              )}
              <div className="text-xs space-y-0.5">
                <div className="font-extrabold">
                  {testOutcome.result.matched
                    ? `✅ VERIFIED (${testOutcome.result.passedCount}/${testOutcome.result.totalShots} Shots Matched • Avg Img ${testOutcome.result.avgImageScorePct}%)`
                    : testOutcome.result.error || '❌ WRONG FINGER REJECTED!'}
                </div>
                <div className="text-[11px] opacity-90">
                  BG Removed • Auto-Aligned ({testOutcome.alignmentDeg}°) • Best Image Match:{' '}
                  {testOutcome.result.bestImageScorePct}%
                </div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {testOutcome.result.shotResults.map((sr) => (
                <div
                  key={sr.shotNumber}
                  className={`px-2 py-1 rounded text-center text-[10px] font-bold border ${
                    sr.passed
                      ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                      : 'border-rose-400/40 bg-rose-500/15 text-rose-200'
                  }`}
                >
                  Shot {sr.shotNumber}: {sr.passed ? '✅ MATCH' : '❌ FAIL'} • Img {sr.imageScorePct}%
                </div>
              ))}
            </div>
          </div>
        )}

        {mfsFingers.length > 0 && (
          <div className="space-y-2 pt-1">
            <div className="font-bold text-emerald-200 text-[11px]">
              Saved Admin MFS100 Fingers ({mfsFingers.length})
            </div>
            <div className="grid sm:grid-cols-2 gap-2.5">
              {mfsFingers.map((f) => {
                const shotThumbs =
                  f.samples && f.samples.length > 0
                    ? f.samples
                    : [{ shotNumber: 1 as const, cleanPngDataUrl: f.previewPngDataUrl }];
                return (
                  <div
                    key={f.id}
                    className="rounded-lg border border-emerald-400/25 bg-[#030a17] p-2.5 flex items-start justify-between gap-2.5"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-white truncate">{f.fingerSlotLabel}</span>
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-bold">
                          {shotThumbs.length}-Shot
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {shotThumbs.map((st, idx) =>
                          st.cleanPngDataUrl ? (
                            <img
                              key={idx}
                              src={st.cleanPngDataUrl}
                              alt={`Shot ${idx + 1}`}
                              className="w-10 h-12 rounded border border-emerald-400/35 object-contain bg-[#020817]"
                            />
                          ) : (
                            <div
                              key={idx}
                              className="w-10 h-12 rounded border border-emerald-400/25 bg-emerald-950/30 flex items-center justify-center"
                            >
                              <Fingerprint className="w-4 h-4 text-emerald-400" />
                            </div>
                          )
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Serial: {maskSerial(f.serialNo)} • Saved: {f.registeredAt}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const remaining = mfsFingers.filter((x) => x.id !== f.id);
                        onSaveConfig({
                          ...config,
                          requireMfs100Match: remaining.length > 0,
                          enforceOnLogin: remaining.length > 0 ? config.enforceOnLogin : false,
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
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
