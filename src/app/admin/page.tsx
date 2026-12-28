'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Bot, ChartColumn, ChevronRight, CircleDollarSign, Clock3, HeartPulse, Megaphone, Minus, PackageCheck, Plus, Search, ShieldAlert, SlidersHorizontal, Star, UserRound, Users, Wallet, X, XCircle } from 'lucide-react';
import { api, formatDate, money, statusLabel, type DeliveryState, type Order } from '../client';
import { giftSizes, orderLabel, type Gift } from '../gifts';
import { PremiumSettings } from './premium';
import { RentSettings } from './rent';
import { SeasonSettings } from './season';
import { Growth } from './growth';
import { Health } from './health';
import { Monitoring } from './monitoring';
import { CardForm, CloseShop, CustomerTools } from './tools';
import { Confirm, problem, SettingsForm, type Say, type Settings } from './parts';

type AdminOrder = Order & { delivery: DeliveryState | null; buyerUsername: string | null; buyerName: string | null };
type DeliveryTest = { address: string; balance: number; stars: number; rate: number; quantity: number; ton: number; cost: number; price: number };
type Overview = {
  stats: { users: number; balances: number; waiting: number; completed: number; revenue: number; todayRevenue: number; todayStars: number };
  orders: AdminOrder[];
  settings: Settings;
  card: string | null; cardName: string; closedText: string;
  channel: { title: string; url: string | null } | null;
  gifts: Gift[];
  missing: string[];
  missingDelivery: string[];
  missingGift: string[];
  missingRent: string[];
  starsToday: number;
  problems: { id: string; error: string }[];
  notice: { receivedAt: string; result: 'matched' | 'no_order' | 'unreadable' } | null;
  webhook: { registered: boolean; pending: number; lastError: string | null } | null;
};
type Customer = { blocked: boolean; id: number; username: string | null; name: string | null; balance: number; createdAt: string; seenAt: string; orders: number; stars: number; spent: number };
type Entry = { id: number; type: string; amount: number; note: string | null; createdAt: string };
type Tab = 'orders' | 'customers' | 'stats' | 'growth' | 'health' | 'settings';


const labels = { confirm: 'Pul tushgan', reject: 'Rad etish', complete: 'Yetkazildi', refund: 'Balansga qaytarish', deliver: 'Avtomatik yuborish' };
const deliveryLabels: Partial<Record<DeliveryState, string>> = { queued: 'Navbatda', preparing: 'Yuborilyapti…', sending: 'Yuborilyapti…', landed: 'Pul o‘tdi, yetib borishi kutilmoqda…' };
const noticeLabels = { matched: 'buyurtma tasdiqlandi', no_order: 'mos buyurtma yo‘q', unreadable: 'kirim xabari emas yoki o‘qilmadi' };
const filters = [['all', 'Barchasi'], ['paid', 'Yetkazish kerak'], ['claimed', 'Mijoz to‘ladim degan'], ['awaiting_payment', 'To‘lov kutilmoqda'], ['completed', 'Bajarilgan'], ['expired', 'Muddati tugagan'], ['cancelled', 'Bekor qilingan'], ['refunded', 'Qaytarilgan']];
const sorts = [['balance', 'Balansi ko‘p'], ['recent', 'Oxirgi kirgan'], ['stars', 'Ko‘p Stars olgan']];
/** Fancy letters and emoji take two places, so a plain cut would break them. */
const initial = (name: string) => (name.normalize('NFKC').match(/[\p{L}\p{N}]/u)?.[0] ?? '★').toUpperCase();
const entryLabels: Record<string, string> = { topup: 'Karta orqali to‘ldirdi', purchase: 'Xarid qildi', refund: 'Buyurtma puli qaytdi', cashback: 'Keshbek', weekly_bonus: 'Haftalik bonus', adjustment: 'Admin o‘zgartirdi', promo: 'Promokod', referral: 'Do‘st taklifi' };
const tabs = [['orders', 'Buyurtmalar', PackageCheck], ['customers', 'Mijozlar', Users], ['stats', 'Monitoring', ChartColumn], ['growth', 'Reklama', Megaphone], ['health', 'Holat', HeartPulse], ['settings', 'Sozlamalar', SlidersHorizontal]] as const;
const settingFields = [
  ['pricePerStar', '1 Star narxi', 'so‘m, yangi buyurtmalar uchun'], ['minStars', 'Eng kam miqdor', 'Stars'], ['maxStars', 'Eng ko‘p miqdor', 'Stars'],
  ['cashbackPercent', 'Keshbek', 'foiz, 0 — o‘chirilgan'], ['weeklyBonus', 'Haftalik 1-o‘rin', 'so‘m, 0 — bonus yo‘q'],
  ['weeklyBonus2', 'Haftalik 2-o‘rin', 'so‘m'], ['weeklyBonus3', 'Haftalik 3-o‘rin', 'so‘m'],
] as const;
const deliveryFields = [
  ['dailyStars', 'Kunlik limit', 'Stars, bir kunda ko‘pi bilan'], ['tonRate', '1 TON narxi', 'so‘m, siz olgan narx. 0 — bozor kursi'], ['lowTon', 'Ogohlantirish', 'TON, shundan kam qolsa xabar keladi'],
] as const;
const who = (person: { username: string | null; name: string | null }) => person.name || (person.username ? `@${person.username}` : 'Ismsiz');

function SearchBox({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (value: string) => void }) {
  return <label><Search size={16}/><input placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)}/>{value && <button onClick={() => onChange('')} aria-label="Tozalash"><XCircle size={15}/></button>}</label>;
}

function CustomerSheet({ id, say, onChanged, onClose }: { id: number; say: Say; onChanged: () => void; onClose: () => void }) {
  const [data, setData] = useState<{ customer: Customer; history: Entry[] } | null>(null);
  const [sign, setSign] = useState<1 | -1>(1);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // One id per change, kept after a failed request, so that pressing again cannot add the money twice.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const load = useCallback(() => api<{ customer: Customer; history: Entry[] }>(`/api/admin/customers?id=${id}`).then(setData).catch(error => say(problem(error), true)), [id, say]);
  useEffect(() => { void load(); }, [load]);
  const edit = (change: () => void) => { change(); setRequestId(crypto.randomUUID()); };

  const value = Number(amount), valid = Number.isSafeInteger(value) && value > 0 && value <= 10_000_000;
  const short = sign < 0 && data !== null && value > data.customer.balance;
  const save = async () => {
    setBusy(true);
    try {
      await api('/api/admin', { action: 'adjust', userId: id, amount: sign * value, note, requestId });
      say(`${money(value)} ${sign > 0 ? 'qo‘shildi' : 'ayirildi'}. Mijozga xabar yuborildi.`);
      edit(() => { setAmount(''); setNote(''); });
      onChanged();
    } catch (error) { say(problem(error), true); }
    await load(); setBusy(false);
  };

  return <div className="modal-backdrop" onClick={onClose}><section className="modal customer-sheet" role="dialog" aria-modal="true" aria-label="Mijoz" onClick={event => event.stopPropagation()}><div className="modal-handle"/>
    {!data ? <div className="admin-empty">Yuklanmoqda…</div> : <>
      <div className="modal-header"><div className="customer-head"><span className="customer-avatar">{initial(who(data.customer))}</span><div><h2>{data.customer.blocked && '⛔ '}{who(data.customer)}</h2><small>{data.customer.username && `@${data.customer.username} · `}ID {data.customer.id}</small></div></div><button className="icon-button" onClick={onClose} aria-label="Yopish"><X size={20}/></button></div>
      <div className="customer-balance"><span>Balans</span><strong>{money(data.customer.balance)}</strong></div>
      <div className="customer-facts"><div><b>{data.customer.stars.toLocaleString('ru-RU')}</b>Stars oldi</div><div><b>{data.customer.orders}</b>xarid</div><div><b>{data.customer.spent.toLocaleString('ru-RU')}</b>so‘m sarfladi</div></div>
      <div className="adjust-box">
        <div className="sign-switch"><button className={sign > 0 ? 'plus' : ''} onClick={() => edit(() => setSign(1))}><Plus size={16}/> Pul qo‘shish</button><button className={sign < 0 ? 'minus' : ''} onClick={() => edit(() => setSign(-1))}><Minus size={16}/> Ayirish</button></div>
        <div className="quantity-input"><input aria-label="Summa" type="number" inputMode="numeric" min="1" step="1" placeholder="0" value={amount} onChange={event => edit(() => setAmount(event.target.value))}/><span>so‘m</span></div>
        <div className="quick-sums">{[5000, 10000, 20000, 50000].map(n => <button key={n} onClick={() => edit(() => setAmount(String(n)))}>{n.toLocaleString('ru-RU')}</button>)}</div>
        <input className="note-input" aria-label="Izoh" maxLength={200} placeholder="Izoh (mijozga ham ko‘rinadi)" value={note} onChange={event => edit(() => setNote(event.target.value))}/>
        {short && <p className="adjust-error">Mijoz balansida buncha mablag‘ yo‘q</p>}
        <Confirm key={requestId} className={`primary-button${sign < 0 ? ' danger' : ''}`} disabled={busy || !valid || short} label={busy ? 'Kuting…' : valid ? `${money(value)} ${sign > 0 ? 'qo‘shish' : 'ayirish'}` : 'Summani kiriting'} onConfirm={save}/>
      </div>
      <CustomerTools id={id} blocked={data.customer.blocked} say={say} onChanged={() => { void load(); onChanged(); }}/>
      <h3>Balans tarixi</h3>
      {data.history.length === 0 ? <p className="muted">Hali harakat yo‘q</p> : <div className="ledger">{data.history.map(entry => <div key={entry.id}><div><strong>{entryLabels[entry.type] ?? entry.type}</strong><small>{formatDate(entry.createdAt)}{entry.note && ` · ${entry.note}`}</small></div><b className={entry.amount > 0 ? 'in' : ''}>{entry.amount > 0 ? '+' : '−'}{Math.abs(entry.amount).toLocaleString('ru-RU')}</b></div>)}</div>}
    </>}
  </section></div>;
}

function Customers({ say, onChanged }: { say: Say; onChanged: () => void }) {
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('balance');
  const [openId, setOpenId] = useState<number | null>(null);
  const load = useCallback(() => api<{ customers: Customer[] }>(`/api/admin/customers?${new URLSearchParams({ search, sort })}`).then(data => setCustomers(data.customers)).catch(error => say(problem(error), true)), [search, sort, say]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 250); return () => window.clearTimeout(timer); }, [load]);
  return <section className="admin-section"><div className="admin-section-heading"><div><h2>Mijozlar</h2><p>Pul qo‘shish uchun mijozni bosing</p></div>{customers && <span className="count-pill">{customers.length}{customers.length === 100 && '+'}</span>}</div>
    <div className="admin-filters"><SearchBox value={search} placeholder="Ism, username yoki ID" onChange={setSearch}/><select aria-label="Tartib" value={sort} onChange={event => setSort(event.target.value)}>{sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
    {!customers ? <div className="admin-empty">Yuklanmoqda…</div> : customers.length === 0 ? <div className="admin-empty"><UserRound size={26}/><strong>Mijoz topilmadi</strong><span>Mijoz ro‘yxatda chiqishi uchun ilovani bir marta ochishi kerak</span></div>
      : <div className="admin-cards">{customers.map(customer => <button className="customer-row" key={customer.id} onClick={() => setOpenId(customer.id)}><span className="customer-avatar">{initial(who(customer))}</span><div><strong>{customer.blocked && '⛔ '}{who(customer)}</strong><small>{customer.username ? `@${customer.username}` : `ID ${customer.id}`} · {formatDate(customer.seenAt).slice(0, 5)}</small></div><div className="customer-sum"><strong>{money(customer.balance)}</strong><small>{customer.stars.toLocaleString('ru-RU')} ⭐</small></div><ChevronRight size={16}/></button>)}</div>}
    {openId !== null && <CustomerSheet id={openId} say={say} onChanged={() => { void load(); onChanged(); }} onClose={() => setOpenId(null)}/>}
  </section>;
}

function AutoDelivery({ data, say, onChanged }: { data: Overview; say: Say; onChanged: () => void }) {
  const [test, setTest] = useState<DeliveryTest | null>(null);
  const [busy, setBusy] = useState(false);
  const on = data.settings.autoDelivery === 1;
  const run = async (work: () => Promise<void>) => { setBusy(true); try { await work(); } catch (error) { say(problem(error), true); } setBusy(false); };
  const toggle = () => run(async () => {
    await api('/api/admin', { action: 'settings', values: { autoDelivery: on ? 0 : 1 } });
    say(on ? 'Avtomatik yuborish o‘chirildi. Buyurtmalarni qo‘lda yuborasiz.' : 'Avtomatik yuborish yoqildi. Yangi buyurtmalar o‘zi yuboriladi.'); onChanged();
  });
  const check = () => run(async () => { setTest(null); setTest((await api<{ test: DeliveryTest }>('/api/admin', { action: 'test_delivery' })).test); });
  return <SettingsForm title="Avtomatik yuborish" hint="Stars’ni o‘z hamyoningizdan Fragment orqali yuboradi" fields={deliveryFields} settings={data.settings} say={say} onChanged={onChanged}>
    <div className="config-row"><div><strong className={on ? 'auto-on' : ''}><Bot size={16}/> {on ? 'Yoqilgan' : 'O‘chirilgan'}</strong><span>{data.missingDelivery.length ? `Render’ga kiriting: ${data.missingDelivery.join(', ')}` : `Bugun ${data.starsToday.toLocaleString('ru-RU')} ⭐ yuborildi`}</span></div>
      <Confirm key={String(on)} className={`admin-action${on ? '' : ' complete'}`} disabled={busy || (!on && data.missingDelivery.length > 0)} label={on ? 'O‘chirish' : 'Yoqish'} onConfirm={toggle}/></div>
    <div className="config-row"><div><strong>Ulanishni tekshirish</strong><span>Pul sarflanmaydi</span></div><button className="admin-action" disabled={busy || data.missingDelivery.length > 0} onClick={check}>{busy ? 'Kuting…' : 'Tekshirish'}</button></div>
    {test && <div className="delivery-test"><p>✅ Fragment va hamyon ishlayapti</p><p>Hamyonda <b>{test.balance.toFixed(2)} TON</b> ≈ <b>{test.stars.toLocaleString('ru-RU')} ⭐</b>{test.stars < test.quantity && ' — bitta buyurtmaga ham yetmaydi, to‘ldiring'}</p><code>{test.address}</code>
      <p>{test.quantity} ⭐ tannarxi {test.ton.toFixed(3)} TON ≈ {money(test.cost)}, sotuv narxi {money(test.price)}. Keshbekkacha foyda: <b className={test.price > test.cost ? 'in' : 'out'}>{money(test.price - test.cost)}</b></p></div>}
  </SettingsForm>;
}

function GiftSettings({ data, say, onChanged }: { data: Overview; say: Say; onChanged: () => void }) {
  const [account, setAccount] = useState<{ name: string; username: string | null; balance: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const on = data.settings.giftsOn === 1, auto = data.settings.autoGift === 1, ready = data.missingGift.length === 0;
  const giftFields = giftSizes.map(size => [`gift${size}`, data.gifts.filter(gift => gift.stars === size).map(gift => gift.emoji).join(' ') || 'Hozir yo‘q', `${size} ⭐ turadi, narxi so‘mda`] as const);
  const toggle = async () => {
    try { await api('/api/admin', { action: 'settings', values: { giftsOn: on ? 0 : 1 } }); say(on ? 'Sovg‘alar do‘kondan olindi.' : 'Sovg‘alar sotuvga chiqdi.'); onChanged(); }
    catch (error) { say(problem(error), true); }
  };
  const toggleAuto = async () => {
    try { await api('/api/admin', { action: 'settings', values: { autoGift: auto ? 0 : 1 } }); say(auto ? 'Sovg‘alarni endi qo‘lda yuborasiz.' : 'Yangi sovg‘alar endi o‘zi yuboriladi.'); onChanged(); }
    catch (error) { say(problem(error), true); }
  };
  const check = async () => {
    setBusy(true); setAccount(null);
    try { setAccount((await api<{ test: { name: string; username: string | null; balance: number } }>('/api/admin', { action: 'test_gift' })).test); } catch (error) { say(problem(error), true); }
    setBusy(false);
  };
  return <SettingsForm title="Sovg‘alar" hint={auto ? 'To‘lovdan keyin sovg‘a akkauntingizdan o‘zi ketadi' : 'To‘lovdan keyin bot sizga yozadi, sovg‘ani o‘zingiz yuborasiz'} fields={giftFields} settings={data.settings} say={say} onChanged={onChanged}>
    <div className="config-row"><div><strong className={on ? 'auto-on' : ''}>{on ? 'Sotuvda' : 'Sotuvda emas'}</strong><span>Do‘konda ko‘rinishi</span></div>
      <Confirm key={String(on)} className={`admin-action${on ? '' : ' complete'}`} label={on ? 'O‘chirish' : 'Yoqish'} onConfirm={toggle}/></div>
    <div className="config-row"><div><strong className={auto ? 'auto-on' : ''}><Bot size={16}/> Avtomatik yuborish: {auto ? 'yoqilgan' : 'o‘chirilgan'}</strong><span>{ready ? 'Stars akkaunt balansidan yechiladi, yetmasa Fragment’dan olinadi' : `Render’ga kiriting: ${data.missingGift.join(', ')}`}</span></div>
      <Confirm key={`auto${auto}`} className={`admin-action${auto ? '' : ' complete'}`} disabled={!auto && !ready} label={auto ? 'O‘chirish' : 'Yoqish'} onConfirm={toggleAuto}/></div>
    <div className="config-row"><div><strong>Sovg‘a akkaunti</strong><span>Tekshirishda Stars sarflanmaydi</span></div><button className="admin-action" disabled={busy || !ready} onClick={check}>{busy ? 'Kuting…' : 'Tekshirish'}</button></div>
    {account && <div className="delivery-test"><p>✅ {account.name} {account.username ? `(@${account.username})` : ''} ulangan</p><p>Balansida <b>{account.balance.toLocaleString('ru-RU')} ⭐</b></p>{!account.username && <p className="out">Fragment’dan Stars olish uchun akkauntga username qo‘ying</p>}</div>}
  </SettingsForm>;
}

type ChannelSetting = 'channelPosts' | 'channelReport' | 'channelRequired';
function RankingSwitch({ settings, say, onChanged }: { settings: Settings; say: Say; onChanged: () => void }) {
  const on = settings.rankingOn === 1;
  const toggle = async () => {
    try { await api('/api/admin', { action: 'settings', values: { rankingOn: on ? 0 : 1 } }); say(on ? 'Reyting do‘kondan yashirildi.' : 'Reyting va sovrinlar endi do‘konda ko‘rinadi.'); onChanged(); }
    catch (error) { say(error instanceof Error ? error.message : 'Xatolik', true); }
  };
  return <div className="config-row"><div><strong className={on ? 'auto-on' : ''}>Haftalik reyting {on ? 'yoqilgan' : 'o‘chirilgan'}</strong><span>Karta orqali eng ko‘p pul kiritganlar ro‘yxati</span></div><Confirm key={String(on)} className={`admin-action${on ? '' : ' complete'}`} label={on ? 'O‘chirish' : 'Yoqish'} onConfirm={toggle}/></div>;
}

function ChannelSettings({ data, say, onChanged }: { data: Overview; say: Say; onChanged: () => void }) {
  const toggle = async (name: ChannelSetting) => {
    try { await api('/api/admin', { action: 'settings', values: { [name]: data.settings[name] ? 0 : 1 } }); say('Saqlandi.'); onChanged(); }
    catch (error) { say(problem(error), true); }
  };
  const row = (name: ChannelSetting, title: string, hint: string) => <div className="config-row"><div><strong className={data.settings[name] ? 'auto-on' : ''}>{title}</strong><span>{hint}</span></div>
    <Confirm key={data.settings[name]} className={`admin-action${data.settings[name] ? '' : ' complete'}`} label={data.settings[name] ? 'O‘chirish' : 'Yoqish'} onConfirm={() => toggle(name)}/></div>;
  return <section className="admin-section config-section"><div className="admin-section-heading"><div><h2>Telegram kanal</h2><p>{data.channel ? data.channel.title : 'Ulash uchun botni kanalingizga admin qiling'}</p></div></div>
    {data.channel && <>{row('channelPosts', 'Sotuvlar kanalga chiqadi', 'Stars, sovg‘a va Premium. Mijoz ID’si yashirin, kimga yuborilgani yozilmaydi')}
      {row('channelReport', 'Kunlik hisob, 23:59 da', 'Kunda necha Stars sotilgani va necha kishi olgani')}
      {row('channelRequired', 'Majburiy obuna', data.channel.url ? 'Obuna bo‘lmaganlar xarid qila olmaydi' : 'Ishlamayapti: kanalga ochiq havola bering')}</>}
  </section>;
}

export default function AdminPage() {
  const [tab, setTab] = useState<Tab>('orders');
  const [data, setData] = useState<Overview | null>(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [error, setError] = useState('');
  const [toast, setToast] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const say = useCallback<Say>((text, bad = false) => setToast({ text, bad }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const load = useCallback(async () => {
    try { setData(await api<Overview>(`/api/admin?${new URLSearchParams({ search: query, status })}`)); setError(''); }
    catch (e) { setError(problem(e)); }
  }, [query, status]);
  useEffect(() => {
    const first = window.setTimeout(() => void load(), 250);
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 15_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  const act = async (command: { action: keyof typeof labels; id: string } | { action: 'weekly_bonus' }) => {
    setBusy(true);
    try { await api('/api/admin', command); say('Saqlandi.'); } catch (e) { say(problem(e), true); }
    await load(); setBusy(false);
  };
  const button = (order: AdminOrder, action: keyof typeof labels) =>
    <Confirm key={action} className={`admin-action ${action}`} disabled={busy} label={labels[action]} onConfirm={() => act({ action, id: order.id })}/>;

  const problems = new Map(data?.problems.map(({ id, error }) => [id, error]));
  const paidActions = (order: AdminOrder) => {
    if (order.delivery === 'sending' || order.delivery === 'landed') return null;
    const canSend = order.kind === 'nft' ? order.delivery === 'failed' : data?.settings[order.kind === 'gift' ? 'autoGift' : order.kind === 'premium' ? 'autoPremium' : 'autoDelivery'] === 1 && (order.delivery === null || order.delivery === 'failed');
    return <>{button(order, 'refund')}{canSend && button(order, 'deliver')}{button(order, 'complete')}</>;
  };

  const stats = data ? [
    { label: 'Yetkazish kerak', value: String(data.stats.waiting), icon: Clock3, note: 'To‘langan buyurtmalar', hot: data.stats.waiting > 0 },
    { label: 'Bugungi tushum', value: money(data.stats.todayRevenue), icon: CircleDollarSign, note: `Jami: ${money(data.stats.revenue)}` },
    { label: 'Bugun sotildi', value: `${data.stats.todayStars.toLocaleString('ru-RU')} ⭐`, icon: Star, note: `Yetkazilgan buyurtmalar: ${data.stats.completed}` },
    { label: 'Mijozlar', value: String(data.stats.users), icon: Users, note: `Balanslarida: ${money(data.stats.balances)}` },
  ] : [];
  const warnings = data ? [
    data.settings.closed ? 'Do‘kon yopiq: mijozlar buyurtma bera olmaydi. Ochish: Sozlamalar.' : '',
    data.missing.length ? `Sozlanmagan: ${data.missing.join(', ')}. Buyurtma qabul qilinmaydi.` : '',
    data.webhook === null ? 'Telegram bilan aloqa yo‘q.' : !data.webhook.registered ? 'Bot webhook’i hali ulanmagan. Serverni qayta ishga tushiring.' : data.webhook.pending > 0 && data.webhook.lastError ? `Webhook xatosi: ${data.webhook.lastError}` : '',
  ].filter(Boolean) : [];

  return <main className="admin-shell"><header className="admin-header"><a href="/" className="admin-back"><ArrowLeft size={18}/><span>Do‘konga qaytish</span></a><div className="admin-brand"><span>✦</span> STARNEX <b>ADMIN</b></div></header>
    {[error, ...warnings].filter(Boolean).map(text => <div className="admin-warning" key={text} role="status"><ShieldAlert size={19}/><span>{text}</span></div>)}
    {data && <>
      <section className="stats-grid">{stats.map(({ label, value, icon: Icon, note, hot }) => <article className={`stat-card${hot ? ' hot' : ''}`} key={label}><div className="stat-card-top"><span>{label}</span><Icon size={18}/></div><strong>{value}</strong><small>{note}</small></article>)}</section>
      <nav className="admin-tabs">{tabs.map(([name, label, Icon]) => <button key={name} className={tab === name ? 'active' : ''} onClick={() => setTab(name)}><Icon size={18}/><span>{label}</span>{name === 'orders' && data.stats.waiting > 0 && <b>{data.stats.waiting}</b>}</button>)}</nav>
      {tab === 'orders' && <section className="admin-section"><div className="admin-section-heading"><div><h2>Buyurtmalar</h2><p>Oxirgi 100 tasi</p></div><span className="count-pill">{data.orders.length}</span></div>
        <div className="admin-filters"><SearchBox value={query} placeholder="ID, username yoki summa" onChange={setQuery}/><select aria-label="Holati" value={status} onChange={event => setStatus(event.target.value)}>{filters.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        {data.orders.length === 0 ? <div className="admin-empty"><Clock3 size={26}/><strong>Buyurtma topilmadi</strong></div> : <div className="admin-cards order-grid">{data.orders.map(order => <article className={`admin-order ${order.status}`} key={order.id}>
          <div className="admin-order-top"><strong>{orderLabel(order)}</strong><span className="status-pill">{statusLabel(order)}</span></div>
          <div className="admin-order-meta"><span>{order.buyerUsername ? `@${order.buyerUsername}` : order.buyerName || order.userId}</span><span>{formatDate(order.createdAt)}</span><code>{order.id.slice(0, 8)}</code></div>
          {order.status === 'paid' && order.delivery && deliveryLabels[order.delivery] && <p className="delivery-note"><Bot size={15}/> {deliveryLabels[order.delivery]}</p>}
          {problems.has(order.id) && <p className={`delivery-note ${order.delivery === 'review' ? 'danger' : 'bad'}`}><ShieldAlert size={15}/> {order.delivery === 'review' && 'QAYTA YUBORMANG, avval tarixni tekshiring. '}{problems.get(order.id)}</p>}
          <div className="admin-order-bottom"><div><b>{money(order.paymentAmount)}</b><small>{order.method === 'balance' ? 'balansdan' : 'karta'}</small></div><div>{order.status === 'paid' ? paidActions(order) : ['awaiting_payment', 'expired', 'cancelled'].includes(order.status) ? <>{!order.rejectedAt && (order.claimedAt || order.status !== 'awaiting_payment') && button(order, 'reject')}{button(order, 'confirm')}</> : null}</div></div></article>)}</div>}
      </section>}
      {tab === 'customers' && <Customers say={say} onChanged={load}/>}
      {tab === 'stats' && <Monitoring say={say}/>}
      {tab === 'growth' && <Growth settings={data.settings} say={say} onChanged={load}/>}
      {tab === 'health' && <Health settings={data.settings} say={say} onChanged={load}/>}
      {tab === 'settings' && <><SettingsForm title="Do‘kon sozlamalari" hint="Saqlangach darhol ishlaydi, serverni yangilash shart emas" fields={settingFields} settings={data.settings} say={say} onChanged={load}/>
        <CardForm card={data.card} name={data.cardName} say={say} onChanged={load}/>
        <CloseShop key={data.closedText} settings={data.settings} text={data.closedText} say={say} onChanged={load}/>
        <SeasonSettings settings={data.settings} say={say} onChanged={load}/>
        <AutoDelivery data={data} say={say} onChanged={load}/>
        <PremiumSettings settings={data.settings} missing={data.missingDelivery} say={say} onChanged={load}/>
        <GiftSettings data={data} say={say} onChanged={load}/>
        <RentSettings settings={data.settings} missing={data.missingRent} say={say} onChanged={load}/>
        <ChannelSettings data={data} say={say} onChanged={load}/>
        <section className="admin-section config-section"><div className="admin-section-heading"><div><h2>To‘lov va bonus</h2></div></div>
          <div className="config-row"><div><strong>Avtomatik tasdiqlash</strong><span>{data.notice ? `Oxirgi HUMO xabari: ${formatDate(data.notice.receivedAt)}` : 'Telegram Business orqali HUMO xabari hali kelmagan'}</span></div><b>{data.notice ? noticeLabels[data.notice.result] : '—'}</b></div>
          <RankingSwitch settings={data.settings} say={say} onChanged={load}/>
          {data.settings.weeklyBonus + data.settings.weeklyBonus2 + data.settings.weeklyBonus3 > 0 && <div className="config-row"><div><strong>O‘tgan hafta top-3 bonusi</strong><span>🥇 {money(data.settings.weeklyBonus)} · 🥈 {money(data.settings.weeklyBonus2)} · 🥉 {money(data.settings.weeklyBonus3)}</span></div><Confirm disabled={busy} label="Bonusni berish" onConfirm={() => act({ action: 'weekly_bonus' })}/></div>}
        </section></>}
    </>}
    {toast && <div className={`toast admin-toast${toast.bad ? ' bad' : ''}`} role="status"><Wallet size={17}/>{toast.text}<button onClick={() => setToast(null)} aria-label="Yopish"><X size={15}/></button></div>}
    <footer className="admin-footer">STARNEX <a href="/">Do‘konga qaytish</a></footer>
  </main>;
}
