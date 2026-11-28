import { create } from 'zustand';

export type ThemeMode = 'light' | 'dark';

const apply = (m: ThemeMode) => {
  document.documentElement.classList.toggle('dark', m === 'dark');
  document.documentElement.dataset.theme = m;
};

interface ThemeState {
  mode: ThemeMode;
  hydrate: () => void;
  set: (m: ThemeMode) => void;
  toggle: () => void;
}

/** Single source of truth for light/dark; syncs Astryx <Theme mode>, the .dark class (Tailwind) and localStorage. Dark is the default. */
export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: 'dark',
  hydrate: () => {
    let m: ThemeMode = 'dark';
    try { if (localStorage.getItem('theme') === 'light') m = 'light'; } catch { /* storage unavailable */ }
    apply(m);
    set({ mode: m });
  },
  set: (m) => {
    apply(m);
    try { localStorage.setItem('theme', m); } catch { /* storage unavailable */ }
    set({ mode: m });
  },
  toggle: () => get().set(get().mode === 'dark' ? 'light' : 'dark'),
}));
