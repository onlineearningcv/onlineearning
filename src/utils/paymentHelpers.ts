import type { ComplaintTicket, PaymentTransactionRecord, PaymentTxnStatus } from '../types';

export type PaymentCategoryBucket = 'paid' | 'pending' | 'failed' | 'reversed';

export function classifyPaymentStatus(status: string): PaymentCategoryBucket {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'paid' || s === 'approved' || s === 'success') return 'paid';
  if (s === 'reversed' || s === 'refunded' || s === 'chargeback') return 'reversed';
  if (s === 'failed' || s === 'expired' || s === 'cancelled' || s === 'rejected') return 'failed';
  return 'pending';
}

export function isReversedOrRefunded(status: string): boolean {
  return classifyPaymentStatus(status) === 'reversed';
}

export function buildLocalPaymentReceipt(
  tx: PaymentTransactionRecord,
  options?: { upiId?: string; merchantName?: string }
) {
  const bucket = classifyPaymentStatus(tx.status);
  return {
    receiptId: `RCPT-${tx.gatewayOrderId || tx.id}`,
    orderId: tx.gatewayOrderId || tx.id,
    transactionId: tx.gatewayTxId || tx.id,
    utr: tx.utrNumber || 'Not Assigned',
    status: tx.status,
    bucket,
    purposeLabel: tx.purposeLabel,
    amount: Number(tx.amount || 0),
    method: tx.method || 'FamApp UPI',
    merchantName: options?.merchantName || 'Sunny121521',
    upiId: options?.upiId || '8544253547@fam',
    createdAt: tx.createdAt,
    paidAt: tx.paidAt || null,
    note: tx.note || '',
    paymentSignature: tx.paymentSignature || null,
    signaturePresent: Boolean(tx.paymentSignature),
  };
}

export function validatePaymentComplaintDraft(input: {
  reason: string;
  otherReasonText?: string;
  message: string;
  amount: number;
}): string | null {
  if (!input.reason || !input.reason.trim()) {
    return 'Please select a payment issue reason.';
  }
  if (input.reason.startsWith('Other') && (!input.otherReasonText || input.otherReasonText.trim().length < 3)) {
    return 'Please specify your Other Reason (at least 3 characters).';
  }
  if (!input.message || input.message.trim().length < 6) {
    return 'Please explain your payment problem in at least 6 characters.';
  }
  if (!Number.isFinite(Number(input.amount)) || Number(input.amount) < 0) {
    return 'Enter a valid non-negative payment amount.';
  }
  return null;
}

export function getComplaintTimelineStep(ticket: ComplaintTicket): 1 | 2 | 3 {
  if (ticket.status === 'Resolved') return 3;
  if (ticket.reply || ticket.resolutionAction) return 2;
  return 1;
}

export function formatTxnStatusBadge(status: PaymentTxnStatus | string): {
  label: string;
  tone: PaymentCategoryBucket;
} {
  const bucket = classifyPaymentStatus(status);
  if (bucket === 'paid') return { label: 'Paid', tone: 'paid' };
  if (bucket === 'reversed') return { label: status === 'Refunded' ? 'Refunded' : 'Reversed', tone: 'reversed' };
  if (bucket === 'failed') return { label: String(status || 'Failed'), tone: 'failed' };
  return { label: 'Pending', tone: 'pending' };
}
