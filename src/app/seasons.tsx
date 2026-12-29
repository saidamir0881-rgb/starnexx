import { useEffect, useState } from 'react';
import { Leaf, Snowflake, Sprout, Sun } from 'lucide-react';
import { Forest, Snow } from './festive';
import type { Season } from './season';

export const SeasonIcon = ({ season }: { season: Season }) => { const Icon = { winter: Snowflake, spring: Sprout, summer: Sun, autumn: Leaf }[season]; return <Icon size={19}/>; };

const leaves = { spring: ['#a9dcae', '#7fc596'], autumn: ['#d99a4e', '#b8693a', '#c98a3c'] };
const pieces = Array.from({ length: 12 }, (_, i) => ({
  left: `${(i * 37) % 100}%`, opacity: 0.35 + ((i * 7) % 4) / 10,
  animationDuration: `${13 + ((i * 3) % 9)}s`, animationDelay: `${-((i * 13) % 21)}s`,
  '--drift': `${((i * 29) % 120) - 60}px`, '--size': `${9 + ((i * 5) % 6)}px`,
}) as React.CSSProperties);

/** What floats through the window: snow, a few leaves, or motes of light in summer. */
export function Falling({ season, paused }: { season: Season; paused: boolean }) {
  if (season === 'winter') return <Snow paused={paused}/>;
  return <div className={`snow ${season}${paused ? ' paused' : ''}`} aria-hidden="true">{pieces.map((style, i) => <i key={i} style={style}>{season === 'summer' ? <span className="mote"/>
    : <svg viewBox="0 0 24 24"><path d="M3 21C2 10 9 3 21 3c0 12-7 19-18 18Z" fill={leaves[season][i % leaves[season].length]}/><path d="M3 21L15 9" stroke="#0003" strokeWidth="1.5"/></svg>}</i>)}</div>;
}

/** A tall poplar standing on (x, y). */
const poplar = (x: number, y: number, size: number) => `M${x} ${y - size}Q${x + size * 0.2} ${y - size * 0.5} ${x + size * 0.1} ${y - size * 0.12}H${x + size * 0.02}V${y + 6}H${x - size * 0.02}V${y - size * 0.12}H${x - size * 0.1}Q${x - size * 0.2} ${y - size * 0.5} ${x} ${y - size}Z`;
const row = (count: number, y: number, size: number) => Array.from({ length: count }, (_, i) => poplar(i * (1200 / count) + ((i * 31) % 37), y - ((i * 13) % 12), size + ((i * 29) % 34))).join('');
const farRow = row(24, 178, 58), nearRow = row(15, 210, 86);
const palm = (x: number, y: number, size: number) => <g key={x} transform={`translate(${x} ${y}) scale(${size})`}><path d="M-4 0Q4-50-2-94h5Q10-50 5 0Z"/><path className="sway-tree" d="M0-96q-34-22-58 6 30-10 58-2-28 4-38 34 20-22 40-30 20 8 38 30-8-30-36-34 28-8 56 2-24-28-60-6Z"/></g>;
const sea = 'q30-10 60 0' + 't60 0'.repeat(23);
const tones = { spring: ['#6fbfa0', '#4d9c82', '#143f3a', '#0f3431'], summer: ['#7cc4e6', '#3f93c4', '#0d3f69', '#0a3157'], autumn: ['#c98a5e', '#a5643f', '#43211f', '#371a1a'] };

/** The view along the bottom of the window, behind everything: mountains with poplars, or the sea in summer. All in the tones of the page, like the winter wood. */
export function Scene({ season }: { season: Season }) {
  if (season === 'winter') return <Forest/>;
  const [mist, hill, near, ground] = tones[season];
  return <svg className="forest" viewBox="0 0 1200 230" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <path d="M0 130L90 84L160 118L270 52L370 112L450 80L560 126L660 62L770 116L850 82L960 122L1060 58L1140 104L1200 78V230H0Z" fill={mist} opacity=".22"/>
    <path d="M0 158L130 112L240 150L360 104L500 154L620 116L740 156L880 108L1010 150L1110 118L1200 148V230H0Z" fill={hill} opacity=".34"/>
    {season === 'summer' ? <><path className="wave" d={`M-120 164${sea}V230H-120Z`} fill={hill} opacity=".5"/><path className="wave slow" d={`M-120 184${sea}V230H-120Z`} fill={near} opacity=".75"/><path d="M0 218Q300 196 600 212T1200 206V230H0Z" fill={ground}/><g fill={ground}>{palm(420, 216, 0.8)}{palm(466, 218, 0.58)}{palm(742, 214, 0.72)}{palm(120, 216, 0.85)}{palm(1080, 214, 0.8)}</g></>
      : <><path d={farRow} fill={hill} opacity=".5"/><path d="M0 182Q200 162 420 180T860 176T1200 182V230H0Z" fill={hill} opacity=".4"/><path d={nearRow} fill={near} opacity=".85"/><path d="M0 210Q260 190 560 208T1200 203V230H0Z" fill={ground} opacity=".9"/></>}
  </svg>;
}

/** The star of the shop's logo; the name stands under it. */
const Logo = () => <svg className="greeting-logo" viewBox="0 0 150 144" aria-hidden="true"><path d="M75.0 10.0L93.8 50.1L137.8 55.6L105.4 85.9L113.8 129.4L75.0 108.0L36.2 129.4L44.6 85.9L12.2 55.6L56.2 50.1Z" fill="#f3bd45" stroke="#f3bd45" strokeWidth="10" strokeLinejoin="round"/></svg>;
const SHOWN_MS = 3200;

/** The logo that opens the shop outside the New Year days; a tap closes it at once. */
export function SeasonGreeting({ season, name }: { season: Season; name: string | null }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setOpen(false), SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!open) return null;
  return <button className="greeting of-season" style={{ animationDuration: `${SHOWN_MS}ms` }} onClick={() => setOpen(false)}>
    <Scene season={season}/><Falling season={season} paused={false}/>
    <Logo/>
    <span className="greeting-year">{'STARNEX'.split('').map((letter, i) => <b key={i} style={{ animationDelay: `${0.2 + i * 0.08}s` }}>{letter}</b>)}</span>
    <strong>Xush kelibsiz{name ? `, ${name}` : ''}!</strong>
  </button>;
}
