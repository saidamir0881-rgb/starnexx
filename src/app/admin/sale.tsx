'use client';

import { useEffect, useState } from 'react';
import { api, money } from '../client';
import { giftSizes, type Gift } from '../gifts';
import { premiumMonths } from '../premium';
import { mostSale, saleEnd, salePrice } from '../sale';
import { Confirm, problem, type Say, type Settings } from './parts';

type Items = Record<string, number>;
const packs = [50, 75, 100, 180, 250, 350, 500, 750, 1000];
const running = (settings: Settings, items: Items) => settings.saleStars + settings.saleGifts + settings.salePremium + Object.keys(items).length > 0 && (!settings.saleUntil || settings.saleUntil * 1000 > Date.now());
/** The sale in one line, or nothing when there is none. */
export const saleState = (settings: Settings, items: Items) => !running(settings, items) ? '' : [settings.saleStars && `Stars −${settings.saleStars}%`, settings.saleGifts && `Sovg‘alar −${settings.saleGifts}%`, settings.salePremium && `Premium −${settings.salePremium}%`, Object.keys(items).length > 0 && `${Object.keys(items).length} ta alohida mahsulot`].filter(Boolean).join(', ') + (settings.saleUntil ? `, ${saleEnd(settings.saleUntil)} gacha` : '') + (settings.saleLimit ? `, ${settings.saleLimit} kishiga` : '');

const times = [[1, '1 kun'], [3, '3 kun'], [7, '1 hafta'], [0, 'O‘zim to‘xtataman']] as const;

export function SaleSettings({ settings, gifts, saved: savedItems, taken, say, onChanged }: { settings: Settings; gifts: Gift[]; saved: Items; taken: number; say: Say; onChanged: () => void }) {
  const on = running(settings, savedItems), saved = (value: number) => on && value ? String(value) : '';
  const [draft, setDraft] = useState({ stars: saved(settings.saleStars), gifts: saved(settings.saleGifts), premium: saved(settings.salePremium) });
  const [items, setItems] = useState<Items>(on ? savedItems : {});
  const [pick, setPick] = useState('');
  const [pickOff, setPickOff] = useState('10');
  const [days, setDays] = useState(3);
  const [people, setPeople] = useState(on && settings.saleLimit ? String(settings.saleLimit) : '');
  const limit = Number(people || 0), limitOk = Number.isInteger(limit) && limit >= 0 && limit <= 100_000;
  const [post, setPost] = useState(true);
  const [busy, setBusy] = useState(false);
  /** So'm the shop pays for one Star now. */
  const [cost, setCost] = useState<number | null>(null);
  useEffect(() => { api<{ test: { cost: number; quantity: number } }>('/api/admin', { action: 'test_delivery' }).then(({ test }) => setCost(test.cost / test.quantity), () => {}); }, []);
  const kinds = [
    { name: 'stars' as const, title: '⭐ Stars', goods: [['1 Star', settings.pricePerStar, 1]] as [string, number, number][] },
    ...(settings.giftsOn ? [{ name: 'gifts' as const, title: '🎁 Sovg‘alar', goods: giftSizes.map((size): [string, number, number] => [`${size} ⭐ sovg‘a`, settings[`gift${size}`], size]) }] : []),
    ...(settings.premiumOn ? [{ name: 'premium' as const, title: '👑 Premium', goods: premiumMonths.filter(months => settings[`premium${months}`] > 0).map((months): [string, number, number] => [`${months} oy`, settings[`premium${months}`], 0]) }] : []),
  ];
  /** Everything that can have a sale of its own: its name, price now and cost in Stars. */
  const goods = new Map<string, [string, number, number]>([
    ...packs.filter(n => n >= settings.minStars && n <= settings.maxStars).map((n): [string, [string, number, number]] => [`stars:${n}`, [`⭐ ${n} Stars`, settings.pricePerStar, n]]),
    ...(settings.giftsOn ? gifts.map((gift): [string, [string, number, number]] => [`gifts:${gift.id}`, [`${gift.emoji} ${gift.name}`, settings[`gift${gift.stars}`], gift.stars]]) : []),
    ...(settings.premiumOn ? premiumMonths.filter(months => settings[`premium${months}`] > 0).map((months): [string, [string, number, number]] => [`premium:${months}`, [`👑 Premium ${months} oy`, settings[`premium${months}`], 0]]) : []),
  ]);
  const pickOk = pick !== '' && Number.isInteger(Number(pickOff)) && Number(pickOff) >= 1 && Number(pickOff) <= mostSale;
  // What is picked counts at once, also when "Qo‘shish" was not pressed.
  const wanted: Items = pickOk ? { ...items, [pick]: Number(pickOff) } : items;
  const chosen = Object.entries(wanted).filter(([key]) => goods.has(key));
  /** Price before and now, and what is left of it. Stars are priced one by one. */
  const single = (key: string, off: number) => { const [name, price, stars] = goods.get(key)!, count = key.startsWith('stars:') ? stars : 1, now = salePrice(price, off) * count; return { name, was: price * count, now, left: cost === null || !stars ? null : Math.round(now * (1 - settings.cashbackPercent / 100) - cost * stars) }; };
  const percent = (name: keyof typeof draft) => kinds.some(kind => kind.name === name) ? Number(draft[name] || 0) : 0;
  const values = { stars: percent('stars'), gifts: percent('gifts'), premium: percent('premium') }, all = Object.values(values);
  const valid = limitOk && (pick === '' || pickOk) && all.every(value => Number.isInteger(value) && value >= 0 && value <= mostSale) && (all.some(Boolean) || chosen.length > 0);
  const profit = (price: number, off: number, stars: number) => cost === null || !stars ? null : Math.round(salePrice(price, off) * (1 - settings.cashbackPercent / 100) - cost * stars);
  const losing = valid && (kinds.some(kind => values[kind.name] > 0 && kind.goods.some(([, price, stars]) => (profit(price, values[kind.name], stars) ?? 0) < 0)) || chosen.some(([key, off]) => (single(key, off).left ?? 0) < 0));
  const send = async (body: object, done: string) => {
    setBusy(true);
    try { await api('/api/admin', { action: 'sale', ...body }); say(done); onChanged(); } catch (error) { say(problem(error), true); }
    setBusy(false);
  };
  return <section className="admin-section config-section"><div className="admin-section-heading"><div><h2>Chegirma</h2><p>{on ? `Hozir: ${saleState(settings, savedItems)}` : 'Hozir chegirma yo‘q'}</p></div></div>
    {on && <div className="config-row"><div><strong className="auto-on">Chegirma yoqilgan</strong><span>{settings.saleLimit ? `${settings.saleLimit} kishidan ${taken} tasi oldi` : 'Olib tashlasangiz, eski narxlar darhol qaytadi'}</span></div><Confirm className="admin-action" disabled={busy} label="Olib tashlash" onConfirm={() => send({ stars: 0, gifts: 0, premium: 0, days: 0, post: false }, 'Chegirma olib tashlandi, narxlar qaytdi.')}/></div>}
    {kinds.map(kind => { const off = values[kind.name]; return <div className="sale-kind" key={kind.name}><label className="config-row"><div><strong>{kind.title}</strong><span>foiz, bo‘sh — chegirma yo‘q</span></div><input type="number" inputMode="numeric" min="0" max={mostSale} placeholder="0" value={draft[kind.name]} onChange={event => setDraft({ ...draft, [kind.name]: event.target.value })}/></label>
      {off > 0 && off <= mostSale && <div className="sale-preview">{kind.goods.map(([name, price, stars]) => { const left = profit(price, off, stars); return <div key={name}><span>{name}</span><span><s className="was">{price.toLocaleString('ru-RU')}</s><b>{money(salePrice(price, off))}</b>{left !== null && <em className={left < 0 ? 'out' : 'in'}>{left < 0 ? `zarar ${money(-left)}` : `foyda ${money(left)}`}</em>}</span></div>; })}</div>}</div>; })}
    <div className="sale-single"><strong>Aynan bitta mahsulotga</strong><span>Faqat tanlangani arzonlashadi</span>
      <div className="sale-add"><select aria-label="Mahsulot" value={pick} onChange={event => setPick(event.target.value)}><option value="">Mahsulotni tanlang</option>{[...goods].filter(([key]) => !(key in items)).map(([key, [name]]) => <option key={key} value={key}>{name}</option>)}</select>
        <input aria-label="Foiz" type="number" inputMode="numeric" min="1" max={mostSale} value={pickOff} onChange={event => setPickOff(event.target.value)}/><span>%</span>
        <button className="admin-action complete" disabled={!pickOk} onClick={() => { setItems(wanted); setPick(''); }}>Yana bitta</button></div>
      {chosen.length > 0 && <div className="sale-preview">{chosen.map(([key, off]) => { const { name, was, now, left } = single(key, off); return <div key={key}><span>{name} −{off}%</span><span><s className="was">{was.toLocaleString('ru-RU')}</s><b>{money(now)}</b>{left !== null && <em className={left < 0 ? 'out' : 'in'}>{left < 0 ? `zarar ${money(-left)}` : `foyda ${money(left)}`}</em>}<button aria-label="Olib tashlash" onClick={() => key === pick ? setPick('') : setItems(Object.fromEntries(Object.entries(items).filter(([other]) => other !== key)))}>✕</button></span></div>; })}</div>}</div>
    <div className="sale-times" role="group" aria-label="Muddati">{times.map(([value, label]) => <button key={value} className={days === value ? 'selected' : ''} onClick={() => setDays(value)}>{label}</button>)}</div>
    <label className="config-row"><div><strong>👥 Nechta odamga</strong><span>{limit > 0 && limitOk ? `${limit.toLocaleString('ru-RU')} kishi olgach, o‘zi to‘xtaydi. Har kimga bittadan` : 'bo‘sh — hammaga, xohlagancha'}</span></div><input type="number" inputMode="numeric" min="0" max="100000" placeholder="∞" value={people} onChange={event => setPeople(event.target.value)}/></label>
    <label className="check-line"><input type="checkbox" checked={post} onChange={event => setPost(event.target.checked)}/> Rasmli post qilib, hamma mijozga va kanalga yuborish</label>
    {losing && <p className="adjust-error">⚠️ Bu chegirma bilan har sotuvda zarar qilasiz. Buyurtmalar baribir yuboriladi, farqini siz to‘laysiz.</p>}
    <div className="settings-save"><Confirm key={JSON.stringify([values, wanted, days, limit, post])} className={`primary-button${losing ? ' danger' : ''}`} disabled={busy || !valid} label={busy ? 'Kuting…' : on ? 'Yangi chegirmani qo‘yish' : 'Chegirmani yoqish'} onConfirm={() => send({ ...values, items: Object.fromEntries(chosen), days, limit, post }, post ? 'Chegirma yoqildi, post yuborilyapti.' : 'Chegirma yoqildi.')}/></div>
  </section>;
}
