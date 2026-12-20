export type PlatformThemeId =
  | 'default'
  | 'monochrome-bw'
  | 'cyber-purple'
  | 'emerald-fintech'
  | 'royal-gold'
  | 'ocean-aurora'
  | 'crimson-pro'
  | 'indigo-cosmos'
  | 'light-clean';

export type SiteLookMode = 'govt' | 'ai';

export interface PlatformTheme {
  id: PlatformThemeId;
  name: string;
  tag: string;
  desc: string;
  colors: [string, string, string, string];
  isDark: boolean;
}

export const PLATFORM_THEMES: PlatformTheme[] = [
  {
    id: 'default',
    name: 'Corporate Navy & Gold',
    tag: 'Classic',
    desc: 'Executive deep navy with sapphire blue buttons & gold highlights.',
    colors: ['#001A2E', '#002B49', '#0284c7', '#F59E0B'],
    isDark: true,
  },
  {
    id: 'monochrome-bw',
    name: 'Pure Black & White',
    tag: 'Monochrome Luxury',
    desc: 'Ultra-clean pitch-black obsidian cards with stark white borders & crisp B&W buttons.',
    colors: ['#000000', '#171717', '#ffffff', '#a3a3a3'],
    isDark: true,
  },
  {
    id: 'cyber-purple',
    name: 'Cyber Midnight Purple',
    tag: 'Neon Luxury',
    desc: 'Obsidian violet backdrop with neon magenta & electric purple glow.',
    colors: ['#0b0618', '#221046', '#9333ea', '#ec4899'],
    isDark: true,
  },
  {
    id: 'emerald-fintech',
    name: 'Emerald Wealth Matrix',
    tag: 'Fintech Pro',
    desc: 'Rich dark emerald green money theme with crisp mint accents.',
    colors: ['#031712', '#062e24', '#10b981', '#34d399'],
    isDark: true,
  },
  {
    id: 'royal-gold',
    name: 'Royal Black & Gold',
    tag: 'VIP Obsidian',
    desc: 'Luxury carbon obsidian dark mode paired with brushed champagne gold.',
    colors: ['#09090b', '#1c1917', '#f59e0b', '#fbbf24'],
    isDark: true,
  },
  {
    id: 'ocean-aurora',
    name: 'Ocean Aurora Cyan',
    tag: 'Deep Glass',
    desc: 'Modern deep-sea teal gradient with vibrant cyan & sky glow.',
    colors: ['#041821', '#083344', '#06b6d4', '#38bdf8'],
    isDark: true,
  },
  {
    id: 'crimson-pro',
    name: 'Crimson Velvet Pro',
    tag: 'Bold Executive',
    desc: 'High-contrast velvet burgundy dark mode with vivid ruby buttons.',
    colors: ['#18060c', '#3a0d1c', '#e11d48', '#fb7185'],
    isDark: true,
  },
  {
    id: 'indigo-cosmos',
    name: 'Indigo Space Nebula',
    tag: 'Ultra Modern',
    desc: 'Deep space cosmos backdrop with electric indigo & violet gradients.',
    colors: ['#070b1d', '#18214a', '#4f46e5', '#a78bfa'],
    isDark: true,
  },
  {
    id: 'light-clean',
    name: 'Clean Crisp Daylight',
    tag: 'Light Mode',
    desc: 'Bright white corporate daylight theme with sharp dark typography.',
    colors: ['#eef4fb', '#ffffff', '#0284c7', '#0f172a'],
    isDark: false,
  },
];

export const THEME_STORAGE_KEY = 'gp_theme';
export const LOOK_STORAGE_KEY = 'gp_site_look';

export function getStoredTheme(): PlatformThemeId {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY) as PlatformThemeId | null;
    if (saved && PLATFORM_THEMES.some((t) => t.id === saved)) return saved;
  } catch {
    // ignore
  }
  return 'light-clean';
}

export function applyPlatformTheme(themeId: PlatformThemeId): void {
  const theme = PLATFORM_THEMES.find((t) => t.id === themeId) || PLATFORM_THEMES[0];
  document.documentElement.setAttribute('data-theme', theme.id);
  document.documentElement.classList.toggle('dark', theme.isDark);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme.id);
  } catch {
    // ignore
  }
}

export function getStoredSiteLook(): SiteLookMode {
  try {
    const saved = localStorage.getItem(LOOK_STORAGE_KEY);
    if (saved === 'ai' || saved === 'govt') return saved;
  } catch {
    // ignore
  }
  return 'govt';
}

export function applySiteLook(mode: SiteLookMode): void {
  document.documentElement.setAttribute('data-site-look', mode);
  try {
    localStorage.setItem(LOOK_STORAGE_KEY, mode);
  } catch {
    // ignore
  }
}

export function cycleNextTheme(current: PlatformThemeId): PlatformThemeId {
  const idx = PLATFORM_THEMES.findIndex((t) => t.id === current);
  const next = PLATFORM_THEMES[(idx + 1) % PLATFORM_THEMES.length];
  return next.id;
}
