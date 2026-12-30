import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
} from 'lucide-react';
import { verifySalted12DigitPinHash } from '../services/adminCrypto';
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
  user,
  buyerProfile,
  buyerGmails,
  onRequestUpgrade,
  onSetupPinFirstTime,
  onToast,
}) => {
  const [pin1, setPin1] = useState('');
  const [pin2, setPin2] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  // 12-Digit Vault Gate for Approved Buyers
  const [pinUnlocked, setPinUnlocked] = useState(false);
  const [unlockInput, setUnlockInput] = useState('');
  const [unlockErr, setUnlockErr] = useState<string | null>(null);
  const [verifyingPin, setVerifyingPin] = useState(false);

  // Buyer Gmail Table UI
  const [search, setSearch] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const sortedGmails = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...buyerGmails].sort((a, b) => a.seqNo - b.seqNo);
    if (!q) return list;
    return list.filter((g) => g.email.toLowerCase().includes(q));
  }, [buyerGmails, search]);

  const copyField = async (val: string, label: string, keyId?: string) => {
    try {
      await navigator.clipboard.writeText(val);
    } catch {
      // ignore
    }
    if (keyId) {
      setCopiedId(keyId);
      window.setTimeout(() => setCopiedId((p) => (p === keyId ? null : p)), 1800);
    }
    onToast(`${label} copied`);
  };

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

  const handleFirstTimePinSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockErr(null);
    const c1 = pin1.trim();
    const c2 = pin2.trim();
    if (!/^\d{12}$/.test(c1)) {
      setUnlockErr('Security code bilkul 12 digits (0-9) ka hona chahiye.');
      return;
    }
    if (c1 !== c2) {
      setUnlockErr('Dono 12-digit codes match nahi kar rahe.');
      return;
    }
    setBusy(true);
    try {
      const err = await onSetupPinFirstTime(c1);
      if (err) {
        setUnlockErr(err);
      } else {
        setPin1('');
        setPin2('');
        setPinUnlocked(true);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyBuyerPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockErr(null);
    if (!/^\d{12}$/.test(unlockInput.trim())) {
      setUnlockErr('Apna 12-digit Buyer Security Code daalein.');
      return;
    }
    setVerifyingPin(true);
    try {
      await new Promise((r) => setTimeout(r, 550));
      const ok = await verifySalted12DigitPinHash(
        unlockInput,
        buyerProfile?.pinSalt,
        buyerProfile?.pinHash
      );
      if (!ok) {
        setUnlockErr('❌ Galat 12-Digit Buyer Code! Dobara sahi code daalein.');
        return;
      }
      setUnlockInput('');
      setPinUnlocked(true);
      onToast('🔓 Buyer Gmail Vault Unlocked!');
    } finally {
      setVerifyingPin(false);
    }
  };

  const handleCopyAll = async () => {
    if (sortedGmails.length === 0) return;
    const text = sortedGmails
      .map((g, idx) => `${idx + 1}. ${g.email} | ${g.password}`)
      .join('\n');
    await copyField(text, `All ${sortedGmails.length} Approved Gmails`);
  };

  const handleExportTxt = () => {
    if (sortedGmails.length === 0) return;
    const text = sortedGmails
      .map((g, idx) => `${idx + 1}. ${g.email} : ${g.password}`)
      .join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `approved-gmails-${user.appId || 'buyer'}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Approved Gmails list downloaded!');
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
                {buyerProfile.note || 'Aapka pichhla Buyer request/access Admin ne disable kiya hai. Aap naye 12-digit code ke saath dubara apply kar sakte hain.'}
              </p>
            </div>
          </div>
        )}

        <div className="oe-theme-card rounded-xl border border-sky-400/30 bg-[#060d1b] p-6 space-y-5 text-white">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <p className="text-xs font-bold text-emerald-400 inline-flex items-center gap-1.5">
                <ShoppingBag className="w-4 h-4" /> Gmail Buyer Program (Web Portal)
              </p>
              <h2 className="font-display text-2xl font-extrabold mt-1">
                Upgrade to Approved Gmail Buyer
              </h2>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                Admin sirf Verified &amp; Approved Gmails hi aapke Buyer Portal me add karenge. Pehli baar upgrade karte samay apna permanent <strong>12-Digit Buyer Security Code</strong> set karein. Admin approve karte hi aapka Buyer Vault unlock ho jayega.
              </p>
            </div>
          </div>

          <form onSubmit={handleUpgradeSubmit} className="space-y-4 pt-3 border-t border-sky-400/20">
            <div className="rounded-lg border border-indigo-400/35 bg-indigo-950/30 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-300">
                <KeyRound className="w-4 h-4" />
                First-Time 12-Digit Buyer Authentication Setup
              </div>
              <p className="text-[11px] text-slate-300">
                Yeh 12-digit numeric code sirf aapke Buyer Gmail Vault ko kholne ke liye use hoga (SHA-256 encrypted).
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
                placeholder="e.g. Daily 20-50 fresh approved Gmails buy karna hai"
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

  // 2. Pending Admin Approval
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
          Aapka Buyer Upgrade Request aur 12-Digit Security Code set ho gaya hai. Admin approve karne ke baad aapke liye Approved Gmails add karenge.
        </p>
        <div className="rounded-lg bg-[#030a17] border border-sky-400/20 p-3 text-xs space-y-1 text-left">
          <div>
            Status: <strong className="text-amber-400">Pending Admin Approval</strong>
          </div>
          <div>
            12-Digit Auth: <strong className="text-emerald-400">Configured &amp; Encrypted ✅</strong>
          </div>
          <div>
            Requested At: <span className="font-mono text-slate-300">{buyerProfile.requestedAt}</span>
          </div>
        </div>
      </div>
    );
  }

  // 3. Approved Buyer — First-Time 12-Digit PIN Setup (when Admin promoted user directly) OR 12-Digit Unlock Gate
  if (!buyerProfile.pinConfigured || !buyerProfile.pinHash || !buyerProfile.pinSalt) {
    return (
      <div className="max-w-md mx-auto rounded-2xl border border-indigo-400/35 bg-[#131c31] p-7 text-center space-y-4 text-white shadow-2xl">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-500 flex items-center justify-center shadow-lg">
          <KeyRound className="w-7 h-7 text-white" />
        </div>
        <div>
          <h2 className="text-lg font-extrabold">Set Buyer 12-Digit Security Code</h2>
          <p className="text-xs text-slate-300 mt-1">
            Admin ne aapko Buyer bana diya hai! Pehli baar apna permanent 12-digit security code set karein.
          </p>
        </div>
        {unlockErr && (
          <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300 font-semibold">
            {unlockErr}
          </div>
        )}
        <form onSubmit={handleFirstTimePinSave} className="space-y-3 text-left">
          <input
            type="password"
            inputMode="numeric"
            maxLength={12}
            value={pin1}
            onChange={(e) => setPin1(e.target.value.replace(/\D/g, '').slice(0, 12))}
            placeholder="Enter 12-Digit Code"
            className="w-full h-11 px-4 rounded-xl bg-[#0b1120] border border-indigo-400/35 text-center font-mono text-base tracking-widest text-white"
          />
          <input
            type="password"
            inputMode="numeric"
            maxLength={12}
            value={pin2}
            onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 12))}
            placeholder="Confirm 12-Digit Code"
            className="w-full h-11 px-4 rounded-xl bg-[#0b1120] border border-indigo-400/35 text-center font-mono text-base tracking-widest text-white"
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold cursor-pointer"
          >
            {busy ? 'Saving...' : 'Save 12-Digit Code & Open Buyer Vault'}
          </button>
        </form>
      </div>
    );
  }

  if (!pinUnlocked) {
    return (
      <div className="max-w-md mx-auto rounded-2xl border border-[#22304d] bg-[#131c31] p-7 text-center space-y-4 text-white shadow-2xl">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-500 flex items-center justify-center shadow-lg">
          <Lock className="w-7 h-7 text-white" />
        </div>
        <div>
          <h2 className="text-lg font-extrabold">Buyer Vault Locked</h2>
          <p className="text-xs text-slate-400 mt-1">
            Apne Approved Gmails (Email &amp; Password) dekhne ke liye 12-digit security code daalein.
          </p>
        </div>
        <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300 font-medium">
          🛡️ Approved Buyer Portal • {buyerGmails.length} Gmails Ready
        </div>
        {unlockErr && (
          <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300 font-semibold">
            {unlockErr}
          </div>
        )}
        <form onSubmit={handleVerifyBuyerPin} className="space-y-3">
          <input
            type="password"
            inputMode="numeric"
            maxLength={12}
            value={unlockInput}
            onChange={(e) => setUnlockInput(e.target.value.replace(/\D/g, '').slice(0, 12))}
            placeholder="••••••••••••"
            autoFocus
            className="w-full h-12 px-4 rounded-xl bg-white/5 border border-[#22304d] focus:border-indigo-400 text-center font-mono text-base tracking-[4px] font-bold text-white outline-none"
          />
          <button
            type="submit"
            disabled={verifyingPin}
            className="w-full py-3 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-bold cursor-pointer"
          >
            {verifyingPin ? 'Verifying 12-Digit Code...' : 'Unlock Approved Gmails'}
          </button>
        </form>
      </div>
    );
  }

  // 4. Unlocked Buyer Gmail Vault — Numbering-Wise ONLY Email & Password (Approved Only)
  return (
    <div className="space-y-5">
      <div className="oe-theme-card rounded-xl border border-emerald-400/30 bg-[#060d1b] p-5 flex flex-wrap items-center justify-between gap-4 text-white">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400">
            <CheckCircle2 className="w-4 h-4" /> Approved Buyer Gmail Vault (12-Digit Authenticated)
          </div>
          <h2 className="font-display text-xl font-extrabold mt-0.5">
            Your Delivered Approved Gmails ({buyerGmails.length})
          </h2>
          <p className="text-xs text-slate-300 mt-0.5">
            Yahan sirf Admin dwara selected &amp; approved Gmails ka Email aur Password numbering-wise show hota hai.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPasswords((v) => !v)}
            className="px-3 py-2 rounded-lg border border-sky-400/30 bg-[#030a17] text-xs font-bold text-sky-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showPasswords ? 'Hide Passwords' : 'Show Passwords'}
          </button>
          <button
            type="button"
            onClick={handleCopyAll}
            disabled={sortedGmails.length === 0}
            className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" /> Copy All
          </button>
          <button
            type="button"
            onClick={handleExportTxt}
            disabled={sortedGmails.length === 0}
            className="px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Download .TXT
          </button>
          <button
            type="button"
            onClick={() => setPinUnlocked(false)}
            className="px-3 py-2 rounded-lg border border-amber-400/40 bg-amber-500/15 text-xs font-bold text-amber-300 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" /> Lock
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative max-w-sm">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search assigned Gmail..."
          className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#060d1b] border border-sky-400/25 text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
      </div>

      {/* Strict Numbering-Wise Email & Password Table */}
      <div className="oe-theme-card rounded-xl border border-sky-400/25 bg-[#060d1b] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#030a17] text-slate-300 border-b border-sky-400/20">
              <tr>
                <th className="px-4 py-3 w-16"># No.</th>
                <th className="px-4 py-3">Approved Gmail (Email)</th>
                <th className="px-4 py-3">Password</th>
                <th className="px-4 py-3 text-right">Quick Copy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sky-400/15">
              {sortedGmails.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-slate-400">
                    Abhi tak Admin ne aapke Buyer Vault me koi Approved Gmail add nahi kiya hai.
                  </td>
                </tr>
              ) : (
                sortedGmails.map((g, idx) => (
                  <tr key={g.id} className="hover:bg-sky-950/25">
                    <td className="px-4 py-3 font-mono font-bold text-emerald-400">
                      #{idx + 1}
                    </td>
                    <td className="px-4 py-3 font-mono text-white font-semibold select-all">
                      {g.email}
                    </td>
                    <td className="px-4 py-3 font-mono text-sky-300 select-all">
                      {showPasswords ? g.password || '—' : g.password ? '••••••••••••' : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => copyField(g.email, `Email #${idx + 1}`, `${g.id}-e`)}
                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-sky-200 font-semibold cursor-pointer"
                        >
                          {copiedId === `${g.id}-e` ? 'Copied ✓' : 'Copy Email'}
                        </button>
                        <button
                          type="button"
                          onClick={() => copyField(g.password, `Password #${idx + 1}`, `${g.id}-p`)}
                          className="px-2.5 py-1 rounded bg-emerald-600/80 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                        >
                          {copiedId === `${g.id}-p` ? 'Copied ✓' : 'Copy Pass'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
