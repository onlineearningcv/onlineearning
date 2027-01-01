import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildTotpOtpAuthUri,
  buildUpdatedPasswordVaultState,
  evaluatePasswordStrength,
  generateTotpCode,
  mergeAdminGmailSecurityRecords,
  parseTotpInput,
  suggestAdminGmailPassword,
} from '../src/utils/gmailSecurityVault';

test('Strong password suggester creates high-entropy unique passwords & detects weak passwords', () => {
  const weak = evaluatePasswordStrength('pass123');
  assert.equal(weak.isWeak, true);
  assert.equal(weak.label, 'Weak');

  const p1 = suggestAdminGmailPassword(18);
  const p2 = suggestAdminGmailPassword(18);
  assert.notEqual(p1, p2);
  assert.equal(p1.length, 18);
  assert.match(p1, /[A-Z]/);
  assert.match(p1, /[a-z]/);
  assert.match(p1, /\d/);
  assert.match(p1, /[^A-Za-z0-9]/);

  const report = evaluatePasswordStrength(p1);
  assert.equal(report.isWeak, false);
  assert.equal(report.label, 'Very Strong');
});

test('Password rotation preserves original submitted password and every older admin backup', () => {
  const first = buildUpdatedPasswordVaultState({
    existing: null,
    subId: 'SUB_1001',
    email: 'workeraccount912345@gmail.com',
    currentSubmittedPassword: 'weakUserPass1',
    newPassword: suggestAdminGmailPassword(18),
    note: 'First hardening',
    nowStr: '01 Jan 2027, 01:40 pm',
    nowMs: 1798791000000,
  });

  assert.equal(first.passwordBackups.length, 1);
  assert.equal(first.passwordBackups[0].password, 'weakUserPass1');
  assert.equal(first.passwordBackups[0].source, 'submitted');
  assert.ok(first.currentPassword);

  const rotatedPw = suggestAdminGmailPassword(18);
  const second = buildUpdatedPasswordVaultState({
    existing: first,
    subId: 'SUB_1001',
    email: 'workeraccount912345@gmail.com',
    currentSubmittedPassword: 'weakUserPass1',
    newPassword: rotatedPw,
    note: 'Second rotation',
    nowStr: '01 Jan 2027, 02:15 pm',
    nowMs: 1798793100000,
  });

  assert.equal(second.currentPassword, rotatedPw);
  assert.equal(second.passwordBackups.length, 2);
  assert.equal(second.passwordBackups[0].password, first.currentPassword);
  assert.equal(second.passwordBackups[0].source, 'admin_change');
  assert.equal(second.passwordBackups[1].password, 'weakUserPass1');
  assert.equal(second.passwordBackups[1].source, 'submitted');
});

test('RFC 6238 TOTP code generation, otpauth URI parsing, and Base32 validation', async () => {
  // RFC 6238 Appendix B SHA-1 vector: secret ASCII "12345678901234567890" -> Base32 GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
  // At 59 seconds (59000ms), 8-digit TOTP = 94287082, so 6-digit = 287082
  const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  const totp = await generateTotpCode(rfcSecret, 59_000, 30, 6);
  assert.equal(totp.code, '287082');

  const parsedUri = parseTotpInput(
    'otpauth://totp/Google:test991122%40gmail.com?secret=jbsw-y3dp ehpk 3pxp&issuer=Google'
  );
  assert.equal(parsedUri.secret, 'JBSWY3DPEHPK3PXP');
  assert.equal(parsedUri.issuer, 'Google');

  const built = buildTotpOtpAuthUri({
    email: 'test991122@gmail.com',
    secret: parsedUri.secret,
    issuer: 'OnlineEarning Admin',
  });
  assert.ok(built.startsWith('otpauth://totp/OnlineEarning%20Admin:'));
  assert.ok(built.includes('secret=JBSWY3DPEHPK3PXP'));

  assert.throws(() => parseTotpInput('INVALID*KEY!0189'), /Base32/i);
});

test('Merging offline/cloud security vault preserves union of password backups', () => {
  const recA = {
    subId: 'SUB_9',
    email: 'a123456@gmail.com',
    currentPassword: 'NewStrong!Password9',
    passwordBackups: [
      {
        password: 'OldPass1',
        backedUpAt: 't1',
        backedUpAtMs: 1000,
        source: 'submitted' as const,
      },
    ],
    authenticatorVerified: false,
    updatedAtMs: 2000,
  };
  const recB = {
    subId: 'SUB_9',
    email: 'a123456@gmail.com',
    currentPassword: 'NewerStrong!Password9',
    passwordBackups: [
      {
        password: 'NewStrong!Password9',
        backedUpAt: 't2',
        backedUpAtMs: 3000,
        source: 'admin_change' as const,
      },
    ],
    authenticatorVerified: true,
    updatedAtMs: 4000,
  };
  const merged = mergeAdminGmailSecurityRecords(recA, recB);
  assert.equal(merged.currentPassword, 'NewerStrong!Password9');
  assert.equal(merged.authenticatorVerified, true);
  assert.equal(merged.passwordBackups.length, 2);
});

test('Security boundary: Admin Gmail Security Vault stays strictly on Admin-only paths and never mutates submissions/{subId}', () => {
  const rootDir = path.resolve(import.meta.dirname || '.', '..');
  const syncSrc = fs.readFileSync(path.join(rootDir, 'src', 'services', 'firestoreSync.ts'), 'utf8');
  const vaultFnIdx = syncSrc.indexOf('async function persistAdminGmailSecurityRecord');
  assert.ok(vaultFnIdx > 0);
  const vaultSection = syncSrc.slice(vaultFnIdx, vaultFnIdx + 3500);
  assert.ok(vaultSection.includes('GMAILSEC_'));
  assert.ok(vaultSection.includes('adminSecurity/gmailVault/'));
  assert.equal(vaultSection.includes("doc(db, 'submissions'"), false);
});
