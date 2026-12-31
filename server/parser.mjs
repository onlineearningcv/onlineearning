/**
 * Parses incoming Android notification or email text from FamApp (FamPay) or Indian UPI alerts.
 * Supports incoming CREDIT alerts, REVERSAL/REFUND alerts, and explicit FAILED/DECLINED alerts.
 */

function extractAmount(combined) {
  const amountMatch = combined.match(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i);
  if (!amountMatch) return null;
  const amount = parseFloat(amountMatch[1].replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100) / 100;
}

function extractUtrs(combined) {
  const utrMatches = Array.from(
    combined.matchAll(
      /(?:utr|rrn|upi\s*ref(?:\s*no\.?)?|ref(?:\s*no\.?)?|txn(?:\s*id)?|transaction\s*id)[:\s#-]*([A-Za-z0-9]{6,28})/gi
    )
  ).map((m) => m[1].trim().toUpperCase());

  const numeric12 = Array.from(combined.matchAll(/\b(\d{12})\b/g)).map((m) => m[1]);
  const altUtrs = Array.from(new Set([...utrMatches, ...numeric12]));
  const numericPreferred = altUtrs.find((u) => /^\d{10,16}$/.test(u));
  const utr = numericPreferred || altUtrs[0] || null;
  return { utr, altUtrs };
}

function extractOrderHint(combined) {
  const m = combined.toUpperCase().match(/FAM_[A-F0-9]{8}/);
  return m ? m[0] : null;
}

export function parseFamEvent({ title = '', text = '' }) {
  const combined = `${title} ${text}`.replace(/\s+/g, ' ').trim();
  if (!combined) return null;

  const lower = combined.toLowerCase();

  const ignoreNoise = ['one time password', 'verification code', 'your otp'];
  if (ignoreNoise.some((kw) => lower.includes(kw))) {
    return null;
  }

  const reversalKeywords = [
    'reversed',
    'reversal',
    'refunded',
    'refund processed',
    'refund initiated',
    'chargeback',
    'returned to',
    'credited back to',
  ];

  if (reversalKeywords.some((kw) => lower.includes(kw))) {
    const amount = extractAmount(combined);
    const { utr, altUtrs } = extractUtrs(combined);
    const orderIdHint = extractOrderHint(combined);
    if (!amount && !utr && !orderIdHint) return null;
    return {
      eventType: 'REVERSAL',
      isCredit: false,
      amount: amount || 0,
      sender: null,
      utr,
      altUtrs,
      orderIdHint,
      reason: combined.slice(0, 180),
      raw: combined,
    };
  }

  const failedKeywords = ['payment failed', 'txn failed', 'transaction failed', 'declined', 'failed'];
  if (failedKeywords.some((kw) => lower.includes(kw)) && !lower.includes('received') && !lower.includes('credited')) {
    const amount = extractAmount(combined);
    const { utr, altUtrs } = extractUtrs(combined);
    const orderIdHint = extractOrderHint(combined);
    if (!orderIdHint && !utr) return null;
    return {
      eventType: 'FAILED',
      isCredit: false,
      amount: amount || 0,
      sender: null,
      utr,
      altUtrs,
      orderIdHint,
      reason: combined.slice(0, 180),
      raw: combined,
    };
  }

  const creditKeywords = [
    'you have successfully received',
    'you received',
    'successfully received',
    'received',
    'credited to your',
    'credited',
    'sent you',
    'paid you',
    'added to your',
    'added to',
    'added ₹',
    'added rs',
    'got ₹',
    'got rs',
    'money received',
    'payment received',
    'upi credit',
    'credited with',
    'has paid you',
    'has sent you',
    'deposited',
    'successfully credited',
  ];

  // Strong outgoing debit check: only reject as debit when it is clearly an outgoing transfer,
  // never let footer words ("not debited", "requested", "paid to merchant") drop a genuine credit email.
  const strongCreditPhrases = [
    'you have successfully received',
    'you received',
    'successfully received',
    'money received',
    'payment received',
    'upi credit',
    'credited with',
    'credited to your',
    'has paid you',
    'has sent you',
    'successfully credited',
    'sent you',
    'paid you',
  ];
  const hasStrongCredit = strongCreditPhrases.some((kw) => lower.includes(kw));
  const explicitOutgoingDebit =
    /\b(?:you sent|you have sent|you paid|debited from your|your account.*debited|payment request from|is requesting ₹)\b/i.test(
      combined
    );
  const debitKeywords = ['you sent', 'paid to', 'debited', 'requested', 'requesting'];
  if (!hasStrongCredit && (explicitOutgoingDebit || debitKeywords.some((kw) => lower.includes(kw)))) {
    return null;
  }

  const isCredit = creditKeywords.some((kw) => lower.includes(kw));
  if (!isCredit) {
    return null;
  }

  const amount = extractAmount(combined);
  if (!amount) {
    return null;
  }

  const senderMatch = combined.match(
    /from\s+([A-Za-z0-9 ._-]{2,40}?)(?:\s+(?:on|via|for|utr|ref|rrn|upi)|[.!]|$)/i
  );
  const sender = senderMatch ? senderMatch[1].trim() : null;
  const { utr, altUtrs } = extractUtrs(combined);

  return {
    eventType: 'CREDIT',
    isCredit: true,
    amount,
    sender,
    utr,
    altUtrs,
    orderIdHint: extractOrderHint(combined),
    raw: combined,
  };
}

/**
 * Legacy helper returning only valid incoming credits (kept for compatibility).
 */
export function parseFamNotification({ title = '', text = '' }) {
  const ev = parseFamEvent({ title, text });
  if (!ev || ev.eventType !== 'CREDIT') return null;
  return {
    isCredit: true,
    amount: ev.amount,
    sender: ev.sender,
    utr: ev.utr,
    altUtrs: ev.altUtrs,
    raw: ev.raw,
  };
}
