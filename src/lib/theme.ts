import { useCallback, useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';

/** Μόνο προτίμηση εμφάνισης ('light' | 'dark'). Το ίδιο κλειδί διαβάζει το public/theme-init.js. */
export const THEME_KEY = 'stocktracer_theme_v1';
const THEME_COLOR: Record<Theme, string> = { light: '#f6f6f7', dark: '#000000' };

export const isTheme = (value: unknown): value is Theme => value === 'light' || value === 'dark';

/** Αποθηκευμένη επιλογή, αλλιώς το prefers-color-scheme της συσκευής. */
export const resolveTheme = (): Theme => {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (isTheme(saved)) return saved;
  } catch {
    /* αποκλεισμένο storage: ακολουθεί τη συσκευή */
  }
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
};

const listeners = new Set<() => void>();

const currentTheme = (): Theme => {
  const attr = document.documentElement.getAttribute('data-theme');
  return isTheme(attr) ? attr : 'dark';
};

const apply = (theme: Theme) => {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  listeners.forEach((fn) => fn());
};

export const setTheme = (theme: Theme) => {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* δεν αποθηκεύεται, αλλά εφαρμόζεται για τη συνεδρία */
  }
  apply(theme);
};

/** Στη φόρτωση: ευθυγραμμίζει το attribute με την επιλογή (το theme-init.js το έχει ήδη κάνει πριν το paint). */
export const initTheme = () => apply(resolveTheme());

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const useTheme = () => {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => 'dark' as Theme);
  const toggle = useCallback(() => setTheme(currentTheme() === 'light' ? 'dark' : 'light'), []);
  return { theme, toggle };
};
