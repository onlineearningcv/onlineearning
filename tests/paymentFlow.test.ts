import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { calcWithdrawalTaxBreakdown } from '../src/data/indianBanks';
import type { ComplaintTicket, PaymentTransactionRecord } from '../src/types';
import {
  buildLocalPaymentReceipt,
  classifyPaymentStatus,
  getComplaintTimelineStep,
  validatePaymentComplaintDraft,
} from '../src/utils/paymentHelpers';
import { parseFamEvent } from '../server/parser.mjs';

test('FamApp parser accurately separates CREDIT, REVERSAL/REFUND, and FAILED notifications', () => {
  const credit = parseFamEvent({
    title: 'FamPay Alert',
    text: 'You received ₹25.00 from Rahul Kumar via UPI Ref No 612345678901 FAM_AABBCC11',
  });
  assert.equal(credit?.eventType, 'CREDIT');
  assert.equal(credit?.amount, 25);
  assert.equal(credit?.utr, '612345678901');
  assert.equal(credit?.orderIdHint, 'FAM_AABBCC11');

  const reversal = parseFamEvent({
    title: 'Transaction Reversed',
    text: 'Payment of ₹25.00 for FAM_AABBCC11 UTR 612345678901 was reversed and refunded to sender.',
  });
  assert.equal(reversal?.eventType, 'REVERSAL');
  assert.equal(reversal?.amount, 25);
  assert.equal(reversal?.orderIdHint, 'FAM_AABBCC11');

  const failed = parseFamEvent({
    title: 'FamApp UPI',
    text: 'Payment failed for order FAM_11223344 amount ₹15.00 declined by issuer bank',
  });
  assert.equal(failed?.eventType, 'FAILED');
  assert.equal(failed?.orderIdHint, 'FAM_11223344');
});

test('End-to-end FamPay gateway lifecycle: PENDING -> PAID -> Receipt -> Recovery -> REVERSED -> FAILED -> Anti-Fraud UTR', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-pay-test-'));
  process.env.GATEWAY_DATA_DIR = tmpDir;
  process.env.OE_NO_LISTEN = '1';
  process.env.API_KEY = 'test-gateway-key';
  process.env.PAYMENT_HMAC_SECRET = 'test-hmac-secret-v1';

  const { gatewayApp } = await import('../server/index.mjs');
  const server = gatewayApp.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

  try {
    // 1. Create Checkout Session -> PENDING
    const createRes = await fetch(`${baseUrl}/api/checkout/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: 25,
        note: 'Buy 1 Gmail',
        uniquePaise: true,
        metadata: { userId: 'U_TEST_1', purpose: 'gmail_order' },
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      ok: boolean;
      order: { orderId: string; amount: number; status: string };
    };
    assert.equal(created.order.status, 'PENDING');
    const orderId = created.order.orderId;
    const exactAmt = created.order.amount;

    // 2. Incoming FamPay Webhook Credit matches Order -> PAID + Signed Receipt
    const webhookRes = await fetch(`${baseUrl}/api/webhook/notification`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': 'test-gateway-key',
      },
      body: JSON.stringify({
        title: 'FamApp Credit',
        text: `Received Rs.${exactAmt} from Ankit via UPI Ref 789012345678 ${orderId}`,
      }),
    });
    const whJson = (await webhookRes.json()) as {
      ok: boolean;
      matched: boolean;
      orderId: string;
      paymentSignature: string;
    };
    assert.equal(whJson.ok, true);
    assert.equal(whJson.matched, true);
    assert.equal(whJson.orderId, orderId);
    assert.ok(whJson.paymentSignature && whJson.paymentSignature.length === 64);

    // 3. Structured Receipt Endpoint returns Paid Receipt with HMAC Verification
    const rcptRes = await fetch(`${baseUrl}/api/orders/${orderId}/receipt`);
    assert.equal(rcptRes.status, 200);
    const rcptJson = (await rcptRes.json()) as {
      ok: boolean;
      receipt: {
        receiptId: string;
        status: string;
        paid: boolean;
        utr: string;
        transactionId: string;
        paymentSignature: string;
        signatureVerified: boolean;
      };
    };
    assert.equal(rcptJson.receipt.status, 'PAID');
    assert.equal(rcptJson.receipt.paid, true);
    assert.equal(rcptJson.receipt.utr, '789012345678');
    assert.equal(rcptJson.receipt.signatureVerified, true);

    // 4. Simulate Render storage wipe -> Cryptographic HMAC recovery STILL works for valid sig, rejects tampered sig
    fs.writeFileSync(
      path.join(tmpDir, 'db.json'),
      JSON.stringify({ orders: [], transactions: [], processedEmailIds: [], usedUtrs: [] })
    );
    const recoveredRes = await fetch(
      `${baseUrl}/api/orders/${orderId}/receipt?amount=${exactAmt}&utr=${rcptJson.receipt.utr}&txId=${rcptJson.receipt.transactionId}&sig=${rcptJson.receipt.paymentSignature}`
    );
    assert.equal(recoveredRes.status, 200);
    const recoveredJson = (await recoveredRes.json()) as {
      ok: boolean;
      receipt: { status: string; recoveredFromSignedRecord: boolean };
    };
    assert.equal(recoveredJson.receipt.status, 'PAID');
    assert.equal(recoveredJson.receipt.recoveredFromSignedRecord, true);

    const forgedRes = await fetch(
      `${baseUrl}/api/orders/${orderId}/receipt?amount=${exactAmt}&utr=${rcptJson.receipt.utr}&txId=${rcptJson.receipt.transactionId}&sig=0000deadbeef`
    );
    assert.equal(forgedRes.status, 404);

    // 5. Re-create order + test Duplicate UTR block (409) & Reversal + Failed states
    const o2Res = await fetch(`${baseUrl}/api/checkout/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: 25,
        note: 'Second Order',
        uniquePaise: true,
        metadata: { userId: 'U_TEST_2', purpose: 'gmail_order' },
      }),
    });
    const o2Json = (await o2Res.json()) as { order: { orderId: string; amount: number } };
    await fetch(`${baseUrl}/api/webhook/notification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': 'test-gateway-key' },
      body: JSON.stringify({
        title: 'FamApp Credit',
        text: `Received Rs.${o2Json.order.amount} via UPI Ref 999888777666 ${o2Json.order.orderId}`,
      }),
    });

    // Double-spend UTR check on 3rd order
    const o3Res = await fetch(`${baseUrl}/api/checkout/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: 25,
        uniquePaise: true,
        metadata: { userId: 'U_TEST_3', purpose: 'gmail_order' },
      }),
    });
    const o3Json = (await o3Res.json()) as { order: { orderId: string } };
    const dupUtrRes = await fetch(`${baseUrl}/api/orders/${o3Json.order.orderId}/claim-utr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ utr: '999888777666' }),
    });
    assert.equal(dupUtrRes.status, 409);

    // Reversal notification marks PAID order REVERSED
    const revWh = await fetch(`${baseUrl}/api/webhook/notification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': 'test-gateway-key' },
      body: JSON.stringify({
        title: 'FamApp Reversal',
        text: `Payment reversed ₹${o2Json.order.amount} for ${o2Json.order.orderId} UTR 999888777666`,
      }),
    });
    const revJson = (await revWh.json()) as { ok: boolean; eventType: string; matched: boolean };
    assert.equal(revJson.eventType, 'REVERSAL');
    assert.equal(revJson.matched, true);

    const revOrderRes = await fetch(`${baseUrl}/api/orders/${o2Json.order.orderId}`);
    const revOrderJson = (await revOrderRes.json()) as { status: string; reversed: boolean };
    assert.equal(revOrderJson.status, 'REVERSED');
    assert.equal(revOrderJson.reversed, true);

    // Failed webhook transitions PENDING order -> FAILED
    const failWh = await fetch(`${baseUrl}/api/webhook/notification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': 'test-gateway-key' },
      body: JSON.stringify({
        title: 'FamApp Payment Failed',
        text: `Transaction failed for ${o3Json.order.orderId} ₹25 declined`,
      }),
    });
    const failJson = (await failWh.json()) as { eventType: string; status: string };
    assert.equal(failJson.eventType, 'FAILED');
    assert.equal(failJson.status, 'FAILED');
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Wallet updates enforce 25% withdrawal tax breakdown accurately', () => {
  const b25 = calcWithdrawalTaxBreakdown(25);
  assert.equal(b25.netPayout, 25);
  assert.equal(b25.taxAmount, 6.25);
  assert.equal(b25.totalWalletDebit, 31.25);

  const b100 = calcWithdrawalTaxBreakdown(100);
  assert.equal(b100.taxAmount, 25);
  assert.equal(b100.totalWalletDebit, 125);
});

test('Payment status classification, local receipts & complaint submission validation', () => {
  assert.equal(classifyPaymentStatus('Paid'), 'paid');
  assert.equal(classifyPaymentStatus('Pending'), 'pending');
  assert.equal(classifyPaymentStatus('Expired'), 'failed');
  assert.equal(classifyPaymentStatus('Reversed'), 'reversed');
  assert.equal(classifyPaymentStatus('Refunded'), 'reversed');

  const tx: PaymentTransactionRecord = {
    id: 'TXN-FAM_TEST0001',
    userId: 'UID_1',
    userName: 'Sunny',
    userEmail: 'sunny@example.com',
    purpose: 'mobile_recharge',
    purposeLabel: 'Jio Recharge ₹299',
    amount: 299.03,
    status: 'Reversed',
    method: 'FamApp Gateway',
    gatewayOrderId: 'FAM_TEST0001',
    utrNumber: '612345678901',
    createdAt: '31 Dec 2026',
    updatedAtMs: Date.now(),
  };
  const rcpt = buildLocalPaymentReceipt(tx);
  assert.equal(rcpt.bucket, 'reversed');
  assert.equal(rcpt.receiptId, 'RCPT-FAM_TEST0001');

  // Complaint draft validation
  const badDraft = validatePaymentComplaintDraft({
    reason: 'Other (Specify Reason Below)',
    otherReasonText: 'x',
    message: 'short',
    amount: 25,
  });
  assert.ok(badDraft);

  const okDraft = validatePaymentComplaintDraft({
    reason: 'Amount Debited from Bank, Payment Failed',
    message: 'Money debited via FamApp at 10:15 AM, UTR 612345678901.',
    amount: 299.03,
  });
  assert.equal(okDraft, null);

  const ticketOpen: ComplaintTicket = {
    id: 'CMP-1',
    userId: 'UID_1',
    userName: 'Sunny',
    category: 'Payment Dispute',
    subject: 'Missing credit',
    message: 'Paid ₹299',
    status: 'Open',
    createdAt: '31 Dec 2026',
  };
  assert.equal(getComplaintTimelineStep(ticketOpen), 1);
  assert.equal(
    getComplaintTimelineStep({ ...ticketOpen, reply: 'Investigating with bank' }),
    2
  );
  assert.equal(
    getComplaintTimelineStep({ ...ticketOpen, status: 'Resolved', reply: 'Refund settled' }),
    3
  );
});
