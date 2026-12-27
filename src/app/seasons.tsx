import { Flower2, Leaf, Snowflake, Sun } from 'lucide-react';
import { Forest, Snow } from './festive';
import type { Season } from './season';

export const SeasonIcon = ({ season }: { season: Season }) => { const Icon = { winter: Snowflake, spring: Flower2, summer: Sun, autumn: Leaf }[season]; return <Icon size={19}/>; };

const colors = { spring: ['#ffc4dc', '#ff9fc6', '#fff0f6'], autumn: ['#ffb03a', '#ff7a3d', '#e4503f', '#ffd257'] };
const pieces = Array.from({ length: 20 }, (_, i) => ({
  left: `${(i * 37) % 100}%`, opacity: 0.5 + ((i * 7) % 5) / 10,
  animationDuration: `${10 + ((i * 3) % 9)}s`, animationDelay: `${-((i * 13) % 19)}s`,
  '--drift': `${((i * 29) % 120) - 60}px`, '--size': `${11 + ((i * 5) % 9)}px`,
}) as React.CSSProperties);

/** What floats through the window: snow, petals, bubbles or leaves. */
export function Falling({ season, paused }: { season: Season; paused: boolean }) {
  if (season === 'winter') return <Snow paused={paused}/>;
  return <div className={`snow ${season}${paused ? ' paused' : ''}`} aria-hidden="true">{pieces.map((style, i) => <i key={i} style={style}>{season === 'summer' ? <span className="bubble"/>
    : season === 'spring' ? <svg viewBox="0 0 20 20"><path d="M10 19C2 14 2 5 7 1l3 3 3-3c5 4 5 13-3 18Z" fill={colors.spring[i % 3]}/></svg>
      : <svg viewBox="0 0 24 24"><path d="M12 23v-5C5 18 2 13 3 8l4 1c0-4 2-7 5-8 3 1 5 4 5 8l4-1c1 5-2 10-9 10" fill={colors.autumn[i % 4]}/><path d="M12 23V7M12 14l5-3M12 14l-5-3" stroke="#7a2f1c" strokeOpacity=".45" fill="none"/></svg>}</i>)}</div>;
}

const spots = [[0, -30, 26], [-22, -14, 20], [22, -14, 20], [-10, -44, 17], [13, -46, 16]];
/** A round tree standing on (x, y). */
const Tree = ({ x, y, size, crown }: { x: number; y: number; size: number; crown: string[] }) => <g transform={`translate(${x} ${y}) scale(${size})`}>
  <path d="M-4 0Q-2-20-3-34h6Q2-20 4 0Z" fill="#5b3a35"/>{spots.map(([cx, cy, r], i) => <circle key={i} cx={cx} cy={cy - 14} r={r} fill={crown[i % crown.length]}/>)}</g>;
const places = Array.from({ length: 11 }, (_, i) => ({ x: 40 + i * 112 + ((i * 31) % 37), y: 186 - ((i * 13) % 17), size: 0.62 + ((i * 37) % 40) / 100 }));

function Spring() {
  return <svg className="forest soft" viewBox="0 0 1200 230" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <path d="M0 160Q200 110 430 156T860 142T1200 156V230H0Z" fill="#8fdcae" opacity=".28"/>
    {places.map((place, i) => <g key={i} opacity=".88"><Tree {...place} crown={i % 3 ? ['#f7a3c8', '#ffc4dc', '#ee8dba'] : ['#7fcf9a', '#9fe0a8', '#69bd8b']}/></g>)}
    <path d="M0 190Q260 164 560 190T1200 184V230H0Z" fill="#3f9f78"/>
    {Array.from({ length: 34 }, (_, i) => { const x = 14 + i * 36, y = 222 - ((i * 7) % 16); return <g key={i} className="sway-flower" style={{ animationDelay: `${-((i * 7) % 9) / 3}s` }}><path d={`M${x} ${y + 8}v-18`} stroke="#9be3b0" strokeWidth="2"/><path d={`M${x - 6} ${y - 20}l3 4 3-5 3 5 3-4q2 12-6 13-8-1-6-13Z`} fill={['#ff8fbd', '#ffd257', '#ff6f91', '#fff'][i % 4]}/></g>; })}
  </svg>;
}

function Summer() {
  const palm = 'M0-96q-34-22-58 6 30-10 58-2-28 4-38 34 20-22 40-30 20 8 38 30-8-30-36-34 28-8 56 2-24-28-60-6Z';
  return <><i className="season-sun" aria-hidden="true"/><svg className="forest soft" viewBox="0 0 1200 230" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <g transform="translate(270 70) scale(.55)"><g className="sail"><path d="M600 60v74l46-6Z" fill="#fff" opacity=".9"/><path d="M594 72v60l-30-4Z" fill="#ffd257" opacity=".9"/><path d="M556 138h96l-14 17h-68Z" fill="#e8674f"/></g></g>
    <path className="wave" d="M-120 154q30-12 60 0t60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0V230H-120Z" fill="#3cc4dc" opacity=".55"/>
    <path className="wave slow" d="M-120 174q30-12 60 0t60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0V230H-120Z" fill="#1f9fc4" opacity=".8"/>
    <path d="M0 214Q300 184 600 208T1200 202V230H0Z" fill="#f5d894"/>
    {[[446, 1], [776, 0.85], [150, 1.1], [1060, 1]].map(([x, size]) => <g key={x} transform={`translate(${x} 212) scale(${size})`}><path d="M-5 0Q2-50-4-94h7Q9-50 6 0Z" fill="#8a5a3c"/><path className="sway-flower" d={palm} fill="#2f9d6b"/></g>)}
  </svg></>;
}

function Autumn() {
  return <svg className="forest soft" viewBox="0 0 1200 230" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <path d="M0 156Q220 112 440 152T880 140T1200 152V230H0Z" fill="#ffb25e" opacity=".25"/>
    {places.map((place, i) => <g key={i} opacity=".9"><Tree {...place} crown={[['#f08a34', '#ffae45', '#dd6a2c'], ['#d9503c', '#ef7446', '#bd3f38'], ['#f3b93f', '#ffd257', '#e09a2e']][i % 3]}/></g>)}
    <path d="M0 192Q260 166 560 192T1200 186V230H0Z" fill="#8a4a2c"/>
    {Array.from({ length: 9 }, (_, i) => { const x = 60 + i * 134; return <g key={i} transform={`translate(${x} ${212 - (i % 3) * 5})`}><ellipse rx="13" ry="10" fill="#f0832f"/><ellipse rx="6" ry="10" fill="#ffa245"/><path d="M0-9q0-6 5-7" stroke="#5f7a3a" strokeWidth="3" fill="none"/></g>; })}
  </svg>;
}

/** The view along the bottom of the window, behind everything. */
export const Scene = ({ season }: { season: Season }) => season === 'winter' ? <Forest/> : season === 'spring' ? <Spring/> : season === 'summer' ? <Summer/> : <Autumn/>;
