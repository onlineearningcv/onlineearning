import React, { useEffect, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { stripIndianPrefix } from './AuthPortal';

interface ProfileCompletionModalProps {
  open: boolean;
  initialName: string;
  initialEmail?: string;
  initialPhone: string;
  reasonText?: string;
  onSave: (payload: {
    name: string;
    email?: string;
    phone: string;
    newPassword?: string;
  }) => Promise<string | null>;
  onClose?: () => void;
  mandatory?: boolean;
}

export const ProfileCompletionModal: React.FC<ProfileCompletionModalProps> = ({
  open,
  initialName,
  initialEmail = '',
  initialPhone,
  reasonText,
  onSave,
  onClose,
  mandatory = false,
}) => {
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const [phone, setPhone] = useState(stripIndianPrefix(initialPhone));
  const [wantPassword, setWantPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(initialName);
      setEmail(initialEmail);
      setPhone(stripIndianPrefix(initialPhone));
      setError(null);
    }
  }, [open, initialName, initialEmail, initialPhone]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim() || name.trim().toLowerCase() === 'member' || name.trim().length < 2) {
      setError('Full name is required (minimum 2 characters).');
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    const cleanPhone = stripIndianPrefix(phone);
    if (cleanPhone.length !== 10) {
      setError('Enter a valid 10-digit mobile number.');
      return;
    }
    if (wantPassword) {
      if (newPassword.length < 6) {
        setError('New password must be at least 6 characters.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('Password confirmation does not match.');
        return;
      }
    }
    setSaving(true);
    try {
      const err = await onSave({
        name: name.trim(),
        email: cleanEmail,
        phone: cleanPhone,
        newPassword: wantPassword ? newPassword : undefined,
      });
      if (err) setError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
      <div className="oe-theme-card w-full max-w-md rounded border border-sky-400/25 bg-[#060d1b] p-6 shadow-2xl dark:border-sky-400/25 dark:bg-slate-900 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-white dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#0D9488] dark:text-teal-400" />
              Complete Your Full Details
            </h2>
            <p className="text-xs text-slate-300 dark:text-slate-400 mt-1">
              {reasonText || 'Confirm your full name, email address, and 10-digit mobile number for task & payout security.'}
            </p>
          </div>
          {!mandatory && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="p-1 rounded hover:bg-[#030a17] dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {error && (
          <div className="p-3 rounded bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-700/50 text-xs font-semibold text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
              Full Name
            </span>
            <input
              required
              type="text"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter your full name"
              className="w-full h-10 px-3 rounded border border-sky-400/25 dark:border-slate-700 bg-[#030a17] dark:bg-[#060d1b] text-sm text-white dark:text-white"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
              Google / Login Email Address
            </span>
            <input
              required
              type="email"
              maxLength={160}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Enter your Continue with Google Gmail"
              className="w-full h-10 px-3 rounded border border-sky-400/25 dark:border-slate-700 bg-[#030a17] dark:bg-[#060d1b] text-sm text-white dark:text-white"
            />
            <span className="block text-[11px] text-slate-400">
              Enter the exact Gmail address you used for Continue with Google.
            </span>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
              10-Digit Mobile Number (+91 / 0 auto-stripped)
            </span>
            <input
              required
              type="tel"
              value={phone}
              onChange={(e) => setPhone(stripIndianPrefix(e.target.value))}
              placeholder="9876543210"
              className="w-full h-10 px-3 rounded border border-sky-400/25 dark:border-slate-700 bg-[#030a17] dark:bg-[#060d1b] text-sm font-mono-nums text-white dark:text-white"
            />
          </label>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-200 dark:text-slate-200 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={wantPassword}
              onChange={(e) => setWantPassword(e.target.checked)}
              className="w-4 h-4 accent-[#0D9488]"
            />
            <span>Do you want to update password?</span>
          </label>

          {wantPassword && (
            <div className="space-y-3 p-3 rounded border border-sky-400/20 dark:border-slate-700 bg-[#030a17] dark:bg-[#060d1b]">
              <label className="block space-y-1">
                <span className="text-xs font-semibold">New Password</span>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full h-9 px-3 rounded border border-sky-400/25 dark:border-slate-700 bg-[#060d1b] dark:bg-slate-900 text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold">Confirm Password</span>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full h-9 px-3 rounded border border-sky-400/25 dark:border-slate-700 bg-[#060d1b] dark:bg-slate-900 text-sm"
                />
              </label>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full h-10 rounded bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
          >
            {saving ? 'Saving Profile...' : 'Save & Continue'}
          </button>
        </form>
      </div>
    </div>
  );
};
