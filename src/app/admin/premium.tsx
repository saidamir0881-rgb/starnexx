'use client';

import { useEffect, useState } from 'react';
import { Bot } from 'lucide-react';
import { api, money } from '../client';
import { premiumMonths } from '../premium';
import { Confirm, problem, SettingsForm, Switch, type Say, type Settings } from './parts';

/** Everything about selling Telegram Premium. Off until the admin has set a price and switched it on. */
export function PremiumSettings({ settings, missing, say, onChanged }: { settings: Settings; missing: string[]; say: Say; onChanged: () => void }) {
  const [costs, setCosts] = useState<Record<string, number> | null>(null);
  const [trouble, setTrouble] = useState('');
  useEffect(() => { api<{ costs: Record<string, number> }>('/api/admin', { action: 'premium_costs' }).then(answer => setCosts(answer.costs)).catch(error => setTrouble(problem(error))); }, []);
  const on = settings.premiumOn === 1, auto = settings.autoPremium === 1, priced = premiumMonths.some(months => settings[`premium${months}`] > 0);
  const save = async (values: Partial<Settings>, done: string) => {
    try { await api('/api/admin', { action: 'settings', values }); say(done); onChanged(); } catch (error) { say(problem(error), true); }
  };
  const fields = [...premiumMonths.map(months => [`premium${months}`, `${months} oy narxi`, costs ? `tannarxi ≈ ${money(costs[months])}. 0 — sotilmaydi` : 'so‘m, 0 — sotilmaydi'] as const), ['dailyPremium', 'Kunlik limit', 'ta, avtomatik yuborishda'] as const];
  const losing = costs ? premiumMonths.filter(months => settings[`premium${months}`] > 0 && settings[`premium${months}`] <= costs[months]) : [];
  return <SettingsForm title="Telegram Premium" hint={on ? 'Do‘konda sotilyapti' : settings.premiumAsk ? 'Do‘konda “Hozircha admin orqali” deb turibdi' : 'Hozir mijozlarga ko‘rinmaydi'} fields={fields} settings={settings} say={say} onChanged={onChanged}>
    <div className="config-row"><div><strong className={on ? 'auto-on' : ''}>{on ? 'Sotuvda' : 'Sotuvda emas'}</strong><span>{priced ? 'Yoqsangiz, do‘konda “Yangi” bo‘lib chiqadi' : 'Avval pastda narx yozib saqlang'}</span></div>
      <Confirm key={String(on)} className={`admin-action${on ? '' : ' complete'}`} disabled={!on && !priced} label={on ? 'O‘chirish' : 'Yoqish'} onConfirm={() => save({ premiumOn: on ? 0 : 1 }, on ? 'Premium do‘kondan olindi.' : 'Premium sotuvga chiqdi.')}/></div>
    {!on && <Switch name="premiumAsk" title="Admin orqali sotish" hint="Mijoz tugmani bosib, to‘g‘ridan-to‘g‘ri sizga yozadi" settings={settings} say={say} onChanged={onChanged}/>}
    <div className="config-row"><div><strong className={auto ? 'auto-on' : ''}><Bot size={16}/> Avtomatik yuborish: {auto ? 'yoqilgan' : 'o‘chirilgan'}</strong><span>{missing.length ? `Render’ga kiriting: ${missing.join(', ')}` : auto ? 'Hamyondan Fragment orqali o‘zi ketadi' : 'To‘lovdan keyin bot sizga yozadi, Fragment’da o‘zingiz olasiz'}</span></div>
      <Confirm key={`auto${auto}`} className={`admin-action${auto ? '' : ' complete'}`} disabled={!auto && missing.length > 0} label={auto ? 'O‘chirish' : 'Yoqish'} onConfirm={() => save({ autoPremium: auto ? 0 : 1 }, auto ? 'Premium’ni endi qo‘lda yuborasiz.' : 'Yangi Premium buyurtmalar endi o‘zi yuboriladi.')}/></div>
    {trouble && <p className="muted" style={{ margin: 0, fontSize: 12 }}>{trouble}</p>}
    {losing.length > 0 && <p className="adjust-error" style={{ margin: 0 }}>⚠️ Zarar: {losing.map(months => `${months} oy`).join(', ')} narxi tannarxidan past.</p>}
  </SettingsForm>;
}
