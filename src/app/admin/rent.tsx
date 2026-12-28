'use client';

import { useState } from 'react';
import { api, money } from '../client';
import { Confirm, problem, SettingsForm, type Say, type Settings } from './parts';

const fields = [
  ['rentFee', 'Tarmoq haqi', 'so‘m, har ijaraga bir marta'], ['rentDaily', 'Kunlik foyda', 'so‘m, har kuniga'], ['rentPercent', 'Eng kam foyda', 'foiz, ijara narxidan'],
  ['rentDear', 'Qimmat NFT chegarasi', 'so‘m bir kuni; undan qimmati 5 kundan, qolgani 10 kundan'], ['rentMax', 'Eng qimmat ijara', 'so‘m, undan qimmati ko‘rinmaydi'],
] as const;
const states = ['O‘chiq', 'Faqat admin ko‘radi', 'Hammaga sotuvda'];

/** NFT rental: seen by admins only until it has been tried and put on sale. */
export function RentSettings({ settings, missing, say, onChanged }: { settings: Settings; missing: string[]; say: Say; onChanged: () => void }) {
  const [test, setTest] = useState<{ count: number; cheapest: { name: string; days: number; price: number } | null } | null>(null), [busy, setBusy] = useState(false);
  const on = settings.rentOn;
  const set = async (value: number) => {
    try { await api('/api/admin', { action: 'settings', values: { rentOn: value } }); say(['Ijara o‘chirildi.', 'Endi ijarani faqat adminlar ko‘radi.', 'Ijara mijozlarga ochildi.'][value]); onChanged(); } catch (error) { say(problem(error), true); }
  };
  const check = async () => {
    setBusy(true); setTest(null);
    try { setTest((await api<{ test: NonNullable<typeof test> }>('/api/admin', { action: 'test_rent' })).test); } catch (error) { say(problem(error), true); }
    setBusy(false);
  };
  return <SettingsForm title="NFT ijara" hint="Marketapp’dan olinadi, mijoz faqat o‘z profiliga oladi" fields={fields} settings={settings} say={say} onChanged={onChanged}>
    <div className="config-row"><div><strong className={on === 2 ? 'auto-on' : ''}>{states[on]}</strong><span>{missing.length ? `Render’ga kiriting: ${missing.join(', ')}` : on === 2 ? 'To‘lovdan keyin hammasi avtomatik' : 'Avval o‘zingiz bitta arzonini sinang'}</span></div>
      <div className="rent-switch">{on !== 0 && <Confirm key={`off${on}`} label="O‘chirish" onConfirm={() => set(0)}/>}{on !== 1 && <Confirm key={`try${on}`} label="Faqat admin" onConfirm={() => set(1)}/>}{on !== 2 && <Confirm key={`all${on}`} className="admin-action complete" disabled={missing.length > 0} label="Hammaga ochish" onConfirm={() => set(2)}/>}</div></div>
    <div className="config-row"><div><strong>Marketapp ulanishi</strong><span>Tekshirishda pul sarflanmaydi</span></div><button className="admin-action" disabled={busy || missing.length > 0} onClick={check}>{busy ? 'Kuting…' : 'Tekshirish'}</button></div>
    {test && <div className="delivery-test"><p>✅ Ulangan, do‘konda <b>{test.count} ta</b> NFT</p>{test.cheapest && <p>Eng arzoni: {test.cheapest.name}, {test.cheapest.days} kun, <b>{money(test.cheapest.price)}</b></p>}</div>}
  </SettingsForm>;
}
