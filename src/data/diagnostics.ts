export const REJECTION_REASONS = [
  'Details provided are invalid or fake',
  'Same Gmail/username already submitted by another user',
  'Account created with existing email — not a new account',
  'Screenshot/proof not matching submitted credentials',
  'Password does not meet minimum requirements (less than 8 chars)',
  'Email account already existed before task was assigned',
  'Submitted information is incomplete',
  '2-Step Verification not disabled as required',
  'Recovery email/phone not removed as requested',
  'Account created on wrong platform/region',
  'Credentials already used in a previous submission',
  'Task instructions not followed correctly',
  'Account shows prior activity — not freshly created',
  'Invalid UPI ID format or UPI ID not active',
  'UPI ID not linked to a registered bank account',
  'Withdrawal amount exceeds available wallet balance',
  'Payment failed — UPI ID inactive or incorrect',
  'Same bank account already registered by another user',
  'IFSC code does not match the bank branch',
  'Custom reason (see remark below)',
] as const;

export const SUSPEND_REASON_PRESETS = [
  'UNUSUAL ACTIVITY DETECTED',
  'SUSPICIOUS ACCOUNT ACTIVITY',
  'MULTIPLE / FAKE ACCOUNTS VIOLATION',
  'FAKE / EDITED SCREENSHOT PROOF',
  'FRAUDULENT WITHDRAWAL ATTEMPT',
  'AUTOMATED / BOT ACTIVITY DETECTED',
] as const;

export const DISPOSABLE_EMAIL_DOMAINS = new Set<string>([
  'mailinator.com',
  'guerrillamail.com',
  '10minutemail.com',
  'tempmail.com',
  'temp-mail.org',
  'yopmail.com',
  'throwawaymail.com',
  'sharklasers.com',
  'getairmail.com',
  'dispostable.com',
  'trashmail.com',
  'fakemailgenerator.com',
  'mohmal.com',
  'generator.email',
  'nada.ltd',
  'crazymailing.com',
  'inboxkitten.com',
  'maildrop.cc',
  'getnada.com',
  'burnermail.io',
  'tempmailo.com',
  'mytemp.email',
  'luxusmail.org',
  'zillamail.com',
  'mintemail.com',
  'meltmail.com',
  'deadaddress.com',
  'spambog.com',
  'mailcatch.com',
  'guerrillamailblock.com',
]);

export interface EmailDiagnosticResult {
  email: string;
  passwordLength: number;
  syntaxValid: boolean;
  gmailRulesOk: boolean;
  isDisposable: boolean;
  isDuplicate: boolean;
  mxVerified: boolean | null;
  mxRecords: string[];
  score: number;
  verdict: 'PASS' | 'WARN' | 'FAIL';
  checks: { label: string; ok: boolean; detail: string }[];
}

export function normalizeEmailInput(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (!clean) return '';
  return clean.includes('@') ? clean : `${clean}@gmail.com`;
}

export async function runEmailDiagnostic(
  rawEmail: string,
  password: string,
  existingEmails: Set<string>,
  checkMx = true
): Promise<EmailDiagnosticResult> {
  const email = normalizeEmailInput(rawEmail);
  const parts = email.split('@');
  const local = parts[0] || '';
  const domain = parts[1] || '';

  const syntaxValid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  const isGmail = domain === 'gmail.com' || domain === 'googlemail.com';
  const gmailRulesOk =
    !isGmail ||
    (local.length >= 6 &&
      local.length <= 30 &&
      /^[a-z0-9.]+$/.test(local) &&
      !local.startsWith('.') &&
      !local.endsWith('.') &&
      !local.includes('..'));
  const isDisposable = DISPOSABLE_EMAIL_DOMAINS.has(domain);
  const isDuplicate = existingEmails.has(email);

  let mxVerified: boolean | null = null;
  let mxRecords: string[] = [];

  if (checkMx && syntaxValid && domain) {
    try {
      const resp = await fetch(
        `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=MX`,
        { signal: AbortSignal.timeout(4500) }
      );
      if (resp.ok) {
        const json = (await resp.json()) as {
          Answer?: { type: number; data: string }[];
        };
        const answers = (json.Answer || []).filter((a) => a.type === 15);
        mxRecords = answers.map((a) => a.data.replace(/\.$/, '')).slice(0, 3);
        mxVerified = mxRecords.length > 0;
      }
    } catch {
      mxVerified = null;
    }
  }

  const passOk = !password || password.length >= 8;
  const checks = [
    {
      label: 'RFC Syntax',
      ok: syntaxValid,
      detail: syntaxValid ? 'Valid email structure' : 'Malformed email address',
    },
    {
      label: 'Gmail Naming Rules',
      ok: gmailRulesOk,
      detail: isGmail
        ? gmailRulesOk
          ? '6–30 chars, valid dot placement'
          : 'Violates Gmail username rules'
        : `Non-Gmail domain (${domain || 'none'})`,
    },
    {
      label: 'Disposable Filter',
      ok: !isDisposable,
      detail: isDisposable ? `Blocked temporary domain: ${domain}` : 'Not on disposable blacklist',
    },
    {
      label: 'Duplicate Check',
      ok: !isDuplicate,
      detail: isDuplicate ? 'Already exists in portal submissions' : 'Unique across current submissions',
    },
    {
      label: 'MX Mail Server (DoH)',
      ok: mxVerified !== false,
      detail:
        mxVerified === true
          ? `Verified: ${mxRecords[0]}`
          : mxVerified === false
          ? 'No MX mail server records found'
          : 'Skipped / offline lookup',
    },
  ];

  if (password) {
    checks.push({
      label: 'Password Strength',
      ok: passOk,
      detail: passOk ? `${password.length} characters` : 'Minimum 8 characters recommended',
    });
  }

  let score = 100;
  if (!syntaxValid) score -= 45;
  if (!gmailRulesOk) score -= 25;
  if (isDisposable) score -= 40;
  if (isDuplicate) score -= 30;
  if (mxVerified === false) score -= 35;
  if (!passOk) score -= 10;
  score = Math.max(0, score);

  const verdict: EmailDiagnosticResult['verdict'] =
    !syntaxValid || isDisposable || mxVerified === false
      ? 'FAIL'
      : !gmailRulesOk || isDuplicate || !passOk
      ? 'WARN'
      : 'PASS';

  return {
    email,
    passwordLength: password.length,
    syntaxValid,
    gmailRulesOk,
    isDisposable,
    isDuplicate,
    mxVerified,
    mxRecords,
    score,
    verdict,
    checks,
  };
}

export function exportDiagnosticsCsv(results: EmailDiagnosticResult[]): void {
  const header = ['Email', 'Verdict', 'Score', 'Syntax', 'GmailRules', 'Disposable', 'Duplicate', 'MXVerified', 'MXRecord'];
  const rows = results.map((r) => [
    r.email,
    r.verdict,
    String(r.score),
    r.syntaxValid ? 'PASS' : 'FAIL',
    r.gmailRulesOk ? 'PASS' : 'FAIL',
    r.isDisposable ? 'YES' : 'NO',
    r.isDuplicate ? 'DUP' : 'UNIQUE',
    r.mxVerified === null ? 'NA' : r.mxVerified ? 'YES' : 'NO',
    r.mxRecords[0] || '',
  ]);
  const csv = [header, ...rows]
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `onlineearning-email-diagnostics-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
