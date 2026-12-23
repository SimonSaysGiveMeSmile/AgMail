'use client';

import { useTheme } from './ThemeProvider';

export default function ThemeToggle() {
  const { setTheme, resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  return (
    <button
      type="button" onClick={() => setTheme(dark ? 'light' : 'dark')}
      className="theme-control" aria-label="Toggle theme" aria-pressed={dark}
      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
    >
      <svg width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7"
        viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {dark ? <path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.36 6.36-.7-.7M6.34 6.34l-.7-.7m12.72 0-.7.7M6.34 17.66l-.7.7M16 12a4 4 0 11-8 0 4 4 0 018 0z"/>
          : <path d="M20.4 15.35A9 9 0 018.65 3.65 9 9 0 1020.4 15.35z" />}
      </svg>
    </button>
  );
}
