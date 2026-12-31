'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, formatDate, money } from '../client';
import { problem, settingName, type Say } from './parts';

type Totals = { income: number; sales: number; stars: number; gifts: number; premium: number; rentals: number; orders: number; buyers: number; newUsers: number; visitors: number; unpaid: number; refunds: number; refunded: number; cashback: number; bonuses: number; cost: number; guessed: number; profit: number | null };
type Day = { day: string; sales: number; stars: number; gifts: number; orders: number; profit: number | null };
type Goods = { name: string; kind: string; count: number; sales: number; profit: number | null };
type Stats = {
  from: string; to: string; today: string; now: Totals; before: Totals; days: Day[]; goods: Goods[]; hours: number[]; visitsSince: string | null; starPrice: number | null;
  funnel: { visited: number; tried: number; paid: number; bought: number }; wallet: { day: string; ton: number; stars: number }[];
  happenings: { at: string; type: 'topup' | 'sold' | 'refund' | 'rejected' | 'problem'; text: string; amount: number | null; who: string }[];
};
type Act = { id: number; at: string; admin: string; action: string; detail: string };

const icons = { topup: '💳', sold: '✅', refund: '↩️', rejected: '❌', problem: '⚠️' };
export const actLabels: Record<string, string> = {
  confirm: 'To‘lovni tasdiqladi', reject: 'To‘lovni rad etdi', complete: 'Yetkazildi deb belgiladi', refund: 'Pulni qaytardi', deliver: 'Avtomatik yubordi', weekly_bonus: 'Haftalik bonus berdi',
  adjust: 'Balansni o‘zgartirdi', settings: 'Sozlamani o‘zgartirdi',
  review: 'Mijoz fikri', card: 'Kartani almashtirdi', close: 'Do‘konni yopdi', open: 'Do‘konni ochdi', block: 'Mijozni blokladi', unblock: 'Mijozni blokdan chiqardi', write: 'Mijozga yozdi', note: 'Mijozga eslatma yozdi', backup: 'Zaxira nusxa oldi', broadcast: 'Xabar yubordi', broadcast_stop: 'Xabar yuborishni to‘xtatdi', promo: 'Promokod yaratdi', promo_switch: 'Promokodni yoqdi yoki o‘chirdi', source: 'Reklama havolasi qo‘shdi',
};
const count = (n: number) => n.toLocaleString('ru-RU');
const short = (day: string) => day.split('-').reverse().slice(0, 2).join('.');
/** Days as the shop counts them, in Tashkent. */
const shopDay = (back = 0) => new Date(Date.now() + 5 * 3600_000 - back * 24 * 3600_000).toISOString().slice(0, 10);

/** One series, so one colour and no legend. A tap shows the value, and the table below has them all. */
function Bars({ values, labels, format, ends }: { values: number[]; labels: string[]; format: (n: number) => string; ends: string[] }) {
  const [on, setOn] = useState<number | null>(null);
  const top = Math.max(...values, 0), peak = values.indexOf(top), shown = on ?? (top > 0 ? peak : null);
  return <><div className="bars-value">{shown === null || shown >= values.length ? 'Hali savdo yo‘q' : `${labels[shown]}: ${format(values[shown])}${on === null ? ' (eng ko‘p)' : ''}`}</div>
    <div className="bars">{values.map((value, i) => <button key={labels[i]} className={on === i ? 'on' : ''} aria-label={`${labels[i]}: ${format(value)}`} onClick={() => setOn(on === i ? null : i)} onMouseEnter={() => setOn(i)} onMouseLeave={() => setOn(null)}><i style={{ height: top > 0 && value > 0 ? `max(3px, ${value / top * 100}%)` : 0 }}/></button>)}</div>
    <div className="bars-axis">{ends.map((end, i) => <span key={i}>{end}</span>)}</div></>;
}

function Tile({ label, value, now, before, note }: { label: string; value: string; now?: number | null; before?: number | null; note?: string }) {
  const percent = now != null && before ? Math.round((now - before) / Math.abs(before) * 100) : null;
  return <div className="tile"><span>{label}</span><strong>{value}</strong><small>{percent !== null ? `${percent > 0 ? '▲ +' : percent < 0 ? '▼ ' : ''}${percent}% oldingiga nisbatan` : note ?? (before === 0 ? 'oldin 0 edi' : '')}</small></div>;
}

function Acts({ say }: { say: Say }) {
  const [acts, setActs] = useState<Act[] | null>(null);
  const open = () => api<{ acts: Act[] }>('/api/admin/audit').then(data => setActs(data.acts)).catch(error => say(problem(error), true));
  return <div className="panel"><h3>Admin amallari tarixi</h3><p>Kim, qachon pul yoki sozlamani o‘zgartirgan</p>
    {!acts ? <button className="admin-action" onClick={open}>Ko‘rsatish</button> : acts.length === 0 ? <p>Hali amal yo‘q. Yozuv shu yangilanishdan boshlab yuritiladi.</p>
      : <div className="ledger">{acts.map(act => <div key={act.id}><div><strong>{actLabels[act.action] ?? act.action}</strong><small>{formatDate(act.at)} · {act.admin}</small><small>{act.action === 'settings' ? act.detail.replace(/(\w+):/g, (_, name) => `${settingName(name)}:`) : act.detail}</small></div></div>)}</div>}
  </div>;
}

const orders = [['count', 'Soni'], ['sales', 'Savdo'], ['profit', 'Foyda']] as const;
/** What sells and what it leaves, so that the admin knows where a discount pays. */
function BestSellers({ goods }: { goods: Goods[] }) {
  const [by, setBy] = useState<'count' | 'sales' | 'profit'>('count');
  const [all, setAll] = useState(false);
  const sorted = [...goods].sort((a, b) => (b[by] ?? -Infinity) - (a[by] ?? -Infinity)), top = Math.max(1, ...goods.map(item => item[by] ?? 0));
  return <div className="panel"><h3>Nima ko‘p sotilyapti</h3><p>Keshbek va bonuslar ayrilmagan</p>
    {goods.length === 0 ? <p>Bu kunlarda savdo bo‘lmagan.</p> : <><div className="sale-times" role="group" aria-label="Saralash">{orders.map(([name, label]) => <button key={name} aria-pressed={by === name} className={by === name ? 'selected' : ''} onClick={() => setBy(name)}>{label}</button>)}</div>
      <div className="steps goods">{sorted.slice(0, all ? undefined : 8).map(item => <div key={item.kind + item.name}><div><span>{item.name}</span><b>{count(item.count)} ta · {money(item.sales)}</b></div><small className={item.profit !== null && item.profit < 0 ? 'out' : ''}>{item.profit === null ? 'foydasi noma’lum' : item.profit < 0 ? `zarar ${money(-item.profit)}` : `foyda ${money(item.profit)}`}</small><i style={{ width: `${Math.max(0, item[by] ?? 0) / top * 100}%` }}/></div>)}</div>
      {goods.length > 8 && <button className="admin-action" onClick={() => setAll(!all)}>{all ? 'Kamroq' : `Yana ${goods.length - 8} ta`}</button>}</>}</div>;
}

export function Monitoring({ say }: { say: Say }) {
  const [range, setRange] = useState(() => ({ from: shopDay(), to: shopDay() }));
  const [data, setData] = useState<Stats | null>(null);
  const load = useCallback(() => api<Stats>(`/api/admin/stats?from=${range.from}&to=${range.to}`).then(setData).catch(error => say(problem(error), true)), [range, say]);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (!document.hidden && range.to === shopDay()) void load(); }, 60_000);
    return () => window.clearInterval(timer);
  }, [load, range]);
  const ranges = [['Bugun', shopDay(), shopDay()], ['Kecha', shopDay(1), shopDay(1)], ['7 kun', shopDay(6), shopDay()], ['30 kun', shopDay(29), shopDay()]];
  const single = range.from === range.to, now = data?.now, before = data?.before;
  const steps = data ? [['Do‘konga kirdi', data.funnel.visited], ['Buyurtma berdi', data.funnel.tried], ['Balans to‘ldirdi', data.funnel.paid], ['Xarid oldi', data.funnel.bought]] as const : [];
  return <section className="admin-section"><div className="admin-section-heading"><div><h2>Monitoring</h2><p>{single ? `${short(range.from)} kuni` : `${short(range.from)} – ${short(range.to)}`}</p></div></div>
    <div className="seg">{ranges.map(([label, from, to]) => <button key={label} className={range.from === from && range.to === to ? 'active' : ''} onClick={() => setRange({ from, to })}>{label}</button>)}
      <input type="date" aria-label="Kunni tanlash" value={single ? range.from : ''} max={shopDay()} min="2026-12-23" onChange={event => { const day = event.target.value; if (day) setRange({ from: day, to: day }); }}/></div>
    {!data || !now || !before ? <div className="admin-empty">Yuklanmoqda…</div> : <>
      <div className="tiles">
        <Tile label="Savdo" value={money(now.sales)} now={now.sales} before={before.sales}/>
        <Tile label="Sof foyda" value={now.profit === null ? '—' : `${now.guessed ? '≈ ' : ''}${money(now.profit)}`} now={now.profit} before={before.profit} note={now.profit === null ? 'tannarx hali noma’lum' : undefined}/>
        <Tile label="Kartaga tushdi" value={money(now.income)} now={now.income} before={before.income}/>
        <Tile label="Sotilgan Stars" value={`${count(now.stars)} ⭐`} now={now.stars} before={before.stars}/>
        {(now.premium > 0 || before.premium > 0) && <Tile label="Telegram Premium" value={`${count(now.premium)} ta`} now={now.premium} before={before.premium}/>}
        {(now.rentals > 0 || before.rentals > 0) && <Tile label="NFT ijara" value={`${count(now.rentals)} ta`} now={now.rentals} before={before.rentals}/>}
        <Tile label="Sovg‘alar" value={`${count(now.gifts)} ta`} now={now.gifts} before={before.gifts}/>
        <Tile label="Xaridorlar" value={count(now.buyers)} now={now.buyers} before={before.buyers}/>
        <Tile label="Do‘konga kirgan" value={data.visitsSince && data.visitsSince <= range.to ? count(now.visitors) : '—'} now={now.visitors} before={data.visitsSince && data.visitsSince < range.from ? before.visitors : null} note={data.visitsSince ? `hisob ${short(data.visitsSince)} dan boshlangan` : 'hisob endi boshlanadi'}/>
        <Tile label="Yangi mijoz" value={count(now.newUsers)} now={now.newUsers} before={before.newUsers}/>
        <Tile label="To‘lanmay qolgan" value={`${count(now.unpaid)} ta`} note="muddati tugagan yoki bekor qilingan"/>
        <Tile label="Qaytarilgan" value={`${count(now.refunds)} ta`} note={now.refunds ? money(now.refunded) : ''}/>
      </div>
      {!single && <div className="panel"><h3>Kunlar bo‘yicha savdo</h3><Bars key={range.from} values={data.days.map(day => day.sales)} labels={data.days.map(day => short(day.day))} format={money} ends={[short(range.from), short(range.to)]}/>
        <table className="day-table" style={{ marginTop: 14 }}><thead><tr><th>Kun</th><th>Savdo</th><th>Stars</th><th>Foyda</th></tr></thead><tbody>{[...data.days].reverse().filter(day => day.orders > 0).map(day => <tr key={day.day}><td><button onClick={() => setRange({ from: day.day, to: day.day })}>{short(day.day)}</button></td><td>{count(day.sales)}</td><td>{count(day.stars)}</td><td>{day.profit === null ? '—' : count(day.profit)}</td></tr>)}</tbody></table>
        {data.days.every(day => day.orders === 0) && <p>Bu kunlarda savdo bo‘lmagan.</p>}</div>}
      <BestSellers goods={data.goods}/>
      <div className="panel"><h3>Qaysi soatda xarid qilishadi</h3><p>Reklamani shu soatlardan sal oldin qo‘ying</p><Bars key={`h${range.from}${range.to}`} values={data.hours} labels={data.hours.map((_, hour) => `${String(hour).padStart(2, '0')}:00`)} format={n => `${n} ta xarid`} ends={['00', '06', '12', '18', '23']}/></div>
      <div className="panel"><h3>Mijozlar yo‘li</h3><p>Odamlar qayerda ketib qolayotgani</p>{data.funnel.visited === 0 ? <p>Bu kunlar uchun kirganlar hisobi yo‘q.</p> : <div className="steps">{steps.map(([label, value]) => <div key={label}><div><span>{label}</span><b>{count(value)} · {Math.round(value / data.funnel.visited * 100)}%</b></div><i style={{ width: `${value / data.funnel.visited * 100}%` }}/></div>)}</div>}</div>
      <div className="panel"><h3>Foyda qanday chiqdi</h3><div className="ledger">{[['Savdo', now.sales], ['Stars tannarxi', -now.cost], ['Keshbek', -now.cashback], ['Bonus va promokodlar', -now.bonuses]].map(([label, value]) => <div key={label as string}><div><strong>{label}</strong></div><b>{money(value as number)}</b></div>)}<div><div><strong>Sof foyda</strong></div><b className={now.profit !== null && now.profit >= 0 ? 'in' : ''}>{now.profit === null ? '—' : money(now.profit)}</b></div></div>
        {now.guessed > 0 && <p style={{ marginTop: 10 }}>{now.guessed} ta buyurtma qo‘lda yuborilgan, ularning tannarxi {data.starPrice ? `oxirgi avtomatik xaridlardan olindi: 1 ⭐ ≈ ${money(data.starPrice)}` : 'noma’lum'}.</p>}</div>
      {data.wallet.length > 0 && <div className="panel"><h3>Hamyon, ertalabki qoldiq</h3><div className="ledger">{data.wallet.map(row => <div key={row.day}><div><strong>{short(row.day)}</strong><small>taxminan {count(row.stars)} ⭐ ga yetadi</small></div><b>{row.ton.toFixed(2)} TON</b></div>)}</div></div>}
      {single && <div className="panel"><h3>Kun davomida nima bo‘ldi</h3>{data.happenings.length === 0 ? <p>Bu kuni hech narsa bo‘lmagan.</p> : <div className="ledger">{data.happenings.map((item, i) => <div key={i}><div><strong>{icons[item.type]} {item.text}</strong><small>{formatDate(item.at).slice(-5)} · {item.who}</small></div>{item.amount !== null && <b>{money(item.amount)}</b>}</div>)}</div>}</div>}
    </>}
    <Acts say={say}/>
  </section>;
}
