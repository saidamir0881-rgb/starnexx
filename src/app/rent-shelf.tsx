'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Clock3, Copy, Info, Minus, Plus, Search, SlidersHorizontal, Wallet } from 'lucide-react';
import { api, formatDate, money } from './client';
import { NftArt } from './nft-art';
import { longestRent, rentBands, rentFee, rentPrice, rentSorts, type RentItem, type RentLink, type RentPage, type RentTerms } from './rent';

function RentPicture({ item, size }: { item: RentItem; size: number }) {
  const [broken, setBroken] = useState(false);
  return <span className="rent-picture" style={{ width: size, height: size }}>{broken || !item.picture ? <NftArt size={Math.round(size / 2)}/> : <img src={item.picture} alt="" width={size} height={size} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)}/>}</span>;
}

export const RentWait = () => <div className="shelf-grid" aria-hidden="true">{[0, 1, 2, 3].map(n => <div className="skeleton-card" key={n}/>)}</div>;
const everything = { kind: '', model: '', backdrop: '', band: 'all', sort: 'mix', q: '' };
/** `first`: the unfiltered beginning, read together with the shop. */
export function RentShelf({ first, onPick }: { first: RentPage; onPick: (item: RentItem, terms: RentTerms) => void }) {
  const [filter, setFilter] = useState(everything), [open, setOpen] = useState(false), [search, setSearch] = useState('');
  const [shown, setShown] = useState(first), [page, setPage] = useState(0), [busy, setBusy] = useState(false);
  const change = (values: Partial<typeof everything>) => setFilter(now => ({ ...now, ...values }));
  const asked = useRef(0), begun = useRef(false);
  const load = useCallback(async (next: number) => {
    const turn = asked.current += 1;
    setBusy(true);
    try {
      const answer = await api<RentPage>(`/api/rent?${new URLSearchParams({ ...filter, page: String(next) })}`);
      if (turn !== asked.current) return; // A later choice is already on its way.
      setShown(now => next ? { ...answer, kinds: now.kinds, models: now.models, backdrops: now.backdrops, items: [...now.items, ...answer.items.filter(item => !now.items.some(({ id }) => id === item.id))] } : answer);
      setPage(next);
    } catch { /* what was there stays, and the button can be pressed again */ }
    if (turn === asked.current) setBusy(false);
  }, [filter]);
  useEffect(() => { if (begun.current || filter !== everything) void load(0); begun.current = true; }, [filter, first, load]);
  useEffect(() => { const timer = window.setTimeout(() => setFilter(now => now.q === search.trim() ? now : { ...now, q: search.trim() }), 400); return () => window.clearTimeout(timer); }, [search]);
  const { items, total, terms, kinds, models, backdrops } = shown;
  // The first list of the day is still being read: more gifts come in a few seconds.
  useEffect(() => { if (!shown.loading || page) return; const timer = window.setTimeout(() => void load(0), items.length ? 4000 : 1500); return () => window.clearTimeout(timer); }, [shown, page, load, items.length]);
  const chosen = [filter.kind, filter.model, filter.backdrop, filter.band === 'all' ? '' : filter.band].filter(Boolean).length;
  const pick = (label: string, value: string, options: readonly (readonly [string, string])[], onChange: (value: string) => void) =>
    <label><span>{label}</span><select value={value} onChange={event => onChange(event.target.value)}>{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>;
  const all = (list: string[], none: string) => [['', none] as const, ...list.map(name => [name, name] as const)];
  return <><div className="rent-tools"><label className="rent-search"><Search size={17}/><input type="search" value={search} maxLength={60} placeholder="Nomi yoki raqami" aria-label="NFT qidirish" onChange={event => setSearch(event.target.value)}/></label>
      <button className={open || chosen ? 'on' : ''} aria-expanded={open} onClick={() => setOpen(!open)}><SlidersHorizontal size={17}/> Filtr{chosen ? ` ${chosen}` : ''}</button></div>
    {open && <div className="rent-filters">
      {pick('Turi', filter.kind, [['', 'Hammasi'], ...[...kinds].sort((a, b) => a.name.localeCompare(b.name)).map(({ name, count }) => [name, `${name} (${count}${count >= 100 ? '+' : ''})`] as const)], kind => change({ kind, model: '', backdrop: '' }))}
      {pick('Narxi', filter.band, rentBands.map(([key, text]) => [key, text] as const), band => change({ band }))}
      {pick('Foni', filter.backdrop, all(backdrops, 'Hammasi'), backdrop => change({ backdrop }))}
      {filter.kind ? pick('Modeli', filter.model, all(models, 'Hammasi'), model => change({ model })) : <p>Modelni tanlash uchun avval turini tanlang</p>}
      {chosen > 0 && <button onClick={() => { setFilter({ ...everything, sort: filter.sort, q: filter.q }); }}>Filtrni tozalash</button>}</div>}
    <div className="rent-sorts" role="group" aria-label="Saralash">{rentSorts.map(([key, text]) => <button key={key} aria-pressed={filter.sort === key} onClick={() => change({ sort: key })}>{text}</button>)}</div>
    <div className="shelf-note"><span>{shown.loading ? 'Ro‘yxat to‘lyapti…' : `${total.toLocaleString('ru-RU')} ta NFT, narxi tarmoq haqisiz`}</span></div>
    {terms && <div className={`shelf-grid${busy ? ' rent-busy' : ''}`}>{items.map((item, i) => <button className="shelf-card gift-card rent-card" key={item.id} style={{ '--i': Math.min(i % 30, 8) } as React.CSSProperties} onClick={() => onPick(item, terms)}>
      <RentPicture item={item} size={124}/><span className="card-name"><strong>{item.name.replace(/\s*#\d+$/, '')}</strong><small>{item.name.match(/#\d+$/)?.[0]}, {item.from} kun</small></span><span className="card-price">{money(rentPrice(item.perDay, item.from, terms) - rentFee(terms))}</span></button>)}</div>}
    {!items.length && shown.loading && <RentWait/>}
    {!items.length && !shown.loading && !busy && <p className="rent-none">Bunday NFT topilmadi. Filtrni o‘zgartirib ko‘ring.</p>}
    {items.length < total && <button className="edit-amount" disabled={busy} onClick={() => void load(page + 1)}>{busy ? 'Yuklanmoqda…' : 'Yana ko‘rsatish'}</button>}</>;
}

/** Telegram's own confirmation, which lets the rented gift appear on this profile. No password or code is asked for here. */
function useTelegramLink(openLink: Helpers['openLink'], flash: (text: string) => void, resume: boolean, linked = false) {
  const [state, setState] = useState<{ ready: boolean; waiting: boolean; link: string | null }>({ ready: linked, waiting: resume, link: null });
  const [busy, setBusy] = useState(false);
  const begin = useCallback(async () => {
    setBusy(true);
    try {
      const { ready, link } = await api<RentLink>('/api/rent', { action: 'link' });
      setState({ ready, waiting: !ready, link });
      if (link) openLink(link);
    } catch (error) { flash(error instanceof Error ? error.message : 'Xatolik'); } finally { setBusy(false); }
  }, [openLink, flash]);
  // Whoever has confirmed before, or came back from the chat, does not have to press anything.
  useEffect(() => {
    let current = true;
    if (!resume && !linked) api<RentLink>('/api/rent', { action: 'look' }).then(({ ready }) => { if (current && ready) setState(now => ({ ...now, ready, waiting: false })); }).catch(() => {});
    return () => { current = false; };
  }, [resume, linked]);
  useEffect(() => {
    if (!state.waiting) return;
    let asking = false;
    const timer = window.setInterval(() => {
      if (document.hidden || asking) return;
      asking = true;
      api<RentLink>('/api/rent', { action: 'look' }).then(({ ready, link }) => setState(now => ({ ready, waiting: !ready, link: link ?? now.link })))
        .catch(error => { flash(error.message); setState({ ready: false, waiting: false, link: null }); }).finally(() => { asking = false; });
    }, 2200);
    return () => window.clearInterval(timer);
  }, [state.waiting, flash]);
  const copy = () => { if (state.link) navigator.clipboard.writeText(state.link).then(() => flash('Nusxalandi. Chrome yoki Safari’ga qo‘yib oching.'), () => flash('Nusxalab bo‘lmadi.')); };
  return { ...state, busy, begin, copy };
}
type Link = ReturnType<typeof useTelegramLink>;

function LinkStep({ link }: { link: Link }) {
  return <>{link.waiting ? <div className="service-note"><Clock3 size={17}/><span>Brauzerda sahifa ochiladi. <b>“Telegram’da tasdiqlash”</b>ni bosing, shu akkauntingizni tasdiqlang va shu yerga qayting. Havola 2 daqiqa ishlaydi.</span></div>
    : <div className="service-note"><Info size={17}/><span>NFT profilingizga chiqishi uchun Telegram’da bir marta tasdiqlaysiz. Parol va kod so‘ralmaydi, pul hali yechilmaydi.</span></div>}
    <button className="primary-button shine" disabled={link.busy} onClick={() => void link.begin()}>{link.busy ? 'Kuting…' : link.waiting ? 'Sahifani qayta ochish' : 'Telegram’ni ulash'} <ArrowRight size={18}/></button>
    {link.waiting && link.link && <button className="edit-amount" onClick={link.copy}><Copy size={16}/> Havolani nusxalash</button>}</>;
}

type Helpers = { /** Opens the page in the phone's or computer's own browser. */ openLink: (url: string) => void; flash: (text: string) => void };
/** `endsAt`: the gift is on the profile already and gets more days. */
export function RentOrder({ item, terms, balance, busy, resume, endsAt, openLink, flash, onTopup, onPay }: Helpers & { endsAt?: string; item: RentItem; terms: RentTerms; balance: number; busy: boolean; resume: boolean; onTopup: (short: number) => void; onPay: (days: number, price: number) => void }) {
  const most = Math.max(item.from, longestRent(item, terms)), enough = longestRent(item, terms, balance);
  const [chosen, setChosen] = useState(() => { try { return resume && Number(localStorage.getItem('rent-days')) || item.from; } catch { return item.from; } });
  const days = Math.min(most, Math.max(item.from, chosen)), price = rentPrice(item.perDay, days, terms), fee = rentFee(terms), short = price - balance;
  const set = (value: number) => { const next = Math.min(most, Math.max(item.from, value)); setChosen(next); if (!endsAt) try { localStorage.setItem('rent-days', String(next)); } catch { /* storage may be blocked */ } };
  const quick = [...new Set([item.from, 7, 30, most])].filter(n => n >= item.from && n <= most).slice(0, 4);
  const link = useTelegramLink(openLink, flash, resume, Boolean(endsAt));
  return <><div className="buy-hero"><span className="gift-hero rent-hero"><RentPicture item={item} size={176}/></span><h2>{item.name}</h2><span>{[item.model, item.backdrop].filter(Boolean).join(', ') || (endsAt ? `${formatDate(endsAt)} da tugaydi` : 'NFT sovg‘a, ijaraga')}</span></div>
    <span className="field-label">{endsAt ? 'Yana necha kunga?' : 'Necha kunga?'} ({item.from === most ? most : `${item.from}–${most}`} kun)</span>
    <div className="rent-days"><button aria-label="Bir kun kam" disabled={days <= item.from} onClick={() => set(days - 1)}><Minus size={20}/></button><strong>{days} kun</strong><button aria-label="Bir kun ko‘p" disabled={days >= most} onClick={() => set(days + 1)}><Plus size={20}/></button></div>
    {most > item.from && <><input className="rent-slider" type="range" aria-label="Necha kunga" min={item.from} max={most} value={days} style={{ '--part': `${(days - item.from) / (most - item.from) * 100}%` } as React.CSSProperties} onChange={event => set(Number(event.target.value))}/>
      <div className="preset-grid rent-terms" style={{ '--count': quick.length } as React.CSSProperties}>{quick.map(n => <button key={n} className={n === days ? 'selected' : ''} aria-pressed={n === days} onClick={() => set(n)}>{n} kun</button>)}</div></>}
    {enough > item.from && <button className="edit-amount rent-enough" onClick={() => set(enough)}><Wallet size={16}/> Balansingiz {enough} kunga yetadi</button>}
    <div className="review-list"><div><span>Ijara, {days} kun</span><strong>{money(price - fee)}</strong></div><div><span>Tarmoq haqi, bir marta</span><strong>{money(fee)}</strong></div><div><span>Balansingiz</span><strong>{money(balance)}</strong></div><div className="review-total"><span>Jami</span><strong>{money(price)}</strong></div></div>
    <p className="rent-rule">{endsAt ? <>NFT <b>{formatDate(new Date(Date.parse(endsAt) + days * 86_400_000).toISOString())}</b> gacha profilingizda turadi. Telegram’ni qayta ulash kerak emas. To‘langach, pul qaytarilmaydi.</> : <>NFT o‘z profilingizda turadi va {days} kundan keyin o‘zi ketadi. Sotib yoki birovga berib bo‘lmaydi. Ijara boshlangach, pul qaytarilmaydi.</>}</p>
    {short > 0 ? <><div className="service-note warning"><Wallet size={17}/><span>Balansingizda {money(short)} yetmaydi. Avval balansni to‘ldiring.</span></div><button className="primary-button shine" onClick={() => onTopup(short)}><Plus size={18}/> Balansni to‘ldirish</button></>
      : link.ready ? <>{!endsAt && <div className="service-note success-pop"><Check size={18}/><span>Telegram ulandi. Endi to‘lashingiz mumkin.</span></div>}<button className="primary-button shine" disabled={busy} onClick={() => onPay(days, price)}>{busy ? 'Kuting…' : 'Balansdan to‘lash'} <ArrowRight size={18}/></button></>
        : <LinkStep link={link}/>}</>;
}

/** The rent has begun, but the gift did not reach the profile: the buyer links Telegram again. */
export function RentAgain({ order, openLink, flash, onDone }: Helpers & { order: string; onDone: () => void }) {
  const link = useTelegramLink(openLink, flash, false), [busy, setBusy] = useState(false);
  const show = async () => {
    setBusy(true);
    try { await api('/api/rent', { action: 'show', order }); onDone(); } catch (error) { flash(error instanceof Error ? error.message : 'Xatolik'); }
    setBusy(false);
  };
  return link.ready ? <button className="primary-button shine" disabled={busy} onClick={show}>{busy ? 'Kuting…' : 'Profilga chiqarish'} <ArrowRight size={18}/></button> : <LinkStep link={link}/>;
}
