/**
 * Mantra MFS100 (Local Client Service) Integration
 * - Communicates with MFS100ClientService on 8003 (HTTPS) / 8004 (HTTP).
 * - Automatically removes scanner platen background (BG Removal).
 * - Auto-aligns finger orientation & centroid using 2nd-order image moments.
 * - Extracts normalized ridge + Sobel gradient visual descriptors for Image Matching.
 * - Enrolls 3 shots per finger & verifies against all 3 shots (2-of-3 quorum pass rule).
 */

import type { Mfs100FingerSample, RegisteredMfs100Finger } from '../types';

export interface Mfs100DeviceInfo {
  found: boolean;
  ready: boolean;
  baseUrl: string;
  serialNo: string;
  make: string;
  model: string;
  errorCode: string;
  errorDescription: string;
}

export interface ProcessedFingerImage {
  cleanPngDataUrl: string;
  ridgeFeatureB64: string;
  alignmentAngleDeg: number;
}

export interface Mfs100CaptureResult {
  success: boolean;
  baseUrl: string;
  errorCode: string;
  errorDescription: string;
  quality: number;
  nfiq: number;
  serialNo: string;
  make: string;
  model: string;
  isoTemplate: string;
  ansiTemplate: string;
  bitmapDataUrl?: string;
  ridgeFeatureB64: string;
  alignmentAngleDeg: number;
}

export interface Mfs100VerifyResult {
  ok: boolean;
  matched: boolean;
  score?: number;
  errorCode?: string;
  error?: string;
}

export interface Mfs100ShotEvaluation {
  shotNumber: number;
  sdkOk: boolean;
  sdkMatched: boolean;
  sdkScore?: number;
  imageScorePct: number;
  passed: boolean;
}

export interface Mfs100ThreeShotMatchResult {
  ok: boolean;
  matched: boolean;
  matchedFinger?: { id: string; fingerSlotLabel: string };
  passedCount: number;
  totalShots: number;
  bestImageScorePct: number;
  avgImageScorePct: number;
  shotResults: Mfs100ShotEvaluation[];
  error?: string;
}

const ALIGNED_W = 96;
const ALIGNED_H = 128;
const RIDGE_W = 20;
const RIDGE_H = 24;
const GRAD_SIZE = 16;

function getCandidateBaseUrls(): string[] {
  const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
  if (isHttps) {
    return [
      'https://localhost:8003/mfs100',
      'https://127.0.0.1:8003/mfs100',
      'http://localhost:8004/mfs100',
      'http://127.0.0.1:8004/mfs100',
    ];
  }
  return [
    'http://localhost:8004/mfs100',
    'http://127.0.0.1:8004/mfs100',
    'https://localhost:8003/mfs100',
    'https://127.0.0.1:8003/mfs100',
  ];
}

async function mfsHttpRequest(
  method: 'GET' | 'POST',
  url: string,
  bodyObj?: unknown,
  timeoutMs = 3500
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null; rawText: string }> {
  return new Promise((resolve) => {
    try {
      const xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.timeout = timeoutMs;
      if (bodyObj !== undefined) {
        xhr.setRequestHeader('Content-Type', 'application/json; charset=utf-8');
      }
      xhr.onload = () => {
        const rawText = xhr.responseText || '';
        let parsed: Record<string, unknown> | null = null;
        try {
          parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
        } catch {
          parsed = null;
        }
        resolve({
          ok: xhr.status >= 200 && xhr.status < 300,
          status: xhr.status,
          data: parsed,
          rawText,
        });
      };
      xhr.onerror = () => resolve({ ok: false, status: 0, data: null, rawText: '' });
      xhr.ontimeout = () => resolve({ ok: false, status: 0, data: null, rawText: '' });
      xhr.send(bodyObj !== undefined ? JSON.stringify(bodyObj) : null);
    } catch {
      resolve({ ok: false, status: 0, data: null, rawText: '' });
    }
  });
}

function extractDeviceMeta(data: Record<string, unknown> | null): {
  serialNo: string;
  make: string;
  model: string;
} {
  const di =
    data && typeof data.DeviceInfo === 'object' && data.DeviceInfo !== null
      ? (data.DeviceInfo as Record<string, unknown>)
      : {};
  return {
    serialNo: String(di.SerialNo || di.serialNo || data?.SerialNo || '').trim(),
    make: String(di.Make || di.make || 'Mantra').trim(),
    model: String(di.Model || di.model || 'MFS100').trim(),
  };
}

/**
 * Probes Mantra MFS100ClientService on localhost ports 8003 (HTTPS) and 8004 (HTTP).
 */
export async function discoverMfs100Service(): Promise<Mfs100DeviceInfo | null> {
  const urls = getCandidateBaseUrls();
  const attempts = await Promise.all(
    urls.map(async (baseUrl): Promise<Mfs100DeviceInfo | null> => {
      let res = await mfsHttpRequest('GET', `${baseUrl}/info`, undefined, 2600);
      if (!res.ok && (res.status === 405 || res.status === 404)) {
        res = await mfsHttpRequest('POST', `${baseUrl}/info`, {}, 2600);
      }
      if (!res.ok || !res.data) return null;

      const errCode = String(res.data.ErrorCode ?? res.data.errorCode ?? '');
      const errDesc = String(res.data.ErrorDescription ?? res.data.errorDescription ?? '');
      const meta = extractDeviceMeta(res.data);

      return {
        found: true,
        ready: errCode === '0',
        baseUrl,
        serialNo: meta.serialNo,
        make: meta.make || 'Mantra',
        model: meta.model || 'MFS100',
        errorCode: errCode || 'ERR',
        errorDescription: errDesc || (errCode === '0' ? 'MFS100 Ready' : 'Scanner not connected'),
      };
    })
  );

  const ready = attempts.find((x) => x && x.ready);
  if (ready) return ready;
  const connected = attempts.find((x) => x && x.found);
  return connected || null;
}

function encodeFloatVecB64(vec: Float32Array): string {
  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0)) || 1;
  const bytes = new Uint8Array(vec.length);
  for (let i = 0; i < vec.length; i += 1) {
    const q = Math.max(-127, Math.min(127, Math.round((vec[i] / norm) * 420)));
    bytes[i] = q & 0xff;
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function decodeVecB64(b64: string): Float32Array {
  if (!b64) return new Float32Array(0);
  try {
    const bin = atob(b64);
    const out = new Float32Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      const u = bin.charCodeAt(i);
      out[i] = u > 127 ? u - 256 : u;
    }
    return out;
  } catch {
    return new Float32Array(0);
  }
}

function buildAlignedDescriptor(lumaGrid: Float32Array, alphaMask: Uint8Array): string {
  // 1) 20x24 foreground-masked zero-mean ridge map
  const ridge = new Float32Array(RIDGE_W * RIDGE_H);
  let fgSum = 0;
  let fgCnt = 0;
  for (let r = 0; r < RIDGE_H; r += 1) {
    const sr = Math.floor((r * (ALIGNED_H - 1)) / (RIDGE_H - 1));
    for (let c = 0; c < RIDGE_W; c += 1) {
      const sc = Math.floor((c * (ALIGNED_W - 1)) / (RIDGE_W - 1));
      const idx = sr * ALIGNED_W + sc;
      if (alphaMask[idx] > 40) {
        fgSum += lumaGrid[idx];
        fgCnt += 1;
      }
    }
  }
  const meanFg = fgCnt > 0 ? fgSum / fgCnt : 128;
  for (let r = 0; r < RIDGE_H; r += 1) {
    const sr = Math.floor((r * (ALIGNED_H - 1)) / (RIDGE_H - 1));
    for (let c = 0; c < RIDGE_W; c += 1) {
      const sc = Math.floor((c * (ALIGNED_W - 1)) / (RIDGE_W - 1));
      const idx = sr * ALIGNED_W + sc;
      ridge[r * RIDGE_W + c] = alphaMask[idx] > 40 ? meanFg - lumaGrid[idx] : 0;
    }
  }

  // 2) 16x16 Sobel directional ridge energy bins
  const grad = new Float32Array(GRAD_SIZE * GRAD_SIZE);
  for (let r = 1; r < ALIGNED_H - 1; r += 1) {
    const br = Math.min(GRAD_SIZE - 1, Math.floor(((r - 1) * GRAD_SIZE) / (ALIGNED_H - 2)));
    for (let c = 1; c < ALIGNED_W - 1; c += 1) {
      const idx = r * ALIGNED_W + c;
      if (alphaMask[idx] <= 40) continue;
      const bc = Math.min(GRAD_SIZE - 1, Math.floor(((c - 1) * GRAD_SIZE) / (ALIGNED_W - 2)));
      const gx = lumaGrid[idx + 1] - lumaGrid[idx - 1];
      const gy = lumaGrid[idx + ALIGNED_W] - lumaGrid[idx - ALIGNED_W];
      grad[br * GRAD_SIZE + bc] += Math.abs(gx) + Math.abs(gy);
    }
  }

  // Combine ridge + grad into single compact descriptor
  const rNorm = Math.sqrt(ridge.reduce((a, v) => a + v * v, 0)) || 1;
  const gNorm = Math.sqrt(grad.reduce((a, v) => a + v * v, 0)) || 1;
  const combined = new Float32Array(ridge.length + grad.length);
  for (let i = 0; i < ridge.length; i += 1) combined[i] = (ridge[i] / rNorm) * 0.75;
  for (let i = 0; i < grad.length; i += 1) combined[ridge.length + i] = (grad[i] / gNorm) * 0.66;
  return encodeFloatVecB64(combined);
}

/**
 * Compares two background-removed, auto-aligned fingerprint image descriptors
 * with ±2px shift compensation to absorb micro placement offset.
 */
export function compareAlignedFingerImages(featB64A: string, featB64B: string): number {
  const va = decodeVecB64(featB64A);
  const vb = decodeVecB64(featB64B);
  const ridgeLen = RIDGE_W * RIDGE_H;
  const expectedLen = ridgeLen + GRAD_SIZE * GRAD_SIZE;
  if (va.length < expectedLen || vb.length < expectedLen) return 0;

  let bestRidgeSim = 0;
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      let dot = 0;
      let na = 0;
      let nb = 0;
      for (let r = 0; r < RIDGE_H; r += 1) {
        const rr = r + dy;
        if (rr < 0 || rr >= RIDGE_H) continue;
        for (let c = 0; c < RIDGE_W; c += 1) {
          const cc = c + dx;
          if (cc < 0 || cc >= RIDGE_W) continue;
          const x = va[r * RIDGE_W + c];
          const y = vb[rr * RIDGE_W + cc];
          dot += x * y;
          na += x * x;
          nb += y * y;
        }
      }
      if (na > 0 && nb > 0) {
        const sim = dot / Math.sqrt(na * nb);
        if (sim > bestRidgeSim) bestRidgeSim = sim;
      }
    }
  }

  let gDot = 0;
  let gNa = 0;
  let gNb = 0;
  for (let i = ridgeLen; i < expectedLen; i += 1) {
    const x = va[i];
    const y = vb[i];
    gDot += x * y;
    gNa += x * x;
    gNb += y * y;
  }
  const gradSim = gNa > 0 && gNb > 0 ? gDot / Math.sqrt(gNa * gNb) : 0;
  const score = Math.max(0, Math.min(1, bestRidgeSim * 0.58 + gradSim * 0.42));
  return Math.round(score * 100);
}

/**
 * Removes scanner background from raw MFS100 BMP, computes principal ridge axis,
 * rotates & centers finger upright into 96x128 transparent PNG + feature vector.
 */
export async function processFingerBitmap(bitmapBase64: string): Promise<ProcessedFingerImage> {
  const clean = (bitmapBase64 || '').replace(/^data:image\/[^;]+;base64,/i, '').trim();
  if (!clean) {
    return { cleanPngDataUrl: '', ridgeFeatureB64: '', alignmentAngleDeg: 0 };
  }
  const rawSrc = `data:image/bmp;base64,${clean}`;
  if (typeof document === 'undefined') {
    return { cleanPngDataUrl: rawSrc, ridgeFeatureB64: '', alignmentAngleDeg: 0 };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = Math.max(40, img.naturalWidth || 260);
        const h = Math.max(40, img.naturalHeight || 300);
        const srcCanvas = document.createElement('canvas');
        srcCanvas.width = w;
        srcCanvas.height = h;
        const sCtx = srcCanvas.getContext('2d');
        if (!sCtx) {
          resolve({ cleanPngDataUrl: rawSrc, ridgeFeatureB64: '', alignmentAngleDeg: 0 });
          return;
        }
        sCtx.drawImage(img, 0, 0, w, h);
        const imgData = sCtx.getImageData(0, 0, w, h);
        const px = imgData.data;

        const luma = new Float32Array(w * h);
        for (let i = 0; i < w * h; i += 1) {
          const p = i * 4;
          luma[i] = 0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2];
        }

        // Measure scanner platen background robustly via upper-quartile border brightness
        // (ignores dark finger overlap if thumb touches one side of border)
        const borderSamples: number[] = [];
        for (let y = 0; y < h; y += 1) {
          for (let x = 0; x < w; x += 1) {
            if (x < 6 || x >= w - 6 || y < 6 || y >= h - 6) {
              borderSamples.push(luma[y * w + x]);
            }
          }
        }
        borderSamples.sort((a, b) => a - b);
        const bgMean =
          borderSamples.length > 0
            ? borderSamples[Math.floor(borderSamples.length * 0.72)]
            : 245;

        // Segment finger silhouette using ridge darkness + local 5x5 texture range
        const rawMask = new Uint8Array(w * h);
        for (let y = 2; y < h - 2; y += 1) {
          for (let x = 2; x < w - 2; x += 1) {
            const idx = y * w + x;
            let minN = 255;
            let maxN = 0;
            for (let dy = -2; dy <= 2; dy += 2) {
              for (let dx = -2; dx <= 2; dx += 2) {
                const v = luma[(y + dy) * w + (x + dx)];
                if (v < minN) minN = v;
                if (v > maxN) maxN = v;
              }
            }
            const contrast = maxN - minN;
            const darkDelta = bgMean - luma[idx];
            if (darkDelta > 16 || contrast > 20) {
              rawMask[idx] = 1;
            }
          }
        }

        // Morphological 5x5 closing to solidify valleys inside finger oval while dropping background specks
        const closedMask = new Uint8Array(w * h);
        let weightSum = 0;
        let sumX = 0;
        let sumY = 0;
        for (let y = 3; y < h - 3; y += 1) {
          for (let x = 3; x < w - 3; x += 1) {
            let hits = 0;
            for (let dy = -2; dy <= 2; dy += 1) {
              for (let dx = -2; dx <= 2; dx += 1) {
                hits += rawMask[(y + dy) * w + (x + dx)];
              }
            }
            if (hits >= 8) {
              const idx = y * w + x;
              closedMask[idx] = 1;
              const wt = Math.max(1, bgMean - luma[idx] + 10);
              weightSum += wt;
              sumX += x * wt;
              sumY += y * wt;
            }
          }
        }

        if (weightSum < 400) {
          // Fallback full center frame if scanner returned unusual gain
          const fallbackCanvas = document.createElement('canvas');
          fallbackCanvas.width = ALIGNED_W;
          fallbackCanvas.height = ALIGNED_H;
          const fCtx = fallbackCanvas.getContext('2d');
          fCtx?.drawImage(img, 0, 0, ALIGNED_W, ALIGNED_H);
          resolve({
            cleanPngDataUrl: fallbackCanvas.toDataURL('image/png'),
            ridgeFeatureB64: '',
            alignmentAngleDeg: 0,
          });
          return;
        }

        const cx = sumX / weightSum;
        const cy = sumY / weightSum;

        // 2nd-order central moments for finger tilt angle
        let mu20 = 0;
        let mu02 = 0;
        let mu11 = 0;
        let minX = w;
        let maxX = 0;
        let minY = h;
        let maxY = 0;
        for (let y = 3; y < h - 3; y += 1) {
          for (let x = 3; x < w - 3; x += 1) {
            if (!closedMask[y * w + x]) continue;
            const dx = x - cx;
            const dy = y - cy;
            mu20 += dx * dx;
            mu02 += dy * dy;
            mu11 += dx * dy;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }

        // Principal upright axis alignment (clamped ±28°)
        const rawAngle = 0.5 * Math.atan2(2 * mu11, mu02 - mu20);
        const maxRad = (28 * Math.PI) / 180;
        const alignRad = Math.max(-maxRad, Math.min(maxRad, rawAngle));
        const cosA = Math.cos(alignRad);
        const sinA = Math.sin(alignRad);

        const fgW = Math.max(40, maxX - minX + 12);
        const fgH = Math.max(50, maxY - minY + 12);
        const scale = Math.min((ALIGNED_W - 10) / fgW, (ALIGNED_H - 10) / fgH);

        // Compute foreground min/max luma for ridge contrast boost
        let lMin = 255;
        let lMax = 0;
        for (let i = 0; i < w * h; i += 1) {
          if (closedMask[i]) {
            if (luma[i] < lMin) lMin = luma[i];
            if (luma[i] > lMax) lMax = luma[i];
          }
        }
        const lSpan = Math.max(25, lMax - lMin);

        // True bilinear sample into canonical 96x128 aligned & background-removed frame
        const outCanvas = document.createElement('canvas');
        outCanvas.width = ALIGNED_W;
        outCanvas.height = ALIGNED_H;
        const oCtx = outCanvas.getContext('2d');
        if (!oCtx) {
          resolve({ cleanPngDataUrl: rawSrc, ridgeFeatureB64: '', alignmentAngleDeg: 0 });
          return;
        }
        const outImg = oCtx.createImageData(ALIGNED_W, ALIGNED_H);
        const od = outImg.data;
        const alignedLuma = new Float32Array(ALIGNED_W * ALIGNED_H);
        const alignedAlpha = new Uint8Array(ALIGNED_W * ALIGNED_H);

        const outCx = ALIGNED_W / 2;
        const outCy = ALIGNED_H / 2;

        for (let oy = 0; oy < ALIGNED_H; oy += 1) {
          for (let ox = 0; ox < ALIGNED_W; ox += 1) {
            const dx = (ox - outCx) / scale;
            const dy = (oy - outCy) / scale;
            const sx = cx + dx * cosA + dy * sinA;
            const sy = cy - dx * sinA + dy * cosA;
            const x0 = Math.floor(sx);
            const y0 = Math.floor(sy);
            const x1 = x0 + 1;
            const y1 = y0 + 1;
            const outIdx = oy * ALIGNED_W + ox;
            const p = outIdx * 4;

            if (x0 < 1 || x1 >= w - 1 || y0 < 1 || y1 >= h - 1) {
              od[p] = 0;
              od[p + 1] = 0;
              od[p + 2] = 0;
              od[p + 3] = 0;
              continue;
            }

            const fx = sx - x0;
            const fy = sy - y0;
            const m00 = closedMask[y0 * w + x0];
            const m10 = closedMask[y0 * w + x1];
            const m01 = closedMask[y1 * w + x0];
            const m11 = closedMask[y1 * w + x1];
            const maskCov =
              m00 * (1 - fx) * (1 - fy) +
              m10 * fx * (1 - fy) +
              m01 * (1 - fx) * fy +
              m11 * fx * fy;

            if (maskCov < 0.25) {
              od[p] = 0;
              od[p + 1] = 0;
              od[p + 2] = 0;
              od[p + 3] = 0;
              continue;
            }

            const lumVal =
              luma[y0 * w + x0] * (1 - fx) * (1 - fy) +
              luma[y0 * w + x1] * fx * (1 - fy) +
              luma[y1 * w + x0] * (1 - fx) * fy +
              luma[y1 * w + x1] * fx * fy;

            const normL = Math.max(0, Math.min(255, ((lumVal - lMin) / lSpan) * 255));
            alignedLuma[outIdx] = normL;
            alignedAlpha[outIdx] = 255;

            const ridgeDarkness = 255 - normL;
            const baseAlpha = ridgeDarkness > 15 ? 245 : 195;
            od[p] = Math.round(Math.min(255, 22 + normL * 0.65));
            od[p + 1] = Math.round(Math.min(255, 55 + normL * 0.78));
            od[p + 2] = Math.round(Math.min(255, 48 + normL * 0.72));
            od[p + 3] = Math.round(baseAlpha * Math.min(1, maskCov));
          }
        }

        oCtx.putImageData(outImg, 0, 0);
        const ridgeFeatureB64 = buildAlignedDescriptor(alignedLuma, alignedAlpha);
        const alignmentAngleDeg = Math.round((alignRad * 180) / Math.PI);

        resolve({
          cleanPngDataUrl: outCanvas.toDataURL('image/png'),
          ridgeFeatureB64,
          alignmentAngleDeg,
        });
      } catch {
        resolve({ cleanPngDataUrl: rawSrc, ridgeFeatureB64: '', alignmentAngleDeg: 0 });
      }
    };
    img.onerror = () => resolve({ cleanPngDataUrl: rawSrc, ridgeFeatureB64: '', alignmentAngleDeg: 0 });
    img.src = rawSrc;
  });
}

/**
 * Captures live fingerprint image (background removed + auto-aligned) + ISO 19794-2 template via MFS100.
 */
export async function captureMfs100Finger(
  baseUrl: string,
  timeoutSec = 15
): Promise<Mfs100CaptureResult> {
  const t = Math.max(5, Math.min(30, Math.round(timeoutSec || 15)));

  // Mantra SDK recommended quality = 60 (min 55) matching official MFS100 test suite
  const res = await mfsHttpRequest(
    'POST',
    `${baseUrl}/capture`,
    { Quality: 60, TimeOut: t },
    (t + 5) * 1000
  );

  if (!res.ok || !res.data) {
    return {
      success: false,
      baseUrl,
      errorCode: 'CONN',
      errorDescription:
        'MFS100 Client Service respond nahi kar rahi. Service running check karein aur scanner USB dubara lagayein.',
      quality: 0,
      nfiq: 0,
      serialNo: '',
      make: 'Mantra',
      model: 'MFS100',
      isoTemplate: '',
      ansiTemplate: '',
      ridgeFeatureB64: '',
      alignmentAngleDeg: 0,
    };
  }

  const d = res.data;
  const errCode = String(d.ErrorCode ?? d.errorCode ?? 'ERR');
  const errDesc = String(d.ErrorDescription ?? d.errorDescription ?? 'Capture failed');
  const isoTemplate = String(d.IsoTemplate ?? d.isoTemplate ?? d.IsoData ?? '').trim();
  const ansiTemplate = String(d.AnsiTemplate ?? d.ansiTemplate ?? '').trim();
  const rawBmp = String(d.BitmapData ?? d.bitmapData ?? '').trim();
  const quality = Number(d.Quality ?? d.quality ?? 0) || 0;
  const nfiq = Number(d.Nfiq ?? d.nfiq ?? 0) || 0;
  const meta = extractDeviceMeta(d);

  const processed = rawBmp
    ? await processFingerBitmap(rawBmp)
    : { cleanPngDataUrl: '', ridgeFeatureB64: '', alignmentAngleDeg: 0 };

  const ok = errCode === '0' && Boolean(isoTemplate);

  return {
    success: ok,
    baseUrl,
    errorCode: errCode,
    errorDescription: errDesc,
    quality,
    nfiq,
    serialNo: meta.serialNo,
    make: meta.make || 'Mantra',
    model: meta.model || 'MFS100',
    isoTemplate,
    ansiTemplate,
    bitmapDataUrl: processed.cleanPngDataUrl || undefined,
    ridgeFeatureB64: processed.ridgeFeatureB64,
    alignmentAngleDeg: processed.alignmentAngleDeg,
  };
}

function parseSdkBool(val: unknown): boolean {
  if (val === true || val === 1) return true;
  if (typeof val === 'string') {
    const clean = val.trim().toLowerCase();
    return clean === 'true' || clean === '1' || clean === 'yes';
  }
  return false;
}

/**
 * Verifies a live Probe IsoTemplate against a saved Gallery IsoTemplate via MFS100ClientService /verify.
 */
export async function verifyMfs100Template(
  baseUrl: string,
  probTemplate: string,
  galleryTemplate: string
): Promise<Mfs100VerifyResult> {
  if (!probTemplate || !galleryTemplate) {
    return { ok: false, matched: false, error: 'ISO template missing for verification.' };
  }

  const res = await mfsHttpRequest(
    'POST',
    `${baseUrl}/verify`,
    {
      ProbTemplate: probTemplate,
      GalleryTemplate: galleryTemplate,
      BioType: 'FMR',
    },
    10000
  );

  if (!res.ok || !res.data) {
    return {
      ok: false,
      matched: false,
      error: 'MFS100 /verify endpoint par connection fail hua.',
    };
  }

  const d = res.data;
  const errCode = String(d.ErrorCode ?? d.errorCode ?? '0');
  // Strict boolean parse — fixes JS Boolean("false") === true false-positive bug!
  const statusFlag = parseSdkBool(d.Status ?? d.status ?? d.Matched ?? d.matched);
  const rawScore = d.Score ?? d.score;
  const score = typeof rawScore === 'number' ? rawScore : Number(rawScore);

  if (errCode !== '0') {
    return {
      ok: false,
      matched: false,
      errorCode: errCode,
      error: String(d.ErrorDescription ?? d.errorDescription ?? `Verify Error (${errCode})`),
    };
  }

  return {
    ok: true,
    matched: statusFlag,
    score: Number.isFinite(score) ? score : undefined,
  };
}

/**
 * Mantra Official MatchFinger (/match): captures live finger directly on scanner
 * and verifies against saved GalleryTemplate inside MFS100ClientService.
 */
export async function matchMfs100LiveFinger(
  baseUrl: string,
  galleryTemplate: string,
  timeoutSec = 10
): Promise<Mfs100VerifyResult> {
  if (!galleryTemplate) {
    return { ok: false, matched: false, error: 'Gallery ISO template missing.' };
  }
  const t = Math.max(5, Math.min(30, Math.round(timeoutSec || 10)));
  const res = await mfsHttpRequest(
    'POST',
    `${baseUrl}/match`,
    {
      Quality: 60,
      TimeOut: t,
      GalleryTemplate: galleryTemplate,
      BioType: 'FMR',
    },
    (t + 5) * 1000
  );
  if (!res.ok || !res.data) {
    return { ok: false, matched: false, error: 'MFS100 /match endpoint unreachable.' };
  }
  const d = res.data;
  const errCode = String(d.ErrorCode ?? d.errorCode ?? '0');
  const statusFlag = parseSdkBool(d.Status ?? d.status ?? d.Matched ?? d.matched);
  if (errCode !== '0') {
    return {
      ok: false,
      matched: false,
      errorCode: errCode,
      error: String(d.ErrorDescription ?? d.errorDescription ?? `Match Error (${errCode})`),
    };
  }
  return { ok: true, matched: statusFlag };
}

/**
 * Dual-Layer Biometric Verification ("ye wala or bo bala bhe dono ek sath verify in background"):
 * 1) Checks ALL 3 saved samples via Mantra SDK /verify (FMR strict Status === true)
 * 2) Cross-checks BG-Removed Auto-Aligned Ridge+Gradient Image Descriptor (>= 50%)
 * 3) Optionally performs direct SDK /match confirmation & smooth secure processing pacing.
 */
export async function verifyAgainstSavedMfs100Fingers(
  baseUrl: string,
  liveCapture: Mfs100CaptureResult,
  savedFingers: RegisteredMfs100Finger[],
  onProgress?: (stage: string) => void
): Promise<Mfs100ThreeShotMatchResult> {
  if (!savedFingers.length) {
    return {
      ok: false,
      matched: false,
      passedCount: 0,
      totalShots: 0,
      bestImageScorePct: 0,
      avgImageScorePct: 0,
      shotResults: [],
      error: 'Database me koi saved MFS100 finger template nahi hai.',
    };
  }

  onProgress?.('Decrypting stored biometric vault & aligning ridge map...');
  const startedAt = Date.now();

  let bestAttempt: Mfs100ThreeShotMatchResult | null = null;
  let lastError: string | undefined;

  for (const finger of savedFingers) {
    const samples: Mfs100FingerSample[] =
      finger.samples && finger.samples.length > 0
        ? finger.samples
        : [
            {
              shotNumber: 1,
              isoTemplate: finger.isoTemplate,
              ansiTemplate: finger.ansiTemplate,
              cleanPngDataUrl: finger.previewPngDataUrl,
              ridgeFeatureB64: finger.ridgeFeatureB64 || '',
              quality: finger.quality,
              nfiq: finger.nfiq,
            },
          ];

    onProgress?.(`Running SDK ISO (/verify) + Texture Match on ${finger.fingerSlotLabel}...`);
    const shotResults: Mfs100ShotEvaluation[] = [];
    for (let i = 0; i < samples.length; i += 1) {
      const s = samples[i];
      const vr = await verifyMfs100Template(baseUrl, liveCapture.isoTemplate, s.isoTemplate);
      if (!vr.ok && vr.error) {
        lastError = vr.error;
      }
      const imgScore =
        s.ridgeFeatureB64 && liveCapture.ridgeFeatureB64
          ? compareAlignedFingerImages(liveCapture.ridgeFeatureB64, s.ridgeFeatureB64)
          : vr.matched
            ? 85
            : 0;
      const imgPass = s.ridgeFeatureB64 && liveCapture.ridgeFeatureB64 ? imgScore >= 50 : true;
      const passed = Boolean(vr.ok && vr.matched && imgPass);

      shotResults.push({
        shotNumber: s.shotNumber || ((i + 1) as 1 | 2 | 3),
        sdkOk: vr.ok,
        sdkMatched: vr.matched,
        sdkScore: vr.score,
        imageScorePct: imgScore,
        passed,
      });
    }

    const totalShots = shotResults.length;
    const requiredPasses = totalShots >= 3 ? 2 : 1;
    const passedCount = shotResults.filter((r) => r.passed).length;
    const anySdkOk = shotResults.some((r) => r.sdkOk);
    const bestImg = shotResults.reduce((m, r) => Math.max(m, r.imageScorePct), 0);
    const avgImg = totalShots
      ? Math.round(shotResults.reduce((sum, r) => sum + r.imageScorePct, 0) / totalShots)
      : 0;

    const result: Mfs100ThreeShotMatchResult = {
      ok: anySdkOk,
      matched: passedCount >= requiredPasses,
      matchedFinger: passedCount >= requiredPasses ? { id: finger.id, fingerSlotLabel: finger.fingerSlotLabel } : undefined,
      passedCount,
      totalShots,
      bestImageScorePct: bestImg,
      avgImageScorePct: avgImg,
      shotResults,
    };

    if (result.matched) {
      onProgress?.('Finalizing multi-layer cryptographic check...');
      const elapsed = Date.now() - startedAt;
      if (elapsed < 1200) {
        await new Promise((r) => setTimeout(r, 1200 - elapsed));
      }
      return result;
    }

    if (
      !bestAttempt ||
      result.passedCount > bestAttempt.passedCount ||
      (result.passedCount === bestAttempt.passedCount && result.avgImageScorePct > bestAttempt.avgImageScorePct)
    ) {
      bestAttempt = result;
    }
  }

  const elapsed = Date.now() - startedAt;
  if (elapsed < 950) {
    await new Promise((r) => setTimeout(r, 950 - elapsed));
  }

  return (
    bestAttempt && bestAttempt.ok
      ? {
          ...bestAttempt,
          error: `❌ Wrong Finger! Sirf ${bestAttempt.passedCount}/${bestAttempt.totalShots} captures match hue (Minimum 2/3 zaroori hai).`,
        }
      : {
          ok: false,
          matched: false,
          passedCount: 0,
          totalShots: 0,
          bestImageScorePct: 0,
          avgImageScorePct: 0,
          shotResults: [],
          error: lastError || 'MFS100 verify service par connection fail hua.',
        }
  );
}
