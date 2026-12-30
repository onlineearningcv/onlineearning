export interface PendingGatewaySession {
  orderId: string;
  userId: string;
  userName: string;
  userEmail: string;
  purpose: 'buyer_upgrade' | 'gmail_order';
  purposeLabel: string;
  baseAmount: number;
  amount: number;
  qtyRequested?: number;
  upiLink: string;
  expiresAt?: string;
  createdAtMs: number;
  gatewayUrl: string;
  status: string;
  paymentSignature?: string;
  lastRecheckMs?: number;
}

const LS_PENDING_GW_SESSIONS = 'oe_pending_gw_sessions_v1';
const LS_FULFILLED_GW_ORDERS = 'oe_fulfilled_gw_orders_v1';
const MAX_SESSION_WATCH_MS = 20 * 60 * 1000;

export function dispatchGatewaySessionsChanged(): void {
  try {
    window.dispatchEvent(new CustomEvent('oe-gw-sessions-changed'));
  } catch {
    // ignore SSR
  }
}

export function isGatewayOrderFulfilled(orderId: string): boolean {
  if (!orderId) return false;
  try {
    const raw = localStorage.getItem(LS_FULFILLED_GW_ORDERS);
    const list: string[] = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) && list.includes(orderId);
  } catch {
    return false;
  }
}

export function markGatewayOrderFulfilled(orderId: string): void {
  if (!orderId) return;
  try {
    const raw = localStorage.getItem(LS_FULFILLED_GW_ORDERS);
    const list: string[] = raw ? JSON.parse(raw) : [];
    const next = Array.isArray(list) ? [...new Set([...list, orderId])].slice(-120) : [orderId];
    localStorage.setItem(LS_FULFILLED_GW_ORDERS, JSON.stringify(next));
  } catch {
    // ignore
  }
  removePendingGatewaySession(orderId);
}

export function loadAllPendingGatewaySessions(): PendingGatewaySession[] {
  try {
    const raw = localStorage.getItem(LS_PENDING_GW_SESSIONS);
    const parsed: PendingGatewaySession[] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    const fresh = parsed.filter(
      (s) =>
        s &&
        s.orderId &&
        now - Number(s.createdAtMs || 0) <= MAX_SESSION_WATCH_MS &&
        !isGatewayOrderFulfilled(s.orderId)
    );
    if (fresh.length !== parsed.length) {
      localStorage.setItem(LS_PENDING_GW_SESSIONS, JSON.stringify(fresh));
    }
    return fresh;
  } catch {
    return [];
  }
}

export function loadPendingGatewaySessionsForUser(userId: string): PendingGatewaySession[] {
  if (!userId) return [];
  return loadAllPendingGatewaySessions().filter((s) => s.userId === userId);
}

export function savePendingGatewaySession(sess: PendingGatewaySession): void {
  if (!sess?.orderId) return;
  try {
    const all = loadAllPendingGatewaySessions().filter((s) => s.orderId !== sess.orderId);
    all.unshift(sess);
    localStorage.setItem(LS_PENDING_GW_SESSIONS, JSON.stringify(all.slice(0, 20)));
    dispatchGatewaySessionsChanged();
  } catch {
    // ignore
  }
}

export function removePendingGatewaySession(orderId: string): void {
  if (!orderId) return;
  try {
    const all = loadAllPendingGatewaySessions().filter((s) => s.orderId !== orderId);
    localStorage.setItem(LS_PENDING_GW_SESSIONS, JSON.stringify(all));
    dispatchGatewaySessionsChanged();
  } catch {
    // ignore
  }
}

export function findRecentMatchingGatewaySession(
  userId: string,
  purpose: 'buyer_upgrade' | 'gmail_order',
  baseAmount: number
): PendingGatewaySession | null {
  const target = Math.round(Number(baseAmount || 0) * 100) / 100;
  const now = Date.now();
  return (
    loadPendingGatewaySessionsForUser(userId).find(
      (s) =>
        s.purpose === purpose &&
        Math.abs(Number(s.baseAmount || 0) - target) < 0.01 &&
        now - Number(s.createdAtMs || 0) <= 10 * 60 * 1000
    ) || null
  );
}
