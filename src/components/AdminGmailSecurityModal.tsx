import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import {
  adminChangeGmailPasswordWithBackupDoc,
  adminUpdateGmailAuthenticatorDoc,
} from '../services/firestoreSync';
import type {
  AdminGmailSecurityRecord,
  BuyerGmailRecord,
  TaskSubmission,
} from '../types';
import {
  buildTotpOtpAuthUri,
  evaluatePasswordStrength,
  generateTotpCode,
  suggestAdminGmailPassword,
} from '../utils/gmailSecurityVault';

interface AdminGmailSecurityModalProps {
  submission: TaskSubmission;
  securityRecord?: AdminGmailSecurityRecord | null;
  assignedBuyerGmail?: BuyerGmailRecord | null;
  assignedBuyerName?: string;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const AdminGmailSecurityModal: React.FC<AdminGmailSecurityModalProps> = ({
  submission,
  securityRecord,
  assignedBuyerGmail,
  assignedBuyerName,
  onClose,
  onToast,
}) => {
  const email = submission.submittedEmail || securityRecord?.email || '';
  const activePassword =
    securityRecord?.currentPassword || submission.submittedPassword || '';
  const activeStrength = useMemo(
    () => evaluatePasswordStrength(activePassword),
    [activePassword]
  );

  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [newPassword, setNewPassword] = useState(() => suggestAdminGmailPassword(18));
  const [showNewPw, setShowNewPw] = useState(true);
  const [pwNote, setPwNote] = useState('');
  const [syncToBuyer, setSyncToBuyer] = useState(false);
  const [savingPw, setSavingPw] = useState(false);
  const [revealedBackupIdx, setRevealedBackupIdx] = useState<Record<number, boolean>>({});

  const newPwStrength = useMemo(() => evaluatePasswordStrength(newPassword), [newPassword]);

  const [authVerified, setAuthVerified] = useState<boolean>(
    Boolean(securityRecord?.authenticatorVerified)
  );
  const [authLabel, setAuthLabel] = useState<string>(
    securityRecord?.authenticatorLabel || 'Google Authenticator (2FA)'
  );
  const [authSecretInput, setAuthSecretInput] = useState<string>(
    securityRecord?.authenticatorSecret || ''
  );
  const [showAuthSecret, setShowAuthSecret] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string>(
    securityRecord?.authenticatorRecoveryCodes || ''
  );
  const [securityNote, setSecurityNote] = useState<string>(
    securityRecord?.securityNote || ''
  );
  const [savingAuth, setSavingAuth] = useState(false);

  const [totpCode, setTotpCode] = useState<string>('');
  const [totpRemaining, setTotpRemaining] = useState<number>(30);
  const [totpError, setTotpError] = useState<string>('');
  const [totpQrUrl, setTotpQrUrl] = useState<string>('');

  useEffect(() => {
    setAuthVerified(Boolean(securityRecord?.authenticatorVerified));
    if (securityRecord?.authenticatorLabel) {
      setAuthLabel(securityRecord.authenticatorLabel);
    }
    if (securityRecord?.authenticatorSecret !== undefined) {
      setAuthSecretInput(securityRecord.authenticatorSecret || '');
    }
    if (securityRecord?.authenticatorRecoveryCodes !== undefined) {
      setRecoveryCodes(securityRecord.authenticatorRecoveryCodes || '');
    }
    if (securityRecord?.securityNote !== undefined) {
      setSecurityNote(securityRecord.securityNote || '');
    }
  }, [securityRecord]);

  // Live RFC 6238 TOTP ticker whenever a valid Base32 setup secret is present
  useEffect(() => {
    const raw = authSecretInput.trim();
    if (!raw) {
      setTotpCode('');
      setTotpError('');
      setTotpQrUrl('');
      return;
    }
    let active = true;
    const refresh = async () => {
      try {
        const res = await generateTotpCode(raw, Date.now());
        if (!active) return;
        setTotpCode(res.code);
        setTotpRemaining(res.remainingSec);
        setTotpError('');
      } catch (err) {
        if (!active) return;
        setTotpCode('');
        setTotpError(err instanceof Error ? err.message : 'Invalid TOTP key');
      }
    };
    void refresh();
    try {
      const uri = buildTotpOtpAuthUri({
        email: email || submission.id,
        secret: raw,
        issuer: authLabel || 'OnlineEarning Admin',
      });
      void QRCode.toDataURL(uri, { width: 150, margin: 1 }).then((url) => {
        if (active) setTotpQrUrl(url);
      });
    } catch {
      setTotpQrUrl('');
    }
    const timer = window.setInterval(() => {
      void refresh();
    }, 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [authSecretInput, authLabel, email, submission.id]);

  const copyVal = async (val: string, label: string) => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      onToast(`${label} copied!`);
    } catch {
      onToast(`Copy failed — please select and copy ${label} manually.`);
    }
  };

  const handleSaveNewPassword = async () => {
    const clean = newPassword.trim();
    if (clean.length < 8) {
      onToast('Password must be at least 8 characters.');
      return;
    }
    if (clean === activePassword) {
      onToast('New password matches current password — click "Suggest Strong Password" first.');
      return;
    }
    setSavingPw(true);
    try {
      await adminChangeGmailPasswordWithBackupDoc({
        existing: securityRecord,
        subId: submission.id,
        email,
        currentSubmittedPassword: submission.submittedPassword,
        newStrongPassword: clean,
        note: pwNote.trim() || undefined,
        syncAssignedBuyerGmail: syncToBuyer ? assignedBuyerGmail : null,
      });
      setPwNote('');
      setNewPassword(suggestAdminGmailPassword(18));
      onToast(
        'Strong password saved to Admin Security Vault & previous password backed up safely!'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save new password.');
    } finally {
      setSavingPw(false);
    }
  };

  const handleSaveAuthenticator = async (overrideVerified?: boolean) => {
    const nextVerified = overrideVerified !== undefined ? overrideVerified : authVerified;
    setSavingAuth(true);
    try {
      await adminUpdateGmailAuthenticatorDoc({
        existing: securityRecord,
        subId: submission.id,
        email,
        authenticatorVerified: nextVerified,
        authenticatorLabel: authLabel,
        authenticatorSecret: authSecretInput,
        authenticatorRecoveryCodes: recoveryCodes,
        securityNote,
      });
      setAuthVerified(nextVerified);
      onToast(
        nextVerified
          ? 'Authenticator (2FA) marked Verified & encrypted in Admin Vault!'
          : 'Authenticator security record updated.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save Authenticator details.');
    } finally {
      setSavingAuth(false);
    }
  };

  const backups = securityRecord?.passwordBackups || [];

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Admin Approved Gmail Security Vault"
    >
      <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-indigo-400/35 bg-[#060d1b] text-slate-100 shadow-2xl p-4 sm:p-6 space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-500/20 border border-indigo-400/40 text-indigo-200">
                <Lock className="w-3.5 h-3.5" /> Admin-Only Security Vault
              </span>
              {securityRecord?.currentPassword && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-500/20 border border-sky-400/40 text-sky-200">
                  <KeyRound className="w-3 h-3" /> Password Hardened
                </span>
              )}
              {securityRecord?.authenticatorVerified ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 border border-emerald-400/40 text-emerald-200">
                  <ShieldCheck className="w-3.5 h-3.5" /> Authenticator Verified
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 border border-amber-400/40 text-amber-200">
                  <ShieldAlert className="w-3.5 h-3.5" /> 2FA Not Verified
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <h2 className="text-base sm:text-lg font-extrabold font-mono text-white break-all">
                {email || `Submission #${submission.id.slice(-8)}`}
              </h2>
              {email && (
                <button
                  type="button"
                  onClick={() => void copyVal(email, 'Gmail address')}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-sky-300 cursor-pointer"
                >
                  <Copy className="w-3 h-3" /> Copy Email
                </button>
              )}
            </div>
            <div className="text-[11px] text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5">
              <span>Submission ID: {submission.id}</span>
              <span>Worker: {submission.userName}</span>
              {assignedBuyerGmail && (
                <span className="text-amber-300 font-semibold">
                  Assigned Buyer: {assignedBuyerName || assignedBuyerGmail.buyerUid} (#
                  {assignedBuyerGmail.seqNo})
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer shrink-0"
            aria-label="Close security modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Security isolation & workflow notice */}
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-3.5 py-2.5 text-xs text-emerald-100/90 space-y-1.5">
          <div className="font-bold flex items-center gap-1.5 text-emerald-300">
            <ShieldCheck className="w-4 h-4" /> Zero Worker Exposure • Encrypted Admin Storage
          </div>
          <p className="text-[11px] leading-relaxed text-slate-300">
            New strong passwords, old password backups, and Authenticator 2FA keys are encrypted
            with AES-256-GCM inside strictly Admin-only storage and are never readable by the
            worker who submitted this Gmail. Change the password on Google first using the quick
            links below, then click <strong>Change Password &amp; Backup Old</strong>.
          </p>
          <div className="flex flex-wrap gap-2 pt-0.5">
            <a
              href="https://myaccount.google.com/signinoptions/password"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-sky-600/25 hover:bg-sky-600/40 border border-sky-400/40 text-sky-200 text-[11px] font-bold"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Open Google Password Settings
            </a>
            <a
              href="https://myaccount.google.com/signinoptions/twosv"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-400/40 text-indigo-200 text-[11px] font-bold"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Open Google Authenticator (2FA)
            </a>
          </div>
        </div>

        {/* SECTION 1: PASSWORD CHANGE + OLD PASSWORD BACKUP */}
        <div className="rounded-xl border border-sky-500/30 bg-[#091224] p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-sky-400" /> Password Changer &amp; Old Backup
              </h3>
              <p className="text-[11px] text-slate-400">
                Upgrade weak worker-created passwords to strong 18-character random passwords (same
                engine as Telegram Bot) while keeping every old password safely backed up.
              </p>
            </div>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                activeStrength.isWeak
                  ? 'bg-rose-500/20 border-rose-400/40 text-rose-300'
                  : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
              }`}
            >
              Current: {activeStrength.label}
            </span>
          </div>

          {/* Current active password */}
          <div className="rounded-lg border border-slate-800 bg-[#040914] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5 min-w-0">
              <div className="text-[11px] text-slate-400">
                {securityRecord?.currentPassword
                  ? `Active Vault Password (Updated ${securityRecord.passwordUpdatedAt || 'recently'}):`
                  : 'Initial Worker-Submitted Password (Not hardened yet):'}
              </div>
              <div className="font-mono font-bold text-white break-all">
                {activePassword
                  ? showCurrentPw
                    ? activePassword
                    : '••••••••••••••••'
                  : 'No password recorded'}
              </div>
              {activeStrength.isWeak && activeStrength.reasons.length > 0 && (
                <div className="text-[10px] text-rose-300">
                  Weak reasons: {activeStrength.reasons.join(' • ')}
                </div>
              )}
            </div>
            {activePassword && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowCurrentPw((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-bold cursor-pointer"
                >
                  {showCurrentPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showCurrentPw ? 'Hide' : 'Reveal'}
                </button>
                <button
                  type="button"
                  onClick={() => void copyVal(activePassword, 'Current password')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-sky-600/25 hover:bg-sky-600/40 border border-sky-400/40 text-sky-200 text-[11px] font-bold cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy
                </button>
              </div>
            )}
          </div>

          {/* Suggest & Save New Strong Password */}
          <div className="space-y-2.5 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-sky-300">
                Suggested Strong New Password:
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-emerald-300">
                  Strength: {newPwStrength.label} ({newPassword.trim().length} chars)
                </span>
                <button
                  type="button"
                  onClick={() => setNewPassword(suggestAdminGmailPassword(18))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Suggest New Strong Password
                </button>
              </div>
            </div>

            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <input
                  type={showNewPw ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Strong password (16-24 chars)"
                  className="w-full px-3 py-2 pr-10 rounded-lg border border-sky-400/35 bg-[#040914] text-sm font-mono font-bold text-emerald-300"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  aria-label="Toggle suggested password visibility"
                >
                  {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => void copyVal(newPassword.trim(), 'Suggested strong password')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> Copy New
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={pwNote}
                onChange={(e) => setPwNote(e.target.value)}
                placeholder="Optional rotation note (e.g. Changed via phone security)..."
                className="w-full px-3 py-1.5 rounded-lg border border-slate-700 bg-[#040914] text-xs text-slate-200"
              />
              {assignedBuyerGmail && (
                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-amber-500/35 bg-amber-950/20 text-[11px] font-semibold text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncToBuyer}
                    onChange={(e) => setSyncToBuyer(e.target.checked)}
                    className="accent-amber-400 cursor-pointer"
                  />
                  <span>Also update assigned Buyer&apos;s copy ({assignedBuyerName || 'Buyer'})</span>
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={savingPw}
                onClick={() => void handleSaveNewPassword()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                {savingPw ? 'Saving & Backing Up...' : 'Change Password & Backup Old'}
              </button>
            </div>
          </div>

          {/* Old Password Backup History */}
          <div className="border-t border-slate-800 pt-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-amber-400" /> Old Password Backups ({backups.length})
              </span>
              <span className="text-[10px] font-normal text-slate-400">
                Preserved permanently inside Admin Vault
              </span>
            </div>
            {backups.length === 0 ? (
              <div className="text-[11px] text-slate-500 italic">
                No old passwords backed up yet — saving a new password above automatically backs up
                the current/submitted password here.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {backups.map((b, i) => {
                  const revealed = Boolean(revealedBackupIdx[i]);
                  return (
                    <div
                      key={`${b.backedUpAtMs}-${i}`}
                      className="rounded border border-slate-800 bg-[#040914] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-slate-800 text-amber-300">
                            {b.source === 'submitted' ? 'Original Submitted' : 'Previous Admin'}
                          </span>
                          <span className="text-slate-400">{b.backedUpAt || 'Recorded'}</span>
                        </div>
                        <div className="font-mono font-bold text-slate-200 break-all">
                          {revealed ? b.password : '••••••••••••'}
                        </div>
                        {b.note && <div className="text-[10px] text-slate-400">{b.note}</div>}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedBackupIdx((p) => ({ ...p, [i]: !p[i] }))
                          }
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-bold cursor-pointer"
                        >
                          {revealed ? 'Hide' : 'Show'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void copyVal(b.password, 'Backed up old password')}
                          className="px-2 py-1 rounded bg-sky-600/20 hover:bg-sky-600/35 text-sky-300 text-[10px] font-bold cursor-pointer"
                        >
                          Copy
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* SECTION 2: AUTHENTICATOR (2FA / TOTP) VERIFIED MARK & LIVE CODE VAULT */}
        <div className="rounded-xl border border-emerald-500/30 bg-[#091224] p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" /> Authenticator (2FA) Verification
                Mark &amp; TOTP Vault
              </h3>
              <p className="text-[11px] text-slate-400">
                Mark this Gmail as Authenticator Verified once 2FA is active, and optionally store its
                encrypted Base32 setup key + 8-digit backup codes so Admin can generate live 6-digit
                codes anytime.
              </p>
            </div>
            {securityRecord?.authenticatorVerifiedAt && (
              <span className="text-[10px] text-emerald-300 font-mono">
                Verified: {securityRecord.authenticatorVerifiedAt}
              </span>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg border border-emerald-500/35 bg-[#040914] cursor-pointer font-bold">
              <input
                type="checkbox"
                checked={authVerified}
                onChange={(e) => setAuthVerified(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 cursor-pointer"
              />
              <span className={authVerified ? 'text-emerald-300' : 'text-slate-300'}>
                🛡️ Mark Authenticator Verified (2FA Locked)
              </span>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-300">
                Authenticator App / Label
              </span>
              <input
                type="text"
                value={authLabel}
                onChange={(e) => setAuthLabel(e.target.value)}
                placeholder="Google Authenticator (2FA)"
                className="w-full px-3 py-2 rounded-lg border border-slate-700 bg-[#040914] text-xs text-white"
              />
            </label>
          </div>

          <div className="grid lg:grid-cols-12 gap-3 items-start text-xs">
            <div className="lg:col-span-7 space-y-2.5">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-300">
                  Optional TOTP Setup Key (Base32 or <code>otpauth://</code> URI)
                </span>
                <div className="relative">
                  <input
                    type={showAuthSecret ? 'text' : 'password'}
                    value={authSecretInput}
                    onChange={(e) => setAuthSecretInput(e.target.value)}
                    placeholder="Paste Base32 key from Google Authenticator setup (optional)"
                    autoComplete="off"
                    className="w-full px-3 py-2 pr-10 rounded-lg border border-slate-700 bg-[#040914] font-mono text-xs text-emerald-300"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAuthSecret((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    aria-label="Toggle TOTP secret visibility"
                  >
                    {showAuthSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {totpError && (
                  <div className="text-[11px] text-rose-300 font-semibold">{totpError}</div>
                )}
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-300">
                  Optional Google 8-Digit Backup Codes / Recovery Notes (Encrypted)
                </span>
                <textarea
                  rows={2}
                  value={recoveryCodes}
                  onChange={(e) => setRecoveryCodes(e.target.value)}
                  placeholder="Paste Google recovery codes or backup phone reference..."
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-700 bg-[#040914] font-mono text-[11px] text-slate-200"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-300">Security Audit Note</span>
                <input
                  type="text"
                  value={securityNote}
                  onChange={(e) => setSecurityNote(e.target.value)}
                  placeholder="e.g. Verified Authenticator + Recovery email updated"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-700 bg-[#040914] text-xs text-slate-200"
                />
              </label>
            </div>

            {/* Live TOTP Code Display & QR */}
            <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#040914] p-3 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-300">
                <span>Live 6-Digit TOTP Code</span>
                {totpCode && (
                  <span className="font-mono text-emerald-300">{totpRemaining}s</span>
                )}
              </div>
              {totpCode ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-[#091529] border border-emerald-500/35 px-3 py-2">
                    <span className="text-2xl font-black tracking-[0.22em] font-mono text-emerald-300">
                      {totpCode.slice(0, 3)} {totpCode.slice(3)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyVal(totpCode, '6-digit TOTP code')}
                      className="px-2.5 py-1 rounded bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-200 text-[11px] font-bold cursor-pointer"
                    >
                      Copy
                    </button>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-500"
                      style={{ width: `${Math.round((totpRemaining / 30) * 100)}%` }}
                    />
                  </div>
                  {totpQrUrl && (
                    <div className="flex flex-col items-center gap-1 pt-1">
                      <img
                        src={totpQrUrl}
                        alt="Authenticator QR Code"
                        className="w-28 h-28 rounded bg-white p-1"
                      />
                      <span className="text-[10px] text-slate-400 text-center">
                        Scan in Google Authenticator
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-[11px] text-slate-500 leading-relaxed py-3 text-center">
                  Paste your Google 2FA Base32 key on the left to generate live 6-digit codes &amp; QR
                  here, or simply check &quot;Mark Authenticator Verified&quot; and save below.
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={savingAuth}
              onClick={() => void handleSaveAuthenticator()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0284C7] hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
            >
              {savingAuth ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              Save Authenticator Status &amp; Vault
            </button>
            {!authVerified && (
              <button
                type="button"
                disabled={savingAuth}
                onClick={() => void handleSaveAuthenticator(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" /> Quick Mark Authenticator Verified
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
