export interface IndianBankEntry {
  name: string;
  ifscPrefix: string;
  category: 'Payments Bank' | 'Public Sector' | 'Private Sector' | 'Small Finance Bank' | 'Other';
}

/**
 * Comprehensive directory of Indian Commercial Banks, Public Sector Banks,
 * ALL RBI-licensed Payments Banks, and Small Finance Banks.
 */
export const INDIAN_BANKS: IndianBankEntry[] = [
  // All Payments Banks
  { name: 'Airtel Payments Bank', ifscPrefix: 'AIRP', category: 'Payments Bank' },
  { name: 'India Post Payments Bank (IPPB)', ifscPrefix: 'IPOS', category: 'Payments Bank' },
  { name: 'Paytm Payments Bank', ifscPrefix: 'PYTM', category: 'Payments Bank' },
  { name: 'Fino Payments Bank', ifscPrefix: 'FINO', category: 'Payments Bank' },
  { name: 'Jio Payments Bank', ifscPrefix: 'JIOP', category: 'Payments Bank' },
  { name: 'NSDL Payments Bank', ifscPrefix: 'NSPB', category: 'Payments Bank' },

  // Major Public Sector Banks
  { name: 'State Bank of India (SBI)', ifscPrefix: 'SBIN', category: 'Public Sector' },
  { name: 'Punjab National Bank (PNB)', ifscPrefix: 'PUNB', category: 'Public Sector' },
  { name: 'Bank of Baroda (BOB)', ifscPrefix: 'BARB', category: 'Public Sector' },
  { name: 'Canara Bank', ifscPrefix: 'CNRB', category: 'Public Sector' },
  { name: 'Union Bank of India', ifscPrefix: 'UBIN', category: 'Public Sector' },
  { name: 'Bank of India (BOI)', ifscPrefix: 'BKID', category: 'Public Sector' },
  { name: 'Indian Bank', ifscPrefix: 'IDIB', category: 'Public Sector' },
  { name: 'Central Bank of India', ifscPrefix: 'CBIN', category: 'Public Sector' },
  { name: 'Indian Overseas Bank (IOB)', ifscPrefix: 'IOBA', category: 'Public Sector' },
  { name: 'UCO Bank', ifscPrefix: 'UCBA', category: 'Public Sector' },
  { name: 'Bank of Maharashtra', ifscPrefix: 'MAHB', category: 'Public Sector' },
  { name: 'Punjab & Sind Bank', ifscPrefix: 'PSIB', category: 'Public Sector' },

  // Major Private Sector Banks
  { name: 'HDFC Bank', ifscPrefix: 'HDFC', category: 'Private Sector' },
  { name: 'ICICI Bank', ifscPrefix: 'ICIC', category: 'Private Sector' },
  { name: 'Axis Bank', ifscPrefix: 'UTIB', category: 'Private Sector' },
  { name: 'Kotak Mahindra Bank', ifscPrefix: 'KKBK', category: 'Private Sector' },
  { name: 'IndusInd Bank', ifscPrefix: 'INDB', category: 'Private Sector' },
  { name: 'Yes Bank', ifscPrefix: 'YESB', category: 'Private Sector' },
  { name: 'IDFC FIRST Bank', ifscPrefix: 'IDFB', category: 'Private Sector' },
  { name: 'Federal Bank', ifscPrefix: 'FDRL', category: 'Private Sector' },
  { name: 'RBL Bank', ifscPrefix: 'RATN', category: 'Private Sector' },
  { name: 'Bandhan Bank', ifscPrefix: 'BDBL', category: 'Private Sector' },
  { name: 'IDBI Bank', ifscPrefix: 'IBKL', category: 'Private Sector' },
  { name: 'South Indian Bank', ifscPrefix: 'SIBL', category: 'Private Sector' },
  { name: 'Karur Vysya Bank', ifscPrefix: 'KVBL', category: 'Private Sector' },
  { name: 'City Union Bank', ifscPrefix: 'CIUB', category: 'Private Sector' },
  { name: 'Karnataka Bank', ifscPrefix: 'KARB', category: 'Private Sector' },
  { name: 'Tamilnad Mercantile Bank', ifscPrefix: 'TMBL', category: 'Private Sector' },
  { name: 'CSB Bank', ifscPrefix: 'CSBK', category: 'Private Sector' },
  { name: 'DCB Bank', ifscPrefix: 'DCBL', category: 'Private Sector' },
  { name: 'Jammu & Kashmir Bank', ifscPrefix: 'JAKA', category: 'Private Sector' },
  { name: 'Dhanlaxmi Bank', ifscPrefix: 'DLXB', category: 'Private Sector' },
  { name: 'Nainital Bank', ifscPrefix: 'NTBL', category: 'Private Sector' },
  { name: 'HSBC Bank India', ifscPrefix: 'HSBC', category: 'Private Sector' },
  { name: 'Standard Chartered Bank', ifscPrefix: 'SCBL', category: 'Private Sector' },
  { name: 'DBS Bank India', ifscPrefix: 'DBSS', category: 'Private Sector' },

  // Small Finance Banks
  { name: 'AU Small Finance Bank', ifscPrefix: 'AUBL', category: 'Small Finance Bank' },
  { name: 'Equitas Small Finance Bank', ifscPrefix: 'ESFB', category: 'Small Finance Bank' },
  { name: 'Ujjivan Small Finance Bank', ifscPrefix: 'UJVN', category: 'Small Finance Bank' },
  { name: 'Jana Small Finance Bank', ifscPrefix: 'JSFB', category: 'Small Finance Bank' },
  { name: 'Suryoday Small Finance Bank', ifscPrefix: 'SURY', category: 'Small Finance Bank' },
  { name: 'Utkarsh Small Finance Bank', ifscPrefix: 'UTKS', category: 'Small Finance Bank' },
  { name: 'ESAF Small Finance Bank', ifscPrefix: 'ESMF', category: 'Small Finance Bank' },
  { name: 'Fincare Small Finance Bank', ifscPrefix: 'FSFB', category: 'Small Finance Bank' },
  { name: 'North East Small Finance Bank', ifscPrefix: 'NESF', category: 'Small Finance Bank' },
  { name: 'Shivalik Small Finance Bank', ifscPrefix: 'SMCB', category: 'Small Finance Bank' },
  { name: 'Capital Small Finance Bank', ifscPrefix: 'CLBL', category: 'Small Finance Bank' },
  { name: 'Unity Small Finance Bank', ifscPrefix: 'UNBA', category: 'Small Finance Bank' },

  // Other / Rural Cooperative
  { name: 'Gramin / Cooperative / Other Indian Bank', ifscPrefix: '', category: 'Other' },
];

export const WITHDRAWAL_AMOUNT_PRESETS = [25, 50, 75, 100] as const;
export const WITHDRAWAL_TAX_RATE = 0.25;

export function calcWithdrawalTaxBreakdown(netPayout: number): {
  netPayout: number;
  taxAmount: number;
  totalWalletDebit: number;
} {
  const cleanNet = Math.max(0, Number(netPayout) || 0);
  const taxAmount = Number((cleanNet * WITHDRAWAL_TAX_RATE).toFixed(2));
  const totalWalletDebit = Number((cleanNet + taxAmount).toFixed(2));
  return { netPayout: cleanNet, taxAmount, totalWalletDebit };
}

export function normalizeBankAccountKey(accountNumber: string): string {
  return String(accountNumber || '')
    .trim()
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase();
}

export function isValidIfscFormat(ifsc: string): boolean {
  return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(ifsc || '').trim().toUpperCase());
}

export interface IfscLookupResult {
  bank: string;
  branch: string;
  city: string;
  state: string;
}

export async function lookupIfscPublic(ifsc: string): Promise<IfscLookupResult | null> {
  const clean = String(ifsc || '').trim().toUpperCase();
  if (!isValidIfscFormat(clean)) return null;
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`https://ifsc.razorpay.com/${encodeURIComponent(clean)}`, {
      signal: ctrl.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    return {
      bank: String(data.BANK || ''),
      branch: String(data.BRANCH || ''),
      city: String(data.CITY || ''),
      state: String(data.STATE || ''),
    };
  } catch {
    return null;
  }
}
