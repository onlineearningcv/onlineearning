import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const FIRST_NAMES = [
  'Aarav', 'Aditya', 'Aman', 'Ankit', 'Arjun', 'Ayush', 'Deepak', 'Gaurav',
  'Harsh', 'Karan', 'Manish', 'Mohit', 'Nikhil', 'Pankaj', 'Pranav', 'Rahul',
  'Rishabh', 'Rohan', 'Sahil', 'Vikram', 'Ananya', 'Divya', 'Kavya', 'Neha',
  'Pooja', 'Priya', 'Riya', 'Sneha', 'Simran', 'Kajal',
];

const LAST_NAMES = [
  'Sharma', 'Verma', 'Gupta', 'Kumar', 'Singh', 'Yadav', 'Patel', 'Joshi',
  'Mishra', 'Tiwari', 'Chauhan', 'Pandey', 'Maurya', 'Rajput', 'Thakur', 'Nair',
];

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%*-_';

export function generateStrongFbPassword(length = 18) {
  const len = Math.max(14, Math.min(32, Math.floor(length || 18)));
  const pool = UPPER + LOWER + DIGITS + SYMBOLS;
  const chars = [
    UPPER[crypto.randomInt(UPPER.length)],
    LOWER[crypto.randomInt(LOWER.length)],
    DIGITS[crypto.randomInt(DIGITS.length)],
    SYMBOLS[crypto.randomInt(SYMBOLS.length)],
  ];
  while (chars.length < len) {
    chars.push(pool[crypto.randomInt(pool.length)]);
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

/**
 * Normalizes any valid Facebook profile/page URL into a deterministic canonical key
 * so tracking params, mobile subdomains (`m.facebook.com`), or trailing slashes
 * cannot bypass duplicate-account checks.
 */
export function normalizeFacebookProfileUrl(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) {
    return { valid: false, error: 'Facebook profile link is required.' };
  }

  let candidate = raw;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { valid: false, error: 'Invalid Facebook profile URL format.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\.|^m\.|^mbasic\.|^web\./, '');
  if (host !== 'facebook.com' && host !== 'fb.com') {
    return { valid: false, error: 'URL must be a facebook.com or fb.com profile link.' };
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  if (!cleanPath || cleanPath === '/') {
    return { valid: false, error: 'Include your specific Facebook username or profile ID in the link.' };
  }

  // Case 1: /profile.php?id=1000...
  if (cleanPath.toLowerCase() === '/profile.php') {
    const idParam = (parsed.searchParams.get('id') || '').trim();
    if (!/^\d{6,22}$/.test(idParam)) {
      return { valid: false, error: 'profile.php link must contain a valid numeric id parameter.' };
    }
    return {
      valid: true,
      profileType: 'id',
      handleOrId: idParam,
      canonicalKey: `fb:id:${idParam}`,
      canonicalUrl: `https://www.facebook.com/profile.php?id=${idParam}`,
    };
  }

  // Case 2: /share/... or unsupported root utility routes
  const segments = cleanPath.split('/').filter(Boolean);
  const firstSeg = segments[0] || '';
  const blockedRoutes = new Set([
    'login', 'reg', 'r.php', 'signup', 'recover', 'help', 'settings',
    'privacy', 'policies', 'watch', 'marketplace', 'gaming', 'events',
  ]);
  if (blockedRoutes.has(firstSeg.toLowerCase())) {
    return { valid: false, error: 'Paste your created Facebook profile link, not a generic system/login page.' };
  }

  // Support /people/Name/1000...
  if (firstSeg.toLowerCase() === 'people' && segments[2] && /^\d{6,22}$/.test(segments[2])) {
    return {
      valid: true,
      profileType: 'id',
      handleOrId: segments[2],
      canonicalKey: `fb:id:${segments[2]}`,
      canonicalUrl: `https://www.facebook.com/profile.php?id=${segments[2]}`,
    };
  }

  if (!/^[A-Za-z0-9.]{5,80}$/.test(firstSeg)) {
    return { valid: false, error: 'Facebook username in URL looks invalid.' };
  }

  const normalizedHandle = firstSeg.toLowerCase();
  return {
    valid: true,
    profileType: 'vanity',
    handleOrId: normalizedHandle,
    canonicalKey: `fb:handle:${normalizedHandle}`,
    canonicalUrl: `https://www.facebook.com/${normalizedHandle}`,
  };
}

export function generateGuidedFbSession({ uid = 'worker', channel = 'web' } = {}) {
  const firstName = FIRST_NAMES[crypto.randomInt(FIRST_NAMES.length)];
  const lastName = LAST_NAMES[crypto.randomInt(LAST_NAMES.length)];
  const suffix = String(crypto.randomInt(100000, 999999));
  const cleanHandle = `${firstName}${lastName}${suffix}`.toLowerCase().replace(/[^a-z0-9]/g, '');
  const nowMs = Date.now();
  return {
    sessionId: `FBSES-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    uid: String(uid),
    channel: String(channel),
    firstName,
    lastName,
    fullName: `${firstName} ${lastName}`,
    dob: '15 Jun 2000',
    suggestedHandle: cleanHandle,
    password: generateStrongFbPassword(18),
    createdAtMs: nowMs,
    expiresAtMs: nowMs + 30 * 60 * 1000,
  };
}

/**
 * Computes exact SHA-256 and, when `sharp` + valid raster image are supplied,
 * a 64-bit difference hash (`dHash`) + compressed WebP buffer for duplicate proof catching.
 */
export async function computeProofHashes(imageBuffer, sharpLib = null) {
  const sha256 = crypto.createHash('sha256').update(imageBuffer).digest('hex');
  let dhashHex = null;
  let optimizedDataUrl = null;
  let width = null;
  let height = null;

  if (sharpLib) {
    try {
      const img = sharpLib(imageBuffer).rotate();
      const meta = await img.metadata();
      width = meta.width || null;
      height = meta.height || null;

      // 9x8 grayscale for classic 64-bit perceptual dHash
      const { data: gray } = await img
        .clone()
        .resize(9, 8, { fit: 'fill' })
        .grayscale()
        .raw()
        .toBuffer({ resolveWithObject: true });

      if (gray && gray.length >= 72) {
        let bits = 0n;
        for (let y = 0; y < 8; y += 1) {
          for (let x = 0; x < 8; x += 1) {
            const left = gray[y * 9 + x];
            const right = gray[y * 9 + x + 1];
            bits = (bits << 1n) | (left > right ? 1n : 0n);
          }
        }
        dhashHex = bits.toString(16).padStart(16, '0');
      }

      const webpBuf = await img
        .clone()
        .resize({ width: 900, withoutEnlargement: true })
        .webp({ quality: 78 })
        .toBuffer();
      optimizedDataUrl = `data:image/webp;base64,${webpBuf.toString('base64')}`;
    } catch {
      // Fallback cleanly to exact SHA-256
    }
  }

  return {
    sha256,
    dhashHex,
    optimizedDataUrl,
    width,
    height,
    bytes: imageBuffer.length,
  };
}

export function hammingDistanceHex64(hexA, hexB) {
  if (!hexA || !hexB || hexA.length !== 16 || hexB.length !== 16) return 64;
  try {
    let diff = BigInt(`0x${hexA}`) ^ BigInt(`0x${hexB}`);
    let count = 0;
    while (diff > 0n) {
      count += Number(diff & 1n);
      diff >>= 1n;
    }
    return count;
  } catch {
    return 64;
  }
}

export function decodeBase64Image(rawInput, maxBytes = 5 * 1024 * 1024) {
  const str = String(rawInput || '').trim();
  if (!str) return { ok: false, error: 'Image screenshot data is empty.' };
  const match = str.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  const b64 = match ? match[2] : str;
  try {
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length) return { ok: false, error: 'Decoded image buffer is empty.' };
    if (buf.length > maxBytes) {
      return { ok: false, error: `Screenshot exceeds max allowed size (${Math.round(maxBytes / 1024 / 1024)} MB).` };
    }
    return { ok: true, buffer: buf, mimeHint: match ? `image/${match[1]}` : 'application/octet-stream' };
  } catch {
    return { ok: false, error: 'Malformed base64 screenshot payload.' };
  }
}

export function createJsonStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'fb-db.json');

  function read() {
    if (!fs.existsSync(dbPath)) {
      return {
        sessions: [],
        submittedProfiles: [],
        proofHashes: [],
        guards: {},
        stats: { sessionsIssued: 0, approvedCount: 0, rejectedCount: 0, blockedDuplicates: 0 },
      };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
      return {
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        submittedProfiles: Array.isArray(parsed.submittedProfiles) ? parsed.submittedProfiles : [],
        proofHashes: Array.isArray(parsed.proofHashes) ? parsed.proofHashes : [],
        guards: parsed.guards && typeof parsed.guards === 'object' ? parsed.guards : {},
        stats: parsed.stats || { sessionsIssued: 0, approvedCount: 0, rejectedCount: 0, blockedDuplicates: 0 },
      };
    } catch {
      return {
        sessions: [],
        submittedProfiles: [],
        proofHashes: [],
        guards: {},
        stats: { sessionsIssued: 0, approvedCount: 0, rejectedCount: 0, blockedDuplicates: 0 },
      };
    }
  }

  function write(data) {
    const tmp = `${dbPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, dbPath);
  }

  return { dbPath, read, write };
}
