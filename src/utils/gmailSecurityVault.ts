import { generateStrongRandomPassword } from '../../shared/gmailIdentity.mjs';
import type { AdminGmailPasswordBackup, AdminGmailSecurityRecord } from '../types';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * Generates a high-entropy strong random password matching our Telegram Bot generator
 * (CSPRNG uppercase, lowercase, digits, and symbols).
 */
export function suggestAdminGmailPassword(length = 18): string {
  const targetLen = Math.max(16, Math.min(32, Math.floor(length || 18)));
  return generateStrongRandomPassword(targetLen);
}

export interface PasswordStrengthReport {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Weak' | 'Fair' | 'Strong' | 'Very Strong';
  isWeak: boolean;
  reasons: string[];
}

export function evaluatePasswordStrength(password: string): PasswordStrengthReport {
  const pw = String(password || '');
  const reasons: string[] = [];
  const hasLower = /[a-z]/.test(pw);
  const hasUpper = /[A-Z]/.test(pw);
  const hasDigit = /\d/.test(pw);
  const hasSymbol = /[^A-Za-z0-9]/.test(pw);

  if (pw.length < 12) reasons.push('Under 12 characters');
  if (!hasLower) reasons.push('Missing lowercase');
  if (!hasUpper) reasons.push('Missing uppercase');
  if (!hasDigit) reasons.push('Missing number');
  if (!hasSymbol) reasons.push('Missing special symbol');

  let scoreNum = 0;
  if (pw.length >= 10) scoreNum += 1;
  if (pw.length >= 14) scoreNum += 1;
  if (hasLower && hasUpper) scoreNum += 1;
  if (hasDigit && hasSymbol) scoreNum += 1;
  if (pw.length < 8) scoreNum = Math.min(scoreNum, 1);

  const score = Math.max(0, Math.min(4, scoreNum)) as 0 | 1 | 2 | 3 | 4;
  const label: PasswordStrengthReport['label'] =
    score <= 1 ? 'Weak' : score === 2 ? 'Fair' : score === 3 ? 'Strong' : 'Very Strong';

  return {
    score,
    label,
    isWeak: score <= 2,
    reasons,
  };
}

/**
 * Parses either a raw Base32 setup key or an `otpauth://totp/...` URI into a clean uppercase Base32 secret.
 */
export function parseTotpInput(raw: string): {
  secret: string;
  label?: string;
  issuer?: string;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { secret: '' };
  }

  let candidateSecret = trimmed;
  let parsedLabel: string | undefined;
  let parsedIssuer: string | undefined;

  if (trimmed.toLowerCase().startsWith('otpauth://')) {
    try {
      const normalizedUri = trimmed.replace(/^otpauth:\/\//i, 'https://');
      const u = new URL(normalizedUri);
      const sec = u.searchParams.get('secret') || '';
      const iss = u.searchParams.get('issuer') || '';
      const pathLabel = decodeURIComponent(u.pathname.replace(/^\/+/, ''));
      if (sec) candidateSecret = sec;
      if (iss) parsedIssuer = iss;
      if (pathLabel) parsedLabel = pathLabel;
    } catch {
      throw new Error('Invalid otpauth:// TOTP URL format.');
    }
  }

  const cleaned = candidateSecret
    .toUpperCase()
    .replace(/[\s-]+/g, '')
    .replace(/=+$/g, '');

  if (cleaned.length < 16) {
    throw new Error('Authenticator Base32 secret must be at least 16 characters.');
  }
  for (let i = 0; i < cleaned.length; i += 1) {
    if (!BASE32_ALPHABET.includes(cleaned[i])) {
      throw new Error(`Invalid Base32 character "${cleaned[i]}" in Authenticator secret.`);
    }
  }

  return {
    secret: cleaned,
    ...(parsedLabel ? { label: parsedLabel } : {}),
    ...(parsedIssuer ? { issuer: parsedIssuer } : {}),
  };
}

export function base32ToBytes(secret: string): Uint8Array {
  const cleaned = String(secret || '')
    .toUpperCase()
    .replace(/[\s-]+/g, '')
    .replace(/=+$/g, '');
  if (!cleaned) return new Uint8Array(0);

  let bits = 0;
  let value = 0;
  const out: number[] = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error(`Invalid Base32 character "${cleaned[i]}"`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/**
 * Generates an RFC 6238 / RFC 4226 TOTP 6-digit verification code using WebCrypto HMAC-SHA1.
 */
export async function generateTotpCode(
  rawSecret: string,
  timestampMs = Date.now(),
  stepSec = 30,
  digits = 6
): Promise<{ code: string; remainingSec: number; stepSec: number }> {
  const { secret } = parseTotpInput(rawSecret);
  if (!secret) {
    throw new Error('Authenticator secret is empty.');
  }
  const keyBytes = base32ToBytes(secret);
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.subtle) {
    throw new Error('WebCrypto subtle API unavailable for TOTP calculation.');
  }

  const epochSec = Math.floor(timestampMs / 1000);
  const counter = Math.floor(epochSec / stepSec);
  const remainingSec = stepSec - (epochSec % stepSec);

  const counterBuf = new ArrayBuffer(8);
  const view = new DataView(counterBuf);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  view.setUint32(0, high, false);
  view.setUint32(4, low, false);

  const cryptoKey = await cryptoObj.subtle.importKey(
    'raw',
    keyBytes as Uint8Array<ArrayBuffer>,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await cryptoObj.subtle.sign('HMAC', cryptoKey, counterBuf));
  const offset = sig[sig.length - 1] & 0x0f;
  const binary =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  const mod = 10 ** digits;
  const code = String(binary % mod).padStart(digits, '0');
  return { code, remainingSec, stepSec };
}

export function buildTotpOtpAuthUri(params: {
  email: string;
  secret: string;
  issuer?: string;
}): string {
  const issuer = (params.issuer || 'OnlineEarning Admin').trim();
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(params.email.trim())}`;
  const cleanSec = parseTotpInput(params.secret).secret;
  return `otpauth://totp/${label}?secret=${encodeURIComponent(cleanSec)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function buildUpdatedPasswordVaultState(params: {
  existing?: AdminGmailSecurityRecord | null;
  subId: string;
  email: string;
  currentSubmittedPassword?: string;
  newPassword: string;
  note?: string;
  nowStr: string;
  nowMs: number;
}): AdminGmailSecurityRecord {
  const existing = params.existing;
  const cleanNew = String(params.newPassword || '').trim();
  if (cleanNew.length < 8) {
    throw new Error('New password must be at least 8 characters long.');
  }

  const nextBackups: AdminGmailPasswordBackup[] = [...(existing?.passwordBackups || [])];
  const prevActivePw = String(existing?.currentPassword || '').trim();
  const initialSubmittedPw = String(params.currentSubmittedPassword || '').trim();

  // Always preserve the original user-submitted password first if not yet backed up.
  if (!existing?.currentPassword && initialSubmittedPw && initialSubmittedPw !== cleanNew) {
    const alreadySaved = nextBackups.some(
      (b) => b.password === initialSubmittedPw && b.source === 'submitted'
    );
    if (!alreadySaved) {
      nextBackups.unshift({
        password: initialSubmittedPw,
        backedUpAt: params.nowStr,
        backedUpAtMs: params.nowMs,
        source: 'submitted',
        note: 'Original submitted password (auto-backed up on first Admin rotation)',
      });
    }
  } else if (prevActivePw && prevActivePw !== cleanNew) {
    const lastEntry = nextBackups[0];
    if (!lastEntry || lastEntry.password !== prevActivePw) {
      nextBackups.unshift({
        password: prevActivePw,
        backedUpAt: existing?.passwordUpdatedAt || params.nowStr,
        backedUpAtMs: params.nowMs,
        source: 'admin_change',
        note: params.note ? `Rotated: ${params.note}` : 'Backed up before password change',
      });
    }
  }

  return {
    subId: params.subId,
    email: params.email,
    currentPassword: cleanNew,
    passwordUpdatedAt: params.nowStr,
    passwordUpdatedAtMs: params.nowMs,
    passwordBackups: nextBackups,
    authenticatorVerified: Boolean(existing?.authenticatorVerified),
    ...(existing?.authenticatorLabel ? { authenticatorLabel: existing.authenticatorLabel } : {}),
    ...(existing?.authenticatorSecret ? { authenticatorSecret: existing.authenticatorSecret } : {}),
    ...(existing?.authenticatorRecoveryCodes
      ? { authenticatorRecoveryCodes: existing.authenticatorRecoveryCodes }
      : {}),
    ...(existing?.authenticatorVerifiedAt
      ? { authenticatorVerifiedAt: existing.authenticatorVerifiedAt }
      : {}),
    ...(existing?.authenticatorVerifiedAtMs
      ? { authenticatorVerifiedAtMs: existing.authenticatorVerifiedAtMs }
      : {}),
    ...(params.note
      ? { securityNote: params.note }
      : existing?.securityNote
        ? { securityNote: existing.securityNote }
        : {}),
    updatedAt: params.nowStr,
    updatedAtMs: params.nowMs,
  };
}

export function mergePasswordBackups(
  a: AdminGmailPasswordBackup[] = [],
  b: AdminGmailPasswordBackup[] = []
): AdminGmailPasswordBackup[] {
  const seen = new Map<string, AdminGmailPasswordBackup>();
  for (const item of [...a, ...b]) {
    if (!item || !item.password) continue;
    const key = `${item.password}::${item.backedUpAtMs || 0}::${item.source || ''}`;
    if (!seen.has(key)) {
      seen.set(key, item);
    }
  }
  return Array.from(seen.values()).sort((x, y) => (y.backedUpAtMs || 0) - (x.backedUpAtMs || 0));
}

export function mergeAdminGmailSecurityRecords(
  a: AdminGmailSecurityRecord,
  b: AdminGmailSecurityRecord
): AdminGmailSecurityRecord {
  const aMs = Number(a.updatedAtMs || 0);
  const bMs = Number(b.updatedAtMs || 0);
  const newer = bMs > aMs ? b : a;
  const older = bMs > aMs ? a : b;
  return {
    ...older,
    ...newer,
    subId: newer.subId || older.subId,
    email: newer.email || older.email,
    passwordBackups: mergePasswordBackups(newer.passwordBackups, older.passwordBackups),
  };
}
