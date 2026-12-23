'use client';

import React, { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';

type Theme = 'light' | 'dark' | 'system';

interface ThemeContextType {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  resolvedTheme: 'light' | 'dark';
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const lightModeQuery = '(prefers-color-scheme: light)';

function subscribe(onChange: () => void) {
  const media = window.matchMedia(lightModeQuery);
  media.addEventListener('change', onChange);
  window.addEventListener('storage', onChange);
  return () => {
    media.removeEventListener('change', onChange);
    window.removeEventListener('storage', onChange);
  };
}

function readPreference(): Theme {
  try {
    const saved = localStorage.getItem('theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Browsers with blocked storage can still switch themes for this visit.
  }
  return 'system';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const preference = useSyncExternalStore(subscribe, readPreference, (): Theme => 'system');
  const isLight = useSyncExternalStore(subscribe, () => window.matchMedia(lightModeQuery).matches, () => false);
  const [override, setOverride] = useState<Theme>();
  const theme = override ?? preference;
  const resolvedTheme = theme === 'system' ? (isLight ? 'light' : 'dark') : theme;

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
  }, [resolvedTheme]);

  const setTheme = (newTheme: Theme) => {
    setOverride(newTheme);
    try {
      localStorage.setItem('theme', newTheme);
    } catch {
      // The in-memory selection remains active.
    }
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme, resolvedTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
