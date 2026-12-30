import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  Eye,
  IndianRupee,
  KeyRound,
  Lock,
  MailCheck,
  PauseCircle,
  PlayCircle,
  PlusCircle,
  Receipt,
  RotateCcw,
  Save,
  ScanFace,
  Search,
  Settings2,
  ShieldAlert,
  ShoppingBag,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  BuyerGmailRecord,
  BuyerOrderRecord,
  BuyerProfile,
  BuyerStatus,
  BuyerStoreConfig,
  PaymentTransactionRecord,
  TaskSubmission,
  UserAccount,
} from '../types';

interface AdminBuyerPanelProps {
  users: UserAccount[];
  submissions: TaskSubmission[];
  buyerProfiles: BuyerProfile[];
  buyerGmails: BuyerGmailRecord[];
  buyerStoreConfig?: BuyerStoreConfig;
  buyerOrders?: BuyerOrderRecord[];
  paymentTransactions?: PaymentTransactionRecord[];
  onSaveBuyerStoreConfig?: (cfg: BuyerStoreConfig) => Promise<void>;
  onApproveBuyerOrder?: (
    order: BuyerOrderRecord,
    buyerObj: BuyerProfile,
    poolToAssign: TaskSubmission[],
    adminRemark?: string
  ) => Promise<void>;
  onRejectBuyerOrder?: (orderId: string, remark: string) => Promise<void>;
  onDeleteBuyerOrder?: (orderId: string) => Promise<void>;
  onReviewOrPromoteBuyer: (payload: {
    targetUser: { uid: string; name: string; email: string; phone: string };
    status: BuyerStatus;
    note?: string;
  }) => Promise<void>;
  onAssignGmailsToBuyer: (buyer: BuyerProfile, selectedGmails: TaskSubmission[]) => Promise<void>;
  onUnassignBuyerGmail: (item: BuyerGmailRecord) => Promise<void>;
  onBulkUnassignBuyerGmails: (items: BuyerGmailRecord[]) => Promise<void>;
  onTransferBuyerGmails: (items: BuyerGmailRecord[], toBuyer: BuyerProfile) => Promise<void>;
  onUpdateBuyerControls: (
    uid: string,
    patch: {
      status?: BuyerStatus;
      maxQuota?: number;
      vaultPaused?: boolean;
      adminNote?: string;
      resetPin?: boolean;
      resetFace?: boolean;
    }
  ) => Promise<void>;
  onDeleteBuyerProfile: (uid: string) => Promise<void>;
  onDeleteAllBuyers?: (targets: BuyerProfile[]) => Promise<void>;
  onToast: (msg: string) => void;
}

export const AdminBuyerPanel: React.FC<AdminBuyerPanelProps> = ({
  users,
  submissions,
  buyerProfiles,
  buyerGmails,
  buyerStoreConfig,
  buyerOrders = [],
  paymentTransactions = [],
  onSaveBuyerStoreConfig,
  onApproveBuyerOrder,
  onRejectBuyerOrder,
  onDeleteBuyerOrder,
  onReviewOrPromoteBuyer,
  onAssignGmailsToBuyer,
  onUnassignBuyerGmail,
  onBulkUnassignBuyerGmails,
  onTransferBuyerGmails,
  onUpdateBuyerControls,
  onDeleteBuyerProfile,
  onDeleteAllBuyers,
  onToast,
}) => {
  const [promoteUid, setPromoteUid] = useState('');
  const [promoteBusy, setPromoteBusy] = useState(false);

  const [selectedBuyerUid, setSelectedBuyerUid] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [qtyInput, setQtyInput] = useState('10');
  const [poolSearch, setPoolSearch] = useState('');
  const [selectedSubIds, setSelectedSubIds] = useState<string[]>([]);
  const [assignBusy, setAssignBusy] = useState(false);

  // Full Buyer Controls Drawer / Modal State
  const [controlBuyerUid, setControlBuyerUid] = useState<string | null>(null);
  const [quotaDraft, setQuotaDraft] = useState('0');
  const [noteDraft, setNoteDraft] = useState('');
  const [ctrlBusy, setCtrlBusy] = useState(false);
  const [facePreviewModal, setFacePreviewModal] = useState<{
    name: string;
    email: string;
    img: string;
    at?: string;
  } | null>(null);

  // Delivered Ledger Controls (Search, Filter, Bulk Unassign, Transfer)
  const [auditBuyerUid, setAuditBuyerUid] = useState('all');
  const [auditSearch, setAuditSearch] = useState('');
  const [selectedLedgerIds, setSelectedLedgerIds] = useState<string[]>([]);
  const [transferTargetUid, setTransferTargetUid] = useState('');
  const [ledgerBusy, setLedgerBusy] = useState(false);

  // Store Rate + Payment Config + Order Screenshot Verification State
  const [cfgUnitPrice, setCfgUnitPrice] = useState(String(buyerStoreConfig?.unitPriceInr ?? 25));
  const [cfgMinQty, setCfgMinQty] = useState(String(buyerStoreConfig?.minOrderQty ?? 1));
  const [cfgMaxQty, setCfgMaxQty] = useState(String(buyerStoreConfig?.maxOrderQty ?? 500));
  const [cfgUpi, setCfgUpi] = useState(buyerStoreConfig?.upiId || 'sunnyroy@upi');
  const [cfgPayee, setCfgPayee] = useState(buyerStoreConfig?.payeeName || 'Online Earning Desk');
  const [cfgBankNote, setCfgBankNote] = useState(buyerStoreConfig?.bankDetails || '');
  const [cfgBusy, setCfgBusy] = useState(false);
  const [orderBusyId, setOrderBusyId] = useState<string | null>(null);
  const [proofModal, setProofModal] = useState<BuyerOrderRecord | null>(null);

  useEffect(() => {
    if (!buyerStoreConfig) return;
    setCfgUnitPrice(String(buyerStoreConfig.unitPriceInr));
    setCfgMinQty(String(buyerStoreConfig.minOrderQty));
    setCfgMaxQty(String(buyerStoreConfig.maxOrderQty));
    setCfgUpi(buyerStoreConfig.upiId || '');
    setCfgPayee(buyerStoreConfig.payeeName || '');
    setCfgBankNote(buyerStoreConfig.bankDetails || '');
  }, [buyerStoreConfig]);

  const pendingOrders = useMemo(
    () => buyerOrders.filter((o) => o.status === 'Pending'),
    [buyerOrders]
  );

  const pendingBuyers = useMemo(() => {
    const base = buyerProfiles.filter((b) => b.status === 'Pending');
    const existingUids = new Set(buyerProfiles.map((b) => b.uid));
    const extras: BuyerProfile[] = [];
    for (const tx of paymentTransactions) {
      if (tx.purpose === 'buyer_upgrade' && tx.status === 'Paid' && tx.userId && tx.userId !== 'gateway') {
        if (!existingUids.has(tx.userId)) {
          existingUids.add(tx.userId);
          extras.push({
            uid: tx.userId,
            userName: tx.userName || 'Paid Buyer',
            userEmail: tx.userEmail || '',
            userPhone: '',
            status: 'Pending',
            pinConfigured: false,
            requestedAt: tx.paidAt || tx.createdAt,
            note: '₹15 Fee Auto-Detected from Payment Gateway / Ledger',
            assignedCount: 0,
            upgradeFeePaid: true,
            upgradeFeeAmount: tx.amount || 15,
            upgradeGatewayOrderId: tx.gatewayOrderId,
            upgradeUtr: tx.utrNumber,
            upgradeScreenshotUrl: tx.screenshotDataUrl,
          });
        }
      }
    }
    return [...base, ...extras];
  }, [buyerProfiles, paymentTransactions]);
  const approvedBuyers = useMemo(
    () => buyerProfiles.filter((b) => b.status === 'Approved'),
    [buyerProfiles]
  );

  const promotableUsers = useMemo(() => {
    const approvedSet = new Set(approvedBuyers.map((b) => b.uid));
    return users.filter((u) => u.role !== 'admin' && !approvedSet.has(u.id));
  }, [users, approvedBuyers]);

  // Live buyerGmails is the single source of truth so Unassigned Gmails immediately return to the pool
  // even when Firestore quota prevents clearing stale soldToBuyerUid on old submissions.
  const soldSubIds = useMemo(() => {
    const set = new Set<string>();
    for (const bg of buyerGmails) {
      if (bg.submissionId) set.add(bg.submissionId);
    }
    return set;
  }, [buyerGmails]);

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

  const filteredPoolGmails = useMemo(() => {
    const q = poolSearch.trim().toLowerCase();
    if (!q) return availableApprovedGmails;
    return availableApprovedGmails.filter((s) =>
      String(s.submittedEmail || '').toLowerCase().includes(q)
    );
  }, [availableApprovedGmails, poolSearch]);

  const activeOrderForAssign = useMemo(
    () => pendingOrders.find((o) => o.id === selectedOrderId) || pendingOrders[0] || null,
    [pendingOrders, selectedOrderId]
  );

  const activeBuyerObj = useMemo(() => {
    if (activeOrderForAssign) {
      return (
        approvedBuyers.find((b) => b.uid === activeOrderForAssign.buyerUid) ||
        buyerProfiles.find((b) => b.uid === activeOrderForAssign.buyerUid) ||
        null
      );
    }
    return approvedBuyers.find((b) => b.uid === selectedBuyerUid) || approvedBuyers[0] || null;
  }, [activeOrderForAssign, approvedBuyers, buyerProfiles, selectedBuyerUid]);

  const controlBuyerObj = useMemo(
    () => buyerProfiles.find((b) => b.uid === controlBuyerUid) || null,
    [buyerProfiles, controlBuyerUid]
  );

  const openControls = (b: BuyerProfile) => {
    setControlBuyerUid(b.uid);
    setQuotaDraft(String(b.maxQuota ?? 0));
    setNoteDraft(b.adminNote || '');
  };

  const handleSelectQuantity = (n: number) => {
    const cap = Math.max(0, Math.min(filteredPoolGmails.length, n));
    setSelectedSubIds(filteredPoolGmails.slice(0, cap).map((s) => s.id));
    onToast(`Selected ${cap} Approved Gmail(s)`);
  };

  const toggleSubPick = (id: string) => {
    setSelectedSubIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleAssignSubmit = async () => {
    if (!activeOrderForAssign || !onApproveBuyerOrder) {
      onToast('Strict Payment Rule: Pehle Buyer ka Paid Order select karein — bina payment ke Admin bhi directly Gmail assign nahi kar sakta.');
      return;
    }
    if (!activeBuyerObj) {
      onToast('Buyer profile nahi mila — pehle buyer approve karein.');
      return;
    }
    const chosen = availableApprovedGmails.filter((s) => selectedSubIds.includes(s.id));
    if (chosen.length === 0) {
      onToast(`Kam se kam 1 Approved Gmail select karein (Order qty: ${activeOrderForAssign.qtyRequested}).`);
      return;
    }
    if (chosen.length > activeOrderForAssign.qtyRequested) {
      onToast(`Paid Order sirf ${activeOrderForAssign.qtyRequested} Gmail(s) ka hai — usse zyada select na karein.`);
      return;
    }
    const currentAssigned = buyerGmails.filter((g) => g.buyerUid === activeBuyerObj.uid).length;
    const cap = Number(activeBuyerObj.maxQuota ?? 0);
    if (cap > 0 && currentAssigned + chosen.length > cap) {
      onToast(
        `Quota exceeded: ${activeBuyerObj.userName} ki limit ${cap} hai (already ${currentAssigned}).`
      );
      return;
    }
    setAssignBusy(true);
    try {
      await onApproveBuyerOrder(activeOrderForAssign, activeBuyerObj, chosen);
      setSelectedSubIds([]);
      setSelectedOrderId('');
    } finally {
      setAssignBusy(false);
    }
  };

  const auditList = useMemo(() => {
    const base =
      auditBuyerUid === 'all'
        ? buyerGmails
        : buyerGmails.filter((g) => g.buyerUid === auditBuyerUid);
    const q = auditSearch.trim().toLowerCase();
    const filtered = q ? base.filter((g) => g.email.toLowerCase().includes(q)) : base;
    return [...filtered].sort((a, b) => a.seqNo - b.seqNo);
  }, [buyerGmails, auditBuyerUid, auditSearch]);

  const buyerNameByUid = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of buyerProfiles) map.set(b.uid, b.userName);
    return map;
  }, [buyerProfiles]);

  const toggleLedgerPick = (id: string) => {
    setSelectedLedgerIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBulkUnassignSelected = async () => {
    const items = auditList.filter((g) => selectedLedgerIds.includes(g.id));
    if (!items.length) return;
    setLedgerBusy(true);
    try {
      await onBulkUnassignBuyerGmails(items);
      setSelectedLedgerIds([]);
    } finally {
      setLedgerBusy(false);
    }
  };

  const handleUnassignAllForFilteredBuyer = async () => {
    if (auditBuyerUid === 'all' || auditList.length === 0) return;
    setLedgerBusy(true);
    try {
      await onBulkUnassignBuyerGmails(auditList);
      setSelectedLedgerIds([]);
    } finally {
      setLedgerBusy(false);
    }
  };

  const handleTransferSelected = async () => {
    const targetBuyer = approvedBuyers.find((b) => b.uid === transferTargetUid);
    if (!targetBuyer) {
      onToast('Transfer ke liye target Approved Buyer select karein.');
      return;
    }
    const items = auditList.filter(
      (g) => selectedLedgerIds.includes(g.id) && g.buyerUid !== targetBuyer.uid
    );
    if (!items.length) {
      onToast('Transfer ke liye alag buyer ki kam se kam 1 Gmail select karein.');
      return;
    }
    setLedgerBusy(true);
    try {
      await onTransferBuyerGmails(items, targetBuyer);
      setSelectedLedgerIds([]);
    } finally {
      setLedgerBusy(false);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Header Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="oe-theme-card rounded-lg border border-sky-400/35 bg-[#060d1b] p-3.5">
          <div className="text-[11px] text-sky-300 font-semibold">Pending Buy Orders</div>
          <div className="text-xl font-extrabold text-white mt-0.5">{pendingOrders.length}</div>
        </div>
        <div className="oe-theme-card rounded-lg border border-amber-400/30 bg-[#060d1b] p-3.5">
          <div className="text-[11px] text-amber-300 font-semibold">Pending Upgrade Req</div>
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

      {/* 0. Buyer Store Pricing & UPI Config + Order Payment Proof Verification */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 oe-theme-card rounded-xl border border-indigo-400/35 bg-[#060d1b] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
              <IndianRupee className="w-4 h-4 text-emerald-400" />
              Buyer Store Rate &amp; Payment Settings
            </h2>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300 font-semibold">Rate / Gmail (₹)</span>
              <input
                type="number"
                min={1}
                value={cfgUnitPrice}
                onChange={(e) => setCfgUnitPrice(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300 font-semibold">Min Qty</span>
              <input
                type="number"
                min={1}
                value={cfgMinQty}
                onChange={(e) => setCfgMinQty(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300 font-semibold">Max Qty</span>
              <input
                type="number"
                min={1}
                value={cfgMaxQty}
                onChange={(e) => setCfgMaxQty(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white font-mono"
              />
            </label>
          </div>
          <div className="grid sm:grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300 font-semibold">Admin UPI ID</span>
              <input
                type="text"
                value={cfgUpi}
                onChange={(e) => setCfgUpi(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300 font-semibold">Payee Name</span>
              <input
                type="text"
                value={cfgPayee}
                onChange={(e) => setCfgPayee(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[11px] text-slate-300 font-semibold">Bank / Payment Instructions (Optional)</span>
            <input
              type="text"
              value={cfgBankNote}
              onChange={(e) => setCfgBankNote(e.target.value)}
              placeholder="e.g. HDFC A/c ..., IFSC ... or GPay/PhonePe Note"
              className="w-full px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white"
            />
          </label>
          <button
            type="button"
            disabled={cfgBusy}
            onClick={async () => {
              if (!onSaveBuyerStoreConfig) return;
              setCfgBusy(true);
              try {
                await onSaveBuyerStoreConfig({
                  ...(buyerStoreConfig || {}),
                  unitPriceInr: Math.max(1, Number(cfgUnitPrice) || 25),
                  minOrderQty: Math.max(1, Number(cfgMinQty) || 1),
                  maxOrderQty: Math.max(1, Number(cfgMaxQty) || 500),
                  upiId: cfgUpi.trim(),
                  payeeName: cfgPayee.trim(),
                  bankDetails: cfgBankNote.trim(),
                });
              } finally {
                setCfgBusy(false);
              }
            }}
            className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" /> Save Rate &amp; UPI Settings
          </button>
        </div>

        {/* Buyer Purchase Orders & Screenshot Verify */}
        <div className="lg:col-span-7 oe-theme-card rounded-xl border border-amber-400/35 bg-[#060d1b] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
              <Receipt className="w-4 h-4 text-amber-400" />
              Buyer Orders &amp; Payment Proof Verification ({buyerOrders.length})
            </h2>
            <span className="text-[11px] text-amber-300 font-bold">
              Pending: {pendingOrders.length}
            </span>
          </div>

          {buyerOrders.length === 0 ? (
            <div className="p-6 text-center text-slate-400 bg-[#030a17] rounded-lg border border-slate-800">
              Abhi kisi Buyer ne Gmail order + payment screenshot submit nahi kiya hai.
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
              {buyerOrders.map((ord) => {
                const targetBuyer = buyerProfiles.find((b) => b.uid === ord.buyerUid);
                const canFulfill = availableApprovedGmails.length >= ord.qtyRequested;
                return (
                  <div
                    key={ord.id}
                    className={`p-3 rounded-lg border flex flex-wrap items-center justify-between gap-3 ${
                      ord.status === 'Pending'
                        ? 'border-amber-400/50 bg-amber-950/20'
                        : 'border-slate-800 bg-[#030a17]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {(ord.screenshotDataUrl?.startsWith('data:image') || ord.screenshotDataUrl?.startsWith('http')) ? (
                        <button
                          type="button"
                          onClick={() => setProofModal(ord)}
                          className="relative group shrink-0 cursor-pointer"
                          title="Click to View Full Payment Screenshot"
                        >
                          <img
                            src={ord.screenshotDataUrl}
                            alt="Payment Proof"
                            className="w-14 h-14 rounded-lg object-cover border border-sky-400/40"
                          />
                          <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 rounded-lg flex items-center justify-center">
                            <Eye className="w-4 h-4 text-white" />
                          </span>
                        </button>
                      ) : ord.gatewayPaid ? (
                        <span className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold shrink-0">
                          Gateway ✅
                        </span>
                      ) : null}
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-bold text-white truncate">
                          {ord.buyerName}{' '}
                          <span className="text-emerald-400">
                            • {ord.qtyRequested} Gmails (₹{ord.totalPaidInr})
                          </span>
                        </div>
                        <div className="text-[11px] text-sky-300 font-mono truncate">
                          UTR: {ord.utrNumber} • {ord.buyerEmail}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {ord.createdAt}
                          {ord.note ? ` • ${ord.note}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {(ord.screenshotDataUrl?.startsWith('data:image') || ord.screenshotDataUrl?.startsWith('http')) && (
                        <button
                          type="button"
                          onClick={() => setProofModal(ord)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-sky-700 hover:bg-sky-600 text-white font-bold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> Screenshot
                        </button>
                      )}

                      {ord.status === 'Pending' ? (
                        <>
                          <button
                            type="button"
                            disabled={orderBusyId === ord.id || !targetBuyer}
                            onClick={async () => {
                              if (!onApproveBuyerOrder) return;
                              if (!targetBuyer) {
                                onToast('Buyer profile nahi mila — pehle buyer approve karein.');
                                return;
                              }
                              if (!canFulfill) {
                                onToast(
                                  `Pool me sirf ${availableApprovedGmails.length} unsold Approved Gmails hain (Order: ${ord.qtyRequested}).`
                                );
                                return;
                              }
                              setOrderBusyId(ord.id);
                              try {
                                await onApproveBuyerOrder(
                                  ord,
                                  targetBuyer,
                                  availableApprovedGmails.slice(0, ord.qtyRequested)
                                );
                              } finally {
                                setOrderBusyId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-extrabold cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {orderBusyId === ord.id
                              ? 'Assigning...'
                              : `Verify & Assign ${ord.qtyRequested}`}
                          </button>
                          <button
                            type="button"
                            disabled={orderBusyId === ord.id}
                            onClick={async () => {
                              if (!onRejectBuyerOrder) return;
                              const reason =
                                window.prompt(
                                  'Reject reason daalein:',
                                  'Payment screenshot/UTR match nahi hua'
                                ) ?? '';
                              if (!reason.trim()) return;
                              setOrderBusyId(ord.id);
                              try {
                                await onRejectBuyerOrder(ord.id, reason.trim());
                              } finally {
                                setOrderBusyId(null);
                              }
                            }}
                            className="px-2.5 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      ) : (
                        <>
                          <span
                            className={`px-2 py-1 rounded text-[11px] font-bold ${
                              ord.status === 'Approved'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {ord.status}
                          </span>
                          <button
                            type="button"
                            onClick={() => onDeleteBuyerOrder?.(ord.id)}
                            className="p-1.5 rounded bg-slate-800 hover:bg-rose-700 text-slate-300 hover:text-white cursor-pointer"
                            title="Delete Order"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 1. Make Existing User a Buyer + Pending Requests + Full Buyer Directory */}
      <div className="oe-theme-card rounded-xl border border-emerald-400/30 bg-[#060d1b] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-base font-extrabold text-white flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-emerald-400" />
              Full Buyer Control System (Assign / Unassign / Lock / Reset)
            </h1>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Users ko Buyer banayein, Gmails Assign/Unassign/Transfer karein, Quota set karein, Vault Pause ya Face/PIN Reset karein.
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
                        <KeyRound className="w-3 h-3" /> 12-Digit Auth Set
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-sky-300 font-mono">
                    {b.userEmail} {b.userPhone ? `• ${b.userPhone}` : ''}
                  </div>
                  {b.note && <div className="text-[11px] text-slate-300">Note: {b.note}</div>}
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                    <span
                      className={`px-2 py-0.5 rounded font-bold ${
                        b.upgradeFeePaid
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {b.upgradeFeePaid
                        ? `₹${b.upgradeFeeAmount ?? 15} Fee Paid ✅`
                        : `₹${b.upgradeFeeAmount ?? 15} Fee Pending`}
                    </span>
                    {b.upgradeUtr && (
                      <span className="font-mono text-sky-300">UTR: {b.upgradeUtr}</span>
                    )}
                    {b.upgradeScreenshotUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setFacePreviewModal({
                            name: `${b.userName} — ₹${b.upgradeFeeAmount ?? 15} Fee Proof`,
                            email: b.upgradeUtr || b.userEmail,
                            img: b.upgradeScreenshotUrl!,
                            at: b.requestedAt,
                          })
                        }
                        className="px-2 py-0.5 rounded bg-sky-700 hover:bg-sky-600 text-white font-bold cursor-pointer inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" /> Proof
                      </button>
                    )}
                  </div>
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
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-200">
                All Buyers Directory ({buyerProfiles.length})
              </span>
              {onDeleteAllBuyers && (
                <button
                  type="button"
                  disabled={ctrlBusy}
                  onClick={async () => {
                    if (
                      !window.confirm(
                        `Kya aap sabhi ${buyerProfiles.length} Buyers ko permanently DELETE karna chahte hain? Unke sabhi assigned Gmails wapas pool me aa jayenge.`
                      )
                    ) {
                      return;
                    }
                    setCtrlBusy(true);
                    try {
                      await onDeleteAllBuyers(buyerProfiles);
                      setControlBuyerUid(null);
                    } finally {
                      setCtrlBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-rose-700 hover:bg-rose-600 text-white font-bold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete All Buyers ({buyerProfiles.length})
                </button>
              )}
            </div>
            <div className="overflow-x-auto rounded border border-sky-400/20">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#030a17] text-slate-300 border-b border-sky-400/20">
                  <tr>
                    <th className="p-2.5">Buyer</th>
                    <th className="p-2.5">₹15 Fee &amp; Security</th>
                    <th className="p-2.5 text-right">Assigned / Quota</th>
                    <th className="p-2.5">Status &amp; Access</th>
                    <th className="p-2.5 text-right">Full Controls</th>
                  </tr>
                </thead>
              <tbody className="divide-y divide-slate-800">
                {buyerProfiles.map((b) => {
                  const deliveredCount = buyerGmails.filter((g) => g.buyerUid === b.uid).length;
                  const cap = Number(b.maxQuota ?? 0);
                  return (
                    <tr key={b.uid} className={b.vaultPaused ? 'bg-amber-950/15' : ''}>
                      <td className="p-2.5">
                        <div className="flex items-center gap-2">
                          {b.buyerFacePreview ? (
                            <button
                              type="button"
                              onClick={() =>
                                setFacePreviewModal({
                                  name: b.userName,
                                  email: b.userEmail,
                                  img: b.buyerFacePreview!,
                                  at: b.buyerFaceRegisteredAt,
                                })
                              }
                              title="View Full Captured Face"
                              className="cursor-pointer shrink-0"
                            >
                              <img
                                src={b.buyerFacePreview}
                                alt="Buyer Face"
                                className="w-9 h-9 rounded-full object-cover border border-emerald-400/60"
                              />
                            </button>
                          ) : null}
                          <div>
                            <div className="font-bold text-white">{b.userName}</div>
                            <div className="text-[10px] text-sky-300 font-mono">{b.userEmail}</div>
                            {b.adminNote && (
                              <div className="text-[10px] text-amber-300 mt-0.5">Notice: {b.adminNote}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="p-2.5 space-y-1">
                        <div>
                          {b.upgradeFeePaid ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10.5px] font-bold">
                              ₹{b.upgradeFeeAmount ?? 15} Fee Paid ✅
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10.5px]">Direct / Legacy Buyer</span>
                          )}
                          {b.upgradeUtr ? (
                            <span className="ml-1.5 text-[10px] font-mono text-sky-300">UTR: {b.upgradeUtr}</span>
                          ) : null}
                        </div>
                        <div>
                          {b.pinConfigured ? (
                            <span className="text-emerald-400 font-bold">12-PIN Set</span>
                          ) : (
                            <span className="text-amber-300">Needs 1st-Time PIN</span>
                          )}
                        </div>
                        <div className="text-[10px]">
                          {b.faceRegistered ? (
                            <span className="text-sky-300">
                              Face Verified ({b.buyerFaceRegisteredAt || 'Saved'})
                            </span>
                          ) : (
                            <span className="text-slate-400">Face pending app login</span>
                          )}
                        </div>
                      </td>
                      <td className="p-2.5 text-right font-mono font-bold text-white">
                        {deliveredCount}
                        {cap > 0 ? <span className="text-slate-400 font-normal"> / {cap}</span> : <span className="text-slate-500 font-normal"> / ∞</span>}
                      </td>
                      <td className="p-2.5 font-bold space-y-0.5">
                        <div
                          className={
                            b.status === 'Approved'
                              ? 'text-emerald-400'
                              : b.status === 'Pending'
                              ? 'text-amber-400'
                              : 'text-rose-400'
                          }
                        >
                          {b.status}
                        </div>
                        {b.vaultPaused && (
                          <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px]">
                            <Lock className="w-2.5 h-2.5" /> Vault Paused
                          </div>
                        )}
                      </td>
                      <td className="p-2.5 text-right space-x-1 space-y-1">
                        {b.status === 'Approved' && (
                          <button
                            type="button"
                            onClick={() => setSelectedBuyerUid(b.uid)}
                            className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold cursor-pointer"
                          >
                            + Assign
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateBuyerControls(b.uid, { vaultPaused: !b.vaultPaused })
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-bold cursor-pointer ${
                            b.vaultPaused
                              ? 'bg-emerald-700 hover:bg-emerald-600 text-white'
                              : 'bg-amber-600/90 hover:bg-amber-500 text-white'
                          }`}
                        >
                          {b.vaultPaused ? <PlayCircle className="w-3 h-3" /> : <PauseCircle className="w-3 h-3" />}
                          {b.vaultPaused ? 'Resume' : 'Pause'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openControls(b)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer"
                        >
                          <Settings2 className="w-3 h-3" /> Manage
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
                              status: b.status === 'Approved' ? 'Revoked' : 'Approved',
                            })
                          }
                          className={`px-2.5 py-1 rounded font-bold cursor-pointer ${
                            b.status === 'Approved'
                              ? 'bg-amber-700/90 hover:bg-amber-600 text-white'
                              : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                          }`}
                        >
                          {b.status === 'Approved' ? 'Revoke' : 'Approve'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (
                              !window.confirm(
                                `Delete Buyer "${b.userName}" permanently? Unke ${deliveredCount} assigned Gmail(s) wapas Pool me aa jayenge.`
                              )
                            ) {
                              return;
                            }
                            await onDeleteBuyerProfile(b.uid);
                            if (controlBuyerUid === b.uid) setControlBuyerUid(null);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                          title="Delete Buyer"
                        >
                          <Trash2 className="w-3 h-3" /> Delete
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </div>
        )}
      </div>

      {/* Buyer Full Control Panel Drawer */}
      {controlBuyerObj && (
        <div className="oe-theme-card rounded-xl border-2 border-indigo-400/50 bg-[#081024] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-indigo-400/25 pb-3">
            <div>
              <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-indigo-400" />
                Buyer Control Panel — {controlBuyerObj.userName} ({controlBuyerObj.userEmail})
              </h3>
              <p className="text-[11px] text-slate-400">
                Quota limit, Vault lock, Security PIN/Face Reset, ya complete Buyer Delete yahan se control karein.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setControlBuyerUid(null)}
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-bold text-slate-200">
                Max Assigned Gmails Quota Limit (0 = Unlimited)
              </span>
              <input
                type="number"
                min={0}
                value={quotaDraft}
                onChange={(e) => setQuotaDraft(e.target.value)}
                className="w-full px-3 py-2 rounded border border-indigo-400/35 bg-[#030a17] text-white font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-bold text-slate-200">Admin Notice / Message to Buyer</span>
              <input
                type="text"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="e.g. Payment settled, vault active till tonight..."
                className="w-full px-3 py-2 rounded border border-indigo-400/35 bg-[#030a17] text-white"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={ctrlBusy}
              onClick={async () => {
                setCtrlBusy(true);
                try {
                  await onUpdateBuyerControls(controlBuyerObj.uid, {
                    maxQuota: Math.max(0, Number(quotaDraft) || 0),
                    adminNote: noteDraft.trim(),
                  });
                } finally {
                  setCtrlBusy(false);
                }
              }}
              className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
            >
              Save Quota &amp; Notice
            </button>

            <button
              type="button"
              disabled={ctrlBusy}
              onClick={async () => {
                setCtrlBusy(true);
                try {
                  await onUpdateBuyerControls(controlBuyerObj.uid, { resetPin: true });
                } finally {
                  setCtrlBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-amber-600 hover:bg-amber-500 text-white font-bold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset 12-Digit PIN
            </button>

            <button
              type="button"
              disabled={ctrlBusy}
              onClick={async () => {
                setCtrlBusy(true);
                try {
                  await onUpdateBuyerControls(controlBuyerObj.uid, { resetFace: true });
                } finally {
                  setCtrlBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold cursor-pointer"
            >
              <ScanFace className="w-3.5 h-3.5" /> Reset Face Capture
            </button>

            <button
              type="button"
              disabled={ctrlBusy}
              onClick={async () => {
                const count = buyerGmails.filter((g) => g.buyerUid === controlBuyerObj.uid).length;
                if (
                  !window.confirm(
                    `Delete Buyer "${controlBuyerObj.userName}"? Unke ${count} assigned Gmail(s) automatically Unassign hokar pool me wapas aa jayenge.`
                  )
                ) {
                  return;
                }
                setCtrlBusy(true);
                try {
                  await onDeleteBuyerProfile(controlBuyerObj.uid);
                  setControlBuyerUid(null);
                } finally {
                  setCtrlBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-rose-700 hover:bg-rose-600 text-white font-bold cursor-pointer ml-auto"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete Buyer + Unassign All
            </button>
          </div>
        </div>
      )}

      {/* 2. Select Quantity & Add Approved Gmails to Buyer (Strictly Paid Order Required!) */}
      <div className="oe-theme-card rounded-xl border border-sky-400/30 bg-[#060d1b] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-white flex items-center gap-2">
              <MailCheck className="w-5 h-5 text-sky-400" />
              Assign Approved Gmails to Buyer (Available: {availableApprovedGmails.length})
            </h2>
            <p className="text-[11px] text-amber-300 mt-0.5 font-semibold">
              Strict Payment Rule: Bina Verified Paid Buyer Order ke Admin bhi directly Gmails assign nahi kar sakta.
            </p>
          </div>
        </div>

        {pendingOrders.length === 0 ? (
          <div className="p-4 rounded-lg bg-amber-950/25 border border-amber-400/40 text-amber-200 flex items-center gap-2.5">
            <Lock className="w-4 h-4 shrink-0 text-amber-400" />
            <span>
              Abhi koi Pending Paid Buyer Order queue me nahi hai. Jab Buyer ₹{buyerStoreConfig?.unitPriceInr ?? 25}/Gmail pay karke request bhejega, tabhi yahan se Gmails assign ho sakenge.
            </span>
          </div>
        ) : (
          <>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-bold text-slate-200">Select Paid Buyer Order Request</span>
                <select
                  value={activeOrderForAssign?.id || ''}
                  onChange={(e) => {
                    const ord = pendingOrders.find((o) => o.id === e.target.value);
                    setSelectedOrderId(e.target.value);
                    if (ord) {
                      setSelectedBuyerUid(ord.buyerUid);
                      handleSelectQuantity(ord.qtyRequested);
                    }
                  }}
                  className="w-full px-3 py-2 rounded border border-emerald-400/40 bg-[#030a17] text-white"
                >
                  {pendingOrders.map((ord) => (
                    <option key={ord.id} value={ord.id}>
                      {ord.buyerName} — {ord.qtyRequested} Gmails (₹{ord.totalPaidInr}) {ord.gatewayPaid ? '✅ Gateway Paid' : `UTR: ${ord.utrNumber}`}
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-1">
                <span className="font-bold text-slate-200 block">
                  Select Pool Gmails (Order Qty: {activeOrderForAssign?.qtyRequested ?? 0})
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSelectQuantity(activeOrderForAssign?.qtyRequested ?? 0)}
                    className="px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-bold cursor-pointer"
                  >
                    Auto-Pick {activeOrderForAssign?.qtyRequested ?? 0} Paid Qty
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, activeOrderForAssign?.qtyRequested ?? 1)}
                    value={qtyInput}
                    onChange={(e) => setQtyInput(e.target.value)}
                    className="w-16 px-2 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => handleSelectQuantity(Math.min(activeOrderForAssign?.qtyRequested ?? 0, Number(qtyInput) || 0))}
                    className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold cursor-pointer"
                  >
                    Pick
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
              <div className="relative min-w-[220px] flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={poolSearch}
                  onChange={(e) => setPoolSearch(e.target.value)}
                  placeholder="Search pool Gmail..."
                  className="w-full pl-8 pr-3 py-1.5 rounded border border-sky-400/25 bg-[#030a17] text-white"
                />
              </div>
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
                  : `Assign (${selectedSubIds.length}) Gmails to Buyer`}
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
                  {filteredPoolGmails.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-slate-400">
                        Koi matching unsold Approved Gmail pool me available nahi hai.
                      </td>
                    </tr>
                  ) : (
                    filteredPoolGmails.map((s, idx) => {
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

      {/* 3. Buyer Delivered Gmails Ledger (Bulk Unassign + Transfer + Search) */}
      <div className="oe-theme-card rounded-xl border border-sky-400/25 bg-[#060d1b] overflow-hidden">
        <div className="px-4 py-3 border-b border-sky-400/20 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-sm text-white">
            Delivered Buyer Gmails Ledger ({auditList.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Search delivered email..."
              className="px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white text-xs"
            />
            <select
              value={auditBuyerUid}
              onChange={(e) => {
                setAuditBuyerUid(e.target.value);
                setSelectedLedgerIds([]);
              }}
              className="px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white text-xs"
            >
              <option value="all">All Buyers ({buyerGmails.length})</option>
              {buyerProfiles.map((b) => (
                <option key={b.uid} value={b.uid}>
                  {b.userName} ({buyerGmails.filter((g) => g.buyerUid === b.uid).length})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Bulk Unassign & Transfer Toolbar */}
        {auditList.length > 0 && (
          <div className="px-4 py-2.5 bg-[#030a17] border-b border-sky-400/20 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setSelectedLedgerIds(
                  selectedLedgerIds.length === auditList.length
                    ? []
                    : auditList.map((g) => g.id)
                )
              }
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold cursor-pointer"
            >
              {selectedLedgerIds.length === auditList.length
                ? 'Unselect All'
                : `Select All (${auditList.length})`}
            </button>

            {selectedLedgerIds.length > 0 && (
              <>
                <button
                  type="button"
                  disabled={ledgerBusy}
                  onClick={handleBulkUnassignSelected}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" /> Unassign Selected ({selectedLedgerIds.length})
                </button>

                {approvedBuyers.length >= 2 && (
                  <div className="inline-flex items-center gap-1.5">
                    <select
                      value={transferTargetUid}
                      onChange={(e) => setTransferTargetUid(e.target.value)}
                      className="px-2 py-1 rounded border border-sky-400/30 bg-[#060d1b] text-white"
                    >
                      <option value="">-- Transfer To Buyer --</option>
                      {approvedBuyers.map((b) => (
                        <option key={b.uid} value={b.uid}>
                          {b.userName}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={ledgerBusy || !transferTargetUid}
                      onClick={handleTransferSelected}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3 h-3" /> Transfer
                    </button>
                  </div>
                )}
              </>
            )}

            {auditBuyerUid !== 'all' && auditList.length > 0 && (
              <button
                type="button"
                disabled={ledgerBusy}
                onClick={() => {
                  if (
                    window.confirm(
                      `Is buyer ke sabhi ${auditList.length} assigned Gmails ko unassign karke wapas pool me bhejein?`
                    )
                  ) {
                    handleUnassignAllForFilteredBuyer();
                  }
                }}
                className="inline-flex items-center gap-1 px-3 py-1 rounded border border-rose-500/60 text-rose-300 hover:bg-rose-950/40 font-bold cursor-pointer ml-auto"
              >
                <Trash2 className="w-3 h-3" /> Unassign All ({auditList.length})
              </button>
            )}
          </div>
        )}

        <div className="max-h-72 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#030a17] text-slate-300 border-b border-sky-400/20 sticky top-0">
              <tr>
                <th className="p-2.5 w-8">
                  <input
                    type="checkbox"
                    aria-label="Select all visible delivered Gmails"
                    checked={auditList.length > 0 && selectedLedgerIds.length === auditList.length}
                    onChange={() =>
                      setSelectedLedgerIds(
                        selectedLedgerIds.length === auditList.length
                          ? []
                          : auditList.map((g) => g.id)
                      )
                    }
                  />
                </th>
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
                  <td colSpan={6} className="p-6 text-center text-slate-400">
                    Abhi koi Gmail deliver nahi hua hai.
                  </td>
                </tr>
              ) : (
                auditList.map((g, idx) => {
                  const picked = selectedLedgerIds.includes(g.id);
                  return (
                    <tr
                      key={g.id}
                      onClick={() => toggleLedgerPick(g.id)}
                      className={`cursor-pointer ${picked ? 'bg-rose-950/25' : ''}`}
                    >
                      <td className="p-2.5">
                        <input
                          type="checkbox"
                          checked={picked}
                          onChange={() => toggleLedgerPick(g.id)}
                          onClick={(e) => e.stopPropagation()}
                        />
                      </td>
                      <td className="p-2.5 font-mono text-emerald-400 font-bold">#{idx + 1}</td>
                      <td className="p-2.5 font-semibold text-white">
                        {buyerNameByUid.get(g.buyerUid) || g.buyerUid.slice(0, 8)}
                      </td>
                      <td className="p-2.5 font-mono text-sky-300">{g.email}</td>
                      <td className="p-2.5 font-mono text-slate-400">{g.assignedAt}</td>
                      <td className="p-2.5 text-right">
                        <button
                          type="button"
                          disabled={ledgerBusy}
                          onClick={async (e) => {
                            e.stopPropagation();
                            setLedgerBusy(true);
                            try {
                              await onUnassignBuyerGmail(g);
                              setSelectedLedgerIds((prev) => prev.filter((id) => id !== g.id));
                            } finally {
                              setLedgerBusy(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-600/80 hover:bg-rose-500 disabled:opacity-40 text-white font-bold cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" /> Unassign
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Buyer Captured Face Lightbox Modal */}
      {facePreviewModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setFacePreviewModal(null)}
        >
          <div
            className="bg-[#060d1b] border border-emerald-400/40 rounded-xl p-4 max-w-xs w-full space-y-3 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-white text-sm">Buyer Verified Face</span>
              <button
                type="button"
                onClick={() => setFacePreviewModal(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={facePreviewModal.img}
              alt="Buyer Face Full"
              className="w-56 h-56 mx-auto rounded-xl object-cover border border-emerald-400/40"
            />
            <div className="text-xs font-bold text-white">{facePreviewModal.name}</div>
            <div className="text-[11px] text-sky-300 font-mono">{facePreviewModal.email}</div>
            {facePreviewModal.at && (
              <div className="text-[10px] text-slate-400">Captured: {facePreviewModal.at}</div>
            )}
          </div>
        </div>
      )}

      {/* Buyer Payment Screenshot Lightbox Modal */}
      {proofModal && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setProofModal(null)}
        >
          <div
            className="bg-[#060d1b] border border-amber-400/50 rounded-xl p-4 max-w-md w-full space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-white text-sm">
                Payment Screenshot — {proofModal.buyerName}
              </span>
              <button
                type="button"
                onClick={() => setProofModal(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={proofModal.screenshotDataUrl}
              alt="Full Payment Proof"
              className="w-full max-h-[65vh] object-contain rounded-lg border border-slate-700 bg-black"
            />
            <div className="text-xs text-slate-300 space-y-0.5">
              <div>
                Order: <strong className="text-white">{proofModal.qtyRequested} Gmails</strong> • Total:{' '}
                <strong className="text-emerald-400">₹{proofModal.totalPaidInr}</strong>
              </div>
              <div className="font-mono text-sky-300">UTR: {proofModal.utrNumber}</div>
              {proofModal.note && <div>Note: {proofModal.note}</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
