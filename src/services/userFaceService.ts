import { auth } from '../firebase';

const RTDB_BASE = 'https://onlineearning-cv-default-rtdb.asia-southeast1.firebasedatabase.app/earningPlatform';

export interface CapturedFaceResult {
  facePreview: string;
  faceSignature: number[];
  lshBuckets: string[];
  livenessMotionScore: number;
}

export interface FaceVerificationSummary {
  selfMatchPct?: number;
  selfMismatch: boolean;
  duplicateFlag?: string;
  matchedUid?: string;
  matchedUserName?: string;
  matchedPct?: number;
  matchedPreview?: string;
}

function l2Normalize(vec: number[]): number[] {
  let sq = 0;
  for (const v of vec) sq += v * v;
  const norm = Math.sqrt(sq);
  if (norm < 1e-8) return vec.map(() => 0);
  return vec.map((v) => Number((v / norm).toFixed(4)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na < 1e-9 || nb < 1e-9) return 0;
  return Math.max(-1, Math.min(1, dot / (Math.sqrt(na) * Math.sqrt(nb))));
}

/**
 * Computes illumination-detrended + 4x4 LBP micro-texture + edge gradient descriptor
 * from a 48x48 grayscale center-cropped face buffer (80 dims total).
 */
export function extractWebFaceSignature(videoEl: HTMLVideoElement): {
  previewDataUrl: string;
  signature: number[];
  lshBuckets: string[];
  frameGray: Uint8Array;
  meanLuma: number;
  contrastStd: number;
} {
  const cw = 96;
  const ch = 96;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D unavailable for face scan.');
  }

  const vw = videoEl.videoWidth || 320;
  const vh = videoEl.videoHeight || 240;
  const cropSide = Math.min(vw, vh) * 0.68;
  const sx = (vw - cropSide) / 2;
  const sy = Math.max(0, (vh - cropSide) / 2 - vh * 0.04);
  ctx.drawImage(videoEl, sx, sy, cropSide, cropSide, 0, 0, cw, ch);
  const previewDataUrl = canvas.toDataURL('image/jpeg', 0.68);

  const gw = 48;
  const gh = 48;
  const gCanvas = document.createElement('canvas');
  gCanvas.width = gw;
  gCanvas.height = gh;
  const gCtx = gCanvas.getContext('2d')!;
  gCtx.drawImage(canvas, 0, 0, gw, gh);
  const imgData = gCtx.getImageData(0, 0, gw, gh).data;

  const gray = new Float64Array(gw * gh);
  const rawGray = new Uint8Array(gw * gh);
  let sX = 0, sY = 0, sXX = 0, sXY = 0, sYY = 0, sL = 0, sXL = 0, sYL = 0, cnt = 0;

  for (let r = 0; r < gh; r++) {
    const ny = (r / (gh - 1)) * 2 - 1;
    for (let c = 0; c < gw; c++) {
      const nx = (c / (gw - 1)) * 2 - 1;
      const idx = r * gw + c;
      const p = idx * 4;
      const luma = 0.299 * imgData[p] + 0.587 * imgData[p + 1] + 0.114 * imgData[p + 2];
      gray[idx] = luma;
      rawGray[idx] = Math.max(0, Math.min(255, Math.round(luma)));
      if (nx * nx + ny * ny <= 0.92) {
        sX += c;
        sY += r;
        sXX += c * c;
        sXY += c * r;
        sYY += r * r;
        sL += luma;
        sXL += c * luma;
        sYL += r * luma;
        cnt++;
      }
    }
  }

  const meanLuma = cnt > 0 ? sL / cnt : 0;
  let planeA = 0, planeB = 0, planeD = meanLuma;
  if (cnt > 20) {
    const mx = sX / cnt;
    const my = sY / cnt;
    const ml = sL / cnt;
    const cxx = sXX / cnt - mx * mx;
    const cyy = sYY / cnt - my * my;
    const cxy = sXY / cnt - mx * my;
    const cxl = sXL / cnt - mx * ml;
    const cyl = sYL / cnt - my * ml;
    const det = cxx * cyy - cxy * cxy;
    if (Math.abs(det) > 1e-4) {
      planeA = (cxl * cyy - cyl * cxy) / det;
      planeB = (cyl * cxx - cxl * cxy) / det;
    }
    planeD = ml - planeA * mx - planeB * my;
  }

  const detrended = new Float64Array(gw * gh);
  let varSum = 0;
  for (let r = 0; r < gh; r++) {
    for (let c = 0; c < gw; c++) {
      const idx = r * gw + c;
      const d = gray[idx] - (planeA * c + planeB * r + planeD);
      detrended[idx] = d;
      varSum += d * d;
    }
  }
  const contrastStd = Math.sqrt(varSum / (gw * gh));

  // 4x4 Gradient Grid (16 dims)
  const gradGrid = new Array(16).fill(0);
  // 4x4 LBP Micro-Texture 4-bin summary (64 dims)
  const lbpGrid = new Array(64).fill(0);
  // 4x4 Coarse Normalized Patch (16 dims)
  const patchGrid = new Array(16).fill(0);
  const eps = 2.0;

  for (let r = 1; r < gh - 1; r++) {
    const zr = Math.min(3, Math.floor(((r - 1) * 4) / (gh - 2)));
    for (let c = 1; c < gw - 1; c++) {
      const zc = Math.min(3, Math.floor(((c - 1) * 4) / (gw - 2)));
      const zone = zr * 4 + zc;
      const idx = r * gw + c;
      const center = detrended[idx];
      const gx = Math.abs(detrended[idx + 1] - detrended[idx - 1]);
      const gy = Math.abs(detrended[(r + 1) * gw + c] - detrended[(r - 1) * gw + c]);
      gradGrid[zone] += gx + gy;
      patchGrid[zone] += center;

      let bits = 0;
      if (detrended[(r - 1) * gw + (c - 1)] > center + eps) bits++;
      if (detrended[(r - 1) * gw + c] > center + eps) bits++;
      if (detrended[(r - 1) * gw + (c + 1)] > center + eps) bits++;
      if (detrended[r * gw + (c + 1)] > center + eps) bits++;
      if (detrended[(r + 1) * gw + (c + 1)] > center + eps) bits++;
      if (detrended[(r + 1) * gw + c] > center + eps) bits++;
      if (detrended[(r + 1) * gw + (c - 1)] > center + eps) bits++;
      if (detrended[r * gw + (c - 1)] > center + eps) bits++;
      const bin = Math.min(3, Math.floor(bits / 2.2));
      lbpGrid[zone * 4 + bin] += 1;
    }
  }

  const signature = [
    ...l2Normalize(gradGrid),
    ...l2Normalize(lbpGrid),
    ...l2Normalize(patchGrid),
  ];

  // Generate 3 deterministic 8-bit LSH bucket keys across patch/gradient signs
  const mkBucket = (slice: number[], tag: string) => {
    let bits = '';
    for (let i = 0; i < 8 && i < slice.length; i++) {
      bits += slice[i] >= 0 ? '1' : '0';
    }
    return `B_${tag}_${bits}`;
  };
  const lshBuckets = [
    mkBucket(signature.slice(80, 88), 'P1'),
    mkBucket(signature.slice(88, 96), 'P2'),
    'ALL_WEB_V1',
  ];

  return { previewDataUrl, signature, lshBuckets, frameGray: rawGray, meanLuma, contrastStd };
}

export function compareFaceVectors(a?: number[], b?: number[]): number {
  if (!a || !b || !a.length || a.length !== b.length) return 0;
  // Weighted cosine across grad (16), lbp (64), patch (16)
  if (a.length === 96) {
    const gSim = Math.max(0, cosineSimilarity(a.slice(0, 16), b.slice(0, 16)));
    const tSim = Math.max(0, cosineSimilarity(a.slice(16, 80), b.slice(16, 80)));
    const pSim = Math.max(0, cosineSimilarity(a.slice(80, 96), b.slice(80, 96)));
    return Math.round((0.35 * gSim + 0.40 * tSim + 0.25 * pSim) * 1000) / 10;
  }
  return Math.round(Math.max(0, cosineSimilarity(a, b)) * 1000) / 10;
}

export async function verifyAndIndexWithdrawalFace(params: {
  uid: string;
  userName: string;
  capture: CapturedFaceResult;
  existingBaselineSig?: number[];
  existingBaselinePreview?: string;
}): Promise<FaceVerificationSummary> {
  const { uid, userName, capture, existingBaselineSig } = params;
  const selfMatchPct =
    existingBaselineSig && existingBaselineSig.length === capture.faceSignature.length
      ? compareFaceVectors(capture.faceSignature, existingBaselineSig)
      : undefined;
  const selfMismatch = selfMatchPct !== undefined && selfMatchPct < 78;

  let duplicateFlag: string | undefined;
  let matchedUid: string | undefined;
  let matchedUserName: string | undefined;
  let matchedPct = 0;

  try {
    const token = await auth.currentUser?.getIdToken().catch(() => undefined);
    if (token) {
      const q = `auth=${encodeURIComponent(token)}`;
      const seenUids = new Set<string>();
      await Promise.all(
        capture.lshBuckets.map(async (bucket) => {
          try {
            const res = await fetch(`${RTDB_BASE}/faceBuckets/${encodeURIComponent(bucket)}.json?${q}`);
            if (!res.ok) return;
            const data = (await res.json()) as Record<string, Record<string, unknown>> | null;
            if (!data || typeof data !== 'object' || 'error' in data) return;
            for (const [otherUid, rec] of Object.entries(data)) {
              if (!otherUid || otherUid === uid || seenUids.has(otherUid) || !rec) continue;
              seenUids.add(otherUid);
              const rawSig = Array.isArray(rec.sig) ? rec.sig.map(Number) : [];
              const pct = compareFaceVectors(capture.faceSignature, rawSig);
              if (pct >= 84 && pct > matchedPct) {
                matchedPct = pct;
                matchedUid = otherUid;
                matchedUserName = String(rec.userName || otherUid);
              }
            }
          } catch {
            // non-blocking bucket scan
          }
        })
      );

      if (matchedUid) {
        duplicateFlag = `Duplicate Face Detected (${matchedPct.toFixed(1)}% match with ${matchedUserName})`;
      }

      // Register current user's face signature into LSH buckets
      const entry = {
        uid,
        userName: userName.slice(0, 50),
        sig: capture.faceSignature,
        updatedAt: Date.now(),
      };
      await Promise.all(
        capture.lshBuckets.map((bucket) =>
          fetch(`${RTDB_BASE}/faceBuckets/${encodeURIComponent(bucket)}/${encodeURIComponent(uid)}.json?${q}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(entry),
          }).catch(() => {})
        )
      );
    }
  } catch {
    // non-blocking
  }

  return {
    selfMatchPct,
    selfMismatch,
    duplicateFlag,
    matchedUid,
    matchedUserName,
    matchedPct: matchedPct > 0 ? matchedPct : undefined,
  };
}
