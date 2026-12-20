import React, { useEffect, useState } from 'react';

interface BrandMarkProps {
  className?: string;
  rotate?: boolean;
  variantIndex?: number;
}

export const LOGO_VARIANT_NAMES = [
  'Lettermark Payment Loop',
  'Envelope Payout Wing',
  'Hexagon Wallet-G',
  'Folded Ribbon G',
  'Infinite Pay Circle',
  'Minimalist Fintech Badge',
] as const;

export const LOGO_ROTATION_KEY = 'oe_logo_idx';

export function triggerLogoRotate(): void {
  try {
    const curr = Number(localStorage.getItem(LOGO_ROTATION_KEY) || '0');
    const next = (Number.isFinite(curr) ? curr + 1 : 1) % 6;
    localStorage.setItem(LOGO_ROTATION_KEY, String(next));
    window.dispatchEvent(new CustomEvent('oe:rotate-logo', { detail: next }));
  } catch {
    // ignore
  }
}

export const BrandMark: React.FC<BrandMarkProps> = ({
  className = 'w-8 h-8',
  rotate = false,
  variantIndex,
}) => {
  const [autoIdx, setAutoIdx] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(LOGO_ROTATION_KEY) || '0');
      return Number.isFinite(saved) ? saved % 6 : 0;
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    if (variantIndex !== undefined) return;
    const onRotate = (e: Event) => {
      const custom = e as CustomEvent<number>;
      setAutoIdx(typeof custom.detail === 'number' ? custom.detail % 6 : (prev) => (prev + 1) % 6);
    };
    window.addEventListener('oe:rotate-logo', onRotate);
    let timer: number | undefined;
    if (rotate) {
      timer = window.setInterval(() => {
        setAutoIdx((prev) => {
          const next = (prev + 1) % 6;
          try {
            localStorage.setItem(LOGO_ROTATION_KEY, String(next));
          } catch {
            // ignore
          }
          return next;
        });
      }, 60000);
    }
    return () => {
      window.removeEventListener('oe:rotate-logo', onRotate);
      if (timer) window.clearInterval(timer);
    };
  }, [rotate, variantIndex]);

  const idx = (variantIndex ?? autoIdx) % 6;

  switch (idx) {
    case 1:
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <defs>
            <linearGradient id="oeLogo2" x1="6" y1="12" x2="58" y2="52" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#22d3ee" />
              <stop offset="55%" stopColor="#3b82f6" />
              <stop offset="100%" stopColor="#a855f7" />
            </linearGradient>
          </defs>
          <rect x="8" y="18" width="40" height="30" rx="6" stroke="url(#oeLogo2)" strokeWidth="5" />
          <path d="M10 21L28 35L53 14" stroke="url(#oeLogo2)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M44 12L56 12L54 24" stroke="#22d3ee" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 2:
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <defs>
            <linearGradient id="oeLogo3" x1="10" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#22d3ee" />
              <stop offset="50%" stopColor="#6366f1" />
              <stop offset="100%" stopColor="#fbbf24" />
            </linearGradient>
          </defs>
          <path d="M48 19L32 10L14 20V44L32 54L50 44V35" stroke="url(#oeLogo3)" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="28" y="25" width="20" height="14" rx="3.5" fill="url(#oeLogo3)" />
          <circle cx="43" cy="32" r="2" fill="#0f172a" />
          <path d="M51 15L52.5 18.5L56 20L52.5 21.5L51 25L49.5 21.5L46 20L49.5 18.5Z" fill="#fde047" />
        </svg>
      );
    case 3:
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <defs>
            <linearGradient id="oeLogo4a" x1="12" y1="8" x2="52" y2="30" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#22d3ee" />
              <stop offset="100%" stopColor="#3b82f6" />
            </linearGradient>
            <linearGradient id="oeLogo4b" x1="12" y1="32" x2="52" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="50%" stopColor="#6366f1" />
              <stop offset="100%" stopColor="#c084fc" />
            </linearGradient>
          </defs>
          <path d="M24 10H52L44 20H24L14 30V18L24 10Z" fill="url(#oeLogo4a)" />
          <path d="M14 28L24 38H40V32H52V46L42 54H22L14 44V28Z" fill="url(#oeLogo4b)" />
        </svg>
      );
    case 4:
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <defs>
            <linearGradient id="oeLogo5" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#22d3ee" />
              <stop offset="50%" stopColor="#3b82f6" />
              <stop offset="100%" stopColor="#fbbf24" />
            </linearGradient>
          </defs>
          <circle cx="32" cy="32" r="23" stroke="url(#oeLogo5)" strokeWidth="5" />
          <path d="M18 32C18 26 26 26 32 32C38 38 46 38 46 32C46 26 38 26 32 32C26 38 18 38 18 32Z" stroke="url(#oeLogo5)" strokeWidth="4.5" strokeLinecap="round" />
        </svg>
      );
    case 5:
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <defs>
            <linearGradient id="oeLogo6" x1="12" y1="8" x2="52" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#22d3ee" />
              <stop offset="55%" stopColor="#3b82f6" />
              <stop offset="100%" stopColor="#fde047" />
            </linearGradient>
          </defs>
          <path d="M32 8L50 15V31C50 43 42 51 32 56C22 51 14 43 14 31V15L32 8Z" stroke="url(#oeLogo6)" strokeWidth="5" strokeLinejoin="round" />
          <path d="M23 31L29.5 37.5L44 22" stroke="#22d3ee" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <defs>
            <linearGradient id="oeLogo1" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#22d3ee" />
              <stop offset="50%" stopColor="#3b82f6" />
              <stop offset="100%" stopColor="#a855f7" />
            </linearGradient>
          </defs>
          <path d="M46 19.5A18 18 0 1 0 49 39" stroke="url(#oeLogo1)" strokeWidth="8.5" strokeLinecap="round" />
          <path d="M33 32H49V46" stroke="url(#oeLogo1)" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M41 26L52 34L43 43" fill="url(#oeLogo1)" />
        </svg>
      );
  }
};
