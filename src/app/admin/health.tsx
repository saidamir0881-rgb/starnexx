'use client';

import { useCallback, useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, CircleMinus, TriangleAlert } from 'lucide-react';
import { api, formatDate } from '../client';
import { Guide } from './tools';
import { problem, type Say } from './parts';

type Check = { name: string; state: 'ok' | 'warn' | 'bad' | 'off'; text: string; fix?: string };
const icons = { ok: CircleCheck, warn: TriangleAlert, bad: CircleAlert, off: CircleMinus };
const words = { ok: 'yaxshi', warn: 'e’tibor bering', bad: 'ishlamayapti', off: 'o‘chiq' };

export function Health({ say }: { say: Say }) {
  const [data, setData] = useState<{ checks: Check[]; startedAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const look = useCallback(async (full: boolean) => {
    setBusy(true);
    try { setData(await api(`/api/admin/health${full ? '?full=1' : ''}`)); } catch (error) { say(problem(error), true); }
    setBusy(false);
  }, [say]);
  useEffect(() => { void look(false); }, [look]);
  const bad = data?.checks.filter(check => check.state === 'bad').length ?? 0, warn = data?.checks.filter(check => check.state === 'warn').length ?? 0;
  return <><section className="admin-section"><div className="admin-section-heading"><div><h2>Do‘kon holati</h2><p>{!data ? 'Tekshirilmoqda…' : bad ? `${bad} ta qism ishlamayapti` : warn ? `Ishlayapti, ${warn} ta joyga e’tibor bering` : 'Hammasi joyida'}</p></div><button className="admin-action" disabled={busy} onClick={() => look(true)}>{busy ? 'Kuting…' : 'To‘liq tekshirish'}</button></div>
    {data && <div className="checks">{[...data.checks].sort((a, b) => 'bad warn ok off'.indexOf(a.state) - 'bad warn ok off'.indexOf(b.state)).map(check => { const Icon = icons[check.state]; return <article className={`check ${check.state}`} key={check.name}><Icon size={21} aria-label={words[check.state]}/><strong>{check.name}</strong><span>{check.text}</span>{check.fix && check.state !== 'ok' && <p>{check.fix}</p>}</article>; })}</div>}
    {data && <p className="muted" style={{ fontSize: 12 }}>Server {formatDate(data.startedAt)} dan beri ishlayapti</p>}</section>
    <Guide/></>;
}
