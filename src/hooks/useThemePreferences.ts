import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'dark' | 'light';
export type RoutinesViewMode = 'grid' | 'list';

export interface AccentPreset {
  id: string;
  name: string;
  hex: string;
  hoverHex: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'amber', name: 'Phosphor Amber', hex: '#E59B2C', hoverHex: '#F0AE44' },
  { id: 'orange', name: 'Signal Orange', hex: '#F97316', hoverHex: '#FB923C' },
  { id: 'crimson', name: 'Crimson Forge', hex: '#EF4444', hoverHex: '#F87171' },
  { id: 'lime', name: 'Acid Lime', hex: '#84CC16', hoverHex: '#A3E635' },
  { id: 'emerald', name: 'Emerald Volt', hex: '#10B981', hoverHex: '#34D399' },
  { id: 'cyan', name: 'Arc Cyan', hex: '#06B6D4', hoverHex: '#22D3EE' },
  { id: 'cobalt', name: 'Cobalt Pulse', hex: '#3B82F6', hoverHex: '#60A5FA' },
  { id: 'violet', name: 'Ultraviolet', hex: '#8B5CF6', hoverHex: '#A78BFA' },
];

export interface ThemePreferences {
  themeMode: ThemeMode;
  accentColor: string;
  routinesView: RoutinesViewMode;
}

const STORAGE_KEY = 'irondeck_prefs_v1';

export const DEFAULT_PREFERENCES: ThemePreferences = {
  themeMode: 'dark',
  accentColor: '#E59B2C',
  routinesView: 'grid',
};

const HEX_REGEX = /^#[0-9a-fA-F]{6}$/;

export function normalizeHex(input: string, fallback = DEFAULT_PREFERENCES.accentColor): string {
  const trimmed = input.trim().toUpperCase();
  if (HEX_REGEX.test(trimmed)) return trimmed;
  return fallback;
}

function parseRgb(hex: string): [number, number, number] {
  const clean = normalizeHex(hex).slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

/** WCAG relative luminance (0..1) */
function getRelativeLuminance(hex: string): number {
  const [r, g, b] = parseRgb(hex).map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Pick crisp dark or white text ink for maximum button contrast */
export function getReadableInkColor(hex: string): string {
  const luminance = getRelativeLuminance(hex);
  return luminance > 0.34 ? '#090909' : '#FFFFFF';
}

/** Lighten or darken slightly for button hover state */
export function deriveHoverHex(hex: string): string {
  const preset = ACCENT_PRESETS.find((p) => p.hex.toUpperCase() === hex.toUpperCase());
  if (preset) return preset.hoverHex;

  const [r, g, b] = parseRgb(hex);
  const lum = getRelativeLuminance(hex);
  const mixTarget = lum > 0.65 ? 0 : 255;
  const amount = 0.14;
  const blend = (c: number) =>
    Math.max(0, Math.min(255, Math.round(c + (mixTarget - c) * amount)))
      .toString(16)
      .padStart(2, '0');
  return `#${blend(r)}${blend(g)}${blend(b)}`.toUpperCase();
}

function loadPreferences(): ThemePreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<ThemePreferences>;
    return {
      themeMode: parsed.themeMode === 'light' ? 'light' : 'dark',
      accentColor:
        typeof parsed.accentColor === 'string'
          ? normalizeHex(parsed.accentColor)
          : DEFAULT_PREFERENCES.accentColor,
      routinesView: parsed.routinesView === 'list' ? 'list' : 'grid',
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function applyThemeToDom(prefs: ThemePreferences) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (prefs.themeMode === 'light') {
    root.classList.remove('dark');
    root.classList.add('light');
  } else {
    root.classList.remove('light');
    root.classList.add('dark');
  }

  const accent = normalizeHex(prefs.accentColor);
  root.style.setProperty('--color-amber-crt', accent);
  root.style.setProperty('--color-amber-bright', deriveHoverHex(accent));
  root.style.setProperty('--color-accent-ink', getReadableInkColor(accent));

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', prefs.themeMode === 'light' ? '#F5F5F3' : '#000000');
  }
}

export function useThemePreferences() {
  const [prefs, setPrefs] = useState<ThemePreferences>(() => {
    const initial = loadPreferences();
    applyThemeToDom(initial);
    return initial;
  });

  useEffect(() => {
    applyThemeToDom(prefs);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota errors in restricted contexts
    }
  }, [prefs]);

  const setThemeMode = useCallback((themeMode: ThemeMode) => {
    setPrefs((prev) => ({ ...prev, themeMode }));
  }, []);

  const setAccentColor = useCallback((hex: string) => {
    const normalized = normalizeHex(hex);
    setPrefs((prev) => ({ ...prev, accentColor: normalized }));
  }, []);

  const setRoutinesView = useCallback((routinesView: RoutinesViewMode) => {
    setPrefs((prev) => ({ ...prev, routinesView }));
  }, []);

  const resetPreferences = useCallback(() => {
    setPrefs(DEFAULT_PREFERENCES);
  }, []);

  return {
    ...prefs,
    setThemeMode,
    setAccentColor,
    setRoutinesView,
    resetPreferences,
  };
}
