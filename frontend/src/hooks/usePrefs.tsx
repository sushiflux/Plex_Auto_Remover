import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { detectInitialLanguage, setActiveLang, strings, type Strings } from '../i18n';
import { readStore, writeStore } from '../lib/storage';
import type { Lang, Theme } from '../types';

function initialTheme(): Theme {
  const urlTheme = new URLSearchParams(window.location.search).get('theme');
  if (urlTheme === 'light' || urlTheme === 'dark') return urlTheme;
  const saved = readStore('par-theme');
  if (saved === 'light' || saved === 'dark') return saved;
  // First start only: the operating system decides once, afterwards the user's choice counts.
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

interface PrefsValue {
  lang: Lang;
  t: Strings;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
}

const PrefsContext = createContext<PrefsValue | null>(null);

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(detectInitialLanguage);
  const [theme, setThemeState] = useState<Theme>(initialTheme);
  const [collapsed, setCollapsedState] = useState<boolean>(() => readStore('par-sidebar') === '1');

  // Set during render so code outside React (API client, validators) always sees the current language.
  setActiveLang(lang);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    writeStore('par-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
    writeStore('par-lang', lang);
  }, [lang]);

  const setCollapsed = useCallback((v: boolean) => {
    setCollapsedState(v);
    writeStore('par-sidebar', v ? '1' : '0');
  }, []);

  const value = useMemo<PrefsValue>(
    () => ({
      lang,
      t: strings[lang],
      setLang: setLangState,
      toggleLang: () => setLangState((l) => (l === 'de' ? 'en' : 'de')),
      theme,
      setTheme: setThemeState,
      toggleTheme: () => setThemeState((x) => (x === 'dark' ? 'light' : 'dark')),
      collapsed,
      setCollapsed,
    }),
    [lang, theme, collapsed, setCollapsed],
  );

  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

export function useLang(): PrefsValue {
  const ctx = useContext(PrefsContext);
  if (!ctx) throw new Error('useLang must be used inside PrefsProvider');
  return ctx;
}
