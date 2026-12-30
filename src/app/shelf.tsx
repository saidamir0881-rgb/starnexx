'use client';

import { saleOf, salePrice, type Sale } from './sale';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleHelp } from 'lucide-react';
import { money } from './client';
import type { Gift } from './gifts';
import { NftArt } from './nft-art';
import { PremiumArt } from './premium-shelf';

export function Stars({ size = 26 }: { size?: number }) {
  return <svg className="star-art" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="star-fill" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ffe27a"/><stop offset=".5" stopColor="#ffbf35"/><stop offset="1" stopColor="#ff9416"/></linearGradient></defs><path d="M24 4.5l5.9 12.3 13.4 1.8-9.8 9.4 2.4 13.4L24 35l-11.9 6.4 2.4-13.4-9.8-9.4 13.4-1.8z" fill="url(#star-fill)" stroke="#e07f10" strokeWidth="2.4" strokeLinejoin="round"/><path d="M23 11l-3.7 8.2-8.6 1.3" fill="none" stroke="#fff6cf" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" opacity=".85"/></svg>;
}
export const starCount = (quantity: number) => quantity < 75 ? 1 : quantity < 150 ? 2 : quantity < 350 ? 3 : 4;

export type Shelf = 'stars' | 'gifts' | 'premium' | 'rent';
export function ShelfSwitch({ shelf, shelves, fresh, onChange }: { shelf: Shelf; shelves: Shelf[]; /** Premium has not been looked at yet. */ fresh: boolean; onChange: (shelf: Shelf) => void }) {
  return <div className={`shelf-switch ${shelf} of-${shelves.length}`} style={{ '--place': shelves.indexOf(shelf) } as React.CSSProperties} role="tablist" aria-label="Bo‘limlar"><i aria-hidden="true"/>
    <button role="tab" aria-selected={shelf === 'stars'} onClick={() => onChange('stars')}><Stars size={22}/> Stars</button>
    {shelves.includes('premium') && <button role="tab" aria-selected={shelf === 'premium'} onClick={() => onChange('premium')}><PremiumArt size={22}/> Premium{fresh && <em className="switch-new">Yangi</em>}</button>}
    {shelves.includes('gifts') && <button role="tab" aria-selected={shelf === 'gifts'} onClick={() => onChange('gifts')}><span className="switch-gift">🎁</span> Sovg‘alar</button>}
    {shelves.includes('rent') && <button role="tab" aria-selected={shelf === 'rent'} onClick={() => onChange('rent')}><NftArt size={24}/> Ijara</button>}</div>;
}

export const Was = ({ price }: { price?: number | null }) => price ? <s className="was">{price.toLocaleString('ru-RU')}</s> : null;
export function StarShelf({ amounts, list, sale, onPick, onHelp }: { amounts: number[]; /** One Star before any sale. */ list: number; sale: Sale | null; onPick: (amount: number) => void; onHelp: () => void }) {
  return <><div className="shelf-note"><span>1 Star = <Was price={sale?.stars ? list : null}/><b>{money(salePrice(list, sale?.stars ?? 0))}</b></span><button className="text-link" onClick={onHelp}>Stars nima uchun kerak? <CircleHelp size={16}/></button></div>
    <div className="shelf-grid">{amounts.map((n, i) => { const best = n === 250, off = saleOf(sale, 'stars', n); return <button className={`shelf-card star-card${best ? ' best' : ''}`} key={n} style={{ '--i': i } as React.CSSProperties} onClick={() => onPick(n)}>
      {off > (sale?.stars ?? 0) ? <em className="shelf-tag">−{off}%</em> : best && <em className="shelf-tag">Ommabop</em>}
      <span className={`card-stars count-${starCount(n)}`}>{Array.from({ length: starCount(n) }, (_, star) => <Stars key={star} size={[54, 44, 40, 36][starCount(n) - 1]}/>)}</span>
      <span className="card-name"><strong>{n.toLocaleString('ru-RU')}</strong><small>Stars</small></span><span className="card-price"><Was price={off ? n * list : null}/>{money(n * salePrice(list, off))}</span></button>; })}</div></>;
}

type Player = { destroy: () => void; addEventListener: (name: 'complete' | 'DOMLoaded', done: () => void) => void };
const animations = new Map<string, Promise<string>>();
/** Telegram's own animation of a gift: gzipped Lottie. Kept as text, because the player changes the object it is given. */
function loadAnimation(url: string) {
  const load = async () => {
    const response = await fetch(url);
    if (!response.ok || !response.body) throw new Error('no animation');
    return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).text();
  };
  if (!animations.has(url)) animations.set(url, load().catch(error => { animations.delete(url); throw error; }));
  return animations.get(url)!;
}
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The picture of a gift, which comes alive while `play` is set. The picture is the first frame, so nothing jumps. */
export function GiftArt({ gift, size, play, loop = false, onDone }: { gift: Gift; size: number; play: boolean; loop?: boolean; onDone?: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const [alive, setAlive] = useState(false);
  useEffect(() => {
    if (!play || calm()) return;
    let player: Player | undefined, current = true;
    void Promise.all([import('lottie-web/build/player/lottie_light_canvas'), loadAnimation(gift.animation)]).then(([{ default: lottie }, data]) => {
      const context = canvas.current?.getContext('2d');
      if (!current || !context) return;
      player = lottie.loadAnimation<'canvas'>({ container: undefined as unknown as Element, renderer: 'canvas', loop, autoplay: true, animationData: JSON.parse(data), rendererSettings: { context, clearCanvas: true } });
      player.addEventListener('complete', () => done.current?.());
      setAlive(true);
    }).catch(() => { if (current) window.setTimeout(() => done.current?.(), 1500); }); // The still picture stays.
    return () => { current = false; player?.destroy(); setAlive(false); };
  }, [play, loop, gift.animation]);
  const pixels = size * 2;
  return <span className={`gift-art${alive ? ' alive' : ''}`} style={{ width: size, height: size }}><img src={gift.picture} alt="" width={size} height={size}/>{play && <canvas ref={canvas} width={pixels} height={pixels}/>}</span>;
}

/** One gift after another moves, never all at once: phones would get hot. */
export function GiftShelf({ gifts, sale, paused, onPick }: { sale: Sale | null; gifts: Gift[]; paused: boolean; onPick: (gift: Gift) => void }) {
  const grid = useRef<HTMLDivElement>(null);
  const [turn, setTurn] = useState(0);
  const star = gifts[0]?.emoji === '🧸' ? 0 : -1;
  const next = useCallback(() => setTurn(turn => {
    const cards = [...grid.current?.children ?? []];
    const seen = (i: number) => { const box = cards[i]?.getBoundingClientRect(); return box && box.top > -40 && box.bottom < window.innerHeight + 40; };
    for (let step = 1; step <= cards.length; step += 1) { const i = (turn + step) % cards.length; if (seen(i)) return i; }
    return (turn + 1) % Math.max(1, cards.length);
  }), []);
  useEffect(() => { const timer = window.setTimeout(next, 700); return () => window.clearTimeout(timer); }, [next]);
  return <><div className="shelf-note"><span>Do‘stingizning Telegram profiliga boradi</span></div>
    <div className="shelf-grid" ref={grid}>{gifts.map((gift, i) => <button className={`shelf-card gift-card${i === star ? ' best' : ''}`} key={gift.id} style={{ '--i': i, '--tint': gift.tint } as React.CSSProperties} onClick={() => onPick(gift)}>
      {saleOf(sale, 'gifts', gift.id) > (sale?.gifts ?? 0) ? <em className="shelf-tag">−{saleOf(sale, 'gifts', gift.id)}%</em> : i === star && gift.stars !== 15 && <em className="shelf-tag">Yangi</em>}
      <GiftArt gift={gift} size={i === star ? 124 : 96} play={!paused && i === turn} onDone={next}/>
      <span className="card-name"><strong>{gift.name}</strong></span><span className="card-price"><Was price={gift.was}/>{money(gift.price)}</span></button>)}</div></>;
}
