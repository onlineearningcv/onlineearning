/**
 * WebAuthn / FIDO2 Passkey Service for Super Admin Double-Lock
 * Binds personal device biometrics (Windows Hello Fingerprint / Face / PIN / Phone Passkey)
 * with Mantra/Morpho L1 hardware verification so no other person can unlock Admin on the same L1 scanner.
 */
import type { RegisteredPasskey } from '../types';

function toBase64Url(input: ArrayBuffer | Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64url: string): ArrayBuffer {
  const base64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = base64.length % 4;
  const padded = pad ? base64 + '='.repeat(4 - pad) : base64;
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer as ArrayBuffer;
}

/**
 * Checks browser WebAuthn & platform user-verifying authenticator support.
 */
export async function isWebAuthnSupported(): Promise<{
  supported: boolean;
  platformAvailable: boolean;
  secureContext: boolean;
}> {
  const secureContext = typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false;
  const supported =
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.credentials?.create) &&
    Boolean(navigator.credentials?.get);

  let platformAvailable = false;
  if (supported && typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
    try {
      platformAvailable = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch {
      platformAvailable = false;
    }
  }

  return { supported, platformAvailable, secureContext };
}

/**
 * Registers a personal biometric Passkey bound to current rpId (hostname).
 */
export async function registerAdminPasskey(
  adminEmail: string,
  label: string
): Promise<RegisteredPasskey> {
  const cap = await isWebAuthnSupported();
  if (!cap.secureContext) {
    throw new Error('Passkey registration requires HTTPS or localhost.');
  }
  if (!cap.supported) {
    throw new Error('Aapke browser me WebAuthn / Passkey support available nahi hai.');
  }

  const rpId = window.location.hostname || 'localhost';
  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);

  const userKeySource = (adminEmail || 'super-admin').trim().toLowerCase();
  const userId = new TextEncoder().encode(`admin:${userKeySource}:${rpId}`);
  const cleanLabel = (label || '').trim() || `Admin Passkey (${rpId})`;

  try {
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: {
          name: 'OnlineEarning Admin',
          id: rpId,
        },
        user: {
          id: userId,
          name: adminEmail || 'admin@onlineearning.cv',
          displayName: cleanLabel,
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;

    if (!cred || !cred.rawId) {
      throw new Error('Passkey creation cancelled ya empty response mila.');
    }

    const rawIdB64 = toBase64Url(cred.rawId);
    const shortHash = rawIdB64.slice(0, 8);

    return {
      id: `pk_${Date.now().toString(36)}_${shortHash}`,
      rawIdB64,
      label: cleanLabel,
      rpId,
      registeredAt: new Date().toISOString(),
    };
  } catch (err) {
    if (err instanceof DOMException) {
      if (err.name === 'NotAllowedError') {
        throw new Error('Passkey prompt cancel ho gaya ya timeout ho gaya. Phir se try karein.');
      }
      if (err.name === 'InvalidStateError') {
        throw new Error('Ye device Passkey pehle se registered hai.');
      }
      if (err.name === 'SecurityError') {
        throw new Error(`Security error: Passkey domain "${rpId}" par allow nahi hua.`);
      }
    }
    throw new Error(err instanceof Error ? err.message : 'Passkey registration fail ho gaya.');
  }
}

/**
 * Verifies user biometric/PIN via stored WebAuthn Passkeys for current hostname.
 */
export async function verifyAdminPasskey(passkeys: RegisteredPasskey[]): Promise<{
  ok: boolean;
  matched?: RegisteredPasskey;
  error?: string;
}> {
  const cap = await isWebAuthnSupported();
  if (!cap.supported || !cap.secureContext) {
    return { ok: false, error: 'Browser me WebAuthn Passkey verification available nahi hai.' };
  }

  const currentHost = window.location.hostname || 'localhost';
  const eligible = passkeys.filter((p) => !p.rpId || p.rpId === currentHost);
  if (eligible.length === 0) {
    return {
      ok: false,
      error: `Current domain (${currentHost}) ke liye koi registered Passkey nahi mili.`,
    };
  }

  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);

  try {
    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: currentHost,
        allowCredentials: eligible.map((p) => ({
          type: 'public-key' as const,
          id: fromBase64Url(p.rawIdB64),
        })),
        userVerification: 'required',
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion || !assertion.rawId) {
      return { ok: false, error: 'Passkey verification cancel ho gaya.' };
    }

    const response = assertion.response as AuthenticatorAssertionResponse;
    const authData = new Uint8Array(response.authenticatorData);
    // Byte 32 bit 2 (0x04) confirms real User Verification (Biometric / Windows Hello / PIN)
    const userVerified = authData.length > 32 && (authData[32] & 0x04) !== 0;
    if (!userVerified) {
      return { ok: false, error: 'Biometric User Verification (UV) flag confirm nahi hua.' };
    }

    const returnedId = toBase64Url(assertion.rawId);
    const matched = eligible.find((p) => p.rawIdB64 === returnedId);
    if (!matched) {
      return { ok: false, error: 'Scanned Passkey registered admin passkey list se match nahi hui.' };
    }

    return { ok: true, matched };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotAllowedError') {
      return {
        ok: false,
        error: 'Biometric / Passkey verification cancel ya mismatch ho gaya. Apna fingerprint/PIN verify karein.',
      };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Passkey verify karne me error aaya.',
    };
  }
}
