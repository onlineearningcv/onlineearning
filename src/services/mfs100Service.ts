/**
 * Mantra MFS100 (L0 / Local Client Service) Integration
 * Communicates with Mantra MFS100ClientService on:
 *   - HTTPS: https://localhost:8003/mfs100 (or 127.0.0.1:8003)
 *   - HTTP : http://localhost:8004/mfs100 (or 127.0.0.1:8004)
 * Returns raw finger photo (BitmapData) + ISO 19794-2 Template (IsoTemplate)
 * and runs real 1:1 biometric matching via /mfs100/verify.
 */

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
}

export interface Mfs100VerifyResult {
  ok: boolean;
  matched: boolean;
  score?: number;
  errorCode?: string;
  error?: string;
}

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

/**
 * Converts base64 BMP returned by MFS100 into a compact PNG Data URL for preview & Firestore storage.
 */
export async function compressBmpToPngDataUrl(bitmapBase64: string): Promise<string | undefined> {
  const clean = (bitmapBase64 || '').replace(/^data:image\/[^;]+;base64,/i, '').trim();
  if (!clean) return undefined;
  const rawSrc = `data:image/bmp;base64,${clean}`;
  if (typeof document === 'undefined') return rawSrc;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = 136;
        const h = 168;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawSrc);
          return;
        }
        ctx.fillStyle = '#030a17';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(rawSrc);
      }
    };
    img.onerror = () => resolve(rawSrc);
    img.src = rawSrc;
  });
}

/**
 * Captures live fingerprint image + ISO 19794-2 template via Mantra MFS100ClientService.
 * Note: TimeOut is passed in SECONDS per MFS100ClientService protocol.
 */
export async function captureMfs100Finger(
  baseUrl: string,
  minQuality = 50,
  timeoutSec = 15
): Promise<Mfs100CaptureResult> {
  const q = Math.max(20, Math.min(95, Math.round(minQuality || 50)));
  const t = Math.max(5, Math.min(30, Math.round(timeoutSec || 15)));

  const res = await mfsHttpRequest(
    'POST',
    `${baseUrl}/capture`,
    { Quality: q, TimeOut: t },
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

  const bitmapDataUrl = rawBmp ? await compressBmpToPngDataUrl(rawBmp) : undefined;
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
    bitmapDataUrl,
  };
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
  const statusFlag = Boolean(d.Status ?? d.status ?? d.Matched ?? d.matched);
  const rawScore = d.Score ?? d.score;
  const score = typeof rawScore === 'number' ? rawScore : undefined;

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
    score,
  };
}

/**
 * Tries matching live capture against all enrolled MFS100 Admin fingers.
 */
export async function verifyAgainstSavedMfs100Fingers(
  baseUrl: string,
  probIsoTemplate: string,
  savedFingers: Array<{ id: string; fingerSlotLabel: string; isoTemplate: string }>
): Promise<{
  ok: boolean;
  matched: boolean;
  matchedFinger?: { id: string; fingerSlotLabel: string };
  score?: number;
  error?: string;
}> {
  if (!savedFingers.length) {
    return { ok: false, matched: false, error: 'Database me koi saved MFS100 finger template nahi hai.' };
  }

  let anyOk = false;
  let lastError: string | undefined;
  for (const finger of savedFingers) {
    const vr = await verifyMfs100Template(baseUrl, probIsoTemplate, finger.isoTemplate);
    if (!vr.ok) {
      lastError = vr.error;
      continue;
    }
    anyOk = true;
    if (vr.matched) {
      return {
        ok: true,
        matched: true,
        matchedFinger: { id: finger.id, fingerSlotLabel: finger.fingerSlotLabel },
        score: vr.score,
      };
    }
  }

  return {
    ok: anyOk,
    matched: false,
    error: anyOk
      ? 'Wrong Finger! Yeh finger saved Admin ISO template se match nahi hui.'
      : lastError || 'MFS100 verify service par connection fail hua.',
  };
}
