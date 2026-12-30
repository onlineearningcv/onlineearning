import React, { useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  Download,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
} from 'lucide-react';
import { PORTAL_CONFIG } from '../store/portalStore';
import type { BuyerGmailRecord, BuyerProfile, UserAccount } from '../types';

interface BuyerDeskProps {
  user: UserAccount;
  buyerProfile: BuyerProfile | null;
  buyerGmails: BuyerGmailRecord[];
  onRequestUpgrade: (pin12: string, note: string) => Promise<string | null>;
  onSetupPinFirstTime: (pin12: string) => Promise<string | null>;
  onToast: (msg: string) => void;
}

export const BuyerDesk: React.FC<BuyerDeskProps> = ({
  buyerProfile,
  onRequestUpgrade,
  onToast,
}) => {
  const [pin1, setPin1] = useState('');
  const [pin2, setPin2] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const handleUpgradeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const c1 = pin1.trim();
    const c2 = pin2.trim();
    if (!/^\d{12}$/.test(c1)) {
      onToast('12-digit security code bilkul 12 numbers (0-9) ka hona chahiye.');
      return;
    }
    if (c1 !== c2) {
      onToast('Dono 12-digit codes match nahi kar rahe.');
      return;
    }
    setBusy(true);
    try {
      const err = await onRequestUpgrade(c1, note.trim());
      if (err) {
        onToast(err);
      } else {
        setPin1('');
        setPin2('');
        setNote('');
      }
    } finally {
      setBusy(false);
    }
  };

  // 1. Not upgraded yet OR Rejected/Revoked -> Upgrade Request + 12-Digit Code Setup
  if (!buyerProfile || buyerProfile.status === 'Rejected' || buyerProfile.status === 'Revoked') {
    return (
      <div className="max-w-2xl mx-auto space-y-5">
        {buyerProfile && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 p-4 flex items-start gap-3 text-xs text-rose-200">
            <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-sm text-rose-300">
                Buyer Access {buyerProfile.status}
              </p>
              <p className="mt-0.5">
                {buyerProfile.note || 'Aapka pichhla Buyer access Admin ne band kiya hai. Aap naye 12-digit auth ke saath dubara apply kar sakte hain.'}
              </p>
            </div>
          </div>
        )}

        <div className="oe-theme-card rounded-xl border border-sky-400/30 bg-[#060d1b] p-6 space-y-5 text-white">
          <div>
            <p className="text-xs font-bold text-emerald-400 inline-flex items-center gap-1.5">
              <ShoppingBag className="w-4 h-4" /> Gmail Buyer Program
            </p>
            <h2 className="font-display text-2xl font-extrabold mt-1">
              Upgrade to Official Gmail Buyer
            </h2>
            <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
              Buyer approve hone ke baad aapko <strong>Official Buyer Android APK ({PORTAL_CONFIG.buyerApkVersion})</strong> download karne ka link milega. Web par koi Gmail view/download allowed nahi hai — sabhi assigned Approved Gmails sirf secure Buyer App me Email + Password + 12-Digit Auth + Face Verify ke baad copy kiye ja sakte hain.
            </p>
          </div>

          <form onSubmit={handleUpgradeSubmit} className="space-y-4 pt-3 border-t border-sky-400/20">
            <div className="rounded-lg border border-indigo-400/35 bg-indigo-950/30 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-300">
                <KeyRound className="w-4 h-4" />
                First-Time 12-Digit Buyer Authentication Setup
              </div>
              <p className="text-[11px] text-slate-300">
                Yeh 12-digit numeric code Buyer APK login ke waqt maanga jayega (SHA-256 encrypted).
              </p>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-200">
                    Set 12-Digit Code ({pin1.length}/12)
                  </span>
                  <input
                    required
                    type="password"
                    inputMode="numeric"
                    maxLength={12}
                    value={pin1}
                    onChange={(e) => setPin1(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    placeholder="12 digits (0-9)"
                    className="w-full h-10 px-3 rounded border border-indigo-400/35 bg-[#030a17] text-sm font-mono tracking-widest text-white"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-200">Confirm 12-Digit Code</span>
                  <input
                    required
                    type="password"
                    inputMode="numeric"
                    maxLength={12}
                    value={pin2}
                    onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    placeholder="Re-enter 12 digits"
                    className="w-full h-10 px-3 rounded border border-indigo-400/35 bg-[#030a17] text-sm font-mono tracking-widest text-white"
                  />
                </label>
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-200">
                Requirement / Note for Admin (Optional)
              </span>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Daily 25 approved Gmails buy karna hai"
                className="w-full h-10 px-3 rounded border border-sky-400/25 bg-[#030a17] text-xs text-white"
              />
            </label>

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 disabled:opacity-50 text-white text-sm font-extrabold cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <ShieldCheck className="w-4 h-4" />
              {busy ? 'Submitting Upgrade Request...' : 'Upgrade to Buyer & Set 12-Digit Auth'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // 2. Pending Admin Approval -> Download link hidden!
  if (buyerProfile.status === 'Pending') {
    return (
      <div className="max-w-lg mx-auto oe-theme-card rounded-xl border border-amber-400/35 bg-[#060d1b] p-6 text-center space-y-4 text-white">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center">
          <Clock className="w-7 h-7 text-amber-400" />
        </div>
        <h2 className="font-display text-xl font-extrabold">
          Buyer Upgrade Request Pending
        </h2>
        <p className="text-xs text-slate-300 leading-relaxed">
          Aapka Buyer request Admin review me hai. Admin approve karte hi yahin par <strong>Buyer App Download</strong> button unlock hoga.
        </p>
        <div className="rounded-lg bg-[#030a17] border border-sky-400/20 p-3 text-xs space-y-1 text-left">
          <div>Status: <strong className="text-amber-400">Pending Admin Approval</strong></div>
          <div>12-Digit Auth: <strong className="text-emerald-400">Configured ✅</strong></div>
          <div>Requested At: <span className="font-mono text-slate-300">{buyerProfile.requestedAt}</span></div>
        </div>
      </div>
    );
  }

  // 3. Approved Buyer -> Strictly Web View/Download Blocked; ONLY Official Buyer APK Download Allowed!
  const buyerApkUrl = `https://github.com/onlineearningcv/onlineearning/releases/download/latest-buyer-apk/${PORTAL_CONFIG.buyerApkFileName}`;

  return (
    <div className="max-w-xl mx-auto oe-theme-card rounded-2xl border border-emerald-400/40 bg-[#060d1b] p-6 sm:p-8 space-y-5 text-white shadow-2xl">
      <div className="flex items-start gap-3">
        <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
          <CheckCircle2 className="w-6 h-6 text-emerald-400" />
        </div>
        <div>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold uppercase">
            Buyer Account Approved ✅
          </span>
          <h2 className="font-display text-xl font-extrabold mt-1">
            Download Official Buyer Android App ({PORTAL_CONFIG.buyerApkVersion})
          </h2>
          <p className="text-xs text-slate-300 mt-1 leading-relaxed">
            Security policy ke tehat buyer data website par view ya download nahi kiya ja sakta. Apne purchased Approved Gmails sirf <strong>Official Buyer APK</strong> me hi secure <strong>Copy-Only</strong> mode ke saath access karein.
          </p>
        </div>
      </div>

        {buyerProfile.vaultPaused && (
          <div className="rounded-xl border border-amber-400/45 bg-amber-950/35 p-3.5 text-xs text-amber-200 space-y-1">
            <div className="font-bold text-amber-300">Buyer Vault Temporarily Paused by Admin</div>
            {buyerProfile.adminNote && <div>Notice: {buyerProfile.adminNote}</div>}
          </div>
        )}

        {!buyerProfile.vaultPaused && buyerProfile.adminNote && (
          <div className="rounded-xl border border-sky-400/35 bg-sky-950/30 p-3 text-xs text-sky-200">
            Admin Notice: <strong>{buyerProfile.adminNote}</strong>
          </div>
        )}

        <div className="rounded-xl border border-indigo-400/35 bg-indigo-950/30 p-4 space-y-2.5 text-xs text-slate-200">
        <div className="font-bold text-indigo-300 flex items-center gap-1.5">
          <Lock className="w-4 h-4" /> Buyer App Security Steps:
        </div>
        <div className="grid gap-1.5 text-[11.5px]">
          <div className="flex items-center gap-2">
            <Smartphone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>1. Neeche diye button se Buyer APK install karke apne <strong>Email &amp; Password</strong> se login karein.</span>
          </div>
          <div className="flex items-center gap-2">
            <KeyRound className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>2. Apna <strong>12-Digit Buyer Security Code</strong> daalein {buyerProfile.pinConfigured ? '(Already Set ✅)' : '(App me 1st-time set karein)'}.</span>
          </div>
          <div className="flex items-center gap-2">
            <Camera className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>3. Pehli login par <strong>1-Time Live Face Capture</strong> verify hone ke baad vault khulega (Screenshot &amp; Download Blocked).</span>
          </div>
        </div>
      </div>

      <div className="pt-1 space-y-2.5">
        <a
          href={buyerApkUrl}
          download={PORTAL_CONFIG.buyerApkFileName}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full py-3.5 px-5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-lg"
        >
          <Download className="w-5 h-5" />
          Download Official Buyer APK ({PORTAL_CONFIG.buyerApkVersion})
        </a>
        <p className="text-[11px] text-center text-slate-400">
          Assigned Gmails: <strong className="text-emerald-300">{buyerProfile.assignedCount ?? 0}</strong>
          {buyerProfile.maxQuota && buyerProfile.maxQuota > 0
            ? ` / Quota ${buyerProfile.maxQuota}`
            : ''}{' '}
          • Web View &amp; File Export Locked
        </p>
      </div>
    </div>
  );
};
