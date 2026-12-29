import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, ShieldCheck } from 'lucide-react';
import {
  loadAdminSecurityPinState,
  saveAdmin12DigitPin,
  verifyAdminDeskCode,
} from '../services/adminCrypto';

interface AdminVaultPinGateProps {
  onUnlocked: () => void;
  onBackToUser: () => void;
  onToast?: (msg: string) => void;
}

export const AdminVaultPinGate: React.FC<AdminVaultPinGateProps> = ({
  onUnlocked,
  onBackToUser,
  onToast,
}) => {
  const [loadingState, setLoadingState] = useState(true);
  const [has12Digit, setHas12Digit] = useState(false);
  const [phase, setPhase] = useState<'enter_pin' | 'setup_12'>('enter_pin');

  const [pinInput, setPinInput] = useState('');
  const [newPin1, setNewPin1] = useState('');
  const [newPin2, setNewPin2] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);

  useEffect(() => {
    let active = true;
    loadAdminSecurityPinState()
      .then((s) => {
        if (active) setHas12Digit(s.is12DigitConfigured);
      })
      .finally(() => {
        if (active) setLoadingState(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const triggerError = (msg: string) => {
    setErrorMsg(msg);
    setShakeKey((k) => k + 1);
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!pinInput.trim()) {
      triggerError('Please enter your Admin Access Code.');
      return;
    }
    setVerifying(true);
    try {
      // Deliberate secure processing delay for brute-force resistance
      await new Promise((r) => setTimeout(r, 750));
      const res = await verifyAdminDeskCode(pinInput);
      if (!res.ok) {
        triggerError(
          has12Digit
            ? '❌ Galat 12-Digit Security Code! Dobara sahi code daalein.'
            : '❌ Galat Access Code! Default initial code 121521 daalein.'
        );
        return;
      }
      if (res.needs12DigitSetup) {
        setPhase('setup_12');
        setPinInput('');
        onToast?.('Default code verified! Ab apna permanent 12-digit security code set karein.');
        return;
      }
      onUnlocked();
    } finally {
      setVerifying(false);
    }
  };

  const handleSetup12Digit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const c1 = newPin1.trim();
    const c2 = newPin2.trim();
    if (!/^\d{12}$/.test(c1)) {
      triggerError('Code bilkul 12 digits (0-9) ka hona chahiye.');
      return;
    }
    if (c1 !== c2) {
      triggerError('Dono 12-digit codes match nahi kar rahe.');
      return;
    }
    setVerifying(true);
    try {
      await saveAdmin12DigitPin(c1);
      onToast?.('🔐 12-Digit Encrypted Security Code set! Admin Desk unlocked.');
      onUnlocked();
    } catch (err) {
      triggerError(err instanceof Error ? err.message : 'Failed to save security code.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-6 text-[#f1f5f9]"
      style={{
        background: 'radial-gradient(circle at 20% 10%, #1a2540 0%, #0b1120 45%, #070d1a 100%)',
      }}
    >
      <div
        className="w-full max-w-[390px] rounded-[18px] border border-[#22304d] bg-[#131c31] px-7 py-9 text-center shadow-[0_20px_60px_rgba(0,0,0,0.5),0_0_0_1px_rgba(255,255,255,0.03)_inset]"
      >
        <div
          className="mx-auto mb-4 w-16 h-16 rounded-[18px] flex items-center justify-center text-3xl shadow-[0_8px_24px_rgba(99,102,241,0.4)]"
          style={{ background: 'linear-gradient(135deg, #6366f1, #a855f7)' }}
        >
          {phase === 'setup_12' ? <KeyRound className="w-8 h-8 text-white" /> : '🔒'}
        </div>

        <h1 className="text-[19px] font-bold text-[#f1f5f9] tracking-tight mb-1.5">
          {phase === 'setup_12' ? 'Set 12-Digit Vault Code' : 'Private Access Only'}
        </h1>
        <p className="text-[13px] text-[#7e8aa3] mb-6">
          {loadingState
            ? 'Checking encrypted vault status...'
            : phase === 'setup_12'
              ? 'One-Time Security Setup: Set your permanent 12-digit encrypted Admin PIN'
              : has12Digit
                ? 'Enter your 12-digit encrypted Admin Security Code to unlock Admin Desk'
                : 'Enter Admin Security Code (First time default: 121521)'}
        </p>

        <div className="mb-5 rounded-[9px] border border-[#10b981]/25 bg-[#10b981]/10 px-3 py-2.5 text-[12px] font-medium text-[#6ee7b7] leading-relaxed flex items-center justify-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>
            🛡️ Private Admin Security Vault.
            <br />
            SHA-256 + AES-256-GCM Encrypted Access.
          </span>
        </div>

        {errorMsg && (
          <div
            key={shakeKey}
            className="mb-4 rounded-[9px] border border-[#ef4444]/35 bg-[#ef4444]/15 px-3 py-2.5 text-[13px] font-medium text-[#fca5a5]"
          >
            {errorMsg}
          </div>
        )}

        {!loadingState && phase === 'enter_pin' && (
          <form onSubmit={handleUnlockSubmit} className="space-y-3.5">
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={12}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 12))}
              placeholder={has12Digit ? '••••••••••••' : '•••••• (121521)'}
              autoFocus
              required
              className="w-full px-4 py-3.5 rounded-[11px] border-[1.5px] border-[#22304d] bg-white/[0.03] text-[#f1f5f9] text-base text-center font-semibold tracking-[4px] placeholder:text-[#4a5878] placeholder:tracking-[2px] focus:outline-none focus:border-[#6366f1] focus:bg-[#6366f1]/[0.06] focus:shadow-[0_0_0_4px_rgba(99,102,241,0.18)]"
            />
            <button
              type="submit"
              disabled={verifying}
              className="w-full py-3.5 rounded-[11px] bg-[#6366f1] hover:bg-[#818cf8] disabled:opacity-60 text-white text-[15px] font-semibold cursor-pointer shadow-[0_2px_8px_rgba(99,102,241,0.35)] hover:shadow-[0_4px_14px_rgba(99,102,241,0.5)] transition-all"
            >
              {verifying ? 'Verifying Encrypted Code...' : 'Unlock'}
            </button>
          </form>
        )}

        {!loadingState && phase === 'setup_12' && (
          <form onSubmit={handleSetup12Digit} className="space-y-3">
            <div className="text-left text-[11px] font-semibold text-[#cbd5e1] flex justify-between">
              <span>New 12-Digit Code</span>
              <span className="font-mono text-[#818cf8]">{newPin1.length}/12</span>
            </div>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={12}
              value={newPin1}
              onChange={(e) => setNewPin1(e.target.value.replace(/\D/g, '').slice(0, 12))}
              placeholder="12 digits e.g. 987654321012"
              required
              autoFocus
              className="w-full px-4 py-3 rounded-[11px] border-[1.5px] border-[#22304d] bg-white/[0.03] text-[#f1f5f9] text-sm text-center font-semibold tracking-[3px] focus:outline-none focus:border-[#6366f1]"
            />
            <div className="text-left text-[11px] font-semibold text-[#cbd5e1] flex justify-between">
              <span>Confirm 12-Digit Code</span>
              <span className="font-mono text-[#818cf8]">{newPin2.length}/12</span>
            </div>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={12}
              value={newPin2}
              onChange={(e) => setNewPin2(e.target.value.replace(/\D/g, '').slice(0, 12))}
              placeholder="Re-enter 12 digits"
              required
              className="w-full px-4 py-3 rounded-[11px] border-[1.5px] border-[#22304d] bg-white/[0.03] text-[#f1f5f9] text-sm text-center font-semibold tracking-[3px] focus:outline-none focus:border-[#6366f1]"
            />
            <button
              type="submit"
              disabled={verifying}
              className="w-full py-3.5 rounded-[11px] bg-[#6366f1] hover:bg-[#818cf8] disabled:opacity-60 text-white text-[14px] font-semibold cursor-pointer shadow-[0_2px_8px_rgba(99,102,241,0.35)]"
            >
              {verifying ? 'Encrypting & Saving...' : 'Encrypt & Activate 12-Digit Code'}
            </button>
          </form>
        )}

        <button
          type="button"
          onClick={onBackToUser}
          className="mt-5 inline-flex items-center gap-1.5 text-xs text-[#7e8aa3] hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to User Dashboard
        </button>
      </div>
    </div>
  );
};
