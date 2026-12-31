export interface UniqueDotlessIdentity {
  fullName: string;
  dob: string;
  suggestedEmail: string;
  canonicalEmail: string;
  password: string;
}

export function cryptoRandomInt(maxExclusive: number): number;
export function canonicalizeGmailAddress(rawEmail: string): string;
export function isValidGmailFormat(rawEmail: string, options?: { forbidDots?: boolean }): boolean;
export function generateDotlessLocalStem(syllables?: number): string;
export function generateStrongRandomPassword(length?: number): string;
export function generateUniqueDotlessGmailIdentity(options?: {
  excludeEmails?: Set<string> | Iterable<string>;
  firstNames?: string[];
  lastNames?: string[];
  year?: number;
}): UniqueDotlessIdentity;
