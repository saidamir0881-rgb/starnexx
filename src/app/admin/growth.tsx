'use client';

import { useCallback, useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { audienceName, audiences, readAudience, type AudienceKind } from '../audience';
import { api, formatDate, money } from '../client';
import { readSale, saleDraft, SaleFields } from './own-sale';
import { Confirm, problem, SettingsForm, type Say, type Settings } from './parts';

type Source = { code: string | null; name: string; users: number; buyers: number; sales: number };
type Promo = { code: string; amount: number; maxUses: number; uses: number; newOnly: boolean; active: boolean; expiresAt: string };
type Broadcast = { id: string; text: string; photo: boolean; video: boolean; state: 'draft' | 'sending' | 'done' | 'stopped'; sent: number; failed: number; createdAt: string; audience: string; people: number | null };
type Reach = { reach: number; people: { id: number; username: string | null; name: string | null; balance: number; seenAt: string }[] };
type Review = { id: string; userId: number; name: string | null; username: string | null; stars: number; text: string | null; shown: boolean; createdAt: string };
type Data = { counts: Record<string, number>; reviews: Review[]; bot: string | null; sources: Source[]; promos: Promo[]; broadcasts: Broadcast[]; reach: number; invited: { people: number; paid: number } };
const states = { draft: 'Yuborilmagan', sending: 'Yuborilyapti…', done: 'Yuborildi', stopped: 'To‘xtatildi' };
const count = (n: number) => n.toLocaleString('ru-RU');

/** Reads the size, the length and an early picture of a video. Without them the message still goes, only its preview is plainer. */
const look = (file: File) => new Promise<{ width: number; height: number; seconds: number; cover: Blob | null } | null>(resolve => {
  const film = document.createElement('video'), url = URL.createObjectURL(file);
  const end = (cover: Blob | null) => { window.clearTimeout(timer); film.onseeked = film.onerror = film.onloadeddata = null; const { videoWidth: width, videoHeight: height, duration } = film; URL.revokeObjectURL(url); resolve(width ? { width, height, seconds: Math.round(duration) || 0, cover } : null); };
  const timer = window.setTimeout(() => end(null), 8000);
  film.muted = true; film.playsInline = true; film.preload = 'auto';
  film.onerror = () => end(null);
  film.onloadeddata = () => { film.currentTime = Math.min(1, film.duration / 2 || 0); };
  film.onseeked = () => {
    const canvas = document.createElement('canvas'), scale = Math.min(1, 320 / Math.max(film.videoWidth, film.videoHeight));
    canvas.width = Math.round(film.videoWidth * scale); canvas.height = Math.round(film.videoHeight * scale);
    canvas.getContext('2d')?.drawImage(film, 0, 0, canvas.width, canvas.height); canvas.toBlob(end, 'image/jpeg', .85);
  };
  film.src = url;
});

function Send({ data, settings, say, reload }: { data: Data; settings: Settings; say: Say; reload: () => Promise<void> }) {
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [button, setButton] = useState(true);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<AudienceKind>('all');
  const [number, setNumber] = useState('');
  const [offer, setOffer] = useState(false);
  const [sale, setSale] = useState(() => saleDraft());
  const [reach, setReach] = useState<Reach | null>(null);
  const group: { title: string; hint?: string; ask?: readonly [string, number, number, number] } = audiences[kind];
  const audience = group.ask ? `${kind}:${number}` : kind, known = readAudience(audience) !== null, given = readSale(sale, settings), ready = known && (!offer || given.valid);
  useEffect(() => {
    let current = true;
    setReach(null);
    if (!known) return;
    const timer = window.setTimeout(() => api<Reach>(`/api/admin/growth?${new URLSearchParams({ audience, sale: offer ? '1' : '0' })}`).then(found => { if (current) setReach(found); }, error => { if (current) say(problem(error), true); }), 300);
    return () => { current = false; window.clearTimeout(timer); };
  }, [audience, known, offer, data, say]);
  // What was tried is what gets sent: any change asks for a new trial.
  const edit = (change: () => void) => { change(); setDraft(null); };
  const film = Boolean(photo?.type.startsWith('video/'));
  const limit = (photo ? 1024 : 4096) - (offer ? 220 : 0), sending = data.broadcasts.find(item => item.state === 'sending');
  const run = async (work: () => Promise<void>) => { setBusy(true); try { await work(); } catch (error) { say(problem(error), true); } await reload(); setBusy(false); };
  const attempt = () => run(async () => {
    const form = new FormData();
    form.set('text', text); form.set('button', button ? '1' : '0'); if (photo && !film) form.set('photo', photo); form.set('audience', audience); if (offer) form.set('sale', JSON.stringify(given.sale));
    if (photo && film) {
      if (photo.size > 30_000_000) throw new Error('Video 30 MB dan kichik bo‘lsin');
      const seen = await look(photo);
      form.set('video', photo);
      if (seen) { form.set('width', String(seen.width)); form.set('height', String(seen.height)); form.set('seconds', String(seen.seconds)); if (seen.cover) form.set('cover', seen.cover); }
    }
    const response = await fetch('/api/admin/growth', { method: 'POST', headers: { 'x-telegram-init-data': window.Telegram?.WebApp?.initData || '' }, body: form }).catch(() => { throw new Error('Internet aloqasini tekshiring.'); });
    const answer = await response.json().catch(() => null);
    if (!response.ok || !answer?.id) throw new Error(answer?.error || 'Yuborib bo‘lmadi');
    setDraft(answer.id); say('Sinov xabari botdagi chatingizga keldi. Ko‘rib chiqing.');
  });
  return <section className="admin-section"><div className="admin-section-heading"><div><h2>Xabar yuborish</h2><p>Hammaga yoki tanlangan guruhga, bot nomidan</p></div></div>
    {sending ? <div className="panel"><h3>Yuborilyapti…</h3><p>{count(sending.sent + sending.failed)} / {count(sending.people ?? sending.sent + sending.failed + data.reach)}{sending.audience !== 'all' && `, ${audienceName(sending.audience)}`}. Bu sahifani yopsangiz ham davom etadi.</p><Confirm label="To‘xtatish" disabled={busy} onConfirm={() => run(async () => { await api('/api/admin/growth', { action: 'stop', id: sending.id }); say('To‘xtatildi.'); })}/></div>
      : <div className="adjust-box">
        <div className="sale-times audience" role="group" aria-label="Kimga">{(Object.keys(audiences) as AudienceKind[]).map(name => <button key={name} aria-pressed={kind === name} className={kind === name ? 'selected' : ''} onClick={() => edit(() => { const next: { title: string; ask?: readonly [string, number, number, number] } = audiences[name]; setKind(name); setNumber(next.ask ? String(next.ask[1]) : ''); })}>{audiences[name].title}</button>)}</div>
        {group.hint && <p className="muted" style={{ margin: 0, fontSize: 12 }}>{group.hint}</p>}
        {group.ask && <label className="config-row"><div><strong>{group.ask[0]}</strong></div><input type="number" inputMode="numeric" min={group.ask[2]} max={group.ask[3]} value={number} onChange={event => { const next = event.target.value; edit(() => setNumber(next)); }}/></label>}
        {!known ? <p className="adjust-error">Sonni yozing</p> : !reach ? <p className="muted reach">Sanalyapti…</p> : reach.reach === 0 ? <p className="muted reach">Bu guruhda hozir hech kim yo‘q.</p> : <details className="reach"><summary>{count(reach.reach)} kishiga yetadi, kimlar?</summary><div className="ledger">{reach.people.map(person => <div key={person.id}><div><strong>{person.name || (person.username ? `@${person.username}` : `ID ${person.id}`)}</strong><small>{person.username ? `@${person.username} · ` : ''}oxirgi marta {formatDate(person.seenAt).slice(0, 5)}</small></div><b>{money(person.balance)}</b></div>)}</div>{reach.reach > reach.people.length && <p className="muted">va yana {count(reach.reach - reach.people.length)} kishi</p>}</details>}
        <textarea className="note-input tall" aria-label="Xabar matni" placeholder="Masalan: 🎄 Yangi yil chegirmasi! Bugun…" value={text} onChange={event => edit(() => setText(event.target.value))}/>
        <small className={text.length > limit ? 'adjust-error' : 'muted'}>{count(text.length)} / {count(limit)} belgi</small>
        <label className="config-row pick"><div><strong>{photo ? photo.name : 'Rasm yoki video qo‘shish'}</strong><span>{photo ? `${(photo.size / 1e6).toFixed(1)} MB` : 'JPG, PNG yoki MP4 (30 MB gacha), shart emas'}</span></div><span className="admin-action">{photo ? 'Almashtirish' : 'Tanlash'}</span><input type="file" accept="image/jpeg,image/png,image/webp,video/mp4" onChange={event => { const file = event.target.files?.[0] ?? null; edit(() => setPhoto(file)); }}/></label>
        {photo && <button className="admin-action" onClick={() => edit(() => setPhoto(null))}>{film ? 'Videoni' : 'Rasmni'} olib tashlash</button>}
        <label className="check-line"><input type="checkbox" checked={button} onChange={event => { const on = event.target.checked; edit(() => setButton(on)); }}/> Ostida “Do‘konni ochish” tugmasi</label>
        <label className="check-line"><input type="checkbox" checked={offer} onChange={event => { const on = event.target.checked; edit(() => setOffer(on)); }}/> Har biriga shaxsiy chegirma ham berilsin</label>
        {offer && <div className="own-sale"><SaleFields draft={sale} settings={settings} onChange={next => edit(() => setSale(next))}/><p className="muted" style={{ margin: 0, fontSize: 12 }}>Chegirma xabar ostiga o‘zi yoziladi. Shaxsiy chegirmasi borlarga bormaydi, ularniki o‘zgarmaydi.</p></div>}
        <button className="admin-action" disabled={busy || !ready || !reach?.reach || !text.trim() || text.length > limit} onClick={attempt}>{busy ? film ? 'Video yuklanyapti…' : 'Kuting…' : '1. Avval o‘zimga yuborish'}</button>
        <Confirm key={draft ?? 'none'} className="primary-button" disabled={busy || !draft || !reach?.reach} label={`2. ${reach ? count(reach.reach) : '…'} kishiga yuborish`} onConfirm={() => run(async () => { await api('/api/admin/growth', { action: 'send', id: draft }); setDraft(null); setText(''); setPhoto(null); setOffer(false); say('Yuborish boshlandi. Tugasa, bot sizga yozadi.'); })}/>
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>Haftasiga 1–2 martadan ko‘p yozmang: odamlar botni bloklab qo‘yadi.</p></div>}
    {data.broadcasts.some(item => item.state !== 'draft') && <div className="panel"><h3>Oxirgi xabarlar</h3><div className="ledger">{data.broadcasts.filter(item => item.state !== 'draft').map(item => <div key={item.id}><div><strong className="one-line">{item.photo && (item.video ? '🎬 ' : '🖼 ')}{item.text}</strong><small>{formatDate(item.createdAt)} · {states[item.state]}{item.audience !== 'all' && ` · ${audienceName(item.audience)}`}</small></div><b>✅ {count(item.sent)}{item.failed > 0 && ` · 🚫 ${count(item.failed)}`}</b></div>)}</div></div>}
  </section>;
}

function Links({ data, say, reload }: { data: Data; say: Say; reload: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const link = (item: Source) => `https://t.me/${data.bot}?start=${item.code}`;
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => say('Havola nusxalandi.')).catch(() => say(text));
  const add = async () => { try { await api('/api/admin/growth', { action: 'source', code, name }); say('Havola tayyor.'); setName(''); setCode(''); } catch (error) { say(problem(error), true); } await reload(); };
  return <section className="admin-section"><div className="admin-section-heading"><div><h2>Reklama havolalari</h2><p>Har joyga o‘z havolasini qo‘ying, qaysi biri xaridor keltirgani ko‘rinadi</p></div></div>
    <div className="ledger">{data.sources.map(item => <div key={item.code ?? 'none'}><div><strong>{item.name}</strong><small>{count(item.users)} kishi keldi · {count(item.buyers)} xaridor · {money(item.sales)}</small></div>{item.code && item.code !== 'dost' && data.bot && <button className="admin-action" onClick={() => copy(link(item))}><Copy size={14}/> Havola</button>}</div>)}</div>
    <div className="adjust-box" style={{ marginTop: 12 }}><input className="note-input" aria-label="Havola nomi" maxLength={40} placeholder="Nomi, masalan: Aziza blogi" value={name} onChange={event => setName(event.target.value)}/><input className="note-input" aria-label="Havola kodi" maxLength={20} autoCapitalize="none" placeholder="Kodi lotincha, masalan: aziza" value={code} onChange={event => setCode(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}/><button className="admin-action" disabled={name.trim().length < 2 || !/^[a-z][a-z0-9_]+$/.test(code)} onClick={add}>Yangi havola qo‘shish</button></div>
    <p className="muted" style={{ fontSize: 12 }}>Faqat botga birinchi marta kirganlar hisoblanadi.</p></section>;
}

function Promos({ data, settings, say, reload, onChanged }: { data: Data; settings: Settings; say: Say; reload: () => Promise<void>; onChanged: () => void }) {
  const [switching, setSwitching] = useState(false), shown = settings.promoOn === 1;
  const toggle = async () => {
    setSwitching(true);
    try { await api('/api/admin', { action: 'settings', values: { promoOn: shown ? 0 : 1 } }); say(shown ? 'Promokod joyi do‘kondan yashirildi.' : 'Promokod joyi endi Bonuslar bo‘limida ko‘rinadi.'); onChanged(); }
    catch (error) { say(problem(error), true); }
    setSwitching(false);
  };
  const [draft, setDraft] = useState({ code: '', amount: '2000', uses: '50', days: '7' });
  const [newOnly, setNewOnly] = useState(true);
  const amount = Number(draft.amount), uses = Number(draft.uses), days = Number(draft.days);
  const whole = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;
  const ok = /^[A-Z0-9_]{3,20}$/.test(draft.code) && whole(amount, 100, 100_000) && whole(uses, 1, 10_000) && whole(days, 1, 365);
  const run = async (body: object, done: string) => { try { await api('/api/admin/growth', body); say(done); } catch (error) { say(problem(error), true); } await reload(); };
  const field = (name: 'amount' | 'uses' | 'days', label: string, hint: string) => <label className="config-row"><div><strong>{label}</strong><span>{hint}</span></div><input type="number" inputMode="numeric" value={draft[name]} onChange={event => setDraft({ ...draft, [name]: event.target.value })}/></label>;
  return <section className="admin-section config-section"><div className="admin-section-heading"><div><h2>Promokod</h2><p>Mijoz uni do‘kondagi Bonuslar bo‘limiga yozadi</p></div></div>
    <div className="config-row"><div><strong className={shown ? 'auto-on' : ''}>Do‘konda {shown ? 'ko‘rinadi' : 'yashirilgan'}</strong><span>{shown ? 'Mijozlar kod yoza oladi' : 'Kod tarqatishdan oldin yoqing'}</span></div><Confirm key={String(shown)} className={`admin-action${shown ? '' : ' complete'}`} disabled={switching} label={shown ? 'Yashirish' : 'Ko‘rsatish'} onConfirm={toggle}/></div>
    <input className="note-input" aria-label="Promokod" maxLength={20} placeholder="Kod, masalan: YANGI2027" value={draft.code} onChange={event => setDraft({ ...draft, code: event.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })}/>
    {field('amount', 'Bir kishiga', 'so‘m, balansiga tushadi')}{field('uses', 'Necha kishiga', 'har kim bir marta')}{field('days', 'Muddati', 'kun')}
    <label className="check-line"><input type="checkbox" checked={newOnly} onChange={event => setNewOnly(event.target.checked)}/> Faqat hali xarid qilmaganlarga</label>
    <div className="settings-save"><Confirm key={JSON.stringify(draft)} className="primary-button" disabled={!ok} label={ok ? `Yaratish, ko‘pi bilan ${money(amount * uses)} ketadi` : 'Kod va sonlarni to‘ldiring'} onConfirm={() => run({ action: 'promo', code: draft.code, amount, uses, days, newOnly }, `${draft.code} promokodi tayyor.`)}/></div>
    {data.promos.length > 0 && <div className="ledger">{data.promos.map(promo => { const over = Date.parse(promo.expiresAt) < Date.now(); return <div key={promo.code}><div><strong>{promo.code} · {money(promo.amount)}</strong><small>{promo.uses} / {promo.maxUses} ishlatildi · {over ? 'muddati tugagan' : `${formatDate(promo.expiresAt)} gacha`}{promo.newOnly && ' · yangilarga'}</small></div>{!over && <Confirm key={String(promo.active)} className={`admin-action${promo.active ? '' : ' complete'}`} label={promo.active ? 'O‘chirish' : 'Yoqish'} onConfirm={() => run({ action: 'promo_switch', code: promo.code, active: !promo.active }, 'Saqlandi.')}/>}</div>; })}</div>}
  </section>;
}

function Reviews({ data, settings, say, reload, onChanged }: { data: Data; settings: Settings; say: Say; reload: () => Promise<void>; onChanged: () => void }) {
  const on = settings.reviewsOn === 1, total = Object.values(data.counts).reduce((sum, n) => sum + n, 0);
  const average = total ? Object.entries(data.counts).reduce((sum, [stars, n]) => sum + Number(stars) * n, 0) / total : 0;
  const toggle = async () => {
    try { await api('/api/admin', { action: 'settings', values: { reviewsOn: on ? 0 : 1 } }); say(on ? 'Baho so‘ralmaydi va do‘konda ko‘rinmaydi.' : 'Bot endi har yetkazishdan keyin baho so‘raydi.'); onChanged(); }
    catch (error) { say(problem(error), true); }
  };
  const show = async (review: Review) => {
    try { await api('/api/admin/growth', { action: 'review', id: review.id, shown: !review.shown }); say(review.shown ? 'Fikr do‘kondan olindi.' : 'Fikr do‘konda ko‘rinadi.'); }
    catch (error) { say(problem(error), true); }
    await reload();
  };
  return <section className="admin-section config-section"><div className="admin-section-heading"><div><h2>Mijozlar bahosi</h2><p>{total ? `O‘rtacha ${average.toFixed(1)} ⭐, ${count(total)} ta baho` : 'Hali baho yo‘q. Bot yetkazishdan keyin so‘raydi'}</p></div></div>
    <div className="config-row"><div><strong className={on ? 'auto-on' : ''}>{on ? 'Yoqilgan' : 'O‘chirilgan'}</strong><span>Do‘konda 3 ta bahodan keyin ko‘rinadi</span></div><Confirm key={String(on)} className={`admin-action${on ? '' : ' complete'}`} label={on ? 'O‘chirish' : 'Yoqish'} onConfirm={toggle}/></div>
    {data.reviews.map(review => <div className="config-row review-row" key={review.id}><div><strong>{'⭐'.repeat(review.stars)} {review.username ? `@${review.username}` : review.name || review.userId}</strong><span>{review.text ?? 'Fikr yozmagan'} · {formatDate(review.createdAt)}</span></div>
      {review.text && <button className={`admin-action${review.shown ? '' : ' complete'}`} onClick={() => show(review)}>{review.shown ? 'Yashirish' : 'Ko‘rsatish'}</button>}</div>)}
    <p className="muted" style={{ margin: 0, fontSize: 12 }}>O‘rtacha bahoga hamma baho kiradi. Yozilgan fikr esa siz “Ko‘rsatish”ni bosgandan keyin chiqadi.</p>
  </section>;
}

export function Growth({ settings, say, onChanged }: { settings: Settings; say: Say; onChanged: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const reload = useCallback(() => api<Data>('/api/admin/growth').then(setData).catch(error => say(problem(error), true)), [say]);
  useEffect(() => { void reload(); }, [reload]);
  const sending = data?.broadcasts.some(item => item.state === 'sending');
  useEffect(() => { if (!sending) return; const timer = window.setInterval(() => void reload(), 3000); return () => window.clearInterval(timer); }, [sending, reload]);
  if (!data) return <div className="admin-empty">Yuklanmoqda…</div>;
  return <><Send data={data} settings={settings} say={say} reload={reload}/><Links data={data} say={say} reload={reload}/><Promos data={data} settings={settings} say={say} reload={reload} onChanged={onChanged}/><Reviews data={data} settings={settings} say={say} reload={reload} onChanged={onChanged}/>
    <SettingsForm title="Do‘st taklif qilish" hint={settings.referralJoin || settings.referralBuy ? `${count(data.invited.people)} kishi taklif bilan keldi, ${money(data.invited.paid)} bonus berildi` : 'Hozir o‘chiq. Bonus summasini yozsangiz, do‘konda chiqadi'} fields={[['referralJoin', 'Kanalga obuna bo‘lsa', 'so‘m, har do‘st uchun bir marta. 0 — berilmaydi'], ['referralBuy', 'Birinchi xaridini olsa', 'so‘m, har do‘st uchun bir marta. 0 — berilmaydi'], ['referralFriends', 'Nechta do‘stgacha', 'bir kishi shuncha do‘st uchun bonus oladi']]} settings={settings} say={say} onChanged={onChanged}>
      <p className="muted" style={{ margin: 0, fontSize: 12 }}>Bir kishiga ko‘pi bilan {money((settings.referralJoin + settings.referralBuy) * settings.referralFriends)} ketadi. Ikkala bonusga 0 yozsangiz, taklif o‘chadi. Bonus do‘st olib kelgan foydadan katta bo‘lsa, farqi sizdan ketadi.</p></SettingsForm></>;
}
