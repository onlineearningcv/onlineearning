import React from 'react';
import { Lock, ShieldCheck } from 'lucide-react';

interface BiometricConsentBannerProps {
  accepted: boolean;
  onChangeAccepted: (v: boolean) => void;
  title?: string;
  compact?: boolean;
  onRequestManualAlternative?: () => void;
}

export const BiometricConsentBanner: React.FC<BiometricConsentBannerProps> = ({
  accepted,
  onChangeAccepted,
  title = 'Biometric Privacy, Opt-In Consent & Retention Notice',
  compact = false,
  onRequestManualAlternative,
}) => {
  return (
    <div className="rounded-xl border border-emerald-400/35 bg-emerald-950/20 p-3.5 space-y-2.5 text-xs text-slate-200">
      <div className="flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-extrabold text-emerald-300 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" /> {title}
          </div>
          <p className="text-[11px] leading-relaxed text-slate-300">
            <strong>Purpose:</strong> A non-reversible mathematical facial template is processed strictly for fraud prevention and duplicate-account protection during withdrawals and high-value reward claims.
            {!compact && (
              <>
                {' '}
                <strong>Retention:</strong> Facial templates are stored encrypted/hashed only while your account remains active and purged within 90 days of account deletion or retention-removal request.
              </>
            )}
          </p>
        </div>
      </div>

      <label className="flex items-start gap-2 cursor-pointer select-none p-2 rounded-lg bg-[#030a17] border border-emerald-400/25">
        <input
          type="checkbox"
          checked={accepted}
          onChange={(e) => onChangeAccepted(e.target.checked)}
          className="mt-0.5 w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
        />
        <span className="text-[11px] text-white font-semibold leading-snug">
          I voluntarily consent to privacy-protected facial similarity verification for account &amp; payout security (optional alternative KYC appeal available).
        </span>
      </label>

      {onRequestManualAlternative && (
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-slate-400">Prefer not to use facial verification?</span>
          <button
            type="button"
            onClick={onRequestManualAlternative}
            className="font-bold text-sky-300 hover:text-sky-200 underline cursor-pointer"
          >
            Request Manual Identity Review instead →
          </button>
        </div>
      )}
    </div>
  );
};
