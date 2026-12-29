'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const SNOW_KEY = 'starnex-snow';
const GREETING_MS = 4600;

/** Every December the coming year is greeted, and the greeting is gone on 1 January. It snows until 4 January. */
export const festiveDays = (now = new Date()) => {
  const december = now.getMonth() === 11;
  return { year: december ? now.getFullYear() + 1 : null, snowy: december || (now.getMonth() === 0 && now.getDate() < 5) };
};

/** Decided after mount, because the server does not know the visitor's date or saved choice: `dated` tells that it is. */
export function useFestive() {
  const [dated, setDated] = useState(false);
  const [snowy, setSnowy] = useState(false);
  const [year, setYear] = useState<number | null>(null);
  const [snow, setSnow] = useState(false);
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(SNOW_KEY); } catch { /* storage may be blocked */ }
    const today = festiveDays();
    setYear(today.year);
    setSnowy(today.snowy);
    setSnow(saved !== 'off');
    setDated(true);
  }, []);
  const toggleSnow = useCallback(() => setSnow(on => {
    try { localStorage.setItem(SNOW_KEY, on ? 'off' : 'on'); } catch { /* storage may be blocked */ }
    return !on;
  }), []);
  return { dated, year, snowy, snow, toggleSnow };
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

const lights = ['#f3bd45', '#fff3d0', '#e39a2d', '#e6e6ea'];
/** A fir of three layers standing on (x, y). */
const fir = (x: number, y: number, size: number) => [0, 1, 2].map(i => {
  const half = size * (0.17 + i * 0.09), top = y - size * (1 - i * 0.25), foot = top + size * 0.45;
  return `M${x} ${top}L${x + half} ${foot}Q${x} ${foot - size * 0.07} ${x - half} ${foot}Z`;
}).join('') + `M${x - size * 0.03} ${y - size * 0.14}h${size * 0.06}v${size * 0.18}h${-size * 0.06}Z`;
const far = Array.from({ length: 22 }, (_, i) => fir(i * 58 + ((i * 17) % 23), 176 - ((i * 13) % 14), 62 + ((i * 29) % 34))).join('');
const near = Array.from({ length: 13 }, (_, i) => fir(i * 98 + ((i * 31) % 37), 208 - ((i * 7) % 10), 88 + ((i * 37) % 46))).join('');

/** A snowy wood along the bottom of the window, behind everything. */
export function Forest() {
  return <svg className="forest" viewBox="0 0 1200 230" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <path d={far} fill="#2a2a31" opacity=".7"/><path d="M0 172Q200 146 420 170T860 164T1200 172V230H0Z" fill="#33333b" opacity=".5"/>
    <path d={near} fill="#17171b"/><path d="M0 206Q260 178 560 204T1200 198V230H0Z" fill="#e6e6ea" opacity=".14"/>
    {Array.from({ length: 16 }, (_, i) => <circle key={i} className="twinkle" cx={42 + i * 74} cy={132 + ((i * 23) % 56)} r="2.2" fill={lights[i % 4]} style={{ animationDelay: `${-((i * 7) % 11) / 3}s` }}/>)}
  </svg>;
}

/** A string of lights in five arcs. */
export function Garland() {
  return <div className="garland" aria-hidden="true">
    <svg viewBox="0 0 500 26" preserveAspectRatio="none">{[0, 1, 2, 3, 4].map(i => <path key={i} d={`M${i * 100} 2Q${i * 100 + 50} 34 ${i * 100 + 100} 2`}/>)}</svg>
    {Array.from({ length: 20 }, (_, i) => {
      const along = ((i % 4) + 0.5) / 4;
      return <i key={i} style={{ left: `${(Math.floor(i / 4) + along) * 20}%`, top: 2 + 64 * along * (1 - along), color: lights[i % 4], animationDelay: `${-(i % 4) * 0.7}s` }}/>;
    })}
  </div>;
}

/** Counts down to midnight; `onShow` is called at midnight and when the row is tapped. */
export function NewYearCountdown({ year, onShow }: { year: number; onShow: () => void }) {
  const [left, setLeft] = useState(() => new Date(year, 0, 1).getTime() - Date.now());
  const waiting = left > 0, show = useRef(onShow);
  show.current = onShow;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => {
      const next = new Date(year, 0, 1).getTime() - Date.now();
      setLeft(next);
      if (next <= 0) show.current();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [year, waiting]);
  const seconds = Math.max(0, Math.ceil(left / 1000));
  const parts = [[Math.floor(seconds / 86400), 'kun'], [Math.floor(seconds / 3600) % 24, 'soat'], [Math.floor(seconds / 60) % 60, 'daq'], [seconds % 60, 'son']] as const;
  return <button className="countdown" onClick={onShow}>
    {waiting ? <><span>Yangi <b>{year}</b>-yilgacha</span><span className="countdown-time">{parts.map(([value, unit]) => <span key={unit}><b key={value}>{String(value).padStart(2, '0')}</b><small>{unit}</small></span>)}</span></>
      : <span>✨ Yangi <b>{year}</b>-yil muborak bo‘lsin!</span>}
  </button>;
}

/** Fireworks on a canvas: a burst every half a second for as long as it is shown. */
function Fireworks() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current, pen = canvas?.getContext('2d');
    if (!canvas || !pen || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const scale = Math.min(2, window.devicePixelRatio || 1), width = canvas.clientWidth, height = canvas.clientHeight;
    canvas.width = width * scale; canvas.height = height * scale;
    pen.scale(scale, scale);
    pen.lineCap = 'round';
    let sparks: Array<{ x: number; y: number; vx: number; vy: number; age: number; life: number; color: string }> = [];
    let frame = 0, last = performance.now(), wait = 0.35, count = 0;
    const draw = (time: number) => {
      const step = Math.min(0.04, (time - last) / 1000);
      last = time; wait -= step;
      if (wait <= 0) {
        wait = 0.5;
        // Left and right in turn, above the tree, so that the words stay readable.
        const x = width * (count % 2 ? 0.62 + Math.random() * 0.28 : 0.1 + Math.random() * 0.28), y = height * (0.1 + Math.random() * 0.2), color = lights[count % 4], power = 170 + Math.random() * 90;
        for (let i = 0; i < 60; i += 1) {
          const angle = (i / 60) * Math.PI * 2, speed = power * (i % 2 ? 1 : 0.6) * (0.9 + Math.random() * 0.2);
          sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, age: 0, life: 1.3 + Math.random() * 0.5, color: i % 5 ? color : '#ffffff' });
        }
        count += 1;
      }
      pen.clearRect(0, 0, width, height);
      sparks = sparks.filter(spark => (spark.age += step) < spark.life);
      for (const spark of sparks) {
        const slow = 1 - 1.5 * step;
        spark.vx *= slow; spark.vy = spark.vy * slow + 55 * step;
        spark.x += spark.vx * step; spark.y += spark.vy * step;
        pen.globalAlpha = (1 - spark.age / spark.life) ;
        pen.strokeStyle = spark.color; pen.lineWidth = 2.6;
        pen.beginPath(); pen.moveTo(spark.x, spark.y); pen.lineTo(spark.x - spark.vx * 0.07, spark.y - spark.vy * 0.07); pen.stroke();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas className="fireworks" ref={ref} aria-hidden="true"/>;
}

const balls = [[60, 47], [49, 62], [71, 66], [58, 78], [42, 88], [78, 91], [62, 99], [34, 112], [52, 117], [86, 114], [70, 121]];
function Tree() {
  return <svg className="greeting-tree" viewBox="0 0 120 150" aria-hidden="true">
    <defs><linearGradient id="fir" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#5d9a7c"/><stop offset=".55" stopColor="#2f6a4f"/><stop offset="1" stopColor="#1a4031"/></linearGradient></defs>
    <rect x="54" y="124" width="12" height="18" rx="2" fill="#5a4636"/>
    {['M60 72L100 122Q60 136 20 122Z', 'M60 48L90 94Q60 106 30 94Z', 'M60 22L80 64Q60 73 40 64Z'].map((d, i) => <path key={d} className="tier" d={d} fill="url(#fir)" stroke="#ffffff26" style={{ animationDelay: `${i * 0.16}s` }}/>)}
    {balls.map(([x, y], i) => <circle key={i} className="twinkle" cx={x} cy={y} r="3" fill={lights[i % 4]} style={{ animationDelay: `${-((i * 5) % 7) / 3}s` }}/>)}
    <path className="top-star" d="M60 6l4.4 9 9.9 1.4-7.2 7 1.7 9.9L60 28.6l-8.8 4.7 1.7-9.9-7.2-7 9.9-1.4Z" fill="#f3bd45"/>
  </svg>;
}

/** The star of the shop's logo; the name stands under it. */
const Logo = () => <svg className="greeting-logo" viewBox="0 0 150 144" aria-hidden="true"><path d="M75.0 10.0L93.8 50.1L137.8 55.6L105.4 85.9L113.8 129.4L75.0 108.0L36.2 129.4L44.6 85.9L12.2 55.6L56.2 50.1Z" fill="#f3bd45" stroke="#f3bd45" strokeWidth="10" strokeLinejoin="round"/></svg>;
const SHOWN_MS = 3200;

/** The logo that opens the shop outside the New Year days; a tap closes it at once. */
export function Welcome({ name }: { name: string | null }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setOpen(false), SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!open) return null;
  return <button className="greeting plain" style={{ animationDuration: `${SHOWN_MS}ms` }} onClick={() => setOpen(false)}>
    <Logo/>
    <span className="greeting-year">{'STARNEX'.split('').map((letter, i) => <b key={i} style={{ animationDelay: `${0.2 + i * 0.08}s` }}>{letter}</b>)}</span>
    <strong>Xush kelibsiz{name ? `, ${name}` : ''}!</strong>
  </button>;
}

export function NewYearGreeting({ year, name }: { year: number; name: string | null }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setOpen(false), GREETING_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!open) return null;
  return <button className="greeting" onClick={() => setOpen(false)}>
    <Forest/><Fireworks/><Tree/>
    <span className="greeting-year">{String(year).split('').map((digit, i) => <b key={i} style={{ animationDelay: `${0.25 + i * 0.12}s` }}>{digit}</b>)}</span>
    <strong>Yangi yilingiz bilan{name ? `, ${name}` : ''}!</strong>
    <span className="greeting-wish">Yangi yil omad va yulduzlarga boy bo‘lsin ✨</span>
  </button>;
}
