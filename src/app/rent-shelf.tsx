'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, Clock3, Info, Plus, Send, Wallet } from 'lucide-react';
import { api, money } from './client';
import type { RentItem, RentLink } from './rent';

function RentPicture({ item, size }: { item: RentItem; size: number }) {
  const [broken, setBroken] = useState(false);
  return <span className="rent-picture" style={{ width: size, height: size }}>{broken || !item.picture ? '🖼' : <img src={item.picture} alt="" width={size} height={size} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)}/>}</span>;
}

export function RentShelf({ items, onPick }: { items: RentItem[]; onPick: (item: RentItem) => void }) {
  return <><div className="shelf-note"><span>NFT sovg‘ani ijaraga oling: o‘z profilingizda turadi</span></div>
    <div className="shelf-grid">{items.map((item, i) => <button className="shelf-card gift-card rent-card" key={item.id} style={{ '--i': Math.min(i, 8) } as React.CSSProperties} onClick={() => onPick(item)}>
      <RentPicture item={item} size={124}/><span className="card-name"><strong>{item.name.replace(/\s*#\d+$/, '')}</strong><small>{item.terms[0].days} kun</small></span><span className="card-price">{money(item.terms[0].price)}</span></button>)}</div></>;
}

/** Telegram's own confirmation, which lets the rented gift appear on this profile. No password or code is asked for here. */
function useTelegramLink(openLink: (url: string) => void, flash: (text: string) => void, resume: boolean) {
  const [state, setState] = useState<{ ready: boolean; waiting: boolean; link: string | null }>({ ready: false, waiting: resume, link: null });
  const [busy, setBusy] = useState(false);
  const ask = useCallback(async (action: 'link' | 'send') => {
    setBusy(true);
    try {
      const { ready, link } = await api<RentLink>('/api/rent', { action });
      setState({ ready, waiting: !ready, link });
      if (action === 'send') flash('Havola bot chatiga yuborildi. Chatda bosib, tasdiqlang.');
      else if (link) openLink(link);
      return ready;
    } catch (error) { flash(error instanceof Error ? error.message : 'Xatolik'); return false; } finally { setBusy(false); }
  }, [openLink, flash]);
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
  return { ...state, busy, begin: () => ask('link'), send: () => ask('send') };
}
type Link = ReturnType<typeof useTelegramLink>;

function LinkStep({ link }: { link: Link }) {
  return <>{link.waiting ? <div className="service-note"><Clock3 size={17}/><span>Telegram’da chiqqan oynada <b>shu akkauntingizni</b> tasdiqlang, keyin shu yerga qayting. O‘zi davom etadi.</span></div>
    : <div className="service-note"><Info size={17}/><span>NFT profilingizga chiqishi uchun Telegram’da bir marta tasdiqlaysiz. Parol va kod so‘ralmaydi, pul hali yechilmaydi.</span></div>}
    <button className="primary-button shine" disabled={link.busy} onClick={() => void link.begin()}>{link.busy ? 'Kuting…' : link.waiting ? 'Oynani qayta ochish' : 'Telegram’ni ulash'} <ArrowRight size={18}/></button>
    {link.waiting && <button className="edit-amount" disabled={link.busy} onClick={() => void link.send()}><Send size={16}/> Ochilmadimi? Havolani botdan oling</button>}</>;
}

type Helpers = { openLink: (url: string) => void; flash: (text: string) => void };
export function RentOrder({ item, balance, busy, resume, openLink, flash, onTopup, onPay }: Helpers & { item: RentItem; balance: number; busy: boolean; resume: boolean; onTopup: (short: number) => void; onPay: (days: number, price: number) => void }) {
  const [days, setDays] = useState(item.terms[0].days), term = item.terms.find(term => term.days === days) ?? item.terms[0], short = term.price - balance;
  const link = useTelegramLink(openLink, flash, resume);
  return <><div className="buy-hero"><span className="gift-hero rent-hero"><RentPicture item={item} size={176}/></span><h2>{item.name}</h2><span>NFT sovg‘a, ijaraga</span></div>
    <span className="field-label">Necha kunga?</span><div className="preset-grid rent-terms" style={{ '--count': item.terms.length } as React.CSSProperties}>{item.terms.map(({ days: n }) => <button key={n} className={n === term.days ? 'selected' : ''} aria-pressed={n === term.days} onClick={() => setDays(n)}>{n} kun</button>)}</div>
    <div className="review-list"><div><span>Qayerda turadi</span><strong>O‘z profilingizda</strong></div><div><span>Balansingiz</span><strong>{money(balance)}</strong></div><div className="review-total"><span>Narx</span><strong>{money(term.price)}</strong></div></div>
    <p className="rent-rule">{term.days} kundan keyin profildan o‘zi ketadi. Sotib yoki birovga berib bo‘lmaydi. Ijara boshlangach, pul qaytarilmaydi.</p>
    {short > 0 ? <><div className="service-note warning"><Wallet size={17}/><span>Balansingizda {money(short)} yetmaydi. Avval balansni to‘ldiring.</span></div><button className="primary-button shine" onClick={() => onTopup(short)}><Plus size={18}/> Balansni to‘ldirish</button></>
      : link.ready ? <><div className="service-note success-pop"><Check size={18}/><span>Telegram ulandi. Endi to‘lashingiz mumkin.</span></div><button className="primary-button shine" disabled={busy} onClick={() => onPay(term.days, term.price)}>{busy ? 'Kuting…' : 'Balansdan to‘lash'} <ArrowRight size={18}/></button></>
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
