import React, { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  IndianRupee,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
} from 'lucide-react';
import QRCode from 'qrcode';
import { PORTAL_CONFIG } from '../store/portalStore';
import {
  findRecentMatchingGatewaySession,
  isGatewayOrderFulfilled,
  loadPendingGatewaySessionsForUser,
  markGatewayOrderFulfilled,
  removePendingGatewaySession,
  savePendingGatewaySession,
  type PendingGatewaySession,
} from '../services/gatewayRecovery';
import type {
  BuyerGmailRecord,
  BuyerOrderRecord,
  BuyerProfile,
  BuyerStoreConfig,
  UserAccount,
} from '../types';

interface BuyerDeskProps {
  user: UserAccount;
  buyerProfile: BuyerProfile | null;
  buyerGmails: BuyerGmailRecord[];
  buyerStoreConfig?: BuyerStoreConfig;
  buyerOrders?: BuyerOrderRecord[];
  onRequestUpgrade: (
    pin12: string,
    note: string,
    feePayment?: {
      feeAmount: number;
      utrNumber: string;
      screenshotDataUrl?: string;
      gatewayOrderId?: string;
      gatewayTxId?: string;
      gatewayPaid?: boolean;
    }
  ) => Promise<string | null>;
  onSetupPinFirstTime: (pin12: string) => Promise<string | null>;
  onSubmitBuyerOrder?: (payload: {
    qtyRequested: number;
    utrNumber: string;
    screenshotDataUrl: string;
    gatewayOrderId?: string;
    gatewayTxId?: string;
    gatewayPaid?: boolean;
    note?: string;
  }) => Promise<string | null>;
  onRecordPaymentTxn?: (
    tx: Omit<import('../types').PaymentTransactionRecord, 'createdAt' | 'updatedAtMs'>
  ) => Promise<void>;
  onOpenPaymentsTab?: () => void;
  onToast: (msg: string) => void;
}

export const BuyerDesk: React.FC<BuyerDeskProps> = ({
  user,
  buyerProfile,
  buyerStoreConfig,
  buyerOrders = [],
  onRequestUpgrade,
  onSetupPinFirstTime,
  onSubmitBuyerOrder,
  onRecordPaymentTxn,
  onOpenPaymentsTab,
  onToast,
}) => {
  const [pin1, setPin1] = useState('');
  const [pin2, setPin2] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const unitPrice = buyerStoreConfig?.unitPriceInr ?? 25;
  const upgradeFee = buyerStoreConfig?.upgradeFeeInr ?? 15;
  const minQty = buyerStoreConfig?.minOrderQty ?? 1;
  const maxQty = buyerStoreConfig?.maxOrderQty ?? 500;
  const upiId = buyerStoreConfig?.upiId || '8544253547@fam';
  const payeeName = buyerStoreConfig?.payeeName || 'Sunny121521';

  // ₹15 Upgrade Fee state (Auto-Verify Gateway Only — Manual Payment Removed)
  const [upgUtr, setUpgUtr] = useState('');
  const [upgClaimUtr, setUpgClaimUtr] = useState('');
  const [upgClaimBusy, setUpgClaimBusy] = useState(false);
  const [upgClaimError, setUpgClaimError] = useState<string | null>(null);
  const [upgQrUrl, setUpgQrUrl] = useState('');
  const [upgGwBusy, setUpgGwBusy] = useState(false);
  const [upgCountdown, setUpgCountdown] = useState('02:00');
  const [upgAutoSubmittedId, setUpgAutoSubmittedId] = useState<string | null>(null);
  const [upgGwOrder, setUpgGwOrder] = useState<{
    orderId: string;
    amount: number;
    upiLink: string;
    expiresAt?: string;
    status: string;
    transactionId?: string | null;
    utr?: string | null;
  } | null>(null);

  const [orderQty, setOrderQty] = useState<number>(Math.max(minQty, 1));
  const [orderClaimUtr, setOrderClaimUtr] = useState('');
  const [orderClaimBusy, setOrderClaimBusy] = useState(false);
  const [orderClaimError, setOrderClaimError] = useState<string | null>(null);
  const [checkoutQrUrl, setCheckoutQrUrl] = useState('');
  const [gwOrder, setGwOrder] = useState<{
    orderId: string;
    amount: number;
    upiLink: string;
    expiresAt?: string;
    status: string;
    transactionId?: string | null;
    utr?: string | null;
  } | null>(null);
  const [gwBusy, setGwBusy] = useState(false);
  const [gwCountdown, setGwCountdown] = useState('02:00');
  const [gwAutoSentId, setGwAutoSentId] = useState<string | null>(null);
  const [bgSessions, setBgSessions] = useState<PendingGatewaySession[]>(() =>
    loadPendingGatewaySessionsForUser(user.id)
  );

  useEffect(() => {
    const refresh = () => setBgSessions(loadPendingGatewaySessionsForUser(user.id));
    refresh();
    window.addEventListener('oe-gw-sessions-changed', refresh);
    return () => window.removeEventListener('oe-gw-sessions-changed', refresh);
  }, [user.id]);

  const bgUpgradeSession = bgSessions.find((s) => s.purpose === 'buyer_upgrade') || null;
  const bgOrderSession = bgSessions.find((s) => s.purpose === 'gmail_order') || null;

  const cleanGatewayUrl = (buyerStoreConfig?.gatewayUrl || 'https://onlineearning-portal.onrender.com').trim().replace(/\/+$/, '');
  const liveGatewayActive = Boolean(buyerStoreConfig?.gatewayEnabled !== false && cleanGatewayUrl);

  const upgUriLive = upgGwOrder?.upiLink || '';

  useEffect(() => {
    if (!upgGwOrder?.upiLink) {
      setUpgQrUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(upgGwOrder.upiLink, { width: 360, margin: 2, color: { dark: '#072654', light: '#ffffff' } })
      .then((u) => {
        if (active) setUpgQrUrl(u);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [upgGwOrder?.upiLink]);

  useEffect(() => {
    if (!upgGwOrder || upgGwOrder.status !== 'PENDING') {
      setUpgCountdown(upgGwOrder?.status === 'PAID' ? 'PAID' : '02:00');
      return;
    }
    const tick = () => {
      if (!upgGwOrder.expiresAt) return;
      const rem = Math.max(0, new Date(upgGwOrder.expiresAt).getTime() - Date.now());
      const sec = Math.floor(rem / 1000);
      setUpgCountdown(`${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`);
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [upgGwOrder?.expiresAt, upgGwOrder?.status]);

  useEffect(() => {
    if (!upgGwOrder || upgGwOrder.status !== 'PENDING' || !cleanGatewayUrl) return;
    const poll = async () => {
      try {
        const res = await fetch(`${cleanGatewayUrl}/api/orders/${encodeURIComponent(upgGwOrder.orderId)}`);
        const json = await res.json();
        if (!json?.ok) return;
        setUpgGwOrder((prev) =>
          prev && prev.orderId === upgGwOrder.orderId
            ? { ...prev, status: json.status, transactionId: json.transactionId, utr: json.utr }
            : prev
        );
        if (json.status === 'PAID' && Number(json.amount || 0) + 0.01 >= upgradeFee) {
          const resolved = String(json.utr || json.transactionId || upgGwOrder.orderId);
          setUpgUtr(resolved);
          markGatewayOrderFulfilled(upgGwOrder.orderId);
          if (onRecordPaymentTxn) {
            void onRecordPaymentTxn({
              id: `TXN-${upgGwOrder.orderId}`,
              userId: user.id,
              userName: user.name,
              userEmail: user.email,
              purpose: 'buyer_upgrade',
              purposeLabel: `Buyer Upgrade Fee (₹${upgradeFee})`,
              amount: Number(json.amount || upgGwOrder.amount),
              status: 'Paid',
              method: 'FamApp Gateway',
              gatewayOrderId: upgGwOrder.orderId,
              gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
              utrNumber: resolved,
              paymentSignature: json.paymentSignature ? String(json.paymentSignature) : undefined,
              paidAt: new Date().toLocaleString(),
            });
          }
          if (upgAutoSubmittedId !== upgGwOrder.orderId && !isGatewayOrderFulfilled(upgGwOrder.orderId + ':upg')) {
            setUpgAutoSubmittedId(upgGwOrder.orderId);
            const c1 = pin1.trim();
            const pinReady = /^\d{12}$/.test(c1) && c1 === pin2.trim() ? c1 : '';
            void onRequestUpgrade(pinReady, note.trim() || `Auto-verified ₹${upgGwOrder.amount}`, {
              feeAmount: Number(json.amount || upgGwOrder.amount),
              utrNumber: resolved,
              gatewayOrderId: upgGwOrder.orderId,
              gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
              gatewayPaid: true,
            });
          }
          onToast('₹15 Upgrade Fee Verified ✅ Request Admin Panel me bhej di gayi hai!');
        } else if (json.status === 'EXPIRED' || json.status === 'CANCELLED') {
          // Run one immediate live IMAP recheck on expiry edge before recording Expired!
          try {
            const rc = await fetch(`${cleanGatewayUrl}/api/orders/${encodeURIComponent(upgGwOrder.orderId)}/recheck`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ expectedAmount: upgGwOrder.amount }),
            });
            const rj = await rc.json();
            if (rj?.ok && rj?.paid) {
              setUpgGwOrder((prev) =>
                prev ? { ...prev, status: 'PAID', transactionId: rj.transactionId, utr: rj.utr } : prev
              );
              return;
            }
          } catch {
            // ignore
          }
          if (onRecordPaymentTxn) {
            void onRecordPaymentTxn({
              id: `TXN-${upgGwOrder.orderId}`,
              userId: user.id,
              userName: user.name,
              userEmail: user.email,
              purpose: 'buyer_upgrade',
              purposeLabel: `Buyer Upgrade Fee (₹${upgradeFee})`,
              amount: upgGwOrder.amount,
              status: json.status === 'EXPIRED' ? 'Expired' : 'Cancelled',
              method: 'FamApp Gateway',
              gatewayOrderId: upgGwOrder.orderId,
              note: `Session ${json.status} — background verification still monitoring`,
            });
          }
        }
      } catch {
        // ignore transient poll error
      }
    };
    const t = window.setInterval(poll, 4000);
    return () => window.clearInterval(t);
  }, [upgGwOrder?.orderId, upgGwOrder?.status, cleanGatewayUrl]);

  const startUpgradeGatewaySession = async (forceNew = false) => {
    if (!cleanGatewayUrl) return;
    setUpgGwBusy(true);
    try {
      // Anti-duplicate guard: Check existing active or recently paid upgrade session BEFORE creating a new QR!
      if (!forceNew) {
        const recent = findRecentMatchingGatewaySession(user.id, 'buyer_upgrade', upgradeFee);
        if (recent) {
          try {
            const rc = await fetch(`${cleanGatewayUrl}/api/orders/${encodeURIComponent(recent.orderId)}/recheck`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ expectedAmount: recent.amount }),
            });
            const rj = await rc.json();
            if (rj?.ok && rj?.paid) {
              const resolved = String(rj.utr || rj.transactionId || recent.orderId);
              markGatewayOrderFulfilled(recent.orderId);
              setUpgUtr(resolved);
              setUpgGwOrder({
                orderId: recent.orderId,
                amount: Number(rj.amount || recent.amount),
                upiLink: recent.upiLink,
                expiresAt: recent.expiresAt,
                status: 'PAID',
                transactionId: rj.transactionId,
                utr: resolved,
              });
              if (onRecordPaymentTxn) {
                void onRecordPaymentTxn({
                  id: `TXN-${recent.orderId}`,
                  userId: user.id,
                  userName: user.name,
                  userEmail: user.email,
                  purpose: 'buyer_upgrade',
                  purposeLabel: `Buyer Upgrade Fee (₹${upgradeFee})`,
                  amount: Number(rj.amount || recent.amount),
                  status: 'Paid',
                  method: 'FamApp Gateway',
                  gatewayOrderId: recent.orderId,
                  gatewayTxId: rj.transactionId ? String(rj.transactionId) : undefined,
                  utrNumber: resolved,
                  paymentSignature: rj.paymentSignature ? String(rj.paymentSignature) : undefined,
                  paidAt: new Date().toLocaleString(),
                });
              }
              onToast(`✅ Pehle wala payment (${recent.orderId}) background me verify ho gaya!`);
              return;
            }
            if (rj?.ok && rj?.status === 'PENDING') {
              setUpgClaimError(null);
              setUpgGwOrder({
                orderId: recent.orderId,
                amount: Number(recent.amount),
                upiLink: recent.upiLink,
                expiresAt: recent.expiresAt,
                status: 'PENDING',
              });
              onToast(`🔄 Active QR (${recent.orderId}) dobara khol diya gaya — pehle payment fail hone se bachaya!`);
              return;
            }
          } catch {
            // fallback to server session call
          }
        }
      }

      const res = await fetch(`${cleanGatewayUrl}/api/checkout/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: upgradeFee,
          note: `Buyer Upgrade ${user.name}`,
          uniquePaise: true,
          forceNew,
          deviceId: `UPG_${user.id.slice(0, 12)}`,
          metadata: {
            userId: user.id,
            userName: user.name,
            userEmail: user.email,
            userPhone: user.phone || '',
            purpose: 'buyer_upgrade',
          },
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.order) {
        onToast(json?.error || 'Gateway session start nahi ho saka — thodi der baad retry karein.');
        return;
      }
      setUpgClaimError(null);
      setUpgGwOrder({
        orderId: json.order.orderId,
        amount: Number(json.order.amount),
        upiLink: json.order.upiLink,
        expiresAt: json.order.expiresAt,
        status: json.order.status || 'PENDING',
      });
      savePendingGatewaySession({
        orderId: json.order.orderId,
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        purpose: 'buyer_upgrade',
        purposeLabel: `Buyer Upgrade Fee (₹${upgradeFee})`,
        baseAmount: upgradeFee,
        amount: Number(json.order.amount),
        upiLink: json.order.upiLink,
        expiresAt: json.order.expiresAt,
        createdAtMs: Date.now(),
        gatewayUrl: cleanGatewayUrl,
        status: json.order.status || 'PENDING',
      });
      if (onRecordPaymentTxn) {
        void onRecordPaymentTxn({
          id: `TXN-${json.order.orderId}`,
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          purpose: 'buyer_upgrade',
          purposeLabel: `Buyer Upgrade Fee (₹${upgradeFee})`,
          amount: Number(json.order.amount),
          status: 'Pending',
          method: 'FamApp Gateway',
          gatewayOrderId: json.order.orderId,
          note: '₹15 Buyer Upgrade payment initiated (2m active + background verify)',
        });
      }
      onToast(
        json.reused
          ? `🔄 Active Upgrade QR resumed (${json.order.orderId} • ₹${json.order.amount})`
          : `₹${json.order.amount} Upgrade Fee QR ready (${json.order.orderId} • 2 Min Timer)`
      );
    } catch {
      if (onRecordPaymentTxn) {
        void onRecordPaymentTxn({
          id: `TXN-UPG-FAIL-${Date.now()}`,
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          purpose: 'buyer_upgrade',
          purposeLabel: `Buyer Upgrade Fee (₹${upgradeFee})`,
          amount: upgradeFee,
          status: 'Failed',
          method: 'FamApp Gateway',
          note: 'Gateway unreachable during ₹15 session init',
        });
      }
      onToast('Gateway unreachable — direct UPI QR pay karke UTR + Screenshot daalein.');
    } finally {
      setUpgGwBusy(false);
    }
  };

  const verifyUpgradeUtrViaServer = async () => {
    if (!upgGwOrder || !cleanGatewayUrl) return;
    const clean = upgClaimUtr.trim().toUpperCase().replace(/\s+/g, '');
    if (clean.length < 6) {
      setUpgClaimError('Valid UTR / Ref No. daalein (min 6 characters).');
      return;
    }
    setUpgClaimBusy(true);
    setUpgClaimError(null);
    try {
      const res = await fetch(
        `${cleanGatewayUrl}/api/orders/${encodeURIComponent(upgGwOrder.orderId)}/claim-utr`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ utr: clean }),
        }
      );
      const json = await res.json();
      if (!res.ok || !json?.ok || !json?.paid) {
        setUpgClaimError(json?.error || 'UTR verify nahi ho saka.');
        return;
      }
      const verifiedUtr = String(json.utr || clean);
      markGatewayOrderFulfilled(upgGwOrder.orderId);
      setUpgUtr(verifiedUtr);
      setUpgClaimUtr('');
      setUpgGwOrder((p) =>
        p ? { ...p, status: 'PAID', transactionId: json.transactionId || null, utr: verifiedUtr } : p
      );
      if (onRecordPaymentTxn) {
        void onRecordPaymentTxn({
          id: `TXN-${upgGwOrder.orderId}`,
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          purpose: 'buyer_upgrade',
          purposeLabel: `Buyer Upgrade Fee (₹${upgradeFee})`,
          amount: Number(json.amount || upgGwOrder.amount),
          status: 'Paid',
          method: 'FamApp Gateway (UTR Checked)',
          gatewayOrderId: upgGwOrder.orderId,
          gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
          utrNumber: verifiedUtr,
          paymentSignature: json.paymentSignature ? String(json.paymentSignature) : undefined,
          paidAt: new Date().toLocaleString(),
        });
      }
      if (upgAutoSubmittedId !== upgGwOrder.orderId) {
        setUpgAutoSubmittedId(upgGwOrder.orderId);
        const c1 = pin1.trim();
        const pinReady = /^\d{12}$/.test(c1) && c1 === pin2.trim() ? c1 : '';
        await onRequestUpgrade(pinReady, note.trim() || `UTR Verified ₹${upgGwOrder.amount}`, {
          feeAmount: upgGwOrder.amount,
          utrNumber: verifiedUtr,
          gatewayOrderId: upgGwOrder.orderId,
          gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
          gatewayPaid: true,
        });
      }
      onToast(`UTR (${verifiedUtr}) Verified ✅ Buyer Upgrade Request Admin ko bhej di gayi!`);
    } catch {
      setUpgClaimError('Gateway server se check nahi ho saka — kuch sec baad retry karein.');
    } finally {
      setUpgClaimBusy(false);
    }
  };

  const markUpgradeFailedManually = async () => {
    const id = upgGwOrder ? `TXN-${upgGwOrder.orderId}` : `TXN-UPG-FAIL-${Date.now()}`;
    if (onRecordPaymentTxn) {
      await onRecordPaymentTxn({
        id,
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        purpose: 'buyer_upgrade',
        purposeLabel: `Buyer Upgrade Fee (₹${upgradeFee})`,
        amount: upgGwOrder?.amount ?? upgradeFee,
        status: 'Failed',
        method: upgGwOrder ? 'FamApp Gateway' : 'UPI',
        gatewayOrderId: upgGwOrder?.orderId,
        utrNumber: upgUtr.trim() || undefined,
        note: 'User reported ₹15 payment failed / debited issue',
      });
    }
    setUpgGwOrder(null);
    onToast('Failed transaction record save ho gaya — ab aap Payment Complaint kar sakte hain!');
  };

  const totalPayableLive = Math.max(0, Math.round(orderQty * unitPrice));
  const upiUriLive = gwOrder?.upiLink || '';

  useEffect(() => {
    if (!gwOrder?.upiLink) {
      setCheckoutQrUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(gwOrder.upiLink, { width: 360, margin: 2, color: { dark: '#072654', light: '#ffffff' } })
      .then((u) => {
        if (active) setCheckoutQrUrl(u);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [gwOrder?.upiLink]);

  const startLiveGatewayCheckout = async (forceNew = false) => {
    if (!cleanGatewayUrl) return;
    if (orderQty < minQty || orderQty > maxQty) {
      onToast(`Quantity ${minQty} se ${maxQty} ke beech honi chahiye.`);
      return;
    }
    setGwBusy(true);
    setGwAutoSentId(null);
    try {
      // Anti-duplicate guard: Re-clicking Pay Now checks active/recently-paid session BEFORE making a new QR!
      if (!forceNew) {
        const recent = findRecentMatchingGatewaySession(user.id, 'gmail_order', totalPayableLive);
        if (recent) {
          try {
            const rc = await fetch(`${cleanGatewayUrl}/api/orders/${encodeURIComponent(recent.orderId)}/recheck`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ expectedAmount: recent.amount }),
            });
            const rj = await rc.json();
            if (rj?.ok && rj?.paid) {
              const resolvedUtr = String(rj.utr || rj.transactionId || recent.orderId);
              markGatewayOrderFulfilled(recent.orderId);
              setGwAutoSentId(recent.orderId);
              setGwOrder({
                orderId: recent.orderId,
                amount: Number(rj.amount || recent.amount),
                upiLink: recent.upiLink,
                expiresAt: recent.expiresAt,
                status: 'PAID',
                transactionId: rj.transactionId,
                utr: resolvedUtr,
              });
              if (onRecordPaymentTxn) {
                void onRecordPaymentTxn({
                  id: `TXN-${recent.orderId}`,
                  userId: user.id,
                  userName: user.name,
                  userEmail: user.email,
                  purpose: 'gmail_order',
                  purposeLabel: `Buy ${recent.qtyRequested || orderQty} Gmails`,
                  amount: Number(rj.amount || recent.amount),
                  status: 'Paid',
                  method: 'FamApp Gateway',
                  gatewayOrderId: recent.orderId,
                  gatewayTxId: rj.transactionId ? String(rj.transactionId) : undefined,
                  utrNumber: resolvedUtr,
                  paymentSignature: rj.paymentSignature ? String(rj.paymentSignature) : undefined,
                  paidAt: new Date().toLocaleString(),
                });
              }
              if (onSubmitBuyerOrder) {
                await onSubmitBuyerOrder({
                  qtyRequested: recent.qtyRequested || orderQty,
                  utrNumber: resolvedUtr,
                  screenshotDataUrl: '',
                  gatewayOrderId: recent.orderId,
                  gatewayTxId: rj.transactionId ? String(rj.transactionId) : undefined,
                  gatewayPaid: true,
                  note: `Background Paid ₹${rj.amount || recent.amount} (${recent.orderId})`,
                });
              }
              onToast(`✅ Pehle wala payment (${recent.orderId}) verify ho gaya — Order Admin ko bhej diya hai!`);
              return;
            }
            if (rj?.ok && rj?.status === 'PENDING') {
              setOrderClaimError(null);
              setGwOrder({
                orderId: recent.orderId,
                amount: Number(recent.amount),
                upiLink: recent.upiLink,
                expiresAt: recent.expiresAt,
                status: 'PENDING',
              });
              onToast(`🔄 Active QR (${recent.orderId}) resume ho gaya — pehle payment fail hone se bachaya!`);
              return;
            }
          } catch {
            // proceed to server
          }
        }
      }

      const res = await fetch(`${cleanGatewayUrl}/api/checkout/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: totalPayableLive,
          note: `Buy ${orderQty} Gmails`,
          uniquePaise: true,
          forceNew,
          deviceId: buyerProfile?.uid || user.id || 'BUYER_WEB',
          metadata: {
            userId: user.id,
            userName: user.name,
            userEmail: user.email,
            userPhone: user.phone || '',
            purpose: 'gmail_order',
            buyerUid: buyerProfile?.uid || user.id,
            buyerEmail: buyerProfile?.userEmail || user.email,
            qtyRequested: orderQty,
            unitPriceInr: unitPrice,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.order) {
        onToast(json?.error || 'Live payment session start nahi ho saka — kuch sec baad retry karein.');
        return;
      }
      setOrderClaimError(null);
      setGwOrder({
        orderId: json.order.orderId,
        amount: Number(json.order.amount),
        upiLink: json.order.upiLink,
        expiresAt: json.order.expiresAt,
        status: json.order.status || 'PENDING',
      });
      savePendingGatewaySession({
        orderId: json.order.orderId,
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        purpose: 'gmail_order',
        purposeLabel: `Buy ${orderQty} Gmails`,
        baseAmount: totalPayableLive,
        amount: Number(json.order.amount),
        qtyRequested: orderQty,
        upiLink: json.order.upiLink,
        expiresAt: json.order.expiresAt,
        createdAtMs: Date.now(),
        gatewayUrl: cleanGatewayUrl,
        status: json.order.status || 'PENDING',
      });
      if (onRecordPaymentTxn) {
        void onRecordPaymentTxn({
          id: `TXN-${json.order.orderId}`,
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          purpose: 'gmail_order',
          purposeLabel: `Buy ${orderQty} Gmails`,
          amount: Number(json.order.amount),
          status: 'Pending',
          method: 'FamApp Gateway',
          gatewayOrderId: json.order.orderId,
          note: `Gmail order checkout initiated (2m active + background verify)`,
        });
      }
      onToast(
        json.reused
          ? `🔄 Active Checkout QR resumed (${json.order.orderId} • ₹${json.order.amount})`
          : `Live QR Ready (${json.order.orderId} • ₹${json.order.amount} • 2 Min Timer)`
      );
    } catch {
      if (onRecordPaymentTxn) {
        void onRecordPaymentTxn({
          id: `TXN-ORD-FAIL-${Date.now()}`,
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          purpose: 'gmail_order',
          purposeLabel: `Buy ${orderQty} Gmails`,
          amount: totalPayableLive,
          status: 'Failed',
          method: 'FamApp Gateway',
          note: 'Gateway unreachable during Gmail order session start',
        });
      }
      onToast('Payment gateway unreachable — kuch sec baad retry karein.');
    } finally {
      setGwBusy(false);
    }
  };

  const verifyOrderUtrViaServer = async () => {
    if (!gwOrder || !cleanGatewayUrl || !onSubmitBuyerOrder) return;
    const clean = orderClaimUtr.trim().toUpperCase().replace(/\s+/g, '');
    if (clean.length < 6) {
      setOrderClaimError('Valid UTR / Transaction Ref No. daalein (min 6 chars).');
      return;
    }
    setOrderClaimBusy(true);
    setOrderClaimError(null);
    try {
      const res = await fetch(
        `${cleanGatewayUrl}/api/orders/${encodeURIComponent(gwOrder.orderId)}/claim-utr`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ utr: clean }),
        }
      );
      const json = await res.json();
      if (!res.ok || !json?.ok || !json?.paid) {
        setOrderClaimError(json?.error || 'UTR verification failed.');
        return;
      }
      const verifiedUtr = String(json.utr || clean);
      markGatewayOrderFulfilled(gwOrder.orderId);
      setOrderClaimUtr('');
      setGwAutoSentId(gwOrder.orderId);
      setGwOrder((prev) =>
        prev ? { ...prev, status: 'PAID', transactionId: json.transactionId || null, utr: verifiedUtr } : prev
      );
      if (onRecordPaymentTxn) {
        void onRecordPaymentTxn({
          id: `TXN-${gwOrder.orderId}`,
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          purpose: 'gmail_order',
          purposeLabel: `Buy ${orderQty} Gmails`,
          amount: Number(json.amount || gwOrder.amount),
          status: 'Paid',
          method: 'FamApp Gateway (UTR Checked)',
          gatewayOrderId: gwOrder.orderId,
          gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
          utrNumber: verifiedUtr,
          paymentSignature: json.paymentSignature ? String(json.paymentSignature) : undefined,
          paidAt: new Date().toLocaleString(),
        });
      }
      const err = await onSubmitBuyerOrder({
        qtyRequested: orderQty,
        utrNumber: verifiedUtr,
        screenshotDataUrl: '',
        gatewayOrderId: gwOrder.orderId,
        gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
        gatewayPaid: true,
        note: `Gateway UTR Verified (${verifiedUtr})`,
      });
      if (err) {
        setOrderClaimError(err);
      } else {
        onToast(`UTR (${verifiedUtr}) Verified ✅ Order Admin ko bhej diya gaya hai!`);
      }
    } catch {
      setOrderClaimError('Gateway server se check nahi ho saka — kuch sec baad retry karein.');
    } finally {
      setOrderClaimBusy(false);
    }
  };

  useEffect(() => {
    if (!gwOrder || gwOrder.status !== 'PENDING') {
      setGwCountdown(gwOrder?.status === 'PAID' ? 'PAID' : '02:00');
      return;
    }
    const tick = () => {
      if (!gwOrder.expiresAt) return;
      const rem = Math.max(0, new Date(gwOrder.expiresAt).getTime() - Date.now());
      const sec = Math.floor(rem / 1000);
      setGwCountdown(`${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`);
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [gwOrder?.expiresAt, gwOrder?.status]);

  useEffect(() => {
    if (!gwOrder || gwOrder.status !== 'PENDING' || !cleanGatewayUrl) return;
    const poll = async () => {
      try {
        const res = await fetch(`${cleanGatewayUrl}/api/orders/${encodeURIComponent(gwOrder.orderId)}`);
        const json = await res.json();
        if (!json?.ok) return;
        setGwOrder((prev) =>
          prev && prev.orderId === gwOrder.orderId
            ? {
                ...prev,
                status: json.status,
                transactionId: json.transactionId,
                utr: json.utr,
              }
            : prev
        );
        if (json.status === 'PAID' && gwAutoSentId !== gwOrder.orderId && onSubmitBuyerOrder && Number(json.amount || 0) + 0.01 >= totalPayableLive) {
          setGwAutoSentId(gwOrder.orderId);
          markGatewayOrderFulfilled(gwOrder.orderId);
          const resolvedUtr = String(json.utr || json.transactionId || gwOrder.orderId);
          if (onRecordPaymentTxn) {
            void onRecordPaymentTxn({
              id: `TXN-${gwOrder.orderId}`,
              userId: user.id,
              userName: user.name,
              userEmail: user.email,
              purpose: 'gmail_order',
              purposeLabel: `Buy ${orderQty} Gmails`,
              amount: Number(json.amount || gwOrder.amount),
              status: 'Paid',
              method: 'FamApp Gateway',
              gatewayOrderId: gwOrder.orderId,
              gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
              utrNumber: resolvedUtr,
              paymentSignature: json.paymentSignature ? String(json.paymentSignature) : undefined,
              paidAt: new Date().toLocaleString(),
            });
          }
          const err = await onSubmitBuyerOrder({
            qtyRequested: orderQty,
            utrNumber: resolvedUtr,
            screenshotDataUrl: '',
            gatewayOrderId: gwOrder.orderId,
            gatewayTxId: json.transactionId ? String(json.transactionId) : undefined,
            gatewayPaid: true,
            note: `Gateway Paid ₹${json.amount || gwOrder.amount} (${gwOrder.orderId})`,
          });
          if (!err) {
            onToast('Payment Verified ✅ Request Admin ke paas bhej di gayi hai!');
          }
        } else if (json.status === 'EXPIRED' || json.status === 'CANCELLED') {
          try {
            const rc = await fetch(`${cleanGatewayUrl}/api/orders/${encodeURIComponent(gwOrder.orderId)}/recheck`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ expectedAmount: gwOrder.amount }),
            });
            const rj = await rc.json();
            if (rj?.ok && rj?.paid) {
              setGwOrder((prev) =>
                prev ? { ...prev, status: 'PAID', transactionId: rj.transactionId, utr: rj.utr } : prev
              );
              return;
            }
          } catch {
            // ignore
          }
          if (onRecordPaymentTxn) {
            void onRecordPaymentTxn({
              id: `TXN-${gwOrder.orderId}`,
              userId: user.id,
              userName: user.name,
              userEmail: user.email,
              purpose: 'gmail_order',
              purposeLabel: `Buy ${orderQty} Gmails`,
              amount: gwOrder.amount,
              status: json.status === 'EXPIRED' ? 'Expired' : 'Cancelled',
              method: 'FamApp Gateway',
              gatewayOrderId: gwOrder.orderId,
              note: `Session ${json.status} — background verification still monitoring`,
            });
          }
        }
      } catch {
        // ignore transient poll error
      }
    };
    const timer = window.setInterval(poll, 4000);
    return () => window.clearInterval(timer);
  }, [gwOrder?.orderId, gwOrder?.status, cleanGatewayUrl, gwAutoSentId]);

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
    if (upgGwOrder?.status !== 'PAID') {
      onToast(`Pehle ₹${upgradeFee} Auto-Verify Gateway QR se pay ya UTR verify karein (Manual payment band hai).`);
      return;
    }
    setBusy(true);
    try {
      const resolvedUtr = String(upgGwOrder.utr || upgGwOrder.transactionId || upgGwOrder.orderId || upgUtr);
      const err = await onRequestUpgrade(c1, note.trim(), {
        feeAmount: upgGwOrder.amount ?? upgradeFee,
        utrNumber: resolvedUtr,
        gatewayOrderId: upgGwOrder.orderId,
        gatewayTxId: upgGwOrder.transactionId || undefined,
        gatewayPaid: true,
      });
      if (err) {
        onToast(err);
      } else {
        setPin1('');
        setPin2('');
        setNote('');
        setUpgUtr('');
      }
    } finally {
      setBusy(false);
    }
  };

  // 1. Not a Buyer yet -> One-Time ₹15 Buyer Upgrade Fee + Mandatory 12-Digit Auth Setup (No One-Time Admin OTP!)
  if (!buyerProfile || buyerProfile.status === 'Rejected' || buyerProfile.status === 'Revoked') {
    return (
      <div className="max-w-2xl mx-auto space-y-4">
        <div className="oe-theme-card rounded-2xl border border-emerald-400/35 bg-[#060d1b] p-6 space-y-5 text-white shadow-xl">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
                <ShoppingBag className="w-6 h-6 text-emerald-400" />
              </div>
              <div>
                <h2 className="font-display text-xl font-extrabold">
                  Upgrade to Verified Gmail Buyer
                </h2>
                <p className="text-xs text-slate-300 mt-1">
                  One-Time Upgrade Fee <strong>₹{upgradeFee}</strong> pay karein aur apna <strong>12-Digit Auth Code</strong> set karein. Admin approve karte hi Buyer Portal &amp; APK unlock ho jayega.
                </p>
              </div>
            </div>
            <span className="px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-extrabold">
              1-Time Fee: ₹{upgradeFee}
            </span>
          </div>

          {buyerProfile && (
            <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-400/40 text-xs text-rose-200 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 text-rose-400" />
              <span>
                Previous status: <strong>{buyerProfile.status}</strong>
                {buyerProfile.note ? ` — ${buyerProfile.note}` : ''}
              </span>
            </div>
          )}

          <form onSubmit={handleUpgradeSubmit} className="space-y-4">
            {/* Step A: Razorpay-style ₹15 One-Time Upgrade Fee Checkout (QR reveals only after Pay Now click) */}
            <div className="oe-light-surface rounded-2xl overflow-hidden border border-slate-300 bg-[#f8fafc] text-slate-900 shadow-xl">
              <div className="bg-gradient-to-r from-[#072654] via-[#0c3572] to-[#12458f] text-white px-4 py-3.5 flex items-center justify-between">
                <div>
                  <div className="font-extrabold text-sm flex items-center gap-1.5">
                    One-Time Buyer Upgrade Fee
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/25 text-emerald-200 text-[10px] font-bold">
                      Trusted Checkout
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-sky-200">{upiId} • {payeeName}</div>
                </div>
                <div className="text-xl font-black">₹{upgGwOrder ? upgGwOrder.amount.toFixed(2) : upgradeFee}</div>
              </div>

              {!upgGwOrder ? (
                <div className="p-5 bg-white space-y-3.5 text-xs">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500">
                        Merchant UPI ID ({payeeName})
                      </div>
                      <div className="font-mono font-extrabold text-sm text-slate-900">{upiId}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(upiId);
                        onToast(`UPI ID copied: ${upiId}`);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-400 hover:bg-slate-100 text-slate-800 font-bold inline-flex items-center gap-1 cursor-pointer shadow-xs"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy
                    </button>
                  </div>
                  <div className="rounded-xl bg-blue-50/90 border border-blue-200 px-3.5 py-2.5 text-[#072654] font-semibold">
                    Pay ₹{upgradeFee} Now par click karein — aapka Live Auto-Verify UPI QR khulega (2 Min Timer • Cut karne par bhi background verify chalega).
                  </div>
                  {bgUpgradeSession && (
                    <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-amber-900">
                      <div className="font-bold">
                        🔄 Background Check Active: {bgUpgradeSession.orderId} (₹{bgUpgradeSession.amount})
                      </div>
                      <button
                        type="button"
                        onClick={() => void startUpgradeGatewaySession(false)}
                        className="px-3 py-1 rounded-lg bg-amber-600 text-white font-extrabold cursor-pointer"
                      >
                        Resume / Check QR
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={upgGwBusy || !liveGatewayActive}
                    onClick={() => void startUpgradeGatewaySession(false)}
                    className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#2b84ea] to-[#1d6cf5] hover:from-[#1d6cf5] hover:to-[#1558d6] disabled:opacity-55 text-white text-sm font-extrabold cursor-pointer shadow-md"
                  >
                    {upgGwBusy
                      ? 'Checking Active / Live ₹15 QR...'
                      : bgUpgradeSession
                      ? `Resume Active ₹15 QR / Verify (${bgUpgradeSession.orderId})`
                      : `Pay ₹${upgradeFee} Now (Open Live QR)`}
                  </button>
                </div>
              ) : (
                <div className="p-4 grid sm:grid-cols-12 gap-4 items-center bg-white text-xs">
                  <div className="sm:col-span-5 text-center space-y-2">
                    {upgQrUrl ? (
                      <div className="inline-block p-2 rounded-2xl border-2 border-sky-200 bg-white shadow-sm">
                        <img
                          src={upgQrUrl}
                          alt="₹15 Upgrade QR"
                          className="w-40 h-40 mx-auto"
                          style={{ imageRendering: 'pixelated' }}
                        />
                      </div>
                    ) : (
                      <div className="w-40 h-40 mx-auto rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 font-semibold">
                        Loading Live QR...
                      </div>
                    )}
                    <div className="text-[11px] font-bold text-slate-600">Scan via PhonePe / GPay / Paytm / FamApp</div>
                  </div>
                  <div className="sm:col-span-7 space-y-2.5">
                    {upgGwOrder.status === 'PAID' ? (
                      <div className="rounded-xl bg-emerald-50 border border-emerald-300 p-3 text-emerald-800 font-bold text-center">
                        ✅ ₹{upgGwOrder.amount} Fee Verified! ({upgGwOrder.orderId})
                      </div>
                    ) : (
                      <>
                        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800 font-bold text-center">
                          ⏳ Auto-Verify Active ({upgGwOrder.orderId} • {upgCountdown}) — Statement checking...
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <a
                            href={upgUriLive}
                            className="flex-1 py-2.5 px-3 rounded-lg bg-[#2b84ea] hover:bg-[#1d6cf5] text-white font-extrabold inline-flex items-center justify-center gap-1"
                          >
                            <ExternalLink className="w-3.5 h-3.5" /> Pay ₹{upgGwOrder.amount.toFixed(2)} in App
                          </a>
                          <button
                            type="button"
                            onClick={markUpgradeFailedManually}
                            className="py-2.5 px-3 rounded-lg bg-rose-50 border border-rose-300 text-rose-700 font-bold cursor-pointer"
                          >
                            Failed? Record
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setUpgGwOrder(null);
                              setUpgClaimError(null);
                              onToast(`QR closed — ${upgGwOrder.orderId} background me check hota rahega!`);
                            }}
                            className="py-2.5 px-3 rounded-lg bg-slate-100 border border-slate-300 text-slate-800 font-bold cursor-pointer"
                          >
                            Hide (Verify in Bg)
                          </button>
                        </div>
                        <div className="mt-1 pt-2 border-t border-slate-200 space-y-1.5">
                          <div className="text-[11px] font-bold text-amber-800">
                            Paid via QR, auto-verify nahi hua? UTR No. daalkar verify karein (1 UTR = 1 Use):
                          </div>
                          {upgClaimError && (
                            <div className="p-2 rounded bg-rose-50 border border-rose-300 text-rose-700 font-bold text-[11px]">
                              {upgClaimError}
                            </div>
                          )}
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              value={upgClaimUtr}
                              onChange={(e) => setUpgClaimUtr(e.target.value)}
                              placeholder="Enter 12-Digit UTR No."
                              className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 font-mono text-xs text-slate-900"
                            />
                            <button
                              type="button"
                              disabled={upgClaimBusy}
                              onClick={verifyUpgradeUtrViaServer}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold cursor-pointer"
                            >
                              {upgClaimBusy ? 'Checking...' : 'Verify UTR'}
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Step B: Mandatory 12-Digit Auth Code */}
            <div className="rounded-xl border border-indigo-400/30 bg-indigo-950/25 p-4 space-y-3">
              <div className="flex items-center gap-2 text-indigo-300 text-xs font-bold">
                <KeyRound className="w-4 h-4" />
                Set First-Time 12-Digit Buyer Security Code
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-200">Set 12-Digit Code</span>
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
              {busy ? 'Submitting Upgrade Request...' : `Submit Buyer Upgrade (₹${upgradeFee} Fee Paid)`}
            </button>
          </form>

          {onOpenPaymentsTab && (
            <button
              type="button"
              onClick={onOpenPaymentsTab}
              className="w-full py-2 rounded-lg border border-amber-400/35 bg-amber-950/20 text-amber-200 text-xs font-bold cursor-pointer"
            >
              Payment Debited / Failed? View My Transactions &amp; Raise Payment Complaint →
            </button>
          )}
        </div>
      </div>
    );
  }

  // 2. Pending Admin Approval -> Download link hidden! (No One-Time OTP Gate afterwards!)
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
          Aapka Buyer request Admin review me hai. Admin approve karte hi yahin par <strong>Buy Approved Gmails</strong> &amp; <strong>Buyer App Download</strong> seedha unlock ho jayega.
        </p>
        <div className="rounded-lg bg-[#030a17] border border-sky-400/20 p-3 text-xs space-y-1 text-left">
          <div>Status: <strong className="text-amber-400">Pending Admin Approval</strong></div>
          <div>
            Upgrade Fee (₹{buyerProfile.upgradeFeeAmount ?? upgradeFee}):{' '}
            <strong className="text-emerald-400">
              {buyerProfile.upgradeFeePaid ? 'Paid ✅' : 'Pending Verification'}
            </strong>
            {buyerProfile.upgradeUtr ? ` (UTR: ${buyerProfile.upgradeUtr})` : ''}
          </div>
          <div>12-Digit Auth: <strong className={buyerProfile.pinConfigured ? 'text-emerald-400' : 'text-amber-400'}>{buyerProfile.pinConfigured ? 'Configured ✅' : 'Set below before approval'}</strong></div>
          <div>Requested At: <span className="font-mono text-slate-300">{buyerProfile.requestedAt}</span></div>
        </div>
        {!buyerProfile.pinConfigured && (
          <div className="rounded-xl border border-indigo-400/35 bg-indigo-950/30 p-3.5 text-left space-y-2.5">
            <div className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
              <KeyRound className="w-4 h-4" /> Set Your 12-Digit Buyer Security Code (Payment Done ✅)
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              <input
                type="password"
                inputMode="numeric"
                maxLength={12}
                value={pin1}
                onChange={(e) => setPin1(e.target.value.replace(/\D/g, '').slice(0, 12))}
                placeholder="Enter 12-digit code"
                className="w-full h-9 px-3 rounded border border-indigo-400/35 bg-[#030a17] text-xs font-mono text-white"
              />
              <input
                type="password"
                inputMode="numeric"
                maxLength={12}
                value={pin2}
                onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 12))}
                placeholder="Confirm 12-digit code"
                className="w-full h-9 px-3 rounded border border-indigo-400/35 bg-[#030a17] text-xs font-mono text-white"
              />
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (!/^\d{12}$/.test(pin1) || pin1 !== pin2) {
                  onToast('Dono boxes me exact same 12-digit number (0-9) daalein.');
                  return;
                }
                setBusy(true);
                try {
                  const err = await onSetupPinFirstTime(pin1);
                  if (err) onToast(err);
                  else {
                    setPin1('');
                    setPin2('');
                  }
                } finally {
                  setBusy(false);
                }
              }}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
            >
              {busy ? 'Saving PIN...' : 'Save 12-Digit Code Now'}
            </button>
          </div>
        )}
        {onOpenPaymentsTab && (
          <button
            type="button"
            onClick={onOpenPaymentsTab}
            className="w-full py-2.5 rounded-lg bg-amber-600/25 hover:bg-amber-600/40 border border-amber-400/40 text-amber-200 text-xs font-bold cursor-pointer"
          >
            Check Payment Status / File Payment Complaint →
          </button>
        )}
      </div>
    );
  }

  // 3. Approved Buyer -> Directly Buying System (Qty + Payment + Screenshot) + Official Buyer APK Download (One-Time Admin Code removed!)
  const buyerApkUrl = `https://github.com/onlineearningcv/onlineearning/releases/download/latest-buyer-apk/${PORTAL_CONFIG.buyerApkFileName}`;
  const totalPayable = Math.max(0, Math.round(orderQty * unitPrice));

  return (
    <div className="max-w-3xl mx-auto space-y-6 text-white">
      {/* A. Official Buyer APK Download + Vault Lock Status */}
      <div className="oe-theme-card rounded-2xl border border-emerald-400/40 bg-[#060d1b] p-6 space-y-4 shadow-2xl">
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
              Neeche se Gmails select karke <strong>Pay Now</strong> par click karein — Live Auto-Verify UPI QR khul jayega. Payment verify hote hi Admin aapke <strong>Official Buyer APK</strong> vault me Gmails assign karega.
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

        <div className="grid sm:grid-cols-3 gap-2 text-[11px] bg-[#030a17] p-3.5 rounded-xl border border-indigo-400/25">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>1. Buyer APK me Email+Pass login</span>
          </div>
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
            <span>2. 12-Digit Auth {buyerProfile.pinConfigured ? '✅' : '(Set in App)'}</span>
          </div>
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-sky-400 shrink-0" />
            <span>3. 1-Time Live Face Capture</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <a
            href={buyerApkUrl}
            download={PORTAL_CONFIG.buyerApkFileName}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 min-w-[240px] py-3 px-5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-lg"
          >
            <Download className="w-5 h-5" />
            Download Official Buyer APK ({PORTAL_CONFIG.buyerApkVersion})
          </a>
          <div className="text-xs text-slate-300 bg-[#030a17] px-3.5 py-2.5 rounded-xl border border-sky-400/20">
            Vault Gmails Ready: <strong className="text-emerald-300">{buyerProfile.assignedCount ?? 0}</strong>
            {buyerProfile.maxQuota && buyerProfile.maxQuota > 0
              ? ` / Quota ${buyerProfile.maxQuota}`
              : ''}
          </div>
        </div>
      </div>

      {/* B. Buyer Buying System: Choose Qty -> Pay Now -> Live Auto-Verify QR + UTR */}
      <div className="oe-theme-card rounded-2xl border border-sky-400/35 bg-[#060d1b] p-6 space-y-5 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/20 pb-3">
          <div>
            <h3 className="text-lg font-extrabold text-white flex items-center gap-2">
              <IndianRupee className="w-5 h-5 text-sky-400" />
              Buy Approved Gmails (Instant Auto-Verify Checkout)
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Quantity select karein aur <strong>Pay Now</strong> click karke Live UPI QR kholein — Auto-Verify hote hi order Admin ke paas jayega.
            </p>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-xs font-extrabold">
            Rate: ₹{unitPrice} / Gmail
          </div>
        </div>

        <div className="space-y-4">
          {/* 1. Choose No. of Gmails */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-200 block">
              Step 1: Choose No. of Approved Gmails (Min {minQty} • Max {maxQty})
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {[1, 2, 5, 10, 25, 50, 100, 200]
                .filter((q) => q >= minQty && q <= maxQty)
                .map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setOrderQty(q);
                      if (gwOrder?.status !== 'PAID') {
                        setGwOrder(null);
                        setOrderClaimError(null);
                      }
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                      orderQty === q
                        ? 'bg-sky-600 border-sky-400 text-white shadow-sm'
                        : 'bg-[#030a17] border-sky-400/25 text-slate-200 hover:border-sky-400'
                    }`}
                  >
                    {q === 1 ? '1 Gmail' : `${q} Gmails`} (₹{q * unitPrice})
                  </button>
                ))}
              <input
                type="number"
                min={minQty}
                max={maxQty}
                value={orderQty}
                onChange={(e) => {
                  setOrderQty(Math.max(1, Number(e.target.value) || minQty));
                  if (gwOrder?.status !== 'PAID') {
                    setGwOrder(null);
                    setOrderClaimError(null);
                  }
                }}
                className="w-24 px-3 py-1.5 rounded-lg border border-sky-400/35 bg-[#030a17] text-white font-mono text-xs"
              />
            </div>
          </div>

          {/* 2. Razorpay-Style Trusted Checkout Box (High-Contrast Light Card + Pay Now triggers QR) */}
          <div className="oe-light-surface rounded-2xl overflow-hidden border border-slate-300 bg-[#f8fafc] text-slate-900 shadow-2xl">
            <div className="bg-gradient-to-r from-[#072654] via-[#0c3572] to-[#12458f] text-white px-5 py-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white text-[#072654] font-black text-sm flex items-center justify-center shadow">
                  OE
                </div>
                <div>
                  <div className="font-extrabold text-sm flex items-center gap-2">
                    Online Earning Store
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-300/30 text-emerald-100 text-[10px] font-bold">
                      Trusted Checkout
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-sky-100/95">{upiId} • {payeeName}</div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-2xl font-black tracking-tight">₹{gwOrder ? gwOrder.amount.toFixed(2) : totalPayable}</div>
                <div className="text-[11px] text-sky-100 font-semibold">
                  {orderQty === 1 ? '1 Approved Gmail' : `${orderQty} Approved Gmails`} × ₹{unitPrice}
                </div>
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              {!gwOrder ? (
                <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 px-4 py-3 rounded-xl border border-slate-200">
                    <div>
                      <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
                        Merchant UPI ID ({payeeName})
                      </div>
                      <div className="font-mono font-extrabold text-sm text-slate-900 mt-0.5">{upiId}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(upiId);
                        onToast(`UPI ID copied: ${upiId}`);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-400 hover:bg-slate-100 text-slate-800 font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-xs text-xs"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy
                    </button>
                  </div>

                  {buyerStoreConfig?.bankDetails ? (
                    <div className="bg-slate-50 px-4 py-3 rounded-xl border border-slate-200 text-slate-800 text-xs font-medium whitespace-pre-line">
                      {buyerStoreConfig.bankDetails}
                    </div>
                  ) : (
                    <div className="bg-blue-50 px-4 py-3 rounded-xl border border-blue-200 text-[#072654] text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {buyerStoreConfig?.paymentNote && !/upload screenshot/i.test(buyerStoreConfig.paymentNote)
                          ? buyerStoreConfig.paymentNote
                          : 'Click "Pay Now" below to reveal your Live Auto-Verify UPI QR & verify payment automatically.'}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="px-2 py-0.5 rounded-full bg-[#5f259f]/15 text-[#5f259f] text-[10px] font-extrabold">PhonePe</span>
                        <span className="px-2 py-0.5 rounded-full bg-blue-600/15 text-blue-800 text-[10px] font-extrabold">GPay</span>
                        <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-800 text-[10px] font-extrabold">Paytm</span>
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-800 text-[10px] font-extrabold">FamApp</span>
                      </div>
                    </div>
                  )}

                  {bgOrderSession && (
                    <div className="rounded-xl bg-amber-50 border border-amber-300 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-amber-900 text-xs">
                      <div>
                        <div className="font-extrabold">
                          🔄 Background Verification Running: {bgOrderSession.orderId} (₹{bgOrderSession.amount})
                        </div>
                        <div className="text-[11px] font-semibold">
                          Agar aapne payment kar diya hai to naya QR na banayein — pehle Check/Resume karein.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void startLiveGatewayCheckout(false)}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-extrabold cursor-pointer"
                      >
                        Resume &amp; Verify QR
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={gwBusy || !liveGatewayActive}
                    onClick={() => void startLiveGatewayCheckout(false)}
                    className="w-full py-3.5 px-5 rounded-xl bg-gradient-to-r from-[#2b84ea] to-[#1d6cf5] hover:from-[#1d6cf5] hover:to-[#1558d6] disabled:opacity-55 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {gwBusy
                      ? 'Checking Active / Live QR...'
                      : bgOrderSession && Math.abs(bgOrderSession.baseAmount - totalPayable) < 0.01
                      ? `Resume Active ₹${bgOrderSession.amount} QR (${bgOrderSession.orderId})`
                      : `Pay ₹${totalPayable} Now (Open Live UPI QR)`}
                  </button>
                </div>
              ) : (
                <div className="grid sm:grid-cols-12 gap-5 items-center bg-white rounded-xl border border-slate-200 p-4 sm:p-5 shadow-xs">
                  <div className="sm:col-span-5 text-center space-y-2.5">
                    {checkoutQrUrl ? (
                      <div className="inline-block p-2.5 rounded-2xl border-2 border-sky-200 bg-white shadow-sm">
                        <img
                          src={checkoutQrUrl}
                          alt="UPI Checkout QR"
                          className="w-44 h-44 mx-auto"
                          style={{ imageRendering: 'pixelated' }}
                        />
                      </div>
                    ) : (
                      <div className="w-44 h-44 mx-auto rounded-xl bg-slate-100 flex items-center justify-center text-xs text-slate-600 font-semibold">
                        Loading Live QR...
                      </div>
                    )}
                    <div className="flex items-center justify-center flex-wrap gap-1">
                      <span className="px-2 py-0.5 rounded-full bg-[#5f259f]/15 text-[#5f259f] text-[10px] font-extrabold">PhonePe</span>
                      <span className="px-2 py-0.5 rounded-full bg-blue-600/15 text-blue-800 text-[10px] font-extrabold">GPay</span>
                      <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-800 text-[10px] font-extrabold">Paytm</span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-800 text-[10px] font-extrabold">FamApp</span>
                    </div>
                  </div>

                  <div className="sm:col-span-7 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2 bg-slate-50 px-3 py-2.5 rounded-lg border border-slate-200">
                      <div>
                        <div className="text-[10px] font-bold uppercase text-slate-500">Merchant UPI ID ({payeeName})</div>
                        <div className="font-mono font-extrabold text-slate-900">{upiId}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(upiId);
                          onToast(`UPI ID copied: ${upiId}`);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white border border-slate-400 hover:bg-slate-100 text-slate-800 font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copy
                      </button>
                    </div>

                    {gwOrder.status === 'PAID' ? (
                      <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-3.5 py-3 text-emerald-800 font-bold text-center">
                        ✅ Payment Auto-Verified ({gwOrder.orderId})! Request Admin ke paas ja chuki hai — Admin verify karke aapko Gmails assign karega.
                      </div>
                    ) : (
                      <>
                        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800 font-bold text-center">
                          ⏳ Live QR Active ({gwOrder.orderId} • {gwCountdown}) — Auto-Checking every 4s...
                        </div>

                        <a
                          href={upiUriLive}
                          className="w-full py-3 rounded-xl bg-[#2b84ea] hover:bg-[#1d6cf5] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-md"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Open UPI App &amp; Pay ₹{gwOrder.amount.toFixed(2)}
                        </a>

                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setGwOrder(null);
                              setOrderClaimError(null);
                              onToast(`QR closed — ${gwOrder.orderId} background me verify hota rahega!`);
                            }}
                            className="flex-1 py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-xs font-bold cursor-pointer"
                          >
                            Hide (Verify in Bg)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              removePendingGatewaySession(gwOrder.orderId);
                              void startLiveGatewayCheckout(true);
                            }}
                            className="py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold cursor-pointer"
                            title="Sirf tab click karein agar aapne upar wale QR par payment nahi kiya hai"
                          >
                            New QR (Unpaid)
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (onRecordPaymentTxn) {
                                await onRecordPaymentTxn({
                                  id: `TXN-${gwOrder.orderId}`,
                                  userId: user.id,
                                  userName: user.name,
                                  userEmail: user.email,
                                  purpose: 'gmail_order',
                                  purposeLabel: `Buy ${orderQty} Gmails`,
                                  amount: gwOrder.amount,
                                  status: 'Failed',
                                  method: 'FamApp Gateway',
                                  gatewayOrderId: gwOrder.orderId,
                                  note: 'User marked payment failed / debited issue',
                                });
                              }
                              setGwOrder(null);
                              onToast('Failed payment record save ho gaya!');
                              onOpenPaymentsTab?.();
                            }}
                            className="flex-1 py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-700 text-xs font-bold cursor-pointer"
                          >
                            Failed? Complain
                          </button>
                        </div>

                        <div className="mt-1 pt-2.5 border-t border-slate-200 space-y-1.5">
                          <div className="text-[11px] font-bold text-amber-800">
                            Paid via QR, auto-verify nahi hua? UTR No. daalkar verify karein (1 UTR = 1 Use Anti-Fraud):
                          </div>
                          {orderClaimError && (
                            <div className="p-2 rounded bg-rose-50 border border-rose-300 text-rose-700 font-bold text-[11px]">
                              {orderClaimError}
                            </div>
                          )}
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              value={orderClaimUtr}
                              onChange={(e) => setOrderClaimUtr(e.target.value)}
                              placeholder="Enter 12-Digit UTR / TXN ID"
                              className="flex-1 px-2.5 py-2 rounded-lg border border-slate-300 bg-slate-50 font-mono text-xs text-slate-900"
                            />
                            <button
                              type="button"
                              disabled={orderClaimBusy}
                              onClick={verifyOrderUtrViaServer}
                              className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold cursor-pointer"
                            >
                              {orderClaimBusy ? 'Verifying...' : 'Verify UTR'}
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="bg-slate-100 border-t border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700 font-semibold">
              <span className="text-slate-700 font-bold">🔒 Auto-Verify UPI Gateway + Anti-Fraud UTR Lock</span>
              <span className="font-extrabold text-[#072654]">Manual Payment Disabled • Instant Verify</span>
            </div>
          </div>
        </div>
      </div>

      {/* C. Buyer Purchase Orders Status */}
      <div className="oe-theme-card rounded-2xl border border-sky-400/25 bg-[#060d1b] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            <Lock className="w-4 h-4 text-emerald-400" />
            My Gmail Purchase Orders ({buyerOrders.length})
          </h3>
          <div className="flex items-center gap-2">
            {onOpenPaymentsTab && (
              <button
                type="button"
                onClick={onOpenPaymentsTab}
                className="px-3 py-1.5 rounded-lg bg-amber-600/25 hover:bg-amber-600/40 border border-amber-400/40 text-amber-200 text-[11px] font-bold cursor-pointer"
              >
                All Transactions &amp; Payment Complaints →
              </button>
            )}
            <span className="text-[11px] text-slate-400 hidden sm:inline">Approved orders appear inside Buyer APK Vault</span>
          </div>
        </div>

        {buyerOrders.length === 0 ? (
          <div className="p-5 text-center text-xs text-slate-400 bg-[#030a17] rounded-xl border border-slate-800">
            Abhi aapne koi Gmail buy order submit nahi kiya hai.
          </div>
        ) : (
          <div className="space-y-2.5">
            {buyerOrders.map((ord) => (
              <div
                key={ord.id}
                className="p-3 rounded-xl bg-[#030a17] border border-sky-400/20 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-3">
                  {(ord.screenshotDataUrl?.startsWith('data:image') || ord.screenshotDataUrl?.startsWith('http')) ? (
                    <img
                      src={ord.screenshotDataUrl}
                      alt="Order Proof"
                      className="w-12 h-12 rounded object-cover border border-slate-700 shrink-0"
                    />
                  ) : null}
                  <div className="space-y-0.5">
                    <div className="font-bold text-white">
                      {ord.qtyRequested} Gmails • <span className="text-emerald-400">₹{ord.totalPaidInr}</span>
                    </div>
                    <div className="text-[11px] text-sky-300 font-mono">
                      UTR: {ord.utrNumber} • {ord.id}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {ord.createdAt}
                      {ord.adminRemark ? ` • ${ord.adminRemark}` : ''}
                    </div>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
                    ord.status === 'Approved'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                      : ord.status === 'Rejected'
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                  }`}
                >
                  {ord.status === 'Approved'
                    ? `Approved ✅ (${ord.assignedCount ?? ord.qtyRequested} Assigned)`
                    : ord.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
