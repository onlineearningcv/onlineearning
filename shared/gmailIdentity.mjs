const CONSONANTS = ['b', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'm', 'n', 'p', 'r', 's', 't', 'v', 'w', 'z'];
const VOWELS = ['a', 'e', 'i', 'o', 'u'];

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%*-_';

/**
 * Cryptographic uniform random integer in [0, maxExclusive).
 * Works identically in Node 20+ and modern browsers via WebCrypto.
 */
export function cryptoRandomInt(maxExclusive) {
  const max = Math.floor(Number(maxExclusive));
  if (!Number.isFinite(max) || max <= 0) return 0;
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const limit = Math.floor(0x100000000 / max) * max;
    const buf = new Uint32Array(1);
    while (true) {
      cryptoObj.getRandomValues(buf);
      if (buf[0] < limit) return buf[0] % max;
    }
  }
  return Math.floor(Math.random() * max);
}

/**
 * Canonicalize a Gmail/Googlemail address by stripping all dots (.) and +tags
 * in the local-part so Gmail alias variants collide reliably in duplicate checks.
 */
export function canonicalizeGmailAddress(rawEmail) {
  const clean = String(rawEmail || '').trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return clean;
  const localRaw = clean.slice(0, atIdx);
  const domainRaw = clean.slice(atIdx + 1);
  if (domainRaw === 'gmail.com' || domainRaw === 'googlemail.com') {
    const baseLocal = localRaw.split('+')[0].replace(/\./g, '');
    return `${baseLocal}@gmail.com`;
  }
  return `${localRaw}@${domainRaw}`;
}

/**
 * Validate strict dotless Gmail format (`<stem><digits>@gmail.com`) or clean Gmail format.
 */
export function isValidGmailFormat(rawEmail, { forbidDots = false } = {}) {
  const clean = String(rawEmail || '').trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return false;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  if (domain !== 'gmail.com') return false;
  if (forbidDots && local.includes('.')) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..') || local.includes('+')) {
    return false;
  }
  return /^[a-z0-9.]{6,30}$/.test(local);
}

/**
 * Generate a unique, dotless pronounceable local-part stem (e.g. `kovenatiru`).
 * Non-dictionary CV syllables dramatically reduce global Google Sign-Up collisions.
 */
export function generateDotlessLocalStem(syllables = 5) {
  const count = Math.max(4, Math.min(7, Number(syllables) || 5));
  let stem = '';
  for (let i = 0; i < count; i++) {
    const c = CONSONANTS[cryptoRandomInt(CONSONANTS.length)];
    const v = VOWELS[cryptoRandomInt(VOWELS.length)];
    stem += `${c}${v}`;
  }
  // Occasionally add a trailing vowel or consonant for higher entropy (10–12 chars)
  if (cryptoRandomInt(2) === 0) {
    stem += VOWELS[cryptoRandomInt(VOWELS.length)];
  }
  return stem;
}

/**
 * Generate a unique, high-entropy strong random password (never hard-coded or word-list based).
 */
export function generateStrongRandomPassword(length = 18) {
  const targetLen = Math.max(16, Math.min(24, Number(length) || 18));
  const all = `${UPPER}${LOWER}${DIGITS}${SYMBOLS}`;
  const chars = [
    UPPER[cryptoRandomInt(UPPER.length)],
    UPPER[cryptoRandomInt(UPPER.length)],
    LOWER[cryptoRandomInt(LOWER.length)],
    LOWER[cryptoRandomInt(LOWER.length)],
    DIGITS[cryptoRandomInt(DIGITS.length)],
    DIGITS[cryptoRandomInt(DIGITS.length)],
    SYMBOLS[cryptoRandomInt(SYMBOLS.length)],
    SYMBOLS[cryptoRandomInt(SYMBOLS.length)],
  ];
  while (chars.length < targetLen) {
    chars.push(all[cryptoRandomInt(all.length)]);
  }
  // Fisher-Yates shuffle via CSPRNG
  for (let i = chars.length - 1; i > 0; i--) {
    const j = cryptoRandomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

const DEFAULT_FIRST_NAMES = [
  'Aarav', 'Aakash', 'Aditya', 'Aman', 'Ankit', 'Arjun', 'Ayush', 'Deepak',
  'Gaurav', 'Harsh', 'Karan', 'Manish', 'Mohit', 'Nikhil', 'Pankaj', 'Pranav',
  'Rahul', 'Rishabh', 'Rohan', 'Sahil', 'Saurabh', 'Vikram', 'Ananya', 'Divya',
  'Kavya', 'Neha', 'Pooja', 'Priya', 'Riya', 'Sneha',
];

const DEFAULT_LAST_NAMES = [
  'Sharma', 'Verma', 'Gupta', 'Kumar', 'Singh', 'Yadav', 'Patel', 'Joshi',
  'Mishra', 'Tiwari', 'Chauhan', 'Pandey', 'Maurya', 'Rajput', 'Thakur', 'Nair',
];

/**
 * Generate a collision-resistant Gmail identity:
 * - Zero dots in email local-part
 * - Pronounceable non-dictionary stem + random 6-digit number (100000-999999)
 * - Canonical deduplication against existing emails (ignoring any historical dots)
 * - Fresh cryptographic 18-character mixed password per account
 */
export function generateUniqueDotlessGmailIdentity({
  excludeEmails = new Set(),
  firstNames = DEFAULT_FIRST_NAMES,
  lastNames = DEFAULT_LAST_NAMES,
  year = 2000,
} = {}) {
  const canonicalExcluded = new Set();
  for (const e of excludeEmails) {
    if (e) canonicalExcluded.add(canonicalizeGmailAddress(e));
  }

  for (let attempt = 0; attempt < 40; attempt++) {
    const first = firstNames[cryptoRandomInt(firstNames.length)] || 'Arjun';
    const last = lastNames[cryptoRandomInt(lastNames.length)] || 'Verma';
    const day = String(cryptoRandomInt(28) + 1).padStart(2, '0');
    const month = String(cryptoRandomInt(12) + 1).padStart(2, '0');
    const stem = generateDotlessLocalStem(5);
    const sixDigit = 100000 + cryptoRandomInt(900000);
    const email = `${stem}${sixDigit}@gmail.com`;
    const canonical = canonicalizeGmailAddress(email);

    if (canonicalExcluded.has(canonical)) continue;

    return {
      fullName: `${first} ${last}`,
      dob: `${day}/${month}/${year}`,
      suggestedEmail: email,
      canonicalEmail: canonical,
      password: generateStrongRandomPassword(18),
    };
  }

  // Fallback remains dynamic CSPRNG (zero static words or passwords)
  const fallbackStem = `${generateDotlessLocalStem(6)}${cryptoRandomInt(100000, 1000000) || 100000 + cryptoRandomInt(900000)}`;
  const fallbackEmail = `${fallbackStem.slice(0, 18)}${100000 + cryptoRandomInt(900000)}@gmail.com`;
  return {
    fullName: `${firstNames[cryptoRandomInt(firstNames.length)] || 'Aarav'} ${lastNames[cryptoRandomInt(lastNames.length)] || 'Singh'}`,
    dob: `${String(cryptoRandomInt(28) + 1).padStart(2, '0')}/${String(cryptoRandomInt(12) + 1).padStart(2, '0')}/${year}`,
    suggestedEmail: fallbackEmail,
    canonicalEmail: canonicalizeGmailAddress(fallbackEmail),
    password: generateStrongRandomPassword(18),
  };
}
