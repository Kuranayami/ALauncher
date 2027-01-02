export type ThemeId = 'emerald' | 'ocean' | 'nether' | 'violet' | 'daylight';

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  subtitle: string;
  mode: 'dark' | 'light';
  swatches: [string, string, string];
  accentHex: string;
  accentSecondaryHex: string;
  particleColors: [string, string, string];
  blockTop: [string, string, string];
  blockOreLeft: string;
  blockOreRight: string;
}

export const THEMES: ThemeDefinition[] = [
  {
    id: 'emerald',
    name: 'Emerald Slate',
    subtitle: 'Signature dark carbon studio with crisp emerald accents',
    mode: 'dark',
    swatches: ['#090d10', '#141c23', '#10b981'],
    accentHex: '#10b981',
    accentSecondaryHex: '#2dd4bf',
    particleColors: ['#34d399', '#2dd4bf', '#38bdf8'],
    blockTop: ['#6ee7b7', '#10b981', '#059669'],
    blockOreLeft: '#34d399',
    blockOreRight: '#2dd4bf',
  },
  {
    id: 'ocean',
    name: 'Deep Prismarine',
    subtitle: 'Midnight maritime slate with bright aqua highlights',
    mode: 'dark',
    swatches: ['#070e15', '#101d29', '#06b6d4'],
    accentHex: '#06b6d4',
    accentSecondaryHex: '#2dd4bf',
    particleColors: ['#22d3ee', '#2dd4bf', '#7dd3fc'],
    blockTop: ['#99f6e4', '#14b8a6', '#0f766e'],
    blockOreLeft: '#22d3ee',
    blockOreRight: '#5eead4',
  },
  {
    id: 'nether',
    name: 'Ember Basalt',
    subtitle: 'Warm volcanic charcoal with high-contrast amber glow',
    mode: 'dark',
    swatches: ['#10090c', '#1c1215', '#f97316'],
    accentHex: '#f97316',
    accentSecondaryHex: '#fb7185',
    particleColors: ['#fb923c', '#f43f5e', '#fde047'],
    blockTop: ['#fda4af', '#ef4444', '#b91c1c'],
    blockOreLeft: '#fb923c',
    blockOreRight: '#fde047',
  },
  {
    id: 'violet',
    name: 'Midnight Violet',
    subtitle: 'Deep charcoal workspace with electric amethyst highlights',
    mode: 'dark',
    swatches: ['#0a0a10', '#161621', '#7c5cff'],
    accentHex: '#7c5cff',
    accentSecondaryHex: '#a78bfa',
    particleColors: ['#8b6eff', '#a78bfa', '#38bdf8'],
    blockTop: ['#c4b5fd', '#7c5cff', '#5b3fe0'],
    blockOreLeft: '#a78bfa',
    blockOreRight: '#38bdf8',
  },
  {
    id: 'daylight',
    name: 'Studio Daylight',
    subtitle: 'High-contrast light workspace with forest emerald accents',
    mode: 'light',
    swatches: ['#eef2f6', '#ffffff', '#047857'],
    accentHex: '#047857',
    accentSecondaryHex: '#0d9488',
    particleColors: ['#10b981', '#0d9488', '#0284c7'],
    blockTop: ['#6ee7b7', '#10b981', '#047857'],
    blockOreLeft: '#10b981',
    blockOreRight: '#0284c7',
  },
];

export const THEME_MAP: Record<ThemeId, ThemeDefinition> = THEMES.reduce(
  (acc, t) => {
    acc[t.id] = t;
    return acc;
  },
  {} as Record<ThemeId, ThemeDefinition>
);

export function normalizeThemeId(raw: string | null | undefined): ThemeId {
  if (raw === 'end') return 'violet';
  if (raw && raw in THEME_MAP) return raw as ThemeId;
  return 'emerald';
}

export function getStoredTheme(): ThemeId {
  try {
    return normalizeThemeId(localStorage.getItem('alauncher_theme'));
  } catch {
    return 'emerald';
  }
}

export function applyThemeToDom(themeId: ThemeId): void {
  const safeId = normalizeThemeId(themeId);
  const root = document.documentElement;
  root.setAttribute('data-theme', safeId);
  const def = THEME_MAP[safeId];
  if (def.mode === 'light') {
    root.classList.remove('dark');
  } else {
    root.classList.add('dark');
  }
  try {
    localStorage.setItem('alauncher_theme', safeId);
  } catch {
    // ignore storage errors in restricted modes
  }
}
