import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  FileWarning,
  IndianRupee,
  Lock,
  Receipt,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import QRCode from 'qrcode';
import type {
  BuyerOrderRecord,
  BuyerProfile,
  BuyerStoreConfig,
  ComplaintTicket,
  PaymentTransactionRecord,
  PaymentTxnStatus,
  RecycleItem,
  TaskSubmission,
  UserAccount,
} from '../types';

interface PaymentDashboardProps {
  users?: UserAccount[];
  buyerProfiles: BuyerProfile[];
  buyerOrders: BuyerOrderRecord[];
  availableApprovedGmails: TaskSubmission[];
  paymentTransactions?: PaymentTransactionRecord[];
  complaints?: ComplaintTicket[];
  paymentRecycleItems?: RecycleItem[];
  buyerStoreConfig?: BuyerStoreConfig;
  onSaveBuyerStoreConfig: (cfg: BuyerStoreConfig) => Promise<void>;
  onCreateGatewayBuyerOrder: (payload: {
    buyer: BuyerProfile;
    qtyRequested: number;
    unitPriceInr: number;
    utrNumber: string;
    gatewayOrderId: string;
    gatewayTxId?: string;
    note?: string;
  }) => Promise<void>;
  onApproveBuyerOrder: (
    order: BuyerOrderRecord,
    buyerObj: BuyerProfile,
    poolToAssign: TaskSubmission[],
    adminRemark?: string
  ) => Promise<void>;
  onRejectBuyerOrder: (orderId: string, remark: string) => Promise<void>;
  onUpdatePaymentTxn?: (
    userId: string,
    txId: string,
    patch: Partial<
      Pick<
        PaymentTransactionRecord,
        'status' | 'utrNumber' | 'note' | 'paidAt' | 'gatewayTxId' | 'paymentSignature' | 'recheckedAt'
      >
    >
  ) => Promise<void>;
  onReconcileVerifiedPayment?: (
    tx: PaymentTransactionRecord,
    verified: { utr?: string; gatewayTxId?: string; amount: number; paymentSignature?: string }
  ) => Promise<void>;
  onDeletePaymentTxn?: (userId: string, txId: string) => Promise<void>;
  onMovePaymentTxnToBin?: (tx: PaymentTransactionRecord) => Promise<void>;
  onMoveBuyerOrderToBin?: (order: BuyerOrderRecord) => Promise<void>;
  onMovePaymentComplaintToBin?: (ticket: ComplaintTicket) => Promise<void>;
  onRestoreRecycleItem?: (item: RecycleItem) => void;
  onDeleteRecycleItem?: (id: string) => void;
  onEmptyPaymentRecycleBin?: () => Promise<void>;
  onResolvePaymentComplaint?: (
    ticketId: string,
    reply: string,
    resolutionAction?: string
  ) => Promise<void>;
  onOpenGatewayLab: () => void;
  onToast: (msg: string) => void;
}

interface GatewaySessionState {
  orderId: string;
  amount: number;
  upiLink: string;
  expiresAt?: string;
  status: string;
  paid?: boolean;
  transactionId?: string | null;
  utr?: string | null;
  buyerUid: string;
  qtyRequested: number;
}

const LS_FAM_URL = 'oe_famapp_gateway_url_v1';

export const PaymentDashboard: React.FC<PaymentDashboardProps> = ({
  users = [],
  buyerProfiles,
  buyerOrders,
  availableApprovedGmails,
  paymentTransactions = [],
  complaints = [],
  paymentRecycleItems = [],
  buyerStoreConfig,
  onSaveBuyerStoreConfig,
  onCreateGatewayBuyerOrder,
  onApproveBuyerOrder,
  onRejectBuyerOrder,
  onUpdatePaymentTxn,
  onReconcileVerifiedPayment,
  onDeletePaymentTxn,
  onMovePaymentTxnToBin,
  onMoveBuyerOrderToBin,
  onMovePaymentComplaintToBin,
  onRestoreRecycleItem,
  onDeleteRecycleItem,
  onEmptyPaymentRecycleBin,
  onResolvePaymentComplaint,
  onOpenGatewayLab,
  onToast,
}) => {
  const approvedBuyers = useMemo(
    () => buyerProfiles.filter((b) => b.status === 'Approved'),
    [buyerProfiles]
  );

  const [subTab, setSubTab] = useState<'overview' | 'transactions' | 'complaints' | 'buy' | 'recycle'>('overview');
  const [bulkRecheckStatus, setBulkRecheckStatus] = useState<string | null>(null);

  // Store & Gateway Activation Config
  const [unitPrice, setUnitPrice] = useState(String(buyerStoreConfig?.unitPriceInr ?? 25));
  const [upgradeFee, setUpgradeFee] = useState(String(buyerStoreConfig?.upgradeFeeInr ?? 15));
  const [upiId, setUpiId] = useState(buyerStoreConfig?.upiId || '8544253547@fam');
  const [payeeName, setPayeeName] = useState(buyerStoreConfig?.payeeName || 'Sunny121521');
  const [gatewayUrl, setGatewayUrl] = useState(() => {
    const cfgGw = buyerStoreConfig?.gatewayUrl || '';
    if (cfgGw && !cfgGw.includes('localhost') && !cfgGw.includes('127.0.0.1')) {
      return cfgGw;
    }
    try {
      if (typeof window !== 'undefined' && window.location.hostname.endsWith('onrender.com')) {
        return window.location.origin;
      }
      const ls = localStorage.getItem(LS_FAM_URL) || '';
      if (ls && !ls.includes('localhost') && !ls.includes('127.0.0.1')) return ls;
      return 'https://onlineearning-portal.onrender.com';
    } catch {
      return 'https://onlineearning-portal.onrender.com';
    }
  });
  const [gatewayEnabled, setGatewayEnabled] = useState<boolean>(
    buyerStoreConfig?.gatewayEnabled !== false
  );
  const [savingCfg, setSavingCfg] = useState(false);

  // Gateway Live Health & Gateway Raw Orders Sync
  const [healthOk, setHealthOk] = useState<boolean | null>(null);
  const [emailAutoOn, setEmailAutoOn] = useState(false);
  const [healthBusy, setHealthBusy] = useState(false);
  const [gatewayOrdersRaw, setGatewayOrdersRaw] = useState<Array<Record<string, unknown>>>([]);

  // Ledger filters
  const [txnFilter, setTxnFilter] = useState<'All' | 'Paid' | 'Failed' | 'Pending' | 'Refunded'>('All');
  const [txnSearch, setTxnSearch] = useState('');
  const [proofPreview, setProofPreview] = useState<string | null>(null);

  // Payment Complaints response state
  const [complaintFilter, setComplaintFilter] = useState<'All' | 'Open' | 'Resolved'>('All');
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [complaintBusyId, setComplaintBusyId] = useState<string | null>(null);

  // Choose Buyer + No. of Gmails (₹25) + Show Payment Gateway Checkout
  const [selectedBuyerUid, setSelectedBuyerUid] = useState('');
  const [qty, setQty] = useState<number>(buyerStoreConfig?.minOrderQty ?? 1);
  const [startingSession, setStartingSession] = useState(false);
  const [session, setSession] = useState<GatewaySessionState | null>(null);
  const [qrUrl, setQrUrl] = useState('');
  const [countdown, setCountdown] = useState('02:00');
  const [submittedOrderForSession, setSubmittedOrderForSession] = useState<string | null>(null);
  const [orderBusyId, setOrderBusyId] = useState<string | null>(null);

  // Admin Secure Payment Re-Check Modal state
  const [recheckModal, setRecheckModal] = useState<{
    tx: PaymentTransactionRecord;
    loading: boolean;
    stageText: string;
    manualUtrInput: string;
    result?: {
      ok: boolean;
      paid: boolean;
      message: string;
      utr?: string;
      gatewayTxId?: string;
      scannedCount?: number;
      paymentSignature?: string;
    };
  } | null>(null);

  const userDirectory = useMemo(() => {
    const map = new Map<string, { name: string; email: string; phone: string; status: string }>();
    for (const u of users) {
      map.set(u.id, {
        name: u.name || 'Member',
        email: u.email || '',
        phone: u.phone || '',
        status: u.status || 'active',
      });
    }
    for (const b of buyerProfiles) {
      const prev = map.get(b.uid);
      map.set(b.uid, {
        name: prev?.name || b.userName || 'Buyer',
        email: prev?.email || b.userEmail || '',
        phone: prev?.phone || b.userPhone || '',
        status: prev?.status || b.status || 'active',
      });
    }
    return map;
  }, [users, buyerProfiles]);

  useEffect(() => {
    if (!buyerStoreConfig) return;
    setUnitPrice(String(buyerStoreConfig.unitPriceInr ?? 25));
    setUpgradeFee(String(buyerStoreConfig.upgradeFeeInr ?? 15));
    setUpiId(buyerStoreConfig.upiId || '8544253547@fam');
    setPayeeName(buyerStoreConfig.payeeName || 'Sunny121521');
    if (buyerStoreConfig.gatewayUrl) setGatewayUrl(buyerStoreConfig.gatewayUrl);
    if (buyerStoreConfig.gatewayEnabled !== undefined) {
      setGatewayEnabled(Boolean(buyerStoreConfig.gatewayEnabled));
    }
  }, [buyerStoreConfig]);

  useEffect(() => {
    if (!selectedBuyerUid && approvedBuyers.length > 0) {
      setSelectedBuyerUid(approvedBuyers[0].uid);
    }
  }, [approvedBuyers, selectedBuyerUid]);

  const cleanGatewayUrl = gatewayUrl.trim().replace(/\/+$/, '');

  const checkGatewayHealth = async () => {
    if (!cleanGatewayUrl) {
      setHealthOk(false);
      return;
    }
    setHealthBusy(true);
    try {
      const apiKey = (() => {
        try {
          return localStorage.getItem('oe_famapp_gateway_key_v1') || 'oe-famapp-test-2026';
        } catch {
          return 'oe-famapp-test-2026';
        }
      })();
      const [hRes, oRes] = await Promise.all([
        fetch(`${cleanGatewayUrl}/health`),
        fetch(`${cleanGatewayUrl}/api/orders`, { headers: { 'x-api-key': apiKey } }).catch(() => null),
      ]);
      const json = await hRes.json();
      setHealthOk(Boolean(hRes.ok && json?.ok));
      setEmailAutoOn(Boolean(json?.emailPoller?.enabled));
      if (oRes && oRes.ok) {
        const od = await oRes.json();
        if (Array.isArray(od?.orders)) setGatewayOrdersRaw(od.orders);
      }
    } catch {
      setHealthOk(false);
      setEmailAutoOn(false);
    } finally {
      setHealthBusy(false);
    }
  };

  useEffect(() => {
    void checkGatewayHealth();
  }, [cleanGatewayUrl]);

  // Unified Transactions Ledger combining:
  // 1) Firebase RTDB/Firestore `paymentTransactions` (includes Failed, Expired, Cancelled, Pending, Paid)
  // 2) `buyerOrders` (Gmail buy orders)
  // 3) `buyerProfiles` (₹15 Buyer Upgrade fees)
  // 4) Live Render Gateway `/api/orders` (catches any server-side expired/unverified/abandoned checkout sessions!)
  const allTransactions = useMemo<PaymentTransactionRecord[]>(() => {
    const map = new Map<string, PaymentTransactionRecord>();
    for (const tx of paymentTransactions) {
      map.set(tx.id, tx);
    }
    for (const ord of buyerOrders) {
      const hasGw =
        ord.gatewayOrderId &&
        Array.from(map.values()).some((t) => t.gatewayOrderId === ord.gatewayOrderId);
      if (!hasGw && !map.has(ord.id)) {
        const st: PaymentTxnStatus =
          ord.status === 'Approved' ? 'Paid' : ord.status === 'Rejected' ? 'Failed' : ord.gatewayPaid ? 'Paid' : 'Pending';
        map.set(ord.id, {
          id: ord.id,
          userId: ord.buyerUid,
          userName: ord.buyerName,
          userEmail: ord.buyerEmail,
          purpose: 'gmail_order',
          purposeLabel: `Buy ${ord.qtyRequested} Gmails`,
          amount: ord.totalPaidInr,
          status: st,
          method: ord.gatewayPaid ? 'FamApp Gateway' : 'Manual UPI + UTR',
          gatewayOrderId: ord.gatewayOrderId,
          gatewayTxId: ord.gatewayTxId,
          utrNumber: ord.utrNumber,
          screenshotDataUrl: ord.screenshotDataUrl,
          note: ord.note,
          createdAt: ord.createdAt,
          updatedAtMs: ord.updatedAtMs,
        });
      }
    }
    for (const bp of buyerProfiles) {
      if (bp.upgradeUtr || bp.upgradeGatewayOrderId || bp.upgradeFeePaid) {
        const uidKey = bp.upgradeGatewayOrderId ? `TXN-${bp.upgradeGatewayOrderId}` : `UPG-${bp.uid.slice(0, 8)}`;
        const exists = Array.from(map.values()).some(
          (t) => t.id === uidKey || (bp.upgradeGatewayOrderId && t.gatewayOrderId === bp.upgradeGatewayOrderId)
        );
        if (!exists) {
          map.set(uidKey, {
            id: uidKey,
            userId: bp.uid,
            userName: bp.userName,
            userEmail: bp.userEmail,
            purpose: 'buyer_upgrade',
            purposeLabel: `Buyer Upgrade Fee (₹${bp.upgradeFeeAmount ?? 15})`,
            amount: bp.upgradeFeeAmount ?? 15,
            status: bp.status === 'Rejected' ? 'Failed' : bp.upgradeFeePaid ? 'Paid' : 'Pending',
            method: bp.upgradeGatewayOrderId ? 'FamApp Gateway' : 'Manual UPI + UTR',
            gatewayOrderId: bp.upgradeGatewayOrderId,
            utrNumber: bp.upgradeUtr,
            screenshotDataUrl: bp.upgradeScreenshotUrl,
            createdAt: bp.requestedAt,
            updatedAtMs: Date.now() - 5000,
          });
        }
      }
    }
    const recycledIds = new Set(
      paymentRecycleItems.map((r) =>
        r.id.replace(/^BIN-PAY-|^BIN-ORD-|^BIN-CMP-/, '')
      )
    );
    for (const gw of gatewayOrdersRaw) {
      const oid = String(gw.orderId || '');
      if (!oid || recycledIds.has(`GW-${oid}`) || recycledIds.has(`TXN-${oid}`)) continue;
      const existing = Array.from(map.values()).find((t) => t.gatewayOrderId === oid || t.id === `TXN-${oid}`);
      const gwSt = String(gw.status || 'PENDING');
      const mappedSt: PaymentTxnStatus =
        gwSt === 'PAID'
          ? 'Paid'
          : gwSt === 'REVERSED'
          ? 'Reversed'
          : gwSt === 'FAILED'
          ? 'Failed'
          : gwSt === 'EXPIRED'
          ? 'Expired'
          : gwSt === 'CANCELLED'
          ? 'Cancelled'
          : 'Pending';
      if (!existing) {
        const meta = (gw.metadata || {}) as Record<string, unknown>;
        map.set(`GW-${oid}`, {
          id: `GW-${oid}`,
          userId: String(meta.userId || meta.buyerUid || 'gateway'),
          userName: String(meta.userName || gw.note || 'Gateway User'),
          userEmail: String(meta.userEmail || meta.buyerEmail || ''),
          purpose:
            meta.purpose === 'buyer_upgrade'
              ? 'buyer_upgrade'
              : meta.purpose === 'payment_receive' || meta.channel === 'telegram_bot'
                ? 'telegram_deposit'
                : 'gateway_test',
          purposeLabel: String(gw.note || oid),
          amount: Number(gw.amount ?? 0),
          status: mappedSt,
          method: 'FamApp Gateway',
          gatewayOrderId: oid,
          gatewayTxId: gw.transactionId ? String(gw.transactionId) : undefined,
          createdAt: String(gw.createdAt || ''),
          paidAt: gw.paidAt ? String(gw.paidAt) : undefined,
          updatedAtMs: gw.createdAt ? new Date(String(gw.createdAt)).getTime() : 0,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }, [paymentTransactions, buyerOrders, buyerProfiles, gatewayOrdersRaw, paymentRecycleItems]);

  const filteredTxns = useMemo(() => {
    const q = txnSearch.trim().toLowerCase();
    return allTransactions.filter((t) => {
      if (
        txnFilter === 'Failed' &&
        !(t.status === 'Failed' || t.status === 'Expired' || t.status === 'Cancelled')
      ) {
        return false;
      } else if (
        txnFilter === 'Refunded' &&
        !(t.status === 'Refunded' || t.status === 'Reversed')
      ) {
        return false;
      } else if (txnFilter !== 'All' && txnFilter !== 'Failed' && txnFilter !== 'Refunded' && t.status !== txnFilter) {
        return false;
      }
      if (!q) return true;
      return (
        t.id.toLowerCase().includes(q) ||
        t.userName.toLowerCase().includes(q) ||
        t.userEmail.toLowerCase().includes(q) ||
        t.purposeLabel.toLowerCase().includes(q) ||
        String(t.utrNumber || '').toLowerCase().includes(q) ||
        String(t.gatewayOrderId || '').toLowerCase().includes(q)
      );
    });
  }, [allTransactions, txnFilter, txnSearch]);

  const paymentComplaints = useMemo(
    () =>
      complaints.filter(
        (c) => c.complaintKind === 'payment' || c.category === 'Payment Dispute'
      ),
    [complaints]
  );

  const filteredComplaints = useMemo(() => {
    if (complaintFilter === 'All') return paymentComplaints;
    return paymentComplaints.filter((c) => c.status === complaintFilter);
  }, [paymentComplaints, complaintFilter]);

  const stats = useMemo(() => {
    const paidTxns = allTransactions.filter((t) => t.status === 'Paid');
    const failedTxns = allTransactions.filter(
      (t) => t.status === 'Failed' || t.status === 'Expired' || t.status === 'Cancelled'
    );
    const pendingTxns = allTransactions.filter((t) => t.status === 'Pending');
    const totalReceived = paidTxns.reduce((s, t) => s + Number(t.amount || 0), 0);
    const upgradeRevenue = paidTxns
      .filter((t) => t.purpose === 'buyer_upgrade')
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const storeRevenue = paidTxns
      .filter((t) => t.purpose === 'gmail_order')
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const failedAmount = failedTxns.reduce((s, t) => s + Number(t.amount || 0), 0);
    const pendingOrders = buyerOrders.filter((o) => o.status === 'Pending').length;
    const openComplaints = paymentComplaints.filter((c) => c.status === 'Open').length;
    return {
      totalAll: allTransactions.length,
      paidCount: paidTxns.length,
      totalReceived,
      upgradeRevenue,
      storeRevenue,
      failedCount: failedTxns.length,
      failedAmount,
      pendingCount: pendingTxns.length,
      pendingOrders,
      openComplaints,
    };
  }, [allTransactions, buyerOrders, paymentComplaints]);

  const activeBuyer = useMemo(
    () => approvedBuyers.find((b) => b.uid === selectedBuyerUid) || approvedBuyers[0] || null,
    [approvedBuyers, selectedBuyerUid]
  );

  const effectiveRate = Math.max(1, Number(unitPrice) || 25);
  const effectiveUpgradeFee = Math.max(1, Number(upgradeFee) || 15);
  const totalCost = Math.max(1, Math.round(qty * effectiveRate));

  const handleActivateGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCfg(true);
    try {
      try {
        localStorage.setItem(LS_FAM_URL, cleanGatewayUrl);
      } catch {
        // ignore
      }
      await onSaveBuyerStoreConfig({
        ...(buyerStoreConfig || {
          minOrderQty: 1,
          maxOrderQty: 500,
          paymentNote: 'Click Pay Now to generate your Live Auto-Verify UPI QR & verify via instant auto-match or 12-digit UTR (manual payment is disabled).',
        }),
        unitPriceInr: effectiveRate,
        upgradeFeeInr: effectiveUpgradeFee,
        minOrderQty: buyerStoreConfig?.minOrderQty ?? 1,
        maxOrderQty: buyerStoreConfig?.maxOrderQty ?? 500,
        upiId: upiId.trim() || '8544253547@fam',
        payeeName: payeeName.trim() || 'Sunny121521',
        gatewayUrl: cleanGatewayUrl,
        gatewayEnabled,
      });
      void checkGatewayHealth();
    } finally {
      setSavingCfg(false);
    }
  };

  const handleStartCheckoutSession = async () => {
    if (!activeBuyer) {
      onToast('Pehle kam se kam 1 Approved Buyer select karein.');
      return;
    }
    if (qty < 1) {
      onToast('Valid Gmail quantity daalein.');
      return;
    }
    if (!cleanGatewayUrl) {
      onToast('Gateway Base URL daalein.');
      return;
    }
    setStartingSession(true);
    setSubmittedOrderForSession(null);
    try {
      const res = await fetch(`${cleanGatewayUrl}/api/checkout/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: totalCost,
          note: `${activeBuyer.userName} ${qty}Gmails`,
          uniquePaise: true,
          deviceId: `BUYER_${activeBuyer.uid.slice(0, 12)}`,
          metadata: {
            userId: activeBuyer.uid,
            userName: activeBuyer.userName,
            buyerUid: activeBuyer.uid,
            buyerEmail: activeBuyer.userEmail,
            qtyRequested: qty,
            unitPriceInr: effectiveRate,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.order) {
        onToast(json?.error || `Gateway order fail (${res.status})`);
        return;
      }
      setSession({
        orderId: json.order.orderId,
        amount: Number(json.order.amount),
        upiLink: json.order.upiLink,
        expiresAt: json.order.expiresAt,
        status: json.order.status || 'PENDING',
        paid: false,
        buyerUid: activeBuyer.uid,
        qtyRequested: qty,
      });
      onToast(`Payment Checkout Ready (${json.order.orderId} • ₹${json.order.amount})`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gateway server unreachable');
    } finally {
      setStartingSession(false);
    }
  };

  useEffect(() => {
    if (!session?.upiLink) {
      setQrUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(session.upiLink, { width: 360, margin: 2, color: { dark: '#072654', light: '#ffffff' } })
      .then((u) => {
        if (active) setQrUrl(u);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [session?.upiLink]);

  useEffect(() => {
    if (!session || session.status !== 'PENDING') {
      setCountdown(session?.status === 'PAID' ? 'PAID' : '02:00');
      return;
    }
    const tick = () => {
      if (!session.expiresAt) return;
      const rem = Math.max(0, new Date(session.expiresAt).getTime() - Date.now());
      const s = Math.floor(rem / 1000);
      setCountdown(`${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [session?.expiresAt, session?.status]);

  const pollSessionNow = async (sess: GatewaySessionState) => {
    if (!cleanGatewayUrl) return;
    try {
      const res = await fetch(`${cleanGatewayUrl}/api/orders/${encodeURIComponent(sess.orderId)}`);
      const json = await res.json();
      if (!json?.ok) return;
      setSession((prev) =>
        prev && prev.orderId === sess.orderId
          ? {
              ...prev,
              status: json.status,
              paid: Boolean(json.paid),
              transactionId: json.transactionId,
              utr: json.utr,
            }
          : prev
      );
      if (json.status === 'PAID' && submittedOrderForSession !== sess.orderId) {
        setSubmittedOrderForSession(sess.orderId);
        const buyerObj = approvedBuyers.find((b) => b.uid === sess.buyerUid);
        if (buyerObj) {
          await onCreateGatewayBuyerOrder({
            buyer: buyerObj,
            qtyRequested: sess.qtyRequested,
            unitPriceInr: effectiveRate,
            utrNumber: String(json.utr || json.transactionId || sess.orderId),
            gatewayOrderId: sess.orderId,
            gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
            note: `Gateway Paid ₹${sess.amount} (${sess.orderId}) — Ready for Admin Assign`,
          });
          onToast(`Payment Complete ✅ Request Admin Queue me aa gayi hai!`);
        }
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!session || session.status !== 'PENDING') return;
    const t = window.setInterval(() => {
      void pollSessionNow(session);
    }, 4000);
    return () => window.clearInterval(t);
  }, [session?.orderId, session?.status]);

  const pendingOrders = useMemo(
    () => buyerOrders.filter((o) => o.status === 'Pending'),
    [buyerOrders]
  );

  const runBulkRecheckUnpaid = async (targets: PaymentTransactionRecord[]) => {
    if (targets.length === 0) {
      onToast('Re-Check karne ke liye koi unpaid/pending record nahi mila.');
      return;
    }
    const apiKey = (() => {
      try {
        return localStorage.getItem('oe_famapp_gateway_key_v1') || 'oe-famapp-test-2026';
      } catch {
        return 'oe-famapp-test-2026';
      }
    })();
    let recovered = 0;
    const list = targets.slice(0, 25);
    for (let i = 0; i < list.length; i++) {
      const tx = list[i];
      setBulkRecheckStatus(`Re-Checking ${i + 1}/${list.length}: ${tx.userName} (₹${tx.amount})...`);
      const orderId = tx.gatewayOrderId || tx.id.replace(/^TXN-|^GW-/, '');
      try {
        const res = await fetch(`${cleanGatewayUrl}/api/orders/${encodeURIComponent(orderId)}/recheck`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
          body: JSON.stringify({
            expectedAmount: tx.amount,
            createdAtMs: tx.updatedAtMs || Date.now(),
            utrHint: (tx.utrNumber ?? '').trim(),
            metadata: { userId: tx.userId, userName: tx.userName, userEmail: tx.userEmail, purpose: tx.purpose },
          }),
        });
        const json = await res.json().catch(() => null);
        if (res.ok && json?.ok && json.paid) {
          recovered++;
          const resolvedUtr = String(json.utr || json.transactionId || orderId);
          if (onUpdatePaymentTxn && tx.userId && tx.userId !== 'gateway') {
            await onUpdatePaymentTxn(tx.userId, tx.id, {
              status: 'Paid',
              utrNumber: resolvedUtr,
              gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
              paymentSignature: json.paymentSignature ? String(json.paymentSignature) : undefined,
              recheckedAt: new Date().toLocaleString(),
              note: 'Verified via Bulk Re-Check ✅',
            });
          }
          if (onReconcileVerifiedPayment) {
            await onReconcileVerifiedPayment(tx, {
              utr: resolvedUtr,
              gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
              amount: Number(json.amount || tx.amount),
              paymentSignature: json.paymentSignature ? String(json.paymentSignature) : undefined,
            });
          }
        }
      } catch {
        // continue next item cleanly
      }
    }
    setBulkRecheckStatus(null);
    void checkGatewayHealth();
    onToast(`Bulk Re-Check Complete: ${list.length} checked, ${recovered} recovered as Paid ✅`);
  };

  const runAdminSecureRecheck = async (tx: PaymentTransactionRecord, explicitUtr?: string) => {
    const orderId = tx.gatewayOrderId || tx.id.replace(/^TXN-|^GW-/, '');
    const apiKey = (() => {
      try {
        return localStorage.getItem('oe_famapp_gateway_key_v1') || 'oe-famapp-test-2026';
      } catch {
        return 'oe-famapp-test-2026';
      }
    })();

    setRecheckModal({
      tx,
      loading: true,
      stageText: 'Step 1/3: Connecting securely to Render Gateway & Anti-Fraud UTR Lock...',
      manualUtrInput: explicitUtr || tx.utrNumber || '',
    });

    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    try {
      await sleep(550);
      setRecheckModal((p) =>
        p ? { ...p, stageText: 'Step 2/3: Scanning FamApp / Merchant Gmail INBOX & Spam (last 48h)...' } : p
      );

      const res = await fetch(`${cleanGatewayUrl}/api/orders/${encodeURIComponent(orderId)}/recheck`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
        },
        body: JSON.stringify({
          expectedAmount: tx.amount,
          createdAtMs: tx.updatedAtMs || Date.now(),
          utrHint: (explicitUtr ?? tx.utrNumber ?? '').trim(),
          metadata: {
            userId: tx.userId,
            userName: tx.userName,
            userEmail: tx.userEmail,
            purpose: tx.purpose,
          },
        }),
      });

      await sleep(600);
      setRecheckModal((p) =>
        p ? { ...p, stageText: 'Step 3/3: Validating Amount, Timestamp & HMAC Receipt Signature...' } : p
      );
      await sleep(500);

      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setRecheckModal((p) =>
          p
            ? {
                ...p,
                loading: false,
                result: {
                  ok: false,
                  paid: false,
                  message: json?.error || `Gateway returned HTTP ${res.status}`,
                  scannedCount: json?.scannedCount,
                },
              }
            : p
        );
        return;
      }

      if (json.paid) {
        const resolvedUtr = String(json.utr || json.transactionId || orderId);
        if (onUpdatePaymentTxn && tx.userId && tx.userId !== 'gateway') {
          await onUpdatePaymentTxn(tx.userId, tx.id, {
            status: 'Paid',
            utrNumber: resolvedUtr,
            gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
            paymentSignature: json.paymentSignature ? String(json.paymentSignature) : undefined,
            recheckedAt: new Date().toLocaleString(),
            note: 'Verified by Admin Secure Re-Check ✅',
          });
        }
        if (onReconcileVerifiedPayment) {
          await onReconcileVerifiedPayment(tx, {
            utr: resolvedUtr,
            gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
            amount: Number(json.amount || tx.amount),
            paymentSignature: json.paymentSignature ? String(json.paymentSignature) : undefined,
          });
        }
        void checkGatewayHealth();
        setRecheckModal((p) =>
          p
            ? {
                ...p,
                loading: false,
                result: {
                  ok: true,
                  paid: true,
                  message: `Payment Verified ✅ ₹${json.amount || tx.amount} bank/FamApp statement me mil gaya!`,
                  utr: resolvedUtr,
                  gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
                  scannedCount: json.scannedCount,
                  paymentSignature: json.paymentSignature,
                },
              }
            : p
        );
        onToast(`Re-Check Success ✅ ${tx.userName} payment verified (UTR: ${resolvedUtr})`);
      } else {
        setRecheckModal((p) =>
          p
            ? {
                ...p,
                loading: false,
                result: {
                  ok: true,
                  paid: false,
                  message: `Gmail INBOX/Spam scan complete (${json.scannedCount ?? 0} recent emails checked) — no matching unused credit found for ₹${tx.amount}.`,
                  scannedCount: json.scannedCount,
                },
              }
            : p
        );
      }
    } catch (err) {
      setRecheckModal((p) =>
        p
          ? {
              ...p,
              loading: false,
              result: {
                ok: false,
                paid: false,
                message: err instanceof Error ? err.message : 'Network error during secure re-check',
              },
            }
          : p
      );
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-extrabold text-white flex items-center gap-2">
            <Wallet className="w-5 h-5 text-emerald-400" />
            Payment Control Panel (Revenue, Failed Txns &amp; Payment Complaints)
          </h1>
          <p className="text-[11px] text-slate-300 mt-0.5">
            Monitor total revenue, failed/expired transactions, ₹{effectiveUpgradeFee} activation fees, ₹{effectiveRate}/Gmail purchase orders, and payment disputes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="https://onlineearning-portal.onrender.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-700 hover:bg-teal-600 text-white font-bold"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Render Web
          </a>
          <a
            href="https://onlineearning-portal.onrender.com/admin"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-white font-bold"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Render Admin
          </a>
          <button
            type="button"
            disabled={healthBusy}
            onClick={checkGatewayHealth}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 font-bold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> {healthBusy ? 'Syncing...' : 'Sync Gateway'}
          </button>
          <button
            type="button"
            onClick={onOpenGatewayLab}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer"
          >
            <Activity className="w-3.5 h-3.5" /> IMAP &amp; Gateway Lab
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="oe-theme-card rounded-xl border border-emerald-400/40 bg-gradient-to-br from-[#06181c] to-[#060d1b] p-3.5 shadow-lg">
          <div className="text-[11px] text-emerald-300 font-semibold">Total Received</div>
          <div className="text-xl font-black text-white mt-0.5">₹{stats.totalReceived}</div>
          <div className="text-[10px] text-emerald-200">
            {stats.paidCount} Paid • Upg ₹{stats.upgradeRevenue} / Ord ₹{stats.storeRevenue}
          </div>
        </div>
        <div className="oe-theme-card rounded-xl border border-rose-400/40 bg-[#060d1b] p-3.5">
          <div className="text-[11px] text-rose-300 font-semibold">Failed / Expired</div>
          <div className="text-xl font-black text-rose-300 mt-0.5">{stats.failedCount}</div>
          <div className="text-[10px] text-rose-200">₹{stats.failedAmount} incomplete</div>
        </div>
        <div className="oe-theme-card rounded-xl border border-sky-400/35 bg-[#060d1b] p-3.5">
          <div className="text-[11px] text-sky-300 font-semibold">Pending / Total</div>
          <div className="text-xl font-black text-white mt-0.5">{stats.pendingCount} / {stats.totalAll}</div>
          <div className="text-[10px] text-slate-400">Ready for Re-Check</div>
        </div>
        <div className="oe-theme-card rounded-xl border border-amber-400/40 bg-[#060d1b] p-3.5">
          <div className="text-[11px] text-amber-300 font-semibold">Payment Complaints</div>
          <div className="text-xl font-black text-amber-300 mt-0.5">{stats.openComplaints}</div>
          <div className="text-[10px] text-slate-400">{paymentComplaints.length} total tickets</div>
        </div>
        <button
          type="button"
          onClick={() => setSubTab('recycle')}
          className="text-left oe-theme-card rounded-xl border border-rose-400/30 hover:border-rose-400 bg-[#060d1b] p-3.5 cursor-pointer transition-colors"
        >
          <div className="text-[11px] text-rose-300 font-semibold flex items-center justify-between">
            <span>Recycle Bin</span>
            <Trash2 className="w-3.5 h-3.5" />
          </div>
          <div className="text-xl font-black text-white mt-0.5">{paymentRecycleItems.length}</div>
          <div className="text-[10px] text-slate-400">Tap to Restore / Purge</div>
        </button>
        <div className="oe-theme-card rounded-xl border border-sky-400/35 bg-[#060d1b] p-3.5">
          <div className="text-[11px] text-slate-300 font-semibold">Gateway Status</div>
          <div className={`text-sm font-extrabold mt-1 ${healthOk ? 'text-emerald-400' : 'text-rose-400'}`}>
            {healthOk ? 'ONLINE ✅' : 'OFFLINE ❌'}
          </div>
          <div className="text-[10px] text-slate-400">
            {emailAutoOn ? 'IMAP Auto-Verify ON ✅' : `${availableApprovedGmails.length} Pool Stock`}
          </div>
        </div>
      </div>

      {bulkRecheckStatus && (
        <div className="rounded-xl border border-amber-400/45 bg-amber-950/35 px-4 py-2.5 flex items-center gap-2 text-amber-200 font-bold">
          <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
          <span>{bulkRecheckStatus}</span>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-sky-400/20 pb-3">
        {[
          { key: 'overview', label: '1. Overview & Settings' },
          { key: 'transactions', label: `2. All Transactions (${allTransactions.length})` },
          { key: 'complaints', label: `3. Payment Complaints (${stats.openComplaints} Open)` },
          { key: 'buy', label: `4. Choose Buyer & Orders (${stats.pendingOrders} Pending)` },
          { key: 'recycle', label: `5. Recycle Bin (${paymentRecycleItems.length})` },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setSubTab(t.key as typeof subTab)}
            className={`px-3.5 py-2 rounded-lg font-extrabold cursor-pointer transition-colors ${
              subTab === t.key
                ? 'bg-emerald-600 text-white shadow'
                : 'bg-[#060d1b] border border-sky-400/25 text-slate-300 hover:border-sky-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW & GATEWAY CONFIG */}
      {subTab === 'overview' && (
        <div className="grid lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleActivateGateway}
            className="lg:col-span-5 oe-theme-card rounded-xl border border-emerald-400/35 bg-[#060d1b] p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Activate Payment Gateway &amp; Fees
              </h2>
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-bold text-emerald-300">
                <input
                  type="checkbox"
                  checked={gatewayEnabled}
                  onChange={(e) => setGatewayEnabled(e.target.checked)}
                />
                Live Active
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-300">Buyer Upgrade Fee (₹ 1-Time)</span>
                <input
                  type="number"
                  min={1}
                  value={upgradeFee}
                  onChange={(e) => setUpgradeFee(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-amber-400/35 bg-[#030a17] text-white font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-300">Gmail Cost (₹ / Gmail)</span>
                <input
                  type="number"
                  min={1}
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-emerald-400/30 bg-[#030a17] text-white font-mono"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-300">Merchant UPI ID</span>
                <input
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-300">Payee Name</span>
                <input
                  type="text"
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-300">Live Gateway URL</span>
              <input
                type="text"
                value={gatewayUrl}
                onChange={(e) => setGatewayUrl(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white font-mono"
              />
            </label>
            <button
              type="submit"
              disabled={savingCfg}
              className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {savingCfg ? 'Saving...' : 'Activate & Save Settings'}
            </button>
          </form>

          <div className="lg:col-span-7 oe-theme-card rounded-xl border border-sky-400/35 bg-[#060d1b] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-sky-400" />
                Recent Transactions Snapshot (Paid &amp; Failed)
              </h2>
              <button
                type="button"
                onClick={() => setSubTab('transactions')}
                className="text-sky-300 underline font-bold cursor-pointer"
              >
                Open Full Ledger →
              </button>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {allTransactions.slice(0, 10).map((tx) => {
                const uInfo = userDirectory.get(tx.userId);
                const isFail = tx.status === 'Failed' || tx.status === 'Expired' || tx.status === 'Cancelled';
                return (
                  <div
                    key={tx.id}
                    className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                      isFail ? 'bg-rose-950/15 border-rose-400/30' : 'bg-[#030a17] border-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-white truncate">
                        {uInfo?.name || tx.userName} • <span className="text-emerald-400">₹{tx.amount}</span> ({tx.purposeLabel})
                      </div>
                      <div className="text-[10.5px] text-sky-300 truncate">
                        {uInfo?.email || tx.userEmail || tx.userId}
                        {uInfo?.phone ? ` • 📞 ${uInfo.phone}` : ''}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 truncate">
                        {tx.id}
                        {tx.gatewayOrderId ? ` • ${tx.gatewayOrderId}` : ''}
                        {tx.utrNumber ? ` • UTR: ${tx.utrNumber}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void runAdminSecureRecheck(tx)}
                        className={`px-2 py-1 rounded text-white text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                          tx.status === 'Paid' ? 'bg-slate-700 hover:bg-slate-600' : 'bg-amber-600 hover:bg-amber-500'
                        }`}
                        title="Re-Check Gateway & Gmail Statement"
                      >
                        <RefreshCw className="w-3 h-3" /> {tx.status === 'Paid' ? 'Re-Verify' : 'Re-Check'}
                      </button>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
                          tx.status === 'Paid'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : tx.status === 'Pending'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {tx.status}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Direct Open Payment Complaints Panel inside Overview Dashboard */}
          <div className="lg:col-span-12 oe-theme-card rounded-xl border border-amber-400/40 bg-[#060d1b] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                <FileWarning className="w-4 h-4 text-amber-400" />
                Payment Complaints on Dashboard ({paymentComplaints.filter((c) => c.status === 'Open').length} Open / {paymentComplaints.length} Total)
              </h2>
              <button
                type="button"
                onClick={() => setSubTab('complaints')}
                className="text-amber-300 underline font-bold cursor-pointer"
              >
                Open Full Complaints Desk →
              </button>
            </div>
            {paymentComplaints.length === 0 ? (
              <div className="p-4 text-center text-slate-400 bg-[#030a17] rounded-lg border border-slate-800">
                No user/buyer payment complaints have been filed yet.
              </div>
            ) : (
              <div className="grid md:grid-cols-2 gap-3 max-h-96 overflow-y-auto pr-1">
                {paymentComplaints.slice(0, 6).map((c) => {
                  const uInfo = userDirectory.get(c.userId);
                  const linkedTx =
                    allTransactions.find(
                      (t) =>
                        t.id === c.paymentTxnId ||
                        (c.paymentOrderId &&
                          (t.gatewayOrderId === c.paymentOrderId || t.id === `TXN-${c.paymentOrderId}`))
                    ) || null;
                  const recheckTarget: PaymentTransactionRecord = linkedTx || {
                    id: c.paymentTxnId || c.paymentOrderId || c.id,
                    userId: c.userId,
                    userName: uInfo?.name || c.userName,
                    userEmail: uInfo?.email || c.userEmail || '',
                    purpose: (c.paymentAmount ?? 0) === effectiveUpgradeFee ? 'buyer_upgrade' : 'gmail_order',
                    purposeLabel: c.paymentReason || c.subject,
                    amount: Number(c.paymentAmount || 0),
                    status: 'Pending',
                    method: 'FamApp Gateway',
                    gatewayOrderId: c.paymentOrderId,
                    utrNumber: c.paymentUtr,
                    createdAt: c.createdAt,
                    updatedAtMs: Date.now(),
                  };
                  return (
                    <div
                      key={c.id}
                      className={`p-3.5 rounded-xl border space-y-2 ${
                        c.status === 'Open' ? 'border-amber-400/50 bg-amber-950/15' : 'border-slate-800 bg-[#030a17]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-extrabold text-white">
                          {uInfo?.name || c.userName}{' '}
                          <span className="text-emerald-400 font-black">
                            ₹{linkedTx?.amount ?? c.paymentAmount ?? 0}
                          </span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            c.status === 'Resolved' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {c.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-sky-300 space-y-0.5">
                        <div>
                          👤 {uInfo?.email || c.userEmail || 'Email N/A'}
                          {(uInfo?.phone || c.userPhone) ? ` • 📞 ${uInfo?.phone || c.userPhone}` : ''} • UID: {c.userId.slice(0, 10)}...
                        </div>
                        <div className="font-mono text-slate-300">
                          TXN: {c.paymentTxnId || linkedTx?.id || 'N/A'}
                          {linkedTx?.gatewayOrderId || c.paymentOrderId ? ` • Sess: ${linkedTx?.gatewayOrderId || c.paymentOrderId}` : ''}
                          {linkedTx?.utrNumber || c.paymentUtr ? ` • UTR: ${linkedTx?.utrNumber || c.paymentUtr}` : ''}
                        </div>
                        <div className="text-amber-300 font-semibold">
                          Reason: {c.paymentReason || c.subject}
                          {c.otherReasonText ? ` (${c.otherReasonText})` : ''} • Status: {linkedTx?.status || c.paymentStatus || 'N/A'}
                        </div>
                      </div>
                      <p className="text-slate-200 bg-[#060d1b] p-2 rounded border border-slate-800">
                        {c.message}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void runAdminSecureRecheck(recheckTarget)}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" /> Re-Check Payment
                        </button>
                        {c.proofImage && (
                          <button
                            type="button"
                            onClick={() => setProofPreview(c.proofImage || null)}
                            className="px-2.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" /> Proof
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSubTab('complaints')}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-bold cursor-pointer ml-auto"
                        >
                          Action / Reply →
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: PAYMENT RECYCLE BIN */}
      {subTab === 'recycle' && (
        <div className="oe-theme-card rounded-xl border border-rose-400/35 bg-[#060d1b] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-400" />
                Payment Dashboard Recycle Bin ({paymentRecycleItems.length})
              </h2>
              <p className="text-[11px] text-slate-400">
                Deleted transactions, buyer purchase orders, and payment complaints stay safely archived here — restore or permanently delete anytime.
              </p>
            </div>
            {paymentRecycleItems.length > 0 && onEmptyPaymentRecycleBin && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(`Permanently delete all ${paymentRecycleItems.length} Payment Recycle Bin items?`)) {
                    void onEmptyPaymentRecycleBin();
                  }
                }}
                className="px-3.5 py-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Empty Payment Bin ({paymentRecycleItems.length})
              </button>
            )}
          </div>

          {paymentRecycleItems.length === 0 ? (
            <div className="p-8 text-center text-slate-400 bg-[#030a17] rounded-xl border border-slate-800">
              Payment Recycle Bin is currently empty.
            </div>
          ) : (
            <div className="space-y-2.5">
              {paymentRecycleItems.map((item) => {
                const payload = (item.payload || {}) as Record<string, unknown>;
                const kindLabel =
                  item.kind === 'payment_txn'
                    ? 'Transaction'
                    : item.kind === 'buyer_order'
                    ? 'Buyer Order'
                    : 'Payment Complaint';
                return (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl bg-[#030a17] border border-slate-800 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5 min-w-[220px] flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-extrabold uppercase">
                          {kindLabel}
                        </span>
                        <span className="font-bold text-white">{item.label}</span>
                      </div>
                      <div className="text-[10.5px] font-mono text-sky-300">
                        {payload.userEmail || payload.buyerEmail ? `${String(payload.userEmail || payload.buyerEmail)} • ` : ''}
                        {payload.utrNumber ? `UTR: ${String(payload.utrNumber)} • ` : ''}
                        {payload.gatewayOrderId ? `Sess: ${String(payload.gatewayOrderId)} • ` : ''}
                        Deleted: {item.deletedAt}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {onRestoreRecycleItem && (
                        <button
                          type="button"
                          onClick={() => onRestoreRecycleItem(item)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Restore
                        </button>
                      )}
                      {onDeleteRecycleItem && (
                        <button
                          type="button"
                          onClick={() => onDeleteRecycleItem(item.id)}
                          className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete Forever
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: FULL TRANSACTIONS LEDGER (ALL: Paid, Failed, Expired, Pending, Refunded) */}
      {subTab === 'transactions' && (
        <div className="oe-theme-card rounded-xl border border-sky-400/35 bg-[#060d1b] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['All', 'Paid', 'Failed', 'Pending', 'Refunded'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTxnFilter(k)}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                    txnFilter === k
                      ? 'bg-sky-600 text-white'
                      : 'bg-[#030a17] border border-slate-700 text-slate-300'
                  }`}
                >
                  {k === 'Failed' ? `Failed / Expired (${stats.failedCount})` : k === 'Refunded' ? 'Reversed / Refunded' : k}
                </button>
              ))}
              <button
                type="button"
                disabled={Boolean(bulkRecheckStatus)}
                onClick={() =>
                  void runBulkRecheckUnpaid(
                    allTransactions.filter(
                      (t) => t.status !== 'Paid' && t.status !== 'Refunded' && t.status !== 'Reversed'
                    )
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-extrabold inline-flex items-center gap-1 cursor-pointer"
                title="Re-Check All Pending & Failed Payments at once"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Re-Check All Unpaid ({stats.pendingCount + stats.failedCount})
              </button>
            </div>
            <div className="relative min-w-[230px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={txnSearch}
                onChange={(e) => setTxnSearch(e.target.value)}
                placeholder="Search user, TXN, UTR, Order..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-sky-400/30 bg-[#030a17] text-white"
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded border border-sky-400/20">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#030a17] text-slate-300 border-b border-sky-400/20">
                <tr>
                  <th className="p-2.5">User</th>
                  <th className="p-2.5">Purpose &amp; Method</th>
                  <th className="p-2.5 text-right">Amount</th>
                  <th className="p-2.5">TXN / Session / UTR</th>
                  <th className="p-2.5">Status</th>
                  <th className="p-2.5 text-right">Admin Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {filteredTxns.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-slate-400">
                      No matching transactions found.
                    </td>
                  </tr>
                ) : (
                  filteredTxns.map((tx) => {
                    const isFail = tx.status === 'Failed' || tx.status === 'Expired' || tx.status === 'Cancelled';
                    const isFirebaseTxn = Boolean(paymentTransactions.find((p) => p.id === tx.id));
                    const uInfo = userDirectory.get(tx.userId);
                    return (
                      <tr key={tx.id} className={isFail ? 'bg-rose-950/15' : ''}>
                        <td className="p-2.5">
                          <div className="font-bold text-white">{uInfo?.name || tx.userName}</div>
                          <div className="text-[10.5px] text-sky-300 font-mono">{uInfo?.email || tx.userEmail || 'Email N/A'}</div>
                          <div className="text-[10px] text-slate-300 font-mono">
                            {uInfo?.phone ? `📞 ${uInfo.phone} • ` : ''}
                            UID: {tx.userId ? tx.userId.slice(0, 12) : 'N/A'}
                            {uInfo?.status && uInfo.status !== 'active' ? ` (${uInfo.status})` : ''}
                          </div>
                        </td>
                        <td className="p-2.5">
                          <div className="text-white font-semibold">{tx.purposeLabel}</div>
                          <div className="text-[10px] text-slate-300">
                            {tx.method} • {tx.createdAt}
                          </div>
                          {tx.note && <div className="text-[10px] text-amber-300 mt-0.5">{tx.note}</div>}
                          {tx.recheckedAt && (
                            <div className="text-[10px] text-emerald-300">Rechecked: {tx.recheckedAt}</div>
                          )}
                        </td>
                        <td className="p-2.5 text-right font-mono font-extrabold text-emerald-400">
                          ₹{tx.amount}
                        </td>
                        <td className="p-2.5 font-mono text-[10.5px] text-sky-300">
                          <div>{tx.id}</div>
                          {tx.gatewayOrderId && <div className="text-slate-300">Sess: {tx.gatewayOrderId}</div>}
                          {tx.utrNumber && <div className="text-emerald-300">UTR: {tx.utrNumber}</div>}
                          {tx.paymentSignature && (
                            <div className="text-[9.5px] text-emerald-400">🛡️ HMAC Signed</div>
                          )}
                        </td>
                        <td className="p-2.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                              tx.status === 'Paid'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : isFail
                                ? 'bg-rose-500/20 text-rose-300'
                                : tx.status === 'Refunded' || tx.status === 'Reversed'
                                ? 'bg-indigo-500/20 text-indigo-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {tx.status}
                          </span>
                        </td>
                        <td className="p-2.5 text-right space-x-1 space-y-1">
                          <button
                            type="button"
                            onClick={() => void runAdminSecureRecheck(tx)}
                            className={`px-2.5 py-1 rounded text-white font-extrabold cursor-pointer inline-flex items-center gap-1 ${
                              tx.status === 'Paid' || tx.status === 'Refunded' || tx.status === 'Reversed'
                                ? 'bg-slate-700 hover:bg-slate-600'
                                : 'bg-amber-600 hover:bg-amber-500'
                            }`}
                            title="Re-Check Bank/Gmail Statement & Gateway"
                          >
                            <RefreshCw className="w-3 h-3" /> {tx.status === 'Paid' ? 'Re-Verify' : 'Re-Check'}
                          </button>
                          {tx.screenshotDataUrl && (
                            <button
                              type="button"
                              onClick={() => setProofPreview(tx.screenshotDataUrl || null)}
                              className="px-2 py-1 rounded bg-sky-700 text-white font-bold cursor-pointer inline-flex items-center gap-1"
                            >
                              <Eye className="w-3 h-3" /> Proof
                            </button>
                          )}
                          {isFirebaseTxn && onUpdatePaymentTxn && tx.status !== 'Paid' && (
                            <button
                              type="button"
                              onClick={() => onUpdatePaymentTxn(tx.userId, tx.id, { status: 'Paid' })}
                              className="px-2 py-1 rounded bg-emerald-600 text-white font-bold cursor-pointer"
                            >
                              Mark Paid
                            </button>
                          )}
                          {isFirebaseTxn && onUpdatePaymentTxn && tx.status !== 'Failed' && (
                            <button
                              type="button"
                              onClick={() => onUpdatePaymentTxn(tx.userId, tx.id, { status: 'Failed' })}
                              className="px-2 py-1 rounded bg-rose-700 text-white font-bold cursor-pointer"
                            >
                              Mark Failed
                            </button>
                          )}
                          {isFirebaseTxn && onUpdatePaymentTxn && tx.status !== 'Reversed' && tx.status !== 'Refunded' && (
                            <>
                              <button
                                type="button"
                                onClick={() => onUpdatePaymentTxn(tx.userId, tx.id, { status: 'Reversed' })}
                                className="px-2 py-1 rounded bg-purple-700 text-white font-bold cursor-pointer"
                              >
                                Reversed
                              </button>
                              <button
                                type="button"
                                onClick={() => onUpdatePaymentTxn(tx.userId, tx.id, { status: 'Refunded' })}
                                className="px-2 py-1 rounded bg-indigo-700 text-white font-bold cursor-pointer"
                              >
                                Refunded
                              </button>
                            </>
                          )}
                          {(onMovePaymentTxnToBin || (isFirebaseTxn && onDeletePaymentTxn)) && (
                            <button
                              type="button"
                              onClick={() =>
                                onMovePaymentTxnToBin
                                  ? void onMovePaymentTxnToBin(tx)
                                  : onDeletePaymentTxn?.(tx.userId, tx.id)
                              }
                              className="p-1 rounded bg-slate-800 hover:bg-rose-700 text-slate-300 cursor-pointer"
                              title="Move to Payment Recycle Bin"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: PAYMENT COMPLAINTS MANAGEMENT */}
      {subTab === 'complaints' && (
        <div className="oe-theme-card rounded-xl border border-amber-400/35 bg-[#060d1b] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
              <FileWarning className="w-4 h-4 text-amber-400" />
              User &amp; Buyer Payment Complaints ({paymentComplaints.length})
            </h2>
            <div className="flex gap-1.5">
              {(['All', 'Open', 'Resolved'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setComplaintFilter(f)}
                  className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${
                    complaintFilter === f ? 'bg-amber-600 text-white' : 'bg-[#030a17] text-slate-300 border border-slate-700'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {filteredComplaints.length === 0 ? (
            <div className="p-6 text-center text-slate-400 bg-[#030a17] rounded-xl border border-slate-800">
              No payment complaints found.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredComplaints.map((c) => {
                const uInfo = userDirectory.get(c.userId);
                const linkedTx =
                  allTransactions.find(
                    (t) =>
                      t.id === c.paymentTxnId ||
                      (c.paymentOrderId &&
                        (t.gatewayOrderId === c.paymentOrderId || t.id === `TXN-${c.paymentOrderId}`))
                  ) || null;
                const recheckTarget: PaymentTransactionRecord = linkedTx || {
                  id: c.paymentTxnId || c.paymentOrderId || c.id,
                  userId: c.userId,
                  userName: uInfo?.name || c.userName,
                  userEmail: uInfo?.email || c.userEmail || '',
                  purpose: (c.paymentAmount ?? 0) === effectiveUpgradeFee ? 'buyer_upgrade' : 'gmail_order',
                  purposeLabel: c.paymentReason || c.subject,
                  amount: Number(c.paymentAmount || 0),
                  status: 'Pending',
                  method: 'FamApp Gateway',
                  gatewayOrderId: c.paymentOrderId,
                  utrNumber: c.paymentUtr,
                  createdAt: c.createdAt,
                  updatedAtMs: Date.now(),
                };
                return (
                  <div
                    key={c.id}
                    className={`p-4 rounded-xl border space-y-3 ${
                      c.status === 'Open' ? 'border-amber-400/50 bg-amber-950/15' : 'border-slate-800 bg-[#030a17]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1.5 flex-1 min-w-[260px]">
                        <div className="font-extrabold text-white flex flex-wrap items-center gap-2">
                          <span>{uInfo?.name || c.userName}</span>
                          <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10.5px]">
                            {c.paymentReason || c.subject}
                          </span>
                          {(linkedTx?.amount ?? c.paymentAmount) !== undefined && (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono">
                              ₹{linkedTx?.amount ?? c.paymentAmount}
                            </span>
                          )}
                          {c.otherReasonText && (
                            <span className="text-sky-300">Other: {c.otherReasonText}</span>
                          )}
                        </div>

                        {/* Full User & Payment Details Card inside Complaint */}
                        <div className="grid sm:grid-cols-2 gap-2 p-2.5 rounded-lg bg-[#060d1b] border border-sky-400/20 text-[11px]">
                          <div className="space-y-0.5">
                            <div className="text-[10px] font-bold uppercase text-slate-400">User Details</div>
                            <div className="text-sky-300 font-mono">Email: {uInfo?.email || c.userEmail || 'N/A'}</div>
                            <div className="text-slate-200 font-mono">Phone: {uInfo?.phone || c.userPhone || 'N/A'}</div>
                            <div className="text-slate-400 font-mono">UID: {c.userId}</div>
                          </div>
                          <div className="space-y-0.5 font-mono">
                            <div className="text-[10px] font-bold uppercase text-slate-400">Payment Details</div>
                            <div className="text-sky-300">
                              TXN: {c.paymentTxnId || linkedTx?.id || 'N/A'}
                              {linkedTx?.gatewayOrderId || c.paymentOrderId ? ` • Sess: ${linkedTx?.gatewayOrderId || c.paymentOrderId}` : ''}
                            </div>
                            <div className="text-emerald-300">
                              UTR: {linkedTx?.utrNumber || c.paymentUtr || 'Not Provided'} • Method: {linkedTx?.method || 'FamApp Gateway'}
                            </div>
                            <div className="text-amber-300">
                              Live Status: {linkedTx?.status || c.paymentStatus || 'N/A'} • Filed: {c.createdAt}
                            </div>
                          </div>
                        </div>

                        <p className="text-slate-200 pt-0.5">{c.message}</p>
                      </div>
                      <div className="flex flex-col items-end gap-2">
                        <span
                          className={`px-2.5 py-1 rounded-full font-extrabold text-[10.5px] ${
                            c.status === 'Resolved' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {c.status}
                        </span>
                        <button
                          type="button"
                          onClick={() => void runAdminSecureRecheck(recheckTarget)}
                          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-extrabold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Re-Check Gateway
                        </button>
                        {c.proofImage && (
                          <button
                            type="button"
                            onClick={() => setProofPreview(c.proofImage || null)}
                            className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" /> View Proof
                          </button>
                        )}
                        {onMovePaymentComplaintToBin && (
                          <button
                            type="button"
                            onClick={() => void onMovePaymentComplaintToBin(c)}
                            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-700 text-slate-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                            title="Move Complaint to Recycle Bin"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Bin
                          </button>
                        )}
                      </div>
                    </div>

                    {c.status === 'Open' && onResolvePaymentComplaint ? (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
                        <input
                          type="text"
                          value={replyDraft[c.id] || ''}
                          onChange={(e) => setReplyDraft((p) => ({ ...p, [c.id]: e.target.value }))}
                          placeholder="Admin resolution reply / UTR check remark..."
                          className="flex-1 min-w-[220px] px-3 py-1.5 rounded border border-sky-400/30 bg-[#060d1b] text-white"
                        />
                        <button
                          type="button"
                          disabled={complaintBusyId === c.id}
                          onClick={async () => {
                            setComplaintBusyId(c.id);
                            try {
                              await onResolvePaymentComplaint(
                                c.id,
                                (replyDraft[c.id] || 'Payment checked & resolved by Admin.').trim(),
                                'Resolved'
                              );
                            } finally {
                              setComplaintBusyId(null);
                            }
                          }}
                          className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                        >
                          Mark Resolved ✅
                        </button>
                        <button
                          type="button"
                          disabled={complaintBusyId === c.id}
                          onClick={async () => {
                            setComplaintBusyId(c.id);
                            try {
                              await onResolvePaymentComplaint(
                                c.id,
                                (replyDraft[c.id] || 'Refund processed to user UPI/Bank.').trim(),
                                'Refunded'
                              );
                              if (c.paymentTxnId && onUpdatePaymentTxn) {
                                await onUpdatePaymentTxn(c.userId, c.paymentTxnId, { status: 'Refunded' });
                              }
                            } finally {
                              setComplaintBusyId(null);
                            }
                          }}
                          className="px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer"
                        >
                          Mark Refunded 💸
                        </button>
                      </div>
                    ) : c.reply ? (
                      <div className="p-2.5 rounded bg-emerald-950/35 border border-emerald-400/35 text-emerald-200">
                        <strong>Admin Reply{c.resolutionAction ? ` (${c.resolutionAction})` : ''}:</strong> {c.reply}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: CHOOSE BUYER -> BUY GMAILS -> LIVE GATEWAY -> ADMIN ASSIGN QUEUE */}
      {subTab === 'buy' && (
        <div className="space-y-4">
          <div className="oe-theme-card rounded-xl border border-sky-400/35 bg-[#060d1b] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-sky-400" />
                Choose Buyer → Buy Gmails (₹{effectiveRate}/Gmail) → Live Payment Gateway
              </h2>
              <span className="px-2.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                Total: ₹{totalCost}
              </span>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-semibold text-slate-300 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5 text-sky-400" /> Choose Verified Buyer
                </span>
                <select
                  value={activeBuyer?.uid || ''}
                  onChange={(e) => setSelectedBuyerUid(e.target.value)}
                  className="w-full px-3 py-2 rounded border border-sky-400/30 bg-[#030a17] text-white"
                >
                  {approvedBuyers.length === 0 ? (
                    <option value="">-- Authorize a Buyer First --</option>
                  ) : (
                    approvedBuyers.map((b) => (
                      <option key={b.uid} value={b.uid}>
                        {b.userName} ({b.userEmail})
                      </option>
                    ))
                  )}
                </select>
              </label>

              <div className="space-y-1">
                <span className="font-semibold text-slate-300 block">
                  No. of Gmails (₹{effectiveRate} × {qty} = ₹{totalCost})
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[1, 2, 5, 10, 25, 50, 100].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        setQty(n);
                        if (session?.status !== 'PAID') setSession(null);
                      }}
                      className={`px-2.5 py-1.5 rounded font-bold cursor-pointer ${
                        qty === n ? 'bg-sky-600 text-white' : 'bg-[#030a17] border border-slate-700 text-slate-200'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={qty}
                    onChange={(e) => {
                      setQty(Math.max(1, Number(e.target.value) || 1));
                      if (session?.status !== 'PAID') setSession(null);
                    }}
                    className="w-16 px-2 py-1.5 rounded border border-sky-400/30 bg-[#030a17] text-white font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="oe-light-surface rounded-2xl overflow-hidden border border-slate-300 bg-[#f8fafc] text-slate-900 shadow-2xl">
              <div className="bg-gradient-to-r from-[#072654] via-[#0c3572] to-[#12458f] text-white px-4 py-3.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-white text-[#072654] font-black text-xs flex items-center justify-center shadow">
                    OE
                  </div>
                  <div>
                    <div className="font-extrabold text-xs flex items-center gap-1.5">
                      {activeBuyer ? `${activeBuyer.userName} • ${qty === 1 ? '1 Gmail' : `${qty} Gmails`}` : 'Buyer Payment Checkout'}
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/25 text-emerald-200 text-[9.5px] font-bold">
                        Trusted Checkout
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-sky-200">
                      {session ? `${session.orderId} • Timer ${countdown}` : `${upiId} • ₹${effectiveRate}/Gmail`}
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-lg font-black">₹{session ? session.amount.toFixed(2) : totalCost}</div>
                </div>
              </div>

              {!session ? (
                <div className="p-5 bg-white space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-bold uppercase text-slate-500">Order Summary</div>
                      <div className="text-sm font-extrabold text-slate-900">
                        {qty === 1 ? '1 Verified Gmail' : `${qty} Verified Gmails`} × ₹{effectiveRate} = ₹{totalCost}
                      </div>
                      <div className="text-[11px] font-mono text-slate-600">
                        Merchant: {payeeName} ({upiId})
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-full bg-[#5f259f]/10 text-[#5f259f] text-[10px] font-extrabold">PhonePe</span>
                      <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-700 text-[10px] font-extrabold">GPay</span>
                      <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 text-[10px] font-extrabold">Paytm</span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 text-[10px] font-extrabold">FamApp</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={startingSession || !activeBuyer}
                    onClick={handleStartCheckoutSession}
                    className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#2b84ea] to-[#1d6cf5] hover:from-[#1d6cf5] hover:to-[#1558d6] disabled:opacity-50 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer"
                  >
                    <CreditCard className="w-4 h-4" />
                    {startingSession ? 'Generating Live Auto-Verify QR...' : `Pay ₹${totalCost} Now (Open Live QR)`}
                  </button>
                </div>
              ) : (
                <div className="p-4 grid sm:grid-cols-12 gap-4 items-center bg-white">
                  <div className="sm:col-span-5 text-center space-y-2">
                    {qrUrl ? (
                      <div className="inline-block p-2 rounded-2xl border-2 border-sky-200 bg-white shadow-sm">
                        <img src={qrUrl} alt="Gateway QR" className="w-44 h-44 mx-auto" style={{ imageRendering: 'pixelated' }} />
                      </div>
                    ) : null}
                    <div className="flex items-center justify-center flex-wrap gap-1">
                      <span className="px-2 py-0.5 rounded-full bg-[#5f259f]/10 text-[#5f259f] text-[10px] font-extrabold">PhonePe</span>
                      <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-700 text-[10px] font-extrabold">GPay</span>
                      <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 text-[10px] font-extrabold">Paytm</span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 text-[10px] font-extrabold">FamApp</span>
                    </div>
                  </div>

                  <div className="sm:col-span-7 space-y-2.5 text-xs">
                    {session.status === 'PAID' ? (
                      <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 text-center space-y-1">
                        <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                        <div className="font-black text-emerald-800">Payment Verified! Request Sent to Admin ✅</div>
                        <div className="text-[11px] font-mono text-emerald-700">
                          Order: {session.orderId} • TX: {session.transactionId || 'Verified'}
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800 font-bold text-center">
                          ⏳ Live QR Active ({session.orderId} • {countdown}) — Checking every 4s...
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <a
                            href={session.upiLink}
                            className="flex-1 py-2.5 px-3 rounded-lg bg-[#2b84ea] hover:bg-[#1d6cf5] text-white font-extrabold inline-flex items-center justify-center gap-1"
                          >
                            <ExternalLink className="w-3.5 h-3.5" /> Pay ₹{session.amount.toFixed(2)} in UPI App
                          </a>
                          <button
                            type="button"
                            onClick={() => pollSessionNow(session)}
                            className="py-2.5 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" /> Check
                          </button>
                          <button
                            type="button"
                            onClick={() => setSession(null)}
                            className="py-2.5 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 font-bold cursor-pointer"
                          >
                            Close
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="oe-theme-card rounded-xl border border-amber-400/35 bg-[#060d1b] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                <Receipt className="w-4 h-4 text-amber-400" />
                Buyer Payment Requests → Admin Verification &amp; Gmail Assign ({buyerOrders.length})
              </h2>
              <span className="text-[11px] text-amber-300 font-bold">
                Pending Admin Action: {pendingOrders.length} • Pool Ready: {availableApprovedGmails.length}
              </span>
            </div>

            {buyerOrders.length === 0 ? (
              <div className="p-6 text-center text-slate-400 bg-[#030a17] rounded-lg border border-slate-800">
                No buyer purchase orders have been placed yet.
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
                {buyerOrders.map((ord) => {
                  const buyerObj = buyerProfiles.find((b) => b.uid === ord.buyerUid);
                  const canAssign = availableApprovedGmails.length >= ord.qtyRequested;
                  return (
                    <div
                      key={ord.id}
                      className={`p-3 rounded-lg border flex flex-wrap items-center justify-between gap-3 ${
                        ord.status === 'Pending'
                          ? 'border-amber-400/50 bg-amber-950/20'
                          : 'border-slate-800 bg-[#030a17]'
                      }`}
                    >
                      <div className="space-y-0.5">
                        <div className="font-bold text-white flex flex-wrap items-center gap-2">
                          <span>{ord.buyerName}</span>
                          <span className="text-emerald-400">
                            {ord.qtyRequested} Gmails • ₹{ord.totalPaidInr}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                            {ord.gatewayPaid ? 'Gateway Paid ✅' : 'Screenshot + UTR'}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-sky-300">
                          UTR/TX: {ord.utrNumber}
                          {ord.gatewayOrderId ? ` • Session: ${ord.gatewayOrderId}` : ''} • {ord.buyerEmail}
                        </div>
                        <div className="text-[10px] text-slate-400">{ord.createdAt}</div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void runAdminSecureRecheck({
                              id: ord.gatewayOrderId ? `TXN-${ord.gatewayOrderId}` : ord.id,
                              userId: ord.buyerUid,
                              userName: ord.buyerName,
                              userEmail: ord.buyerEmail,
                              purpose: 'gmail_order',
                              purposeLabel: `Buy ${ord.qtyRequested} Gmails`,
                              amount: ord.totalPaidInr,
                              status:
                                ord.status === 'Approved'
                                  ? 'Paid'
                                  : ord.status === 'Rejected'
                                  ? 'Failed'
                                  : ord.gatewayPaid
                                  ? 'Paid'
                                  : 'Pending',
                              method: ord.gatewayPaid ? 'FamApp Gateway' : 'Manual UPI + UTR',
                              gatewayOrderId: ord.gatewayOrderId,
                              gatewayTxId: ord.gatewayTxId,
                              utrNumber: ord.utrNumber,
                              createdAt: ord.createdAt,
                              updatedAtMs: ord.updatedAtMs,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-extrabold cursor-pointer"
                          title="Re-Check Gateway & Statement for this Buyer Order"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Re-Check
                        </button>
                        {ord.status === 'Pending' ? (
                          <>
                            <button
                              type="button"
                              disabled={orderBusyId === ord.id || !buyerObj}
                              onClick={async () => {
                                if (!buyerObj) {
                                  onToast('Buyer profile missing!');
                                  return;
                                }
                                if (!canAssign) {
                                  onToast(`Pool me sirf ${availableApprovedGmails.length} Gmails bache hain.`);
                                  return;
                                }
                                setOrderBusyId(ord.id);
                                try {
                                  await onApproveBuyerOrder(
                                    ord,
                                    buyerObj,
                                    availableApprovedGmails.slice(0, ord.qtyRequested)
                                  );
                                } finally {
                                  setOrderBusyId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-extrabold cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {orderBusyId === ord.id ? 'Assigning...' : `Verify & Assign ${ord.qtyRequested} Gmails`}
                            </button>
                            <button
                              type="button"
                              disabled={orderBusyId === ord.id}
                              onClick={async () => {
                                const reason = window.prompt('Rejection reason:', 'Payment verification mismatch') ?? '';
                                if (!reason.trim()) return;
                                setOrderBusyId(ord.id);
                                try {
                                  await onRejectBuyerOrder(ord.id, reason.trim());
                                } finally {
                                  setOrderBusyId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Reject
                            </button>
                          </>
                        ) : (
                          <span
                            className={`px-2.5 py-1 rounded text-[11px] font-bold ${
                              ord.status === 'Approved' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {ord.status}
                          </span>
                        )}
                        {onMoveBuyerOrderToBin && (
                          <button
                            type="button"
                            onClick={() => void onMoveBuyerOrderToBin(ord)}
                            className="p-1.5 rounded bg-slate-800 hover:bg-rose-700 text-slate-300 cursor-pointer"
                            title="Move Order to Payment Recycle Bin"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: PAYMENT RECYCLE BIN */}
      {subTab === 'recycle' && (
        <div className="oe-theme-card rounded-xl border border-rose-400/35 bg-[#060d1b] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-400" />
                Payment Dashboard Recycle Bin ({paymentRecycleItems.length})
              </h2>
              <p className="text-[11px] text-slate-400">
                Deleted transactions, buyer purchase orders, and payment complaints stay safely archived here — restore or permanently delete anytime.
              </p>
            </div>
            {paymentRecycleItems.length > 0 && onEmptyPaymentRecycleBin && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(`Permanently delete all ${paymentRecycleItems.length} Payment Recycle Bin items?`)) {
                    void onEmptyPaymentRecycleBin();
                  }
                }}
                className="px-3.5 py-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Empty Payment Bin ({paymentRecycleItems.length})
              </button>
            )}
          </div>

          {paymentRecycleItems.length === 0 ? (
            <div className="p-8 text-center text-slate-400 bg-[#030a17] rounded-xl border border-slate-800">
              Payment Recycle Bin is currently empty.
            </div>
          ) : (
            <div className="space-y-2.5">
              {paymentRecycleItems.map((item) => {
                const payload = (item.payload || {}) as Record<string, unknown>;
                const kindLabel =
                  item.kind === 'payment_txn'
                    ? 'Transaction'
                    : item.kind === 'buyer_order'
                    ? 'Buyer Order'
                    : 'Payment Complaint';
                return (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl bg-[#030a17] border border-slate-800 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5 min-w-[220px] flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-extrabold uppercase">
                          {kindLabel}
                        </span>
                        <span className="font-bold text-white">{item.label}</span>
                      </div>
                      <div className="text-[10.5px] font-mono text-sky-300">
                        {payload.userEmail || payload.buyerEmail ? `${String(payload.userEmail || payload.buyerEmail)} • ` : ''}
                        {payload.utrNumber ? `UTR: ${String(payload.utrNumber)} • ` : ''}
                        {payload.gatewayOrderId ? `Sess: ${String(payload.gatewayOrderId)} • ` : ''}
                        Deleted: {item.deletedAt}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {onRestoreRecycleItem && (
                        <button
                          type="button"
                          onClick={() => onRestoreRecycleItem(item)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Restore
                        </button>
                      )}
                      {onDeleteRecycleItem && (
                        <button
                          type="button"
                          onClick={() => onDeleteRecycleItem(item.id)}
                          className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete Forever
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Secure Re-Check Verification Modal */}
      {recheckModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => (!recheckModal.loading ? setRecheckModal(null) : undefined)}
        >
          <div
            className="max-w-md w-full bg-[#060d1b] border border-amber-400/45 rounded-2xl p-5 space-y-4 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="font-extrabold text-sm flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-amber-400" />
                Secure Payment Statement Re-Check
              </div>
              {!recheckModal.loading && (
                <button
                  type="button"
                  onClick={() => setRecheckModal(null)}
                  className="p-1.5 rounded bg-slate-800 text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="p-3 rounded-xl bg-[#030a17] border border-sky-400/20 text-[11.5px] space-y-1">
              <div className="font-bold text-white">
                {userDirectory.get(recheckModal.tx.userId)?.name || recheckModal.tx.userName} •{' '}
                <span className="text-emerald-400">₹{recheckModal.tx.amount}</span>
              </div>
              <div className="font-mono text-sky-300">
                {userDirectory.get(recheckModal.tx.userId)?.email || recheckModal.tx.userEmail || 'Email N/A'}
                {userDirectory.get(recheckModal.tx.userId)?.phone
                  ? ` • 📞 ${userDirectory.get(recheckModal.tx.userId)?.phone}`
                  : ''}
              </div>
              <div className="font-mono text-slate-400">
                Order: {recheckModal.tx.gatewayOrderId || recheckModal.tx.id} • Status: {recheckModal.tx.status}
              </div>
            </div>

            {recheckModal.loading ? (
              <div className="py-5 text-center space-y-3">
                <div className="w-12 h-12 mx-auto rounded-full border-4 border-amber-400/25 border-t-amber-400 animate-spin" />
                <div className="font-bold text-amber-300 text-xs">{recheckModal.stageText}</div>
                <div className="text-[11px] text-slate-400">
                  Securely checking Render Gateway + Gmail INBOX/Spam &amp; Anti-Fraud UTR Lock...
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div
                  className={`p-3.5 rounded-xl border text-xs font-bold space-y-1.5 ${
                    recheckModal.result?.paid
                      ? 'bg-emerald-950/45 border-emerald-400/50 text-emerald-200'
                      : 'bg-rose-950/40 border-rose-400/45 text-rose-200'
                  }`}
                >
                  <div>{recheckModal.result?.message}</div>
                  {recheckModal.result?.utr && (
                    <div className="font-mono text-[11px] text-emerald-300">
                      UTR: {recheckModal.result.utr} • TX: {recheckModal.result.gatewayTxId || 'Verified'}
                    </div>
                  )}
                  {recheckModal.result?.paymentSignature && (
                    <div className="font-mono text-[10px] text-sky-300 break-all">
                      HMAC Sig: {recheckModal.result.paymentSignature.slice(0, 32)}...
                    </div>
                  )}
                </div>

                {!recheckModal.result?.paid && (
                  <div className="space-y-2 pt-2 border-t border-slate-800">
                    <div className="text-[11px] font-bold text-amber-300">
                      Re-Check with 12-Digit UTR Number (Optional):
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={recheckModal.manualUtrInput}
                        onChange={(e) =>
                          setRecheckModal((p) => (p ? { ...p, manualUtrInput: e.target.value } : p))
                        }
                        placeholder="Enter 12-Digit UTR..."
                        className="flex-1 px-3 py-2 rounded-lg border border-sky-400/30 bg-[#030a17] text-white font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void runAdminSecureRecheck(recheckModal.tx, recheckModal.manualUtrInput)
                        }
                        className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-extrabold cursor-pointer text-xs"
                      >
                        Check UTR
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setRecheckModal(null)}
                  className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold cursor-pointer text-xs"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: PAYMENT RECYCLE BIN */}
      {subTab === 'recycle' && (
        <div className="oe-theme-card rounded-xl border border-rose-400/35 bg-[#060d1b] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-400" />
                Payment Dashboard Recycle Bin ({paymentRecycleItems.length})
              </h2>
              <p className="text-[11px] text-slate-400">
                Deleted transactions, buyer purchase orders, and payment complaints stay safely archived here — restore or permanently delete anytime.
              </p>
            </div>
            {paymentRecycleItems.length > 0 && onEmptyPaymentRecycleBin && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(`Permanently delete all ${paymentRecycleItems.length} Payment Recycle Bin items?`)) {
                    void onEmptyPaymentRecycleBin();
                  }
                }}
                className="px-3.5 py-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Empty Payment Bin ({paymentRecycleItems.length})
              </button>
            )}
          </div>

          {paymentRecycleItems.length === 0 ? (
            <div className="p-8 text-center text-slate-400 bg-[#030a17] rounded-xl border border-slate-800">
              Payment Recycle Bin is currently empty.
            </div>
          ) : (
            <div className="space-y-2.5">
              {paymentRecycleItems.map((item) => {
                const payload = (item.payload || {}) as Record<string, unknown>;
                const kindLabel =
                  item.kind === 'payment_txn'
                    ? 'Transaction'
                    : item.kind === 'buyer_order'
                    ? 'Buyer Order'
                    : 'Payment Complaint';
                return (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl bg-[#030a17] border border-slate-800 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5 min-w-[220px] flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-extrabold uppercase">
                          {kindLabel}
                        </span>
                        <span className="font-bold text-white">{item.label}</span>
                      </div>
                      <div className="text-[10.5px] font-mono text-sky-300">
                        {payload.userEmail || payload.buyerEmail ? `${String(payload.userEmail || payload.buyerEmail)} • ` : ''}
                        {payload.utrNumber ? `UTR: ${String(payload.utrNumber)} • ` : ''}
                        {payload.gatewayOrderId ? `Sess: ${String(payload.gatewayOrderId)} • ` : ''}
                        Deleted: {item.deletedAt}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {onRestoreRecycleItem && (
                        <button
                          type="button"
                          onClick={() => onRestoreRecycleItem(item)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Restore
                        </button>
                      )}
                      {onDeleteRecycleItem && (
                        <button
                          type="button"
                          onClick={() => onDeleteRecycleItem(item.id)}
                          className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete Forever
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Proof Modal */}
      {proofPreview && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setProofPreview(null)}
        >
          <div
            className="max-w-lg w-full bg-[#060d1b] border border-sky-400/40 rounded-2xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-white flex items-center gap-1.5">
                <IndianRupee className="w-4 h-4 text-emerald-400" /> Payment / Complaint Proof
              </span>
              <button
                type="button"
                onClick={() => setProofPreview(null)}
                className="p-1.5 rounded bg-slate-800 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img src={proofPreview} alt="Proof" className="w-full max-h-[70vh] object-contain rounded-xl bg-black" />
          </div>
        </div>
      )}
    </div>
  );
};

// Keep Lock reference cleanly
void Lock;
