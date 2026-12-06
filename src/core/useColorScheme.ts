import { useCallback, useEffect, useState } from 'react';
import type { ColorSchemePreference } from '../types/chess';

const COLOR_SCHEME_KEY = 'color-scheme';

function readStoredScheme(): ColorSchemePreference {
  try {
    const val = window.localStorage.getItem(COLOR_SCHEME_KEY);
    if (val === 'light' || val === 'dark') return val;
  } catch {
    // localStorage erişilemezse sistem tercihini kullan
  }
  return 'auto';
}

function getSystemScheme(): 'light' | 'dark' {
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

function applySchemeToDocument(pref: ColorSchemePreference): void {
  if (typeof document === 'undefined') return;
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]'
  );
  if (pref === 'auto') {
    if (meta) meta.content = 'light dark';
    delete document.documentElement.dataset.colorScheme;
  } else {
    if (meta) meta.content = pref;
    document.documentElement.dataset.colorScheme = pref;
  }
}

export function useColorScheme() {
  const [preference, setPreferenceState] = useState<ColorSchemePreference>(() =>
    typeof window === 'undefined' ? 'auto' : readStoredScheme()
  );
  const [systemScheme, setSystemScheme] = useState<'light' | 'dark'>(() =>
    getSystemScheme()
  );

  // DOM <meta name="color-scheme"> ve data-color-scheme eşitlemesi
  useEffect(() => {
    applySchemeToDocument(preference);
  }, [preference]);

  // Sistem teması değişimlerini canlı takip et
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      setSystemScheme(e.matches ? 'dark' : 'light');
    };
    setSystemScheme(mq.matches ? 'dark' : 'light');
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  // Başka sekmeden yapılan tema değişimini eşitle
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== COLOR_SCHEME_KEY && e.key !== null) return;
      const next = readStoredScheme();
      setPreferenceState(next);
      applySchemeToDocument(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setPreference = useCallback((next: ColorSchemePreference) => {
    setPreferenceState(next);
    applySchemeToDocument(next);
    try {
      if (next === 'auto') {
        window.localStorage.removeItem(COLOR_SCHEME_KEY);
      } else {
        window.localStorage.setItem(COLOR_SCHEME_KEY, next);
      }
    } catch {
      // Kalıcılık başarısız olsa da sayfa teması uygulanır
    }
  }, []);

  const resolvedScheme: 'light' | 'dark' =
    preference === 'auto' ? systemScheme : preference;

  return {
    preference,
    resolvedScheme,
    systemScheme,
    setPreference,
  };
}
