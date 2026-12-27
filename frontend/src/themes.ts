export type ThemeId = 'violet' | 'emerald' | 'nether' | 'ocean' | 'daylight';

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
    id: 'violet',
    name: 'Violet Obsidian',
    subtitle: 'Signature dark launcher with electric violet glow',
    mode: 'dark',
    swatches: ['#09090e', '#14141d', '#7c5cff'],
    accentHex: '#7c5cff',
    accentSecondaryHex: '#a78bfa',
    particleColors: ['#8b6eff', '#a78bfa', '#38bdf8'],
    blockTop: ['#c4b5fd', '#7c5cff', '#5b3fe0'],
    blockOreLeft: '#a78bfa',
    blockOreRight: '#38bdf8',
  },
  {
    id: 'emerald',
    name: 'Emerald Night',
    subtitle: 'Deep matte obsidian with Minecraft emerald glow',
    mode: 'dark',
    swatches: ['#090c10', '#131820', '#22c55e'],
    accentHex: '#22c55e',
    accentSecondaryHex: '#34d399',
    particleColors: ['#4ade80', '#34d399', '#38bdf8'],
    blockTop: ['#6ee7b7', '#22c55e', '#16a34a'],
    blockOreLeft: '#34d399',
    blockOreRight: '#38bdf8',
  },
  {
    id: 'nether',
    name: 'Nether Crimson',
    subtitle: 'Volcanic dark basalt with molten ember orange',
    mode: 'dark',
    swatches: ['#10090c', '#1c1115', '#f97316'],
    accentHex: '#f97316',
    accentSecondaryHex: '#fb7185',
    particleColors: ['#fb923c', '#f43f5e', '#fde047'],
    blockTop: ['#fda4af', '#ef4444', '#b91c1c'],
    blockOreLeft: '#fb923c',
    blockOreRight: '#fde047',
  },
  {
    id: 'ocean',
    name: 'Deep Prismarine',
    subtitle: 'Midnight abyss surfaces with electric aqua',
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
    id: 'daylight',
    name: 'Overworld Daylight',
    subtitle: 'Crisp studio light mode with violet accents',
    mode: 'light',
    swatches: ['#f3f4f8', '#ffffff', '#6d4aff'],
    accentHex: '#6d4aff',
    accentSecondaryHex: '#16a34a',
    particleColors: ['#7c5cff', '#22c55e', '#0ea5e9'],
    blockTop: ['#6ee7b7', '#22c55e', '#15803d'],
    blockOreLeft: '#22c55e',
    blockOreRight: '#6d4aff',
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
  return 'violet';
}

export function getStoredTheme(): ThemeId {
  try {
    return normalizeThemeId(localStorage.getItem('alauncher_theme'));
  } catch {
    return 'violet';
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
    // ignore
  }
}
