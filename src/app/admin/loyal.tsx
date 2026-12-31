'use client';

import { useEffect, useState } from 'react';
import { api, money } from '../client';
import { SalePreview } from './own-sale';
import { problem, SettingsForm, Switch, type Say, type Settings } from './parts';

const fields = [
  ['loyalFrom1', '1-daraja: jami kiritgan pul', 'so‘m, karta orqali'], ['loyalOff1', '1-daraja: chegirma', 'foiz, 0 — yo‘q'],
  ['loyalFrom2', '2-daraja: jami kiritgan pul', 'so‘m, karta orqali'], ['loyalOff2', '2-daraja: chegirma', 'foiz, 0 — yo‘q'],
] as const;

/** A lower price that customers earn by themselves with the money they have paid in. */
export function LoyalSettings({ settings, say, onChanged }: { settings: Settings; say: Say; onChanged: () => void }) {
  const [people, setPeople] = useState<number[] | null>(null);
  const { loyalFrom1, loyalFrom2 } = settings;
  useEffect(() => { api<{ people: number[] }>('/api/admin/customers?loyal=1').then(data => setPeople(data.people), error => say(problem(error), true)); }, [loyalFrom1, loyalFrom2, say]);
  const steps = [[loyalFrom1, settings.loyalOff1], [loyalFrom2, settings.loyalOff2]] as const;
  return <SettingsForm title="Doimiy mijoz chegirmasi" hint="Ko‘p pul kiritgan mijozga narx o‘zi arzonlashadi" fields={fields} settings={settings} say={say} onChanged={onChanged}>
    <Switch name="loyalOn" title={settings.loyalOn ? 'Yoqilgan' : 'O‘chirilgan'} hint="Stars, sovg‘a va Premium’ga ishlaydi, NFT ijaraga emas" settings={settings} say={say} onChanged={onChanged}/>
    {steps.map(([from, off], i) => from > 0 && off > 0 && <div className="loyal-step" key={i}><p><b>−{off}%</b> {money(from)} kiritganlarga{people && `, hozir ${people[i]} kishi`}</p><SalePreview values={{ stars: off, gifts: settings.giftsOn ? off : 0, premium: settings.premiumOn ? off : 0 }} settings={settings}/></div>)}
  </SettingsForm>;
}
