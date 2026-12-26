export type ThemeVariant = 'neon' | 'amber' | 'emerald' | 'rose';

const STORAGE_KEY = 'vigna:theme-variant';

export function getThemeVariant(): ThemeVariant {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'amber' || v === 'emerald' || v === 'rose' || v === 'neon') return v;
  } catch {
    /* ignore */
  }
  return 'neon';
}

export function setThemeVariant(v: ThemeVariant) {
  try {
    localStorage.setItem(STORAGE_KEY, v);
  } catch {
    /* ignore */
  }
  document.documentElement.setAttribute('data-theme', v);
}

export function applyThemeVariant() {
  document.documentElement.setAttribute('data-theme', getThemeVariant());
}

export const THEME_VARIANTS: { id: ThemeVariant; label: string }[] = [
  { id: 'neon', label: 'Neon Cyan' },
  { id: 'amber', label: 'Amber Gold' },
  { id: 'emerald', label: 'Emerald' },
  { id: 'rose', label: 'Rose' },
];
