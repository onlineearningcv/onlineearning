import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  MailCheck,
  PlusCircle,
  ShieldAlert,
  ShoppingBag,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type {
  BuyerGmailRecord,
  BuyerProfile,
  BuyerStatus,
  TaskSubmission,
  UserAccount,
} from '../types';

interface AdminBuyerPanelProps {
  users: UserAccount[];
  submissions: TaskSubmission[];
  buyerProfiles: BuyerProfile[];
  buyerGmails: BuyerGmailRecord[];
  onReviewOrPromoteBuyer: (payload: {
    targetUser: { uid: string; name: string; email: string; phone: string };
    status: BuyerStatus;
    note?: string;
  }) => Promise<void>;
  onAssignGmailsToBuyer: (buyer: BuyerProfile, selectedGmails: TaskSubmission[]) => Promise<void>;
  onUnassignBuyerGmail: (item: BuyerGmailRecord) => Promise<void>;
  onToast: (msg: string) => void;
}

export const AdminBuyerPanel: React.FC<AdminBuyerPanelProps> = ({
  users,
  submissions,
  buyerProfiles,
  buyerGmails,
  onReviewOrPromoteBuyer,
  onAssignGmailsToBuyer,
  onUnassignBuyerGmail,
  onToast,
}) => {
  const [promoteUid, setPromoteUid] = useState('');
  const [promoteBusy, setPromoteBusy] = useState(false);

  const [selectedBuyerUid, setSelectedBuyerUid] = useState('');
  const [qtyInput, setQtyInput] = useState('10');
  const [selectedSubIds, setSelectedSubIds] = useState<string[]>([]);
  const [assignBusy, setAssignBusy] = useState(false);
  const [auditBuyerUid, setAuditBuyerUid] = useState('all');

  const pendingBuyers = useMemo(
    () => buyerProfiles.filter((b) => b.status === 'Pending'),
    [buyerProfiles]
  );
  const approvedBuyers = useMemo(
    () => buyerProfiles.filter((b) => b.status === 'Approved'),
    [buyerProfiles]
  );

  // Eligible users to make a buyer directly (not admin, not already Approved)
  const promotableUsers = useMemo(() => {
    const approvedSet = new Set(approvedBuyers.map((b) => b.uid));
    return users.filter((u) => u.role !== 'admin' && !approvedSet.has(u.id));
  }, [users, approvedBuyers]);

  // Pool of unsold Approved Gmail submissions ONLY
  const soldSubIds = useMemo(() => {
    const set = new Set<string>();
    for (const bg of buyerGmails) {
      if (bg.submissionId) set.add(bg.submissionId);
    }
    for (const s of submissions) {
      if (s.soldToBuyerUid) set.add(s.id);
    }
    return set;
  }, [buyerGmails, submissions]);

  const availableApprovedGmails = useMemo(
    () =>
      submissions.filter(
        (s) =>
          s.status === 'Approved' &&
          String(s.taskCode || '').toLowerCase().includes('gmail') &&
          Boolean(s.submittedEmail) &&
          !soldSubIds.has(s.id)
      ),
    [submissions, soldSubIds]
  );

  const activeBuyerObj = useMemo(
    () => approvedBuyers.find((b) => b.uid === selectedBuyerUid) || approvedBuyers[0] || null,
    [approvedBuyers, selectedBuyerUid]
  );

  const handleSelectQuantity = (n: number) => {
    const cap = Math.max(0, Math.min(availableApprovedGmails.length, n));
    setSelectedSubIds(availableApprovedGmails.slice(0, cap).map((s) => s.id));
    onToast(`Selected ${cap} Approved Gmail(s)`);
  };

  const toggleSubPick = (id: string) => {
    setSelectedSubIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleAssignSubmit = async () => {
    if (!activeBuyerObj) {
      onToast('Pehle kisi Approved Buyer ko select karein.');
      return;
    }
    const chosen = availableApprovedGmails.filter((s) => selectedSubIds.includes(s.id));
    if (chosen.length === 0) {
      onToast('Kam se kam 1 Approved Gmail select karein.');
      return;
    }
    setAssignBusy(true);
    try {
      await onAssignGmailsToBuyer(activeBuyerObj, chosen);
      setSelectedSubIds([]);
    } finally {
      setAssignBusy(false);
    }
  };

  const auditList = useMemo(() => {
    const base =
      auditBuyerUid === 'all'
        ? buyerGmails
        : buyerGmails.filter((g) => g.buyerUid === auditBuyerUid);
    return [...base].sort((a, b) => a.seqNo - b.seqNo);
  }, [buyerGmails, auditBuyerUid]);

  const buyerNameByUid = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of buyerProfiles) map.set(b.uid, b.userName);
    return map;
  }, [buyerProfiles]);

  return (
    <div className="space-y-5 text-xs">
      {/* Header Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="oe-theme-card rounded-lg border border-amber-400/30 bg-[#060d1b] p-3.5">
          <div className="text-[11px] text-amber-300 font-semibold">Pending Buyer Requests</div>
          <div className="text-xl font-extrabold text-white mt-0.5">{pendingBuyers.length}</div>
        </div>
        <div className="oe-theme-card rounded-lg border border-emerald-400/30 bg-[#060d1b] p-3.5">
          <div className="text-[11px] text-emerald-300 font-semibold">Approved Buyers</div>
          <div className="text-xl font-extrabold text-white mt-0.5">{approvedBuyers.length}</div>
        </div>
        <div className="oe-theme-card rounded-lg border border-sky-400/30 bg-[#060d1b] p-3.5">
          <div className="text-[11px] text-sky-300 font-semibold">Unsold Approved Gmails</div>
          <div className="text-xl font-extrabold text-white mt-0.5">{availableApprovedGmails.length}</div>
        </div>
        <div className="oe-theme-card rounded-lg border border-indigo-400/30 bg-[#060d1b] p-3.5">
          <div className="text-[11px] text-indigo-300 font-semibold">Total Delivered Gmails</div>
          <div className="text-xl font-extrabold text-white mt-0.5">{buyerGmails.length}</div>
        </div>
      </div>

      {/* 1. Make Existing User a Buyer + Pending Requests */}
      <div className="oe-theme-card rounded-xl border border-emerald-400/30 bg-[#060d1b] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-base font-extrabold text-white flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-emerald-400" />
              Gmail Buyers &amp; Upgrade Approvals
            </h1>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Existing users ko directly Buyer banayein ya user ke &ldquo;Upgrade to Buyer&rdquo; request approve karein.
            </p>
          </div>
        </div>

        {/* Direct Promote Existing User */}
        <div className="p-3.5 rounded-lg border border-sky-400/25 bg-[#030a17] flex flex-wrap items-center gap-2.5">
          <UserPlus className="w-4 h-4 text-sky-400 shrink-0" />
          <select
            value={promoteUid}
            onChange={(e) => setPromoteUid(e.target.value)}
            className="flex-1 min-w-[220px] px-3 py-2 rounded border border-sky-400/30 bg-[#060d1b] text-white"
          >
            <option value="">-- Select Existing User to Make Buyer --</option>
            {promotableUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.email || u.phone || u.appId})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={promoteBusy || !promoteUid}
            onClick={async () => {
              const target = users.find((u) => u.id === promoteUid);
              if (!target) return;
              setPromoteBusy(true);
              try {
                await onReviewOrPromoteBuyer({
                  targetUser: {
                    uid: target.id,
                    name: target.name,
                    email: target.email,
                    phone: target.phone,
                  },
                  status: 'Approved',
                  note: 'Promoted by Admin directly to Approved Buyer',
                });
                setSelectedBuyerUid(target.id);
                setPromoteUid('');
              } finally {
                setPromoteBusy(false);
              }
            }}
            className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold cursor-pointer"
          >
            {promoteBusy ? 'Promoting...' : 'Make Buyer (Instant Approve)'}
          </button>
        </div>

        {/* Pending Upgrade Requests */}
        {pendingBuyers.length > 0 && (
          <div className="space-y-2">
            <h2 className="font-bold text-amber-300 text-xs uppercase tracking-wide">
              Pending Upgrade to Buyer Requests ({pendingBuyers.length})
            </h2>
            {pendingBuyers.map((b) => (
              <div
                key={b.uid}
                className="p-3 rounded-lg border border-amber-400/40 bg-amber-950/20 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <div className="font-bold text-sm text-white flex items-center gap-2">
                    {b.userName}
                    {b.pinConfigured && (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold inline-flex items-center gap-1">
                        <KeyRound className="w-3 h-3" /> 12-Digit Auth Set ✅
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-sky-300 font-mono">
                    {b.userEmail} {b.userPhone ? `• ${b.userPhone}` : ''}
                  </div>
                  {b.note && <div className="text-[11px] text-slate-300">Note: {b.note}</div>}
                  <div className="text-[10px] text-slate-400">Requested: {b.requestedAt}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onReviewOrPromoteBuyer({
                        targetUser: {
                          uid: b.uid,
                          name: b.userName,
                          email: b.userEmail,
                          phone: b.userPhone,
                        },
                        status: 'Approved',
                      })
                    }
                    className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                  >
                    Approve Buyer
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onReviewOrPromoteBuyer({
                        targetUser: {
                          uid: b.uid,
                          name: b.userName,
                          email: b.userEmail,
                          phone: b.userPhone,
                        },
                        status: 'Rejected',
                        note: 'Buyer request declined by Admin',
                      })
                    }
                    className="px-3 py-1.5 rounded bg-rose-600/90 hover:bg-rose-500 text-white font-bold cursor-pointer"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Buyer Directory */}
        {buyerProfiles.length > 0 && (
          <div className="overflow-x-auto rounded border border-sky-400/20">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#030a17] text-slate-300 border-b border-sky-400/20">
                <tr>
                  <th className="p-2.5">Buyer</th>
                  <th className="p-2.5">12-Digit &amp; Face</th>
                  <th className="p-2.5 text-right">Delivered Gmails</th>
                  <th className="p-2.5">Status</th>
                  <th className="p-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {buyerProfiles.map((b) => {
                  const deliveredCount = buyerGmails.filter((g) => g.buyerUid === b.uid).length;
                  return (
                    <tr key={b.uid}>
                      <td className="p-2.5">
                        <div className="flex items-center gap-2">
                          {b.buyerFacePreview ? (
                            <img
                              src={b.buyerFacePreview}
                              alt="Buyer Face"
                              className="w-9 h-9 rounded-full object-cover border border-emerald-400/50 shrink-0"
                            />
                          ) : null}
                          <div>
                            <div className="font-bold text-white">{b.userName}</div>
                            <div className="text-[10px] text-sky-300 font-mono">{b.userEmail}</div>
                          </div>
                        </div>
                      </td>
                      <td className="p-2.5 space-y-0.5">
                        <div>
                          {b.pinConfigured ? (
                            <span className="text-emerald-400 font-bold">PIN Set ✅</span>
                          ) : (
                            <span className="text-amber-300">Needs 1st-Time PIN</span>
                          )}
                        </div>
                        <div className="text-[10px]">
                          {b.faceRegistered ? (
                            <span className="text-sky-300">Face Verified ✅ ({b.buyerFaceRegisteredAt || ''})</span>
                          ) : (
                            <span className="text-slate-400">Face pending 1st app login</span>
                          )}
                        </div>
                      </td>
                      <td className="p-2.5 text-right font-mono font-bold text-white">
                        {deliveredCount}
                      </td>
                      <td className="p-2.5 font-bold">
                        <span
                          className={
                            b.status === 'Approved'
                              ? 'text-emerald-400'
                              : b.status === 'Pending'
                              ? 'text-amber-400'
                              : 'text-rose-400'
                          }
                        >
                          {b.status}
                        </span>
                      </td>
                      <td className="p-2.5 text-right space-x-1.5">
                        {b.status === 'Approved' && (
                          <button
                            type="button"
                            onClick={() => setSelectedBuyerUid(b.uid)}
                            className="px-2.5 py-1 rounded bg-sky-600 text-white font-bold cursor-pointer"
                          >
                            Add Gmails
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onReviewOrPromoteBuyer({
                              targetUser: {
                                uid: b.uid,
                                name: b.userName,
                                email: b.userEmail,
                                phone: b.userPhone,
                              },
                              status: b.status === 'Approved' ? 'Revoked' : 'Approved',
                            })
                          }
                          className={`px-2.5 py-1 rounded font-bold cursor-pointer ${
                            b.status === 'Approved'
                              ? 'bg-rose-600/80 text-white'
                              : 'bg-emerald-600 text-white'
                          }`}
                        >
                          {b.status === 'Approved' ? 'Revoke' : 'Approve'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 2. Select Quantity & Add Approved Gmails to Buyer */}
      <div className="oe-theme-card rounded-xl border border-sky-400/30 bg-[#060d1b] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-white flex items-center gap-2">
              <MailCheck className="w-5 h-5 text-sky-400" />
              Select Approved Gmails &amp; Add to Buyer (Kitna Buy Karna Hai)
            </h2>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Sirf <strong>Approved</strong> aur unsold Gmail submissions yahan dikhti hain. Buyer ke portal me numbering-wise Email &amp; Password show hoga.
            </p>
          </div>
        </div>

        {approvedBuyers.length === 0 ? (
          <div className="p-4 rounded bg-[#030a17] border border-amber-400/30 text-amber-300 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>Pehle upar se kam se kam ek user ko Approved Buyer banayein.</span>
          </div>
        ) : (
          <>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-bold text-slate-200">Select Target Approved Buyer</span>
                <select
                  value={activeBuyerObj?.uid || ''}
                  onChange={(e) => setSelectedBuyerUid(e.target.value)}
                  className="w-full px-3 py-2 rounded border border-sky-400/30 bg-[#030a17] text-white"
                >
                  {approvedBuyers.map((b) => (
                    <option key={b.uid} value={b.uid}>
                      {b.userName} ({b.userEmail}) — Assigned: {buyerGmails.filter((g) => g.buyerUid === b.uid).length}
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-1">
                <span className="font-bold text-slate-200 block">
                  Quick Quantity Select (Available Approved: {availableApprovedGmails.length})
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[5, 10, 25, 50, 100].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => handleSelectQuantity(n)}
                      className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-sky-700 text-sky-200 font-bold cursor-pointer"
                    >
                      {n}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, availableApprovedGmails.length)}
                    value={qtyInput}
                    onChange={(e) => setQtyInput(e.target.value)}
                    className="w-16 px-2 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => handleSelectQuantity(Number(qtyInput) || 0)}
                    className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold cursor-pointer"
                  >
                    Select {qtyInput || 0}
                  </button>
                  {selectedSubIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedSubIds([])}
                      className="px-2.5 py-1.5 rounded border border-slate-600 text-slate-300 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-emerald-300 font-bold">
                Selected for {activeBuyerObj?.userName}: {selectedSubIds.length} Approved Gmail(s)
              </span>
              <button
                type="button"
                disabled={assignBusy || selectedSubIds.length === 0 || !activeBuyerObj}
                onClick={handleAssignSubmit}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                {assignBusy
                  ? 'Assigning...'
                  : `Add Selected (${selectedSubIds.length}) Approved Gmails to Buyer`}
              </button>
            </div>

            <div className="max-h-72 overflow-y-auto rounded border border-sky-400/20">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#030a17] text-slate-300 border-b border-sky-400/20 sticky top-0">
                  <tr>
                    <th className="p-2.5 w-10">Pick</th>
                    <th className="p-2.5 w-12">#</th>
                    <th className="p-2.5">Approved Gmail</th>
                    <th className="p-2.5">Verified</th>
                    <th className="p-2.5">Reviewed At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {availableApprovedGmails.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-slate-400">
                        Koi unsold Approved Gmail abhi pool me available nahi hai.
                      </td>
                    </tr>
                  ) : (
                    availableApprovedGmails.map((s, idx) => {
                      const picked = selectedSubIds.includes(s.id);
                      return (
                        <tr
                          key={s.id}
                          onClick={() => toggleSubPick(s.id)}
                          className={`cursor-pointer ${picked ? 'bg-emerald-950/35' : 'hover:bg-sky-950/20'}`}
                        >
                          <td className="p-2.5">
                            <input
                              type="checkbox"
                              checked={picked}
                              onChange={() => toggleSubPick(s.id)}
                              onClick={(e) => e.stopPropagation()}
                            />
                          </td>
                          <td className="p-2.5 font-mono text-slate-400">#{idx + 1}</td>
                          <td className="p-2.5 font-mono text-white font-semibold">{s.submittedEmail}</td>
                          <td className="p-2.5 text-emerald-400 font-semibold inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {s.reviewPhoneStatus === 'success' ? s.reviewPhone || 'Phone Verified' : 'Approved'}
                          </td>
                          <td className="p-2.5 font-mono text-slate-400">{s.reviewedAt || s.submittedAt}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* 3. Buyer Delivered Gmails Ledger (Numbering-Wise) */}
      <div className="oe-theme-card rounded-xl border border-sky-400/25 bg-[#060d1b] overflow-hidden">
        <div className="px-4 py-3 border-b border-sky-400/20 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-sm text-white">
            Delivered Buyer Gmails Ledger ({auditList.length})
          </h3>
          <select
            value={auditBuyerUid}
            onChange={(e) => setAuditBuyerUid(e.target.value)}
            className="px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white text-xs"
          >
            <option value="all">All Buyers</option>
            {buyerProfiles.map((b) => (
              <option key={b.uid} value={b.uid}>
                {b.userName} ({buyerGmails.filter((g) => g.buyerUid === b.uid).length})
              </option>
            ))}
          </select>
        </div>
        <div className="max-h-72 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#030a17] text-slate-300 border-b border-sky-400/20 sticky top-0">
              <tr>
                <th className="p-2.5">#</th>
                <th className="p-2.5">Buyer</th>
                <th className="p-2.5">Approved Email</th>
                <th className="p-2.5">Assigned At</th>
                <th className="p-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {auditList.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-slate-400">
                    Abhi koi Gmail deliver nahi hua hai.
                  </td>
                </tr>
              ) : (
                auditList.map((g, idx) => (
                  <tr key={g.id}>
                    <td className="p-2.5 font-mono text-emerald-400 font-bold">#{idx + 1}</td>
                    <td className="p-2.5 font-semibold text-white">
                      {buyerNameByUid.get(g.buyerUid) || g.buyerUid.slice(0, 8)}
                    </td>
                    <td className="p-2.5 font-mono text-sky-300">{g.email}</td>
                    <td className="p-2.5 font-mono text-slate-400">{g.assignedAt}</td>
                    <td className="p-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onUnassignBuyerGmail(g)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-600/80 hover:bg-rose-500 text-white font-bold cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" /> Unassign
                      </button>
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
