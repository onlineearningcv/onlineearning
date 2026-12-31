import React from 'react';
import { ChevronRight } from 'lucide-react';

interface GameStatPillProps {
  label: string;
  value: string | number;
  tone?: 'sky' | 'emerald' | 'amber' | 'indigo';
  icon?: React.ReactNode;
}

export const GameStatPill: React.FC<GameStatPillProps> = ({
  label,
  value,
  tone = 'sky',
  icon,
}) => {
  const toneClasses = {
    sky: 'border-sky-400/35 bg-sky-950/35 text-sky-200',
    emerald: 'border-emerald-400/35 bg-emerald-950/35 text-emerald-200',
    amber: 'border-amber-400/35 bg-amber-950/35 text-amber-200',
    indigo: 'border-indigo-400/35 bg-indigo-950/35 text-indigo-200',
  }[tone];

  return (
    <div className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2 ${toneClasses}`}>
      <div className="min-w-0">
        <div className="text-[10.5px] font-semibold uppercase tracking-wider opacity-85 truncate">
          {label}
        </div>
        <div className="font-mono-nums text-base sm:text-lg font-black text-white mt-0.5 truncate">
          {value}
        </div>
      </div>
      {icon && <div className="shrink-0 opacity-90">{icon}</div>}
    </div>
  );
};

interface GameActionCardProps {
  badge: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  accent?: 'amber' | 'indigo' | 'emerald' | 'sky';
  icon?: React.ReactNode;
  badgeRight?: string;
  onClick: () => void;
}

export const GameActionCard: React.FC<GameActionCardProps> = ({
  badge,
  title,
  subtitle,
  ctaLabel,
  accent = 'indigo',
  icon,
  badgeRight,
  onClick,
}) => {
  const styles = {
    amber: {
      wrap: 'border-amber-400/50 bg-gradient-to-br from-[#171209] via-[#271808] to-[#0b1325]',
      pill: 'bg-amber-500/20 text-amber-300 border-amber-400/40',
      btn: 'bg-amber-500 text-slate-950',
    },
    indigo: {
      wrap: 'border-indigo-400/50 bg-gradient-to-br from-[#0e102b] via-[#1c1342] to-[#081529]',
      pill: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/40',
      btn: 'bg-indigo-500 text-white',
    },
    emerald: {
      wrap: 'border-emerald-400/45 bg-gradient-to-br from-[#06181a] via-[#072622] to-[#06121b]',
      pill: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40',
      btn: 'bg-emerald-500 text-slate-950',
    },
    sky: {
      wrap: 'border-sky-400/45 bg-gradient-to-br from-[#07162d] via-[#0a2142] to-[#060f21]',
      pill: 'bg-sky-500/20 text-sky-300 border-sky-400/40',
      btn: 'bg-sky-500 text-slate-950',
    },
  }[accent];

  return (
    <button
      type="button"
      onClick={onClick}
      className={`oe-game-card w-full text-left rounded-2xl border p-5 text-white flex flex-col justify-between gap-4 cursor-pointer shadow-lg ${styles.wrap}`}
    >
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10.5px] font-extrabold uppercase tracking-wider ${styles.pill}`}>
            {icon}
            {badge}
          </span>
          {badgeRight && (
            <span className="font-mono-nums text-xs font-extrabold text-white bg-black/30 px-2.5 py-0.5 rounded-full border border-white/15">
              {badgeRight}
            </span>
          )}
        </div>
        <h3 className="font-display text-lg font-extrabold tracking-tight text-white">{title}</h3>
        <p className="text-xs text-slate-300 leading-relaxed">{subtitle}</p>
      </div>
      <div className="flex items-center justify-end">
        <span className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 ${styles.btn}`}>
          {ctaLabel} <ChevronRight className="w-3.5 h-3.5" />
        </span>
      </div>
    </button>
  );
};
