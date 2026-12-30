/**
 * Parses incoming Android notification or email text from FamApp (FamPay) or Indian UPI alerts.
 * Returns { isCredit, amount, sender, utr, raw } or null if not a valid credit notification.
 */
export function parseFamNotification({ title = '', text = '' }) {
  const combined = `${title} ${text}`.replace(/\s+/g, ' ').trim();
  if (!combined) return null;

  const lower = combined.toLowerCase();

  const debitKeywords = [
    'you sent',
    'paid to',
    'debited',
    'failed',
    'declined',
    'requested',
    'requesting',
    'one time password',
    'verification code',
    'your otp',
  ];
  if (debitKeywords.some((kw) => lower.includes(kw))) {
    return null;
  }

  const creditKeywords = [
    'received',
    'credited',
    'sent you',
    'paid you',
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
  const isCredit = creditKeywords.some((kw) => lower.includes(kw));
  if (!isCredit) {
    return null;
  }

  const amountMatch = combined.match(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i);
  if (!amountMatch) {
    return null;
  }

  const amount = parseFloat(amountMatch[1].replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) {
    return null;
  }

  const senderMatch = combined.match(
    /from\s+([A-Za-z0-9 ._-]{2,40}?)(?:\s+(?:on|via|for|utr|ref|rrn|upi)|[.!]|$)/i
  );
  const sender = senderMatch ? senderMatch[1].trim() : null;

  const utrMatches = Array.from(
    combined.matchAll(
      /(?:utr|rrn|upi\s*ref(?:\s*no\.?)?|ref(?:\s*no\.?)?|txn(?:\s*id)?|transaction\s*id)[:\s#-]*([A-Za-z0-9]{6,28})/gi
    )
  ).map((m) => m[1].trim().toUpperCase());

  // Also detect standalone 12-digit UPI RRN/UTR numbers if labeled nearby
  const numeric12 = Array.from(combined.matchAll(/\b(\d{12})\b/g)).map((m) => m[1]);
  const altUtrs = Array.from(new Set([...utrMatches, ...numeric12]));

  // Prefer 12-digit numeric UTR when both FMPIB txId and UTR exist; fallback to first captured ref
  const numericPreferred = altUtrs.find((u) => /^\d{10,16}$/.test(u));
  const utr = numericPreferred || altUtrs[0] || null;

  return {
    isCredit: true,
    amount: Math.round(amount * 100) / 100,
    sender,
    utr,
    altUtrs,
    raw: combined,
  };
}
