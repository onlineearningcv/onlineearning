import React, { useMemo, useState } from 'react';
import { Archive, CalendarCheck2, CheckCircle2, Flame, Sparkles, Trophy } from 'lucide-react';
import type { SpecialTaskConfig, SpecialTaskRequest, UserAccount } from '../types';
import {
  STREAK_CYCLE_DAYS,
  formatLocalDateKey,
  getStreakMilestones,
  type StreakState,
} from '../utils/spinAndStreak';
import { SpecialLoginUserView } from './SpecialLoginUserView';

interface DailyStreakSectionProps {
  user: UserAccount;
  streak: StreakState;
  checkingIn: boolean;
  onCheckInToday: () => Promise<void>;
  // Preserved legacy Special Login 100-Box props
  specialConfig: SpecialTaskConfig;
  specialRequest: SpecialTaskRequest | null;
  onSubmitSpecialRequest: (
    payload: Omit<SpecialTaskRequest, 'uid' | 'status' | 'assignedPassword' | 'assignedNumbers' | 'createdAt'>
  ) => Promise<void>;
  onToggleSpecialBox: (boxNum: number) => void;
  onToast: (msg: string) => void;
}

export const DailyStreakSection: React.FC<DailyStreakSectionProps> = ({
  user,
  streak,
  checkingIn,
  onCheckInToday,
  specialConfig,
  specialRequest,
  onSubmitSpecialRequest,
  onToggleSpecialBox,
  onToast,
}) => {
  const [subMode, setSubMode] = useState<'streak' | 'legacy_special'>('streak');
  const todayKey = formatLocalDateKey();
  const checkedToday = streak.checkedDates.includes(todayKey);
  const milestones = useMemo(() => getStreakMilestones(streak.currentStreak), [streak.currentStreak]);
  const pct = Math.min(100, Math.round((streak.currentStreak / STREAK_CYCLE_DAYS) * 100));

  return (
    <div className="space-y-6">
      {/* Header Switch: Primary 30-Day Streak vs Preserved Archived Special 100-Box */}
      <div className="oe-theme-card rounded-2xl border border-amber-400/40 bg-gradient-to-r from-[#091229] via-[#171238] to-[#0b162d] p-5 sm:p-6 text-white flex flex-wrap items-center justify-between gap-4 shadow-xl">
        <div className="space-y-1 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[10.5px] font-extrabold uppercase tracking-wider">
            <Flame className="w-3.5 h-3.5" /> 30-Day Activity &amp; Streak Challenge
          </div>
          <h2 className="font-display text-2xl font-extrabold tracking-tight">
            {subMode === 'streak'
              ? '30-Day Daily Check-In Streak'
              : 'Legacy Special Login 100-Box Desk (Archived Data)'}
          </h2>
          <p className="text-xs text-slate-300 leading-relaxed">
            {subMode === 'streak'
              ? 'Replaced the strict daily 100-box schedule with a flexible 30-day activity streak. Check in once per day to keep your flame active and hit Week 1–4 milestones.'
              : 'Your existing Special Login 100-Box progress and credentials remain safely preserved here.'}
          </p>
        </div>

        <div className="inline-flex p-1 rounded-xl bg-[#030a17] border border-sky-400/25 text-xs shrink-0">
          <button
            type="button"
            onClick={() => setSubMode('streak')}
            className={`px-3.5 py-2 rounded-lg font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              subMode === 'streak' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            <CalendarCheck2 className="w-3.5 h-3.5" /> 30-Day Streak
          </button>
          <button
            type="button"
            onClick={() => setSubMode('legacy_special')}
            className={`px-3.5 py-2 rounded-lg font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              subMode === 'legacy_special' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Archive className="w-3.5 h-3.5" /> Special 100-Box ({user.specialLoginBoxes.length}/100)
          </button>
        </div>
      </div>

      {subMode === 'legacy_special' ? (
        <SpecialLoginUserView
          user={user}
          config={specialConfig}
          request={specialRequest}
          onSubmitRequest={onSubmitSpecialRequest}
          onToggleSpecialBox={onToggleSpecialBox}
          onToast={onToast}
        />
      ) : (
        <div className="space-y-6">
          {/* Streak Action & KPI Strip */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-8 oe-theme-card rounded-2xl border border-sky-400/30 bg-[#060d1b] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-slate-300">Active 30-Day Streak Progress</div>
                  <div className="font-display text-3xl font-black text-white mt-0.5 flex items-center gap-2">
                    <span className="text-amber-400">{streak.currentStreak}</span>
                    <span className="text-base font-semibold text-slate-400">/ {STREAK_CYCLE_DAYS} Days</span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={checkedToday || checkingIn}
                  onClick={() => void onCheckInToday()}
                  className={`px-5 py-3 rounded-xl text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer transition-all shadow-lg ${
                    checkedToday
                      ? 'bg-emerald-600/25 border border-emerald-400/45 text-emerald-300 cursor-default'
                      : 'bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 hover:brightness-110 text-slate-950'
                  }`}
                >
                  {checkedToday ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" /> Checked In Today ✅
                    </>
                  ) : checkingIn ? (
                    'Recording Check-In...'
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" /> Complete Today&apos;s Check-In
                    </>
                  )}
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] font-semibold text-slate-300">
                  <span>Cycle Completion ({pct}%)</span>
                  <span>Best Streak: {streak.longestStreak} Days</span>
                </div>
                <div className="h-3 rounded-full bg-[#030a17] border border-sky-400/20 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-amber-400 via-orange-500 to-emerald-400 transition-all duration-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              {/* 30-Day Activity Tiles */}
              <div className="grid grid-cols-5 sm:grid-cols-6 md:grid-cols-10 gap-2 pt-2">
                {Array.from({ length: STREAK_CYCLE_DAYS }, (_, idx) => {
                  const dayNum = idx + 1;
                  const completed = dayNum <= streak.currentStreak;
                  const isTodaySlot = !checkedToday && dayNum === streak.currentStreak + 1;
                  const isMilestone = dayNum === 7 || dayNum === 14 || dayNum === 21 || dayNum === 30;
                  return (
                    <div
                      key={dayNum}
                      className={`p-2 rounded-xl border text-center transition-all ${
                        completed
                          ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                          : isTodaySlot
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200 ring-1 ring-amber-400/50'
                          : 'bg-[#030a17] border-slate-800 text-slate-500'
                      }`}
                    >
                      <div className="text-[10px] font-bold">
                        {isMilestone ? '🏆' : 'Day'}
                      </div>
                      <div className="font-mono-nums text-xs font-black mt-0.5">{dayNum}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-4 oe-theme-card rounded-2xl border border-indigo-400/35 bg-[#060d1b] p-5 space-y-3">
              <div className="flex items-center gap-2 font-display text-base font-extrabold text-white">
                <Trophy className="w-5 h-5 text-amber-400" />
                30-Day Milestones
              </div>
              <p className="text-xs text-slate-300">
                Keep your daily check-in unbroken across weekly checkpoints — zero hidden penalties on slow days!
              </p>
              <div className="space-y-2">
                {milestones.map((m) => (
                  <div
                    key={m.day}
                    className={`p-3 rounded-xl border flex items-center justify-between text-xs ${
                      m.reached
                        ? 'bg-emerald-950/35 border-emerald-400/45 text-emerald-200'
                        : 'bg-[#030a17] border-slate-800 text-slate-400'
                    }`}
                  >
                    <span className="font-bold">{m.label}</span>
                    <span className="font-mono font-extrabold">
                      {m.reached ? 'UNLOCKED ✅' : `Day ${m.day}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
