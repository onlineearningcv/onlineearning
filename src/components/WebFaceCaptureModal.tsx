import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, RefreshCw, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import {
  extractWebFaceSignature,
  type CapturedFaceResult,
} from '../services/userFaceService';

interface WebFaceCaptureModalProps {
  open: boolean;
  userName: string;
  onClose: () => void;
  onCaptured: (result: CapturedFaceResult) => void;
}

export const WebFaceCaptureModal: React.FC<WebFaceCaptureModalProps> = ({
  open,
  userName,
  onClose,
  onCaptured,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [camReady, setCamReady] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [hint, setHint] = useState('Look straight at the camera inside the oval');

  const stopCamera = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCamReady(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      setScanning(false);
      setProgress(0);
      setCamError(null);
      return;
    }

    let cancelled = false;
    setCamError(null);
    setHint('Starting front camera...');

    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError('Camera API is not supported on this browser. Please open in Chrome or use the Android App.');
      return;
    }

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      })
      .then((stream) => {
        if (cancelled) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
        setCamReady(true);
        setHint('Center your face inside the oval, then tap Capture & Verify Face');
      })
      .catch((err) => {
        setCamError(
          err instanceof Error && err.message
            ? `Camera access denied: ${err.message}. Allow camera permission to withdraw.`
            : 'Allow camera permission to capture your live face before withdrawal.'
        );
      });

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open]);

  if (!open) return null;

  const handleCaptureSequence = async () => {
    const vid = videoRef.current;
    if (!vid || !camReady || scanning) return;
    setScanning(true);
    setCamError(null);
    setProgress(10);
    setHint('Hold still and blink once naturally...');

    try {
      const frames: ReturnType<typeof extractWebFaceSignature>[] = [];
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => window.setTimeout(r, 420));
        const sample = extractWebFaceSignature(vid);
        frames.push(sample);
        setProgress(25 + i * 20);
        if (i === 1) setHint('Analyzing facial texture & liveness...');
      }

      const last = frames[frames.length - 1];
      if (last.meanLuma < 30 || last.meanLuma > 240) {
        setCamError('Lighting too dark or overexposed. Move to clear light and retry.');
        setScanning(false);
        return;
      }
      if (last.contrastStd < 7) {
        setCamError('No clear face detected in frame. Bring your face closer inside the oval.');
        setScanning(false);
        return;
      }

      // Compute inter-frame liveness variance
      let motionAccum = 0;
      for (let f = 1; f < frames.length; f++) {
        const a = frames[f - 1].frameGray;
        const b = frames[f].frameGray;
        let diff = 0;
        for (let k = 0; k < a.length; k++) diff += Math.abs(a[k] - b[k]);
        motionAccum += diff / a.length;
      }
      const avgMotion = motionAccum / Math.max(1, frames.length - 1);
      if (avgMotion < 0.35) {
        setCamError('Static image detected — move slightly or blink while capturing.');
        setScanning(false);
        return;
      }

      // Average normalized signatures across the 4 frames for high accuracy
      const dim = last.signature.length;
      const avgSig = new Array(dim).fill(0);
      for (const fr of frames) {
        for (let j = 0; j < dim; j++) avgSig[j] += fr.signature[j];
      }
      let sq = 0;
      for (let j = 0; j < dim; j++) sq += avgSig[j] * avgSig[j];
      const norm = Math.sqrt(sq) || 1;
      const normalized = avgSig.map((v) => Number((v / norm).toFixed(4)));

      setProgress(100);
      setHint('Face captured successfully!');
      stopCamera();
      onCaptured({
        facePreview: last.previewDataUrl,
        faceSignature: normalized,
        lshBuckets: last.lshBuckets,
        livenessMotionScore: Number(avgMotion.toFixed(2)),
      });
    } catch (err) {
      setCamError(err instanceof Error ? err.message : 'Face capture failed.');
      setScanning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-xl border border-sky-400/35 bg-[#060d1b] p-5 text-white shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
              <ShieldCheck className="w-4 h-4" /> Withdrawal Face Verification
            </div>
            <h3 className="font-display text-lg font-bold mt-0.5">{userName}</h3>
            <p className="text-xs text-slate-300 mt-0.5">{hint}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative mx-auto w-60 h-60 rounded-full overflow-hidden border-4 border-sky-400/70 bg-slate-950 flex items-center justify-center shadow-[0_0_24px_rgba(56,189,248,0.25)]">
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            className="w-full h-full object-cover scale-x-[-1]"
          />
          {!camReady && !camError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 text-xs text-slate-300 gap-2">
              <Camera className="w-7 h-7 text-sky-400 animate-pulse" />
              <span>Opening Camera...</span>
            </div>
          )}
        </div>

        {scanning && (
          <div className="space-y-1.5">
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="text-[11px] text-center text-emerald-300 font-semibold">
              Multi-frame LBP Liveness &amp; Anti-Duplicate Check ({progress}%)
            </p>
          </div>
        )}

        {camError && (
          <div className="p-3 rounded-lg bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{camError}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="px-4 py-2 rounded-lg border border-slate-700 text-xs font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!camReady || scanning}
            onClick={handleCaptureSequence}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
          >
            {scanning ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Scanning Face...
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" /> Capture &amp; Verify Face
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
