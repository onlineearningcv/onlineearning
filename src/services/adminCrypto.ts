import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { ADMIN_EMAIL, db } from '../firebase';

const DEFAULT_BOOT_PIN = '121521';
const PEPPER = 'OE-ADMIN-VAULT-2026-SEC-V3';

function bufToB64(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < arr.length; i += 1) {
    bin += String.fromCharCode(arr[i]);
  }
  return btoa(bin);
}

function b64ToBuf(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function sha256Hex(text: string): Promise<string> {
  const enc = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function getOrCreateVaultMasterSecret(): Promise<string> {
  try {
    const vRef = doc(db, 'config', 'adminVault');
    const snap = await getDoc(vRef);
    if (snap.exists() && typeof snap.data()?.vaultKey === 'string' && snap.data()?.vaultKey.length >= 24) {
      return String(snap.data()!.vaultKey);
    }
    const rnd = new Uint8Array(32);
    crypto.getRandomValues(rnd);
    const freshKey = bufToB64(rnd);
    await setDoc(vRef, {
      vaultKey: freshKey,
      ownerEmail: ADMIN_EMAIL,
      createdAt: serverTimestamp(),
    });
    return freshKey;
  } catch {
    return `${ADMIN_EMAIL}::${PEPPER}`;
  }
}

const aesKeyCache = new Map<string, Promise<CryptoKey>>();

async function deriveAesKey(saltStr: string): Promise<CryptoKey> {
  const existing = aesKeyCache.get(saltStr);
  if (existing) return existing;
  const derivedPromise = (async () => {
    const master = await getOrCreateVaultMasterSecret();
    const baseKey = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(`${master}:${PEPPER}`),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: new TextEncoder().encode(saltStr),
        iterations: 60000,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  })().catch((err) => {
    aesKeyCache.delete(saltStr);
    throw err;
  });
  aesKeyCache.set(saltStr, derivedPromise);
  return derivedPromise;
}

export interface EncryptedVaultBlob {
  v: 2;
  iv: string;
  ct: string;
}

export async function encryptAdminVaultJson<T>(data: T): Promise<EncryptedVaultBlob> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey('OE_BIOMETRIC_VAULT_SALT_V2');
  const plain = new TextEncoder().encode(JSON.stringify(data));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as Uint8Array<ArrayBuffer> },
    key,
    plain
  );
  return {
    v: 2,
    iv: bufToB64(iv),
    ct: bufToB64(cipher),
  };
}

export async function decryptAdminVaultJson<T>(blob: unknown): Promise<T | null> {
  if (!blob || typeof blob !== 'object') return null;
  const rec = blob as Partial<EncryptedVaultBlob>;
  if (!rec.iv || !rec.ct) return null;
  try {
    const key = await deriveAesKey('OE_BIOMETRIC_VAULT_SALT_V2');
    const iv = b64ToBuf(rec.iv) as Uint8Array<ArrayBuffer>;
    const ct = b64ToBuf(rec.ct) as Uint8Array<ArrayBuffer>;
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  } catch {
    return null;
  }
}

export interface AdminSecurityPinState {
  is12DigitConfigured: boolean;
  pinHash?: string;
  pinSalt?: string;
  updatedAtLabel?: string;
}

export async function loadAdminSecurityPinState(): Promise<AdminSecurityPinState> {
  try {
    const snap = await getDoc(doc(db, 'config', 'adminSecurity'));
    if (!snap.exists()) return { is12DigitConfigured: false };
    const d = snap.data() as Record<string, unknown>;
    return {
      is12DigitConfigured: Boolean(d.is12DigitConfigured && d.pinHash && d.pinSalt),
      pinHash: d.pinHash ? String(d.pinHash) : undefined,
      pinSalt: d.pinSalt ? String(d.pinSalt) : undefined,
      updatedAtLabel: d.updatedAtLabel ? String(d.updatedAtLabel) : undefined,
    };
  } catch {
    return { is12DigitConfigured: false };
  }
}

export async function createSalted12DigitPinHash(
  new12DigitCode: string
): Promise<{ pinSalt: string; pinHash: string }> {
  const clean = new12DigitCode.trim();
  if (!/^\d{12}$/.test(clean)) {
    throw new Error('Security code bilkul 12 digits (numbers only) ka hona chahiye.');
  }
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const pinSalt = bufToB64(saltBytes);
  const pinHash = await sha256Hex(`${pinSalt}:${PEPPER}:${clean}`);
  return { pinSalt, pinHash };
}

export async function verifySalted12DigitPinHash(
  enteredCode: string,
  pinSalt?: string,
  pinHash?: string
): Promise<boolean> {
  if (!pinSalt || !pinHash) return false;
  const hashed = await sha256Hex(`${pinSalt}:${PEPPER}:${enteredCode.trim()}`);
  return hashed === pinHash;
}

export async function verifyAdminDeskCode(enteredCode: string): Promise<{
  ok: boolean;
  needs12DigitSetup: boolean;
}> {
  const clean = enteredCode.trim();
  const state = await loadAdminSecurityPinState();
  if (!state.is12DigitConfigured || !state.pinHash || !state.pinSalt) {
    return {
      ok: clean === DEFAULT_BOOT_PIN,
      needs12DigitSetup: clean === DEFAULT_BOOT_PIN,
    };
  }
  const ok = await verifySalted12DigitPinHash(clean, state.pinSalt, state.pinHash);
  return {
    ok,
    needs12DigitSetup: false,
  };
}

export async function saveAdmin12DigitPin(new12DigitCode: string): Promise<void> {
  const { pinSalt, pinHash } = await createSalted12DigitPinHash(new12DigitCode);
  await setDoc(
    doc(db, 'config', 'adminSecurity'),
    {
      is12DigitConfigured: true,
      pinSalt,
      pinHash,
      updatedAtLabel: new Date().toLocaleString('en-IN'),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}
