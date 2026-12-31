'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Clock3, Send, ShoppingBag, UserRound, Wallet } from 'lucide-react';
import { isByHand, isPlanned, minutesSincePaid, type Order, type OrderStatus } from './client';
import { NftArt } from './nft-art';
import { itemLabel, sendTime } from './gifts';

const PARTY_MS = 5200;
const COUNT_MS = 1100;
/** Money that came without an order: from the admin, or a weekly bonus. */
export type Credit = { id: number; amount: number };
export type Party = { id: string; kind: 'topup' | 'paid' | 'late' | 'stars' | 'gift'; orderId?: string; outOfStock?: boolean; amount: number; recipient: string; label?: string; rent?: boolean; extension?: boolean; /** The hour a planned gift leaves. */ at?: string };

/** `late`: paid, but the admin has to send it. */
type Stage = OrderStatus | 'late';
const stageOf = (order: Order): Stage => isByHand(order) && order.kind !== 'balance' ? 'late' : order.status;

function partyFor(order: Order, before: Stage | undefined): Party | null {
  const stage = stageOf(order);
  // An order seen for the first time is not news: it was just created, or belongs to another device.
  if (!before || before === stage) return null;
  const base = { id: `${order.id}:${stage}`, orderId: order.id, outOfStock: order.outOfStock, recipient: order.recipient, rent: order.kind === 'nft', extension: order.extension, at: isPlanned(order) ? sendTime(order.sendAt!) : undefined, label: order.kind === 'stars' ? undefined : itemLabel(order).replace('🖼 ', '') };
  if (order.kind === 'balance') return order.status === 'completed' ? { ...base, kind: 'topup', amount: order.total } : null;
  if (order.status === 'completed') return { ...base, kind: order.kind === 'stars' ? 'stars' : 'gift', amount: order.quantity };
  if (stage === 'late' && order.kind === 'nft') return null; // Its window says what to do.
  // An old order still waiting is not news either, and neither is the admin trying the automatic way again.
  if (stage === 'late') return minutesSincePaid(order) < 10 ? { ...base, kind: 'late', amount: order.quantity } : null;
  return stage === 'paid' && before !== 'late' ? { ...base, kind: 'paid', amount: order.quantity } : null;
}

/** Notices what changed since the last look, also when the app was closed while the buyer paid in the bank app. */
export function useParties(orders: Order[] | undefined, credits: Credit[] | undefined, userId: number | undefined) {
  const [parties, setParties] = useState<Party[]>([]);
  const seen = useRef<Record<string, Stage> | null>(null);
  const shown = useRef(new Set<string>());
  useEffect(() => {
    if (!orders || !userId) return;
    const key = `starnex-seen-${userId}`;
    if (!seen.current) { try { seen.current = JSON.parse(localStorage.getItem(key) || '{}'); } catch { /* storage may be blocked */ } }
    const before = seen.current ?? {};
    const news = orders.flatMap(order => {
      // A top-up whose purchase has already gone out: the purchase is the news, not the money.
      const next = order.thenOrder && before[order.id] && before[order.id] !== order.status ? orders.find(other => other.id === order.thenOrder) : undefined;
      return next ? partyFor(next, before[next.id] ?? 'awaiting_payment') ?? [] : order.thenOrder ? [] : partyFor(order, before[order.id]) ?? [];
    }).filter(news => !shown.current.has(news.id)).reverse();
    news.forEach(item => shown.current.add(item.id));
    seen.current = Object.fromEntries(orders.map(order => [order.id, stageOf(order)]));
    try { localStorage.setItem(key, JSON.stringify(seen.current)); } catch { /* storage may be blocked */ }
    if (news.length) setParties(current => [...current, ...news]);
  }, [orders, userId]);
  useEffect(() => {
    if (!credits || !userId) return;
    const key = `starnex-credit-${userId}`, newest = credits[0]?.id ?? 0;
    let last: string | null = null;
    try { last = localStorage.getItem(key); localStorage.setItem(key, String(Math.max(newest, Number(last)))); } catch { return; }
    // On the first visit there is nothing to compare with.
    const news = last === null ? [] : credits.filter(credit => credit.id > Number(last)).reverse();
    if (news.length) setParties(current => [...current, ...news.map(({ id, amount }): Party => ({ id: `credit:${id}`, kind: 'topup', amount, recipient: '' }))]);
  }, [credits, userId]);
  const next = useCallback(() => setParties(current => current.slice(1)), []);
  return { party: parties[0] ?? null, next };
}

/** Counts towards the value; while `hold` is set it keeps showing the old one. */
export function CountUp({ value, hold = false }: { value: number; hold?: boolean }) {
  const [shown, setShown] = useState(0);
  const current = useRef(0);
  useEffect(() => {
    if (hold || current.current === value) return;
    const from = current.current, startedAt = performance.now();
    const show = (n: number) => { current.current = n; setShown(n); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { show(value); return; }
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - startedAt) / COUNT_MS));
      show(Math.round(from + (value - from) * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    // Frames stop while the app is in the background, and the amount must still end up right.
    const settle = window.setTimeout(() => { cancelAnimationFrame(frame); show(value); }, COUNT_MS + 200);
    return () => { cancelAnimationFrame(frame); window.clearTimeout(settle); };
  }, [value, hold]);
  return <>{shown.toLocaleString('ru-RU')}</>;
}

const pieces = Array.from({ length: 14 }, (_, i) => ({
  '--x': `${Math.round(Math.cos((i / 14) * Math.PI * 2) * (105 + (i % 3) * 28))}px`,
  '--y': `${Math.round(Math.sin((i / 14) * Math.PI * 2) * (105 + (i % 3) * 28))}px`,
  animationDelay: `${0.18 + (i % 4) * 0.05}s`,
}) as React.CSSProperties);

export function Celebration({ party, star, onClose }: { party: Party; star: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.(party.kind === 'late' ? 'warning' : 'success');
    const timer = window.setTimeout(onClose, PARTY_MS);
    return () => window.clearTimeout(timer);
  }, [onClose, party.kind]);
  const item = party.label ?? `${party.amount.toLocaleString('ru-RU')} Stars`, arrived = party.kind === 'stars' || party.kind === 'gift';
  const [title, text] = {
    topup: [<>+<CountUp value={party.amount}/> so‘m</>, 'Balansingizga tushdi'],
    paid: ['To‘lov qabul qilindi', party.at ? `${item} ${party.at} da o‘zi ketadi` : `${item} yo‘lga chiqdi`],
    late: ['10 daqiqa ichida tushadi', `${party.outOfStock ? 'Do‘kon zaxirasi vaqtincha tugadi.' : 'To‘lovingiz qabul qilindi.'} ${item} ni admin o‘zi yuboradi.`],
    gift: ['Rahmat!', party.rent ? `${item} ${party.extension ? 'qo‘shildi' : 'profilingizga chiqdi'}` : `${item} @${party.recipient} ga yetib bordi`],
    stars: ['Rahmat!', <><CountUp value={party.amount}/> Stars @{party.recipient} ga yetib bordi</>],
  }[party.kind];
  return <div className={`party ${party.kind}`} role="status" onClick={onClose}>
    <div className="party-badge"><span className="party-ring"/>{pieces.map((style, i) => <i key={i} style={style}/>)}
      <span className="party-icon">{party.kind === 'topup' ? <Wallet size={46}/> : party.kind === 'paid' ? <Check size={54} strokeWidth={3}/> : party.kind === 'late' ? <Clock/> : party.kind === 'gift' ? party.rent ? <NftArt size={62}/> : <span className="party-gift">{party.label?.split(' ')[0]}</span> : star}</span>{arrived && <span className="party-ok"><Tick/></span>}</div>
    <strong>{title}</strong><p>{text}</p>
    <button className="primary-button">{party.kind === 'late' ? 'Tushunarli' : 'Ajoyib!'}</button>
  </div>;
}

/** A tick that draws itself. */
const Tick = () => <svg className="tick-draw" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.6 4.6L19 7.6" pathLength={1}/></svg>;
const Clock = () => <svg className="clock" viewBox="0 0 24 24" width="58" height="58" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path className="clock-hour" d="M12 12V7.4"/><path className="clock-minute" d="M12 12V5"/></svg>;

/** Where a paid order is: on its way, waiting for the admin, or there. */
export function DeliveryTrack({ order, star }: { order: Order; star: React.ReactNode }) {
  const done = order.status === 'completed', late = isByHand(order), overdue = late && minutesSincePaid(order) > 15;
  const item = order.kind === 'nft' ? itemLabel(order).replace('🖼 ', '') : order.kind !== 'stars' ? itemLabel(order) : `${order.quantity.toLocaleString('ru-RU')} Stars`;
  const planned = isPlanned(order), state = done ? 'done' : planned ? 'planned' : late ? 'late' : 'going';
  const rent = order.kind !== 'nft' ? null : done ? ['Rahmat!', `${item} ${order.extension ? 'qo‘shildi' : 'profilingizga chiqdi'}.${order.rentEndsAt ? ` ${new Date(order.rentEndsAt).toLocaleDateString('ru-RU')} gacha turadi.` : ''}`]
    : order.delivery === 'failed' && order.rentEndsAt ? ['Profilga hali chiqmadi', 'Ijara boshlandi. Pastdagi tugma bilan Telegram’ni qayta ulang, NFT profilingizga chiqadi.']
      : late ? ['Admin tekshiryapti', 'Buyurtmangiz saqlangan, qayta to‘lamang. Natija bot orqali keladi.']
        : order.extension ? ['Uzaytirilyapti…', 'Bir daqiqacha vaqt oladi, NFT profilingizda turaveradi. Oynani yopsangiz ham bo‘ladi.'] : ['Ijara olinyapti…', `${item} bir daqiqacha ichida profilingizga chiqadi. Oynani yopsangiz ham bo‘ladi.`];
  const [title, text] = rent ?? (planned ? [`${sendTime(order.sendAt!)} da ketadi`, `${item} @${order.recipient} ga aynan shu soatda (Toshkent vaqti) o‘zi yuboriladi. Pul to‘langan, boshqa hech narsa qilish shart emas.`]
    : done ? ['Rahmat!', `${item} @${order.recipient} ga yetib bordi.`]
    : overdue ? ['Biroz kechikyapti', 'Buyurtmangiz saqlangan, admin yuboradi. Shoshilinch bo‘lsa, pastdagi yordamga yozing.']
      : late ? ['10 daqiqa ichida tushadi', `${order.outOfStock ? 'Do‘kon zaxirasi vaqtincha tugadi.' : 'To‘lovingiz qabul qilindi.'} Admin o‘zi yuboradi.`]
        : [{ sending: 'Yuborilmoqda…', landed: 'Yetib boryapti…' }[order.delivery as string] ?? 'Tayyorlanmoqda…', `${item} @${order.recipient} ga yo‘l oldi. Oynani yopsangiz ham bo‘ladi.`]);
  return <div className={`track ${state}`} role="status" key={state}>
    <div className="track-road"><span className="track-end"><ShoppingBag size={20}/></span>
      <span className="track-line"><i/><b>{order.kind === 'nft' ? <NftArt size={32}/> : order.kind !== 'stars' ? <span className="track-gift">{item.split(' ')[0]}</span> : star}</b></span>
      <span className="track-end to">{done ? <Tick/> : late || planned ? <Clock3 size={20}/> : <UserRound size={20}/>}</span></div>
    <strong>{state === 'going' && <Send size={17}/>}{title}</strong><p>{text}</p>
  </div>;
}

export function PayTimer({ order }: { order: Order }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const end = Date.parse(order.expiresAt), left = Math.max(0, end - now);
  const seconds = Math.floor(left / 1000);
  return <div className={`pay-timer${left < 300_000 ? ' late' : ''}`}>
    <div><span className="pulse"/>To‘lovingizni kutyapmiz<b>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</b></div>
    <span className="pay-bar"><i style={{ transform: `scaleX(${Math.min(1, left / (end - Date.parse(order.createdAt)))})` }}/></span>
  </div>;
}
