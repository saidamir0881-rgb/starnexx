'use client';

import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowRight, ChevronDown, Clock3, History, RotateCcw } from 'lucide-react';
import { formatDate, isPlanned, money, statusLabel, type Order } from './client';
import { itemLabel, sendTime, type Gift } from './gifts';
import { NftArt } from './nft-art';
import { PremiumArt } from './premium-shelf';
import { nftPicture } from './rent';
import { Stars, type Shelf } from './shelf';

/** Money that came to the balance, or left it, without a payment by card. */
export type Income = { id: number; type: 'adjustment' | 'weekly_bonus' | 'promo' | 'referral' | 'cashback' | 'refund'; amount: number; note: string | null; createdAt: string };
/** Everything a customer has had from the shop, also what the list no longer shows. */
export type Totals = { topup: number; stars: number; gifts: number; rents: number; premium: number };

type Part = 'all' | 'money' | 'stars' | 'gift' | 'nft' | 'premium';
const partOf = (order: Order): Part => order.kind === 'balance' ? 'money' : order.kind;
const incomeLabels: Record<Income['type'], string> = { adjustment: 'Admin qo‘shdi', weekly_bonus: 'Haftalik sovrin', promo: 'Promokod', referral: 'Do‘st uchun bonus', cashback: 'Keshbek', refund: 'Pul qaytarildi' };
const months = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

/** A payment that was opened and never made. */
const isUnpaid = (order: Order) => order.kind === 'balance' && (order.status === 'expired' || order.status === 'cancelled') && !order.checkAt && !order.claimedAt && !order.rejectedAt;
/** Still going on: it wants the buyer's eye before what is over. */
const isGoing = (order: Order) => order.status === 'awaiting_payment' || order.status === 'paid' || (order.status === 'expired' && Boolean(order.checkAt)) || order.extendable;

function dayName(value: string) {
  const day = new Date(value), now = new Date(), start = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const ago = Math.round((start(now) - start(day)) / 86_400_000);
  if (ago <= 0) return 'Bugun';
  if (ago === 1) return 'Kecha';
  return `${day.getDate()}-${months[day.getMonth()]}${day.getFullYear() === now.getFullYear() ? '' : ` ${day.getFullYear()}`}`;
}
function rentLeft(endsAt: string) {
  const minutes = Math.max(0, Math.floor((Date.parse(endsAt) - Date.now()) / 60_000)), days = Math.floor(minutes / 1440), hours = Math.floor(minutes / 60) % 24;
  return `${days ? `${days} kun ${hours} soat` : hours ? `${hours} soat` : `${minutes} daqiqa`} qoldi`;
}
const clock = (value: string) => formatDate(value).slice(-5);

type Actions = { open: (order: Order) => void; repeat: (order: Order) => (() => void) | null; extend: ((order: Order) => void) | null };

function Row({ order, gifts, busy, going, open, repeat, extend }: Actions & { order: Order; gifts: Gift[]; busy: boolean; going: boolean }) {
  const [broken, setBroken] = useState(false);
  const { kind, status } = order, done = status === 'completed', again = done ? repeat(order) : null;
  const gift = kind === 'gift' ? gifts.find(item => item.id === order.gift) : undefined;
  const label = itemLabel(order).replace('🖼 ', ''), [emoji, ...words] = label.split(' ');
  const title = kind === 'balance' ? (done ? 'Kartadan to‘ldirildi' : 'Balans to‘ldirish') : kind === 'stars' ? `${order.quantity.toLocaleString('ru-RU')} Stars` : kind === 'gift' ? gift?.name ?? words.join(' ') : label.replace(/, (yana )?\d+ kun$/, '');
  const running = order.extendable && order.rentEndsAt ? rentLeft(order.rentEndsAt) : '';
  const term = kind === 'nft' ? label.match(/(yana )?\d+ kun$/)?.[0] ?? '' : '';
  const planned = isPlanned(order), about = running || (planned ? `🕐 ${sendTime(order.sendAt!)}` : kind === 'balance' ? (order.thenBuy && !done ? `${order.thenBuy.label} uchun` : '') : kind === 'nft' ? (order.rentEndsAt && done ? `${term}, ${formatDate(order.rentEndsAt).slice(0, 5)} gacha` : term) : `@${order.recipient}`);
  const when = running ? '' : planned ? `@${order.recipient}` : going ? `${dayName(order.createdAt)} ${clock(order.createdAt)}` : clock(order.createdAt);
  return <article className={`history-row ${status}`}>
    <button className="history-open" onClick={() => open(order)}>
      <span className="history-art">{kind === 'balance' ? <ArrowDownLeft size={22}/> : kind === 'stars' ? <Stars size={26}/> : kind === 'nft' ? (broken || !nftPicture(title) ? <NftArt size={28}/> : <img className="whole" src={nftPicture(title)} alt="" width={44} height={44} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)}/>) : kind === 'premium' ? <PremiumArt size={30}/>
        : gift && !broken ? <img src={gift.picture} alt="" width={36} height={36} loading="lazy" onError={() => setBroken(true)}/> : <b>{gift?.emoji ?? emoji}</b>}</span>
      <span className="history-words"><strong>{title}</strong><small className={running || planned ? 'running' : ''}>{[about, when].filter(Boolean).join(' · ')}</small></span>
      <span className="history-sum"><strong className={kind === 'balance' && done ? 'in' : ''}>{kind === 'balance' ? (done ? `+${money(order.total)}` : money(order.paymentAmount)) : money(order.paymentAmount)}</strong>{!done && <small>{statusLabel(order)}</small>}</span>
    </button>
    {status === 'awaiting_payment' && !order.claimedAt ? <button className="history-act main" onClick={() => open(order)}>To‘lash <ArrowRight size={15}/></button>
      : order.extendable && extend ? <button className="history-act" disabled={busy} onClick={() => extend(order)}><Clock3 size={15}/> Uzaytirish</button>
        : again && !going ? <button className="history-again" aria-label={`Yana olish: ${title}`} title="Yana olish" onClick={again}><RotateCcw size={17}/></button> : null}
  </article>;
}

const IncomeRow = ({ income }: { income: Income }) => <article className="history-row"><div className="history-open"><span className="history-art"><ArrowDownLeft size={22} style={income.amount < 0 ? { transform: 'rotate(180deg)' } : undefined}/></span>
  <span className="history-words"><strong>{income.amount < 0 ? 'Admin ayirdi' : incomeLabels[income.type]}</strong><small>{[income.note, clock(income.createdAt)].filter(Boolean).join(' · ')}</small></span>
  <span className="history-sum"><strong className={income.amount > 0 ? 'in' : ''}>{income.amount > 0 ? '+' : '−'}{money(Math.abs(income.amount))}</strong></span></div></article>;

/** The customer's orders and money, each kind in its own part. */
export function HistoryPage({ orders, income, totals, gifts, trouble, loading, shelves, busy, onShop, onTopup, ...actions }: Actions & { orders: Order[]; income: Income[]; totals: Totals | null; gifts: Gift[]; trouble: string; loading: boolean; shelves: Shelf[]; busy: boolean; onShop: (shelf?: Shelf) => void; onTopup: () => void }) {
  const [part, setPart] = useState<Part>('all');
  const [unpaid, setUnpaid] = useState(false);
  const parts = useMemo(() => ([['all', 'Hammasi'], ['money', 'Tushgan pul'], ['stars', 'Stars'], ['gift', 'Sovg‘alar'], ['nft', 'NFT ijara'], ['premium', 'Premium']] as [Part, string][])
    .filter(([id]) => (id !== 'nft' || shelves.includes('rent') || orders.some(order => order.kind === 'nft')) && (id !== 'premium' || orders.some(order => order.kind === 'premium'))), [orders, shelves]);
  const mine = orders.filter(order => part === 'all' || partOf(order) === part);
  const hidden = mine.filter(isUnpaid), going = mine.filter(isGoing);
  // What came back or was given is money news; among all orders the refunded order itself already tells it.
  const extra = income.filter(({ type }) => part === 'money' || (part === 'all' && type !== 'refund' && type !== 'cashback'));
  const rest = [...mine.filter(order => !isGoing(order) && (unpaid || !isUnpaid(order))).map(order => ({ at: order.createdAt, order, income: null })), ...extra.map(income => ({ at: income.createdAt, order: null, income }))]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const days: { name: string; rows: typeof rest }[] = [];
  for (const row of rest) { const name = dayName(row.at); if (days.at(-1)?.name === name) days.at(-1)!.rows.push(row); else days.push({ name, rows: [row] }); }
  const sum = totals && { all: '', money: totals.topup ? `Kartadan jami ${money(totals.topup)} to‘ldirgansiz` : '', stars: totals.stars ? `Jami ${totals.stars.toLocaleString('ru-RU')} Stars olgansiz` : '', gift: totals.gifts ? `Jami ${totals.gifts} ta sovg‘a olgansiz` : '', nft: totals.rents ? `Jami ${totals.rents} marta ijaraga olgansiz` : '', premium: totals.premium ? `Jami ${totals.premium} marta Premium olgansiz` : '' }[part];
  const empty = { all: 'Hozircha xaridlar yo‘q', money: 'Hali pul tushmagan', stars: 'Hali Stars olmagansiz', gift: 'Hali sovg‘a olmagansiz', nft: 'Hali NFT ijaraga olmagansiz', premium: 'Hali Premium olmagansiz' }[part];
  const row = (order: Order, now: boolean) => <Row key={order.id} order={order} gifts={gifts} busy={busy} going={now} {...actions}/>;
  if (loading && !trouble) return <div className="history-list" aria-hidden="true">{[0, 1, 2, 3].map(n => <div className="skeleton-card history-wait" key={n}/>)}</div>;
  return <>
    <div className="history-parts" role="group" aria-label="Bo‘limlar">{parts.map(([id, name]) => <button key={id} aria-pressed={part === id} onClick={event => { window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.(); setPart(id); setUnpaid(false); event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); }}>{name}</button>)}</div>
    {sum && <p className="history-total">{sum}</p>}
    {going.length > 0 && <section className="history-day"><h2>Hozir</h2><div className="history-list">{going.map(order => row(order, true))}</div></section>}
    {days.map(({ name, rows }) => <section className="history-day" key={name}><h2>{name}</h2><div className="history-list">{rows.map(({ order, income }) => order ? row(order, false) : <IncomeRow key={`i${income!.id}`} income={income!}/>)}</div></section>)}
    {!going.length && !rest.length && <div className="empty-state"><div className="empty-icon"><History size={30}/></div><strong>{trouble || empty}</strong>
      {!trouble && (part === 'money' ? <button className="primary-button" onClick={onTopup}>Balansni to‘ldirish <ArrowRight size={17}/></button> : <button className="primary-button" onClick={() => onShop(({ stars: 'stars', gift: 'gifts', nft: 'rent', premium: 'premium', all: undefined } as const)[part])}>Do‘konga o‘tish <ArrowRight size={17}/></button>)}</div>}
    {hidden.length > 0 && <button className="history-more" aria-expanded={unpaid} onClick={() => setUnpaid(!unpaid)}>{unpaid ? 'To‘lanmaganlarni yashirish' : `To‘lanmaganlar (${hidden.length})`} <ChevronDown size={16}/></button>}
  </>;
}
