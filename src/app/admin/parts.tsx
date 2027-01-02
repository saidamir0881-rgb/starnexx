'use client';

import { useEffect, useState } from 'react';
import { api } from '../client';

export type Settings = { pricePerStar: number; minStars: number; maxStars: number; cashbackPercent: number; weeklyBonus: number; weeklyBonus2: number; weeklyBonus3: number; autoDelivery: number; dailyStars: number; tonRate: number; lowTon: number; channelPosts: number; channelReport: number; channelRequired: number; promoOn: number; rankingOn: number; autoGift: number; giftsOn: number; morningReport: number; alertMinutes: number; closed: number; weeklyBackup: number; referralJoin: number; referralBuy: number; referralFriends: number; remindUnpaid: number; profitAlert: number; giftNews: number; premiumAsk: number; saleStars: number; saleGifts: number; salePremium: number; saleUntil: number; saleLimit: number; saleSince: number; gift15: number; gift25: number; gift50: number; gift100: number; season: number; reviewsOn: number; premiumOn: number; autoPremium: number; dailyPremium: number; premium3: number; premium6: number; premium12: number; rentOn: number; rentFee: number; rentDaily: number; rentPercent: number; rentMax: number; loyalOn: number; loyalFrom1: number; loyalOff1: number; loyalFrom2: number; loyalOff2: number };
export type Say = (text: string, bad?: boolean) => void;
export const problem = (error: unknown) => error instanceof Error ? error.message : 'Xatolik';

/** The first press asks, the second press acts: these actions move money. */
export function Confirm({ label, className = 'admin-action', disabled, onConfirm }: { label: React.ReactNode; className?: string; disabled?: boolean; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(timer);
  }, [armed]);
  return <button className={`${className}${armed ? ' armed' : ''}`} disabled={disabled} onClick={() => { setArmed(!armed); if (armed) onConfirm(); }}>{armed ? 'Tasdiqlaysizmi?' : label}</button>;
}

export function SettingsForm({ title, hint, fields, settings, say, onChanged, children }: { title: string; hint: string; fields: readonly (readonly [keyof Settings, string, string])[]; settings: Settings; say: Say; onChanged: () => void; children?: React.ReactNode }) {
  const [draft, setDraft] = useState<Partial<Record<keyof Settings, string>>>({});
  const changes = Object.fromEntries(Object.entries(draft).filter(([name, text]) => text !== '' && Number(text) !== settings[name as keyof Settings]).map(([name, text]) => [name, Number(text)]));
  const count = Object.keys(changes).length;
  const save = async () => {
    try { await api('/api/admin', { action: 'settings', values: changes }); say('Sozlamalar saqlandi va darhol ishga tushdi.'); setDraft({}); onChanged(); }
    catch (error) { say(problem(error), true); }
  };
  return <section className="admin-section config-section"><div className="admin-section-heading"><div><h2>{title}</h2><p>{hint}</p></div></div>{children}
    {fields.map(([name, label, unit]) => <label className="config-row" key={name}><div><strong>{label}</strong><span>{unit}</span></div><input className={name in changes ? 'changed' : ''} type="number" inputMode="numeric" step="1" value={draft[name] ?? settings[name]} onChange={event => setDraft({ ...draft, [name]: event.target.value })}/></label>)}
    {count > 0 && <div className="settings-save"><Confirm key={JSON.stringify(changes)} className="primary-button" label="O‘zgarishlarni saqlash" onConfirm={save}/></div>}
  </section>;
}

/** One thing that is on or off. */
export function Switch({ name, title, hint, settings, say, onChanged }: { name: keyof Settings; title: React.ReactNode; hint: string; settings: Settings; say: Say; onChanged: () => void }) {
  const on = settings[name] === 1;
  const toggle = async () => {
    try { await api('/api/admin', { action: 'settings', values: { [name]: on ? 0 : 1 } }); say(on ? 'O‘chirildi.' : 'Yoqildi.'); onChanged(); } catch (error) { say(problem(error), true); }
  };
  return <div className="config-row"><div><strong className={on ? 'auto-on' : ''}>{title}</strong><span>{hint}</span></div><Confirm key={String(on)} className={`admin-action${on ? '' : ' complete'}`} label={on ? 'O‘chirish' : 'Yoqish'} onConfirm={toggle}/></div>;
}

const names: Partial<Record<keyof Settings, string>> = {
  pricePerStar: '1 Star narxi', minStars: 'Eng kam miqdor', maxStars: 'Eng ko‘p miqdor', cashbackPercent: 'Keshbek', weeklyBonus: 'Haftalik 1-o‘rin', weeklyBonus2: 'Haftalik 2-o‘rin', weeklyBonus3: 'Haftalik 3-o‘rin',
  autoDelivery: 'Avtomatik Stars', autoGift: 'Avtomatik sovg‘a', dailyStars: 'Kunlik limit', tonRate: '1 TON narxi', lowTon: 'TON ogohlantirish', channelPosts: 'Kanalga sotuv chiqishi', channelReport: 'Kanaldagi kunlik hisob',
  channelRequired: 'Majburiy obuna', giftsOn: 'Sovg‘alar sotuvda', gift15: '15 ⭐ sovg‘a', gift25: '25 ⭐ sovg‘a', gift50: '50 ⭐ sovg‘a', gift100: '100 ⭐ sovg‘a', season: 'Do‘kon mavzusi', reviewsOn: 'Mijozlar bahosi', promoOn: 'Promokod joyi', rankingOn: 'Haftalik reyting', premiumOn: 'Telegram Premium sotuvda', autoPremium: 'Avtomatik Premium', dailyPremium: 'Kunlik Premium', premium3: 'Premium 3 oy', premium6: 'Premium 6 oy', premium12: 'Premium 12 oy', rentOn: 'NFT ijara', rentFee: 'Ijara: tarmoq haqi', rentDaily: 'Ijara: kunlik foyda', rentPercent: 'Ijara: eng kam foiz', rentMax: 'Ijara: eng qimmati', morningReport: 'Ertalabki hisobot', alertMinutes: 'Kutish eslatmasi', closed: 'Do‘kon yopiq', weeklyBackup: 'Haftalik zaxira', referralJoin: 'Taklif: obuna bonusi', referralBuy: 'Taklif: xarid bonusi', referralFriends: 'Taklif: do‘stlar soni', remindUnpaid: 'To‘lamaganlarga eslatma', profitAlert: 'Foyda ogohlantirishi', loyalOn: 'Doimiy mijoz chegirmasi', loyalFrom1: 'Doimiy mijoz, 1-daraja', loyalOff1: '1-daraja, %', loyalFrom2: 'Doimiy mijoz, 2-daraja', loyalOff2: '2-daraja, %', giftNews: 'Yangi sovg‘a e’loni', premiumAsk: 'Premium admin orqali', saleStars: 'Stars chegirmasi, %', saleGifts: 'Sovg‘a chegirmasi, %', salePremium: 'Premium chegirmasi, %', saleUntil: 'Chegirma tugashi', saleLimit: 'Chegirma necha kishiga',
};
export const settingName = (name: string) => names[name as keyof Settings] ?? name;
