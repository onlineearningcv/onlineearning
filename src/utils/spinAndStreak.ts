import type { ReferralEntry } from '../types';

export const FREE_SPINS_COUNT = 3;
export const MIN_VALID_REFERRALS_FOR_SPIN_COLLECT = 20;
export const SPIN_COLLECT_AMOUNT_INR = 100;
export const STREAK_CYCLE_DAYS = 30;

export interface SpinWheelSegment {
  id: string;
  label: string;
  amount: number;
  color: string;
}

export const SPIN_WHEEL_SEGMENTS: SpinWheelSegment[] = [
  { id: 'seg_5', label: '₹5', amount: 5, color: '#0ea5e9' },
  { id: 'seg_10', label: '₹10', amount: 10, color: '#8b5cf6' },
  { id: 'seg_8', label: '₹8', amount: 8, color: '#10b981' },
  { id: 'seg_15', label: '₹15', amount: 15, color: '#f59e0b' },
  { id: 'seg_12', label: '₹12', amount: 12, color: '#ec4899' },
  { id: 'seg_20', label: '₹20', amount: 20, color: '#ef4444' },
  { id: 'seg_7', label: '₹7', amount: 7, color: '#14b8a6' },
  { id: 'seg_25', label: '₹25', amount: 25, color: '#6366f1' },
];

export interface StreakState {
  currentStreak: number;
  longestStreak: number;
  lastCheckInDate: string;
  checkedDates: string[];
}

export interface SpinSummaryView {
  freeSpinsGranted: number;
  validReferrals: number;
  referralSpinsGranted: number;
  totalSpinsGranted: number;
  spinsUsed: number;
  spinsRemaining: number;
  pendingSpinBalance: number;
  totalSpinWon: number;
  totalSpinCollected: number;
  collectThresholdInr: number;
  minValidReferrals: number;
  thresholdMet: boolean;
  referralsMet: boolean;
  canCollect: boolean;
  reviewState: 'CLEAN' | 'REVIEW_REQUIRED' | 'HOLD_PENDING_APPEAL' | 'CLEARED_BY_ADMIN';
  flagReasons: string[];
}

export function countValidReferrals(referrals: ReferralEntry[]): number {
  return (referrals || []).filter((r) => r.bonusStatus === 'Credited').length;
}

export function computeSpinSummary(input: {
  validReferrals: number;
  spinsUsed: number;
  pendingSpinBalance: number;
  totalSpinWon: number;
  totalSpinCollected: number;
  reviewState?: SpinSummaryView['reviewState'];
  flagReasons?: string[];
}): SpinSummaryView {
  const validReferrals = Math.max(0, Math.floor(Number(input.validReferrals || 0)));
  const totalSpinsGranted = FREE_SPINS_COUNT + validReferrals;
  const spinsUsed = Math.max(0, Math.floor(Number(input.spinsUsed || 0)));
  const spinsRemaining = Math.max(0, totalSpinsGranted - spinsUsed);
  const pendingSpinBalance = Math.max(0, Math.round(Number(input.pendingSpinBalance || 0) * 100) / 100);
  const thresholdMet = pendingSpinBalance >= SPIN_COLLECT_AMOUNT_INR;
  const referralsMet = validReferrals >= MIN_VALID_REFERRALS_FOR_SPIN_COLLECT;
  const reviewState = input.reviewState || 'CLEAN';
  const blocked = reviewState === 'HOLD_PENDING_APPEAL';

  return {
    freeSpinsGranted: FREE_SPINS_COUNT,
    validReferrals,
    referralSpinsGranted: validReferrals,
    totalSpinsGranted,
    spinsUsed,
    spinsRemaining,
    pendingSpinBalance,
    totalSpinWon: Math.max(0, Math.round(Number(input.totalSpinWon || 0) * 100) / 100),
    totalSpinCollected: Math.max(0, Math.round(Number(input.totalSpinCollected || 0) * 100) / 100),
    collectThresholdInr: SPIN_COLLECT_AMOUNT_INR,
    minValidReferrals: MIN_VALID_REFERRALS_FOR_SPIN_COLLECT,
    thresholdMet,
    referralsMet,
    canCollect: thresholdMet && referralsMet && !blocked,
    reviewState,
    flagReasons: Array.isArray(input.flagReasons) ? input.flagReasons : [],
  };
}

export function formatLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function applyLocalStreakCheckIn(prev: StreakState, dateKey: string): {
  next: StreakState;
  alreadyCheckedToday: boolean;
} {
  if (prev.checkedDates.includes(dateKey)) {
    return { next: prev, alreadyCheckedToday: true };
  }
  const [y, m, d] = dateKey.split('-').map(Number);
  const yestDate = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) - 1));
  const yestKey = yestDate.toISOString().slice(0, 10);

  const nextCurrent =
    prev.lastCheckInDate === yestKey
      ? Math.min(STREAK_CYCLE_DAYS, (prev.currentStreak || 0) + 1)
      : 1;
  const nextLongest = Math.max(prev.longestStreak || 0, nextCurrent);

  return {
    alreadyCheckedToday: false,
    next: {
      currentStreak: nextCurrent,
      longestStreak: nextLongest,
      lastCheckInDate: dateKey,
      checkedDates: [...prev.checkedDates, dateKey].slice(-60),
    },
  };
}

export function getStreakMilestones(currentStreak: number) {
  return [
    { day: 7, label: '7-Day Bronze', reached: currentStreak >= 7 },
    { day: 14, label: '14-Day Silver', reached: currentStreak >= 14 },
    { day: 21, label: '21-Day Gold', reached: currentStreak >= 21 },
    { day: 30, label: '30-Day Champion', reached: currentStreak >= 30 },
  ];
}
