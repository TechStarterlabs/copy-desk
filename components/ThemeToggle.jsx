'use client';

import { useEffect, useState } from 'react';

const KEY = 'tsl-theme';
// Server rendering has no document: the knob position comes from html[data-theme] in CSS, so only the label waits for mount.
const current = () => (typeof document === 'undefined' ? 'light' : document.documentElement.getAttribute('data-theme') || 'light');

// Light / dark switch. Follows the system setting until the user picks one, then remembers it.
export default function ThemeToggle() {
  const [theme, setTheme] = useState('light'); // same first render as the server; synced from <html> on mount

  useEffect(() => {
    setTheme(current());
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e) => {
      if (localStorage.getItem(KEY)) return; // user chose explicitly
      const t = e.matches ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', t);
      setTheme(t);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const toggle = () => {
    const t = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', t);
    try {
      localStorage.setItem(KEY, t);
    } catch {}
    setTheme(t);
  };

  return (
    <button className="theme-toggle" onClick={toggle} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
      <span className="knob" aria-hidden />
      <svg className="sun" viewBox="0 0 24 24" width="16" height="16" aria-hidden>
        <circle cx="12" cy="12" r="4.2" fill="currentColor" />
        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
        </g>
      </svg>
      <svg className="moon" viewBox="0 0 24 24" width="16" height="16" aria-hidden>
        <path d="M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a8.5 8.5 0 1 0 11.1 11.1Z" fill="currentColor" />
      </svg>
    </button>
  );
}
