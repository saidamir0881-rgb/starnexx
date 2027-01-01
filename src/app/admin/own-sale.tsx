'use client';

import { useEffect, useState } from 'react';
import { api, money } from '../client';
import { giftSizes } from '../gifts';
import { premiumMonths } from '../premium';
import { isPercent, mostSale, saleTime, salePrice, type OwnSale, type SaleKind } from '../sale';
import { Confirm, problem, type Say, type Settings } from './parts';

const times = [[1, '1 kun'], [3, '3 kun'], [7, '1 hafta'], [0, 'Cheksiz']] as const;

export const percentHint = `Foiz 0 dan ${mostSale} gacha, butun yoki yarim bo‘lsin: 2, 2.5, 3`;

export type SaleDraft = Record<SaleKind, string> & { days: string; uses: string };
export const saleDraft = (own?: OwnSale | null): SaleDraft => ({ stars: own?.stars ? String(own.stars) : '', gifts: own?.gifts ? String(own.gifts) : '', premium: own?.premium ? String(own.premium) : '', days: '3', uses: '1' });
const kindsOf = (settings: Settings) => [['stars', '⭐ Stars'], ...(settings.giftsOn ? [['gifts', '🎁 Sovg‘alar']] : []), ...(settings.premiumOn ? [['premium', '👑 Premium']] : [])] as [SaleKind, string][];
/** What was typed as numbers, and whether it can be given. */
export function readSale(draft: SaleDraft, settings: Settings) {
  const kinds = kindsOf(settings), percent = (kind: SaleKind) => kinds.some(([name]) => name === kind) ? Number(draft[kind] || 0) : 0;
  const values = { stars: percent('stars'), gifts: percent('gifts'), premium: percent('premium') }, all = Object.values(values);
  const whole = (text: string, most: number) => text === '' || (Number.isInteger(Number(text)) && Number(text) >= 0 && Number(text) <= most);
  return { valid: all.some(Boolean) && all.every(isPercent) && whole(draft.days, 365) && whole(draft.uses, 1000), sale: { ...values, days: Number(draft.days || 0), uses: Number(draft.uses || 0) } };
}
/** What a Star costs the shop now, asked for while `on`. */
export function useStarCost(on: boolean) {
  const [cost, setCost] = useState<number | null>(null);
  useEffect(() => { if (on) api<{ test: { cost: number; quantity: number } }>('/api/admin', { action: 'test_delivery' }).then(({ test }) => setCost(test.cost / test.quantity), () => {}); }, [on]);
  return cost;
}
/** The prices with these percents off, and what is left of them. */
export function SalePreview({ values, settings }: { values: Record<SaleKind, number>; settings: Settings }) {
  const cost = useStarCost(true);
  const rows: [string, number, number, number][] = [
    ...(values.stars ? [['100 Stars', settings.pricePerStar * 100, salePrice(settings.pricePerStar, values.stars) * 100, 100] as [string, number, number, number]] : []),
    ...(values.gifts ? giftSizes.map((size): [string, number, number, number] => [`${size} ⭐ sovg‘a`, settings[`gift${size}`], salePrice(settings[`gift${size}`], values.gifts), size]) : []),
    ...(values.premium ? premiumMonths.filter(months => settings[`premium${months}`] > 0).map((months): [string, number, number, number] => [`Premium ${months} oy`, settings[`premium${months}`], salePrice(settings[`premium${months}`], values.premium), 0]) : []),
  ];
  return <div className="sale-preview">{rows.map(([name, was, now, stars]) => { const left = cost === null || !stars ? null : Math.round(now * (1 - settings.cashbackPercent / 100) - cost * stars); return <div key={name}><span>{name}</span><span><s className="was">{was.toLocaleString('ru-RU')}</s><b>{money(now)}</b>{left !== null && <em className={left < 0 ? 'out' : 'in'}>{left < 0 ? `zarar ${money(-left)}` : `foyda ${money(left)}`}</em>}</span></div>; })}</div>;
}
/** What is cheaper, for how long and for how many purchases. */
export function SaleFields({ draft, settings, onChange }: { draft: SaleDraft; settings: Settings; onChange: (draft: SaleDraft) => void }) {
  const { valid, sale } = readSale(draft, settings), { days } = draft, other = days !== '' && !times.some(([value]) => String(value) === days);
  return <>
    {kindsOf(settings).map(([kind, title]) => <label className="config-row" key={kind}><div><strong>{title}</strong><span>foiz, bo‘sh — chegirma yo‘q</span></div><input type="number" inputMode="decimal" step="0.5" min="0" max={mostSale} placeholder="0" value={draft[kind]} onChange={event => onChange({ ...draft, [kind]: event.target.value })}/></label>)}
    {!(['stars', 'gifts', 'premium'] as const).every(kind => isPercent(sale[kind])) && <p className="adjust-error">{percentHint}</p>}
    {valid && <SalePreview values={sale} settings={settings}/>}
    <div className="sale-times" role="group" aria-label="Muddati">{times.map(([value, label]) => <button key={value} className={days === String(value) || (value === 0 && days === '') ? 'selected' : ''} onClick={() => onChange({ ...draft, days: String(value) })}>{label}</button>)}
      <label className={other ? 'selected' : ''}><input aria-label="Necha kun" type="number" inputMode="numeric" min="1" max="365" placeholder="10" value={other ? days : ''} onChange={event => onChange({ ...draft, days: event.target.value })}/> kun</label></div>
    <label className="config-row"><div><strong>Nechta xaridga</strong><span>bo‘sh — cheksiz</span></div><input type="number" inputMode="numeric" min="0" max="1000" placeholder="∞" value={draft.uses} onChange={event => onChange({ ...draft, uses: event.target.value })}/></label>
  </>;
}

/** A sale for one customer. */
export function OwnSaleForm({ id, own, settings, say, onChanged }: { id: number; own: OwnSale | null; settings: Settings; say: Say; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => saleDraft(own));
  const [tell, setTell] = useState(true);
  const [busy, setBusy] = useState(false);
  const { valid, sale } = readSale(draft, settings);
  const send = async (body: object, done: string) => {
    setBusy(true);
    try { const { told } = await api<{ told: boolean | null }>('/api/admin', { action: 'own_sale', userId: id, ...body }); say(told === false ? `${done} Lekin xabar bormadi: mijoz botni bloklagan.` : done); onChanged(); } catch (error) { say(problem(error), true); }
    setBusy(false);
  };
  return <><h3>Shaxsiy chegirma</h3>
    <div className="config-row"><div><strong className={own ? 'auto-on' : ''}>{own ? [own.stars && `Stars −${own.stars}%`, own.gifts && `Sovg‘alar −${own.gifts}%`, own.premium && `Premium −${own.premium}%`].filter(Boolean).join(', ') : 'Yo‘q'}</strong><span>{own ? `${own.until ? `${saleTime(own.until)} qoldi` : 'Muddati cheksiz'}, ${own.uses ? `yana ${own.uses} ta xaridga` : 'xohlagancha xaridga'}` : 'Faqat shu mijozga arzon narx'}</span></div>
      {own && <Confirm className="admin-action" disabled={busy} label="Olib tashlash" onConfirm={() => send({ stars: 0, gifts: 0, premium: 0, days: 0, uses: 0, tell: false }, 'Shaxsiy chegirma olib tashlandi.')}/>}
      <button className={`admin-action${own ? '' : ' complete'}`} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Yopish' : own ? 'O‘zgartirish' : 'Berish'}</button></div>
    {open && <div className="own-sale">
      <SaleFields draft={draft} settings={settings} onChange={setDraft}/>
      <label className="check-line"><input type="checkbox" checked={tell} onChange={event => setTell(event.target.checked)}/> Shu mijozga bot orqali aytish</label>
      <Confirm key={JSON.stringify([sale, tell])} className="primary-button" disabled={busy || !valid} label={busy ? 'Kuting…' : 'Chegirmani berish'} onConfirm={() => send({ ...sale, tell }, tell ? 'Chegirma berildi, mijozga xabar ketdi.' : 'Chegirma berildi.')}/>
    </div>}</>;
}
