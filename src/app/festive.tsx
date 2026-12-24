'use client';

import { useCallback, useEffect, useState } from 'react';

const SNOW_KEY = 'starnex-snow';
const GREETING_MS = 3800;

/** The year being celebrated from 1 December to 14 January, otherwise null. */
export function newYearSeason(now = new Date()) {
  if (now.getMonth() === 11) return now.getFullYear() + 1;
  if (now.getMonth() === 0 && now.getDate() <= 14) return now.getFullYear();
  return null;
}

/** Decided after mount, because the server does not know the visitor's date or saved choice. */
export function useFestive() {
  const [year, setYear] = useState<number | null>(null);
  const [snow, setSnow] = useState(false);
  useEffect(() => {
    const season = newYearSeason();
    let saved: string | null = null;
    try { saved = localStorage.getItem(SNOW_KEY); } catch { /* storage may be blocked */ }
    setYear(season);
    setSnow(saved ? saved === 'on' : season !== null);
  }, []);
  const toggleSnow = useCallback(() => setSnow(on => {
    try { localStorage.setItem(SNOW_KEY, on ? 'off' : 'on'); } catch { /* storage may be blocked */ }
    return !on;
  }), []);
  return { year, snow, toggleSnow };
}

const flakes = Array.from({ length: 22 }, (_, i) => ({
  left: `${(i * 37) % 100}%`,
  fontSize: 7 + ((i * 5) % 11),
  opacity: 0.25 + ((i * 7) % 6) / 10,
  animationDuration: `${8 + ((i * 3) % 9)}s`,
  animationDelay: `${-((i * 13) % 17)}s`,
  '--drift': `${((i * 29) % 70) - 35}px`,
}) as React.CSSProperties);

export function Snow({ paused }: { paused: boolean }) {
  return <div className={`snow${paused ? ' paused' : ''}`} aria-hidden="true">{flakes.map((style, i) => <i key={i} style={style}>{i % 3 ? '●' : '❄'}</i>)}</div>;
}

export function NewYearGreeting({ year, name }: { year: number; name: string | null }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setOpen(false), GREETING_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!open) return null;
  return <button className="greeting" onClick={() => setOpen(false)}>
    <span className="greeting-tree">🎄</span>
    <span className="greeting-year">{String(year).split('').map((digit, i) => <b key={i} style={{ animationDelay: `${0.25 + i * 0.12}s` }}>{digit}</b>)}</span>
    <strong>Yangi yilingiz bilan{name ? `, ${name}` : ''}!</strong>
    <span className="greeting-wish">Yangi yil omad va yulduzlarga boy bo‘lsin ✨</span>
  </button>;
}
