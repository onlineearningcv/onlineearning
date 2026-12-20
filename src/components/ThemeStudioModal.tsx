import React from 'react';
import { Check, Palette, Sparkles, X, Building2 } from 'lucide-react';
import {
  PLATFORM_THEMES,
  type PlatformThemeId,
  type SiteLookMode,
} from '../data/themes';

interface ThemeStudioModalProps {
  open: boolean;
  onClose: () => void;
  activeTheme: PlatformThemeId;
  onSelectTheme: (id: PlatformThemeId) => void;
  siteLook: SiteLookMode;
  onSelectSiteLook: (mode: SiteLookMode) => void;
}

export const ThemeStudioModal: React.FC<ThemeStudioModalProps> = ({
  open,
  onClose,
  activeTheme,
  onSelectTheme,
  siteLook,
  onSelectSiteLook,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="oe-theme-card max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
              <Palette className="h-5 w-5 text-sky-600 dark:text-sky-400" />
              <span>Theme Studio &amp; Dual Site Look</span>
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Choose from 9 curated palettes and switch between Classic Govt Desk and Glassmorphic AI look.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label="Close Theme Studio"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Dual Site Look */}
        <div className="mt-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Site Aesthetic Mode
          </div>
          <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => onSelectSiteLook('govt')}
              className={`flex items-start gap-3 rounded-lg border p-3.5 text-left transition ${
                siteLook === 'govt'
                  ? 'border-sky-600 bg-sky-50 dark:border-sky-500 dark:bg-sky-950/30'
                  : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
              }`}
            >
              <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-sky-700 dark:text-sky-400" />
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">Classic Corporate / Govt Desk</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Sharp structured panels with crisp flat contrast.
                </div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => onSelectSiteLook('ai')}
              className={`flex items-start gap-3 rounded-lg border p-3.5 text-left transition ${
                siteLook === 'ai'
                  ? 'border-violet-600 bg-violet-50 dark:border-violet-500 dark:bg-violet-950/30'
                  : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
              }`}
            >
              <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-violet-600 dark:text-violet-400" />
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">AI Glassmorphic Future</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Ambient radial aurora glows and elevated translucent cards.
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* 9 Platform Themes */}
        <div className="mt-6">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            9 Curated Themes
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {PLATFORM_THEMES.map((theme) => {
              const selected = theme.id === activeTheme;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => onSelectTheme(theme.id)}
                  className={`flex flex-col rounded-lg border p-3 text-left transition ${
                    selected
                      ? 'border-sky-600 bg-sky-50/70 ring-1 ring-sky-600 dark:border-sky-400 dark:bg-sky-950/30 dark:ring-sky-400'
                      : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {theme.colors.map((hex, i) => (
                        <span
                          key={i}
                          className="h-4 w-4 rounded-sm border border-black/15 dark:border-white/20"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                    {selected && (
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-sky-600 text-white">
                        <Check className="h-3 w-3" />
                      </span>
                    )}
                  </div>
                  <div className="mt-2.5 text-sm font-bold text-slate-900 dark:text-white">{theme.name}</div>
                  <div className="mt-0.5 text-[11px] font-medium text-sky-700 dark:text-sky-400">{theme.tag}</div>
                  <p className="mt-1 text-xs leading-snug text-slate-500 dark:text-slate-400">{theme.desc}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
