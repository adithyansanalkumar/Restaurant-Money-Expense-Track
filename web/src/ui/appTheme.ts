import { useSyncExternalStore } from 'react';

/** Per-phone look: 'dark' is the current design, 'classic' the earlier blue glass one. */
export type AppTheme = 'dark' | 'classic';

const KEY = 'appTheme';
const BAR: Record<AppTheme, string> = { dark: '#141415', classic: '#0A1B33' };
const listeners = new Set<() => void>();

function read(): AppTheme {
  try { return localStorage.getItem(KEY) === 'classic' ? 'classic' : 'dark'; } catch { return 'dark'; }
}

let current: AppTheme = read();

function apply(t: AppTheme) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[t]);
}

export const getTheme = (): AppTheme => current;

export function setTheme(t: AppTheme): void {
  current = t;
  try { localStorage.setItem(KEY, t); } catch { /* private mode: still switches for this visit */ }
  apply(t);
  listeners.forEach((l) => l());
}

/** Call once at startup, before the first render. */
export const applyStoredTheme = () => apply(current);

export function useTheme(): AppTheme {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getTheme);
}
