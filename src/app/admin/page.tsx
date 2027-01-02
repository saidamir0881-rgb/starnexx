'use client';

import { useCallback, useEffect, useState } from 'react';
import { Award, ArrowLeft, Bell, Bot, ChartColumn, ChevronRight, CircleCheck, CreditCard, Crown, DatabaseBackup, Gift as GiftIcon, Image as ImageIcon, Send, Store, Trophy, CircleDollarSign, Clock3, HeartPulse, Megaphone, Minus, PackageCheck, Percent, Plus, Search, ShieldAlert, SlidersHorizontal, Star, UserRound, Users, Wallet, X, XCircle } from 'lucide-react';
import { api, formatDate, whenSeen, isPlanned, money, statusLabel, type DeliveryState, type Order } from '../client';
import { giftSizes, orderLabel, sendTime, type Gift } from '../gifts';
import { PremiumSettings } from './premium';
import { RentSettings } from './rent';
import { LoyalSettings } from './loyal';
import { OwnSaleForm } from './own-sale';
import type { OwnSale } from '../sale';
import { SaleSettings, saleState } from './sale';
import { Growth } from './growth';
import { Health } from './health';
import { Monitoring } from './monitoring';
import { Backup, CardForm, CloseShop, CustomerNote, CustomerTools } from './tools';
import { Confirm, problem, SettingsForm, Switch, type Say, type Settings } from './parts';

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
  /** Percent off single goods. */ saleItems: Record<string, number>; /** People who bought in the limited sale. */ saleTaken: number;
  /** What waits for the admin besides the paid orders. */
  todo: { checks: number; lowProfit: boolean };
  problems: { id: string; error: string }[];
  notice: { receivedAt: string; result: 'matched' | 'no_order' | 'unreadable' } | null;
  webhook: { registered: boolean; pending: number; lastError: string | null } | null;
};
type Customer = { blocked: boolean; adminNote: string | null; id: number; username: string | null; name: string | null; balance: number; createdAt: string; seenAt: string; timed: boolean; orders: number; stars: number; spent: number };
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
const tabs = [['orders', 'Buyurtmalar', PackageCheck], ['customers', 'Mijozlar', Users], ['stats', 'Hisobot', ChartColumn], ['growth', 'Reklama', Megaphone], ['health', 'Holat', HeartPulse], ['settings', 'Sozlamalar', SlidersHorizontal]] as const;
const starFields = [['pricePerStar', '1 Star narxi', 'so‘m, yangi buyurtmalar uchun'], ['minStars', 'Eng kam miqdor', 'Stars'], ['maxStars', 'Eng ko‘p miqdor', 'Stars']] as const;
const bonusFields = [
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

function CustomerSheet({ id, settings, say, onChanged, onClose }: { id: number; settings: Settings; say: Say; onChanged: () => void; onClose: () => void }) {
  const [data, setData] = useState<{ customer: Customer; history: Entry[]; entries: string[]; days: string[]; own: OwnSale | null } | null>(null);
  const [sign, setSign] = useState<1 | -1>(1);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // One id per change, kept after a failed request, so that pressing again cannot add the money twice.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const load = useCallback(() => api<{ customer: Customer; history: Entry[]; entries: string[]; days: string[]; own: OwnSale | null }>(`/api/admin/customers?id=${id}`).then(setData).catch(error => say(problem(error), true)), [id, say]);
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
      <CustomerNote key={`n${data.customer.adminNote}`} id={id} note={data.customer.adminNote} say={say} onChanged={() => { void load(); onChanged(); }}/>
      <OwnSaleForm key={JSON.stringify(data.own)} id={id} own={data.own} settings={settings} say={say} onChanged={() => { void load(); onChanged(); }}/>
      <CustomerTools id={id} blocked={data.customer.blocked} say={say} onChanged={() => { void load(); onChanged(); }}/>
      <h3>Do‘konga kirgan vaqtlari</h3>
      {data.entries.length + data.days.length === 0 ? <p className="muted">Hali yozilmagan</p> : <details className="reach" key={id}><summary>{data.entries[0] ? `Oxirgi: ${whenSeen(data.entries[0])}` : `Oxirgi: ${data.days[0]}`}, hammasini ko‘rish</summary><div className="ledger">{data.entries.map(at => <div key={at}><strong>{whenSeen(at)}</strong></div>)}{data.days.map(day => <div key={day}><strong>{day}</strong><small>soati yozilmagan</small></div>)}</div></details>}
      <h3>Balans tarixi</h3>
      {data.history.length === 0 ? <p className="muted">Hali harakat yo‘q</p> : <div className="ledger">{data.history.map(entry => <div key={entry.id}><div><strong>{entryLabels[entry.type] ?? entry.type}</strong><small>{formatDate(entry.createdAt)}{entry.note && ` · ${entry.note}`}</small></div><b className={entry.amount > 0 ? 'in' : ''}>{entry.amount > 0 ? '+' : '−'}{Math.abs(entry.amount).toLocaleString('ru-RU')}</b></div>)}</div>}
    </>}
  </section></div>;
}

type Payer = { id: number; username: string | null; name: string | null; paid: number; times: number; lastAt: string };
const spans = [['all', 'Jami'], ['month', 'Shu oy'], ['week', 'Shu hafta'], ['day', 'Bugun']] as const;
/** Who paid the most by card. Customers never see it. */
function TopPayers({ say, onOpen }: { say: Say; onOpen: (id: number) => void }) {
  const [span, setSpan] = useState<string>('all');
  const [top, setTop] = useState<{ payers: Payer[]; total: { paid: number; people: number } } | null>(null);
  useEffect(() => {
    let current = true;
    setTop(null);
    api<{ payers: Payer[]; total: { paid: number; people: number } }>(`/api/admin/customers?top=${span}`).then(data => { if (current) setTop(data); }, error => { if (current) say(problem(error), true); });
    return () => { current = false; };
  }, [span, say]);
  return <><div className="sale-times" role="group" aria-label="Davr">{spans.map(([value, label]) => <button key={value} aria-pressed={span === value} className={span === value ? 'selected' : ''} onClick={() => setSpan(value)}>{label}</button>)}</div>
    {!top ? <div className="admin-empty">Yuklanmoqda…</div> : top.payers.length === 0 ? <div className="admin-empty"><Wallet size={26}/><strong>Bu davrda hech kim pul kiritmagan</strong></div>
      : <><div className="customer-balance payers-total"><span>{top.total.people} kishi kiritdi</span><strong>{money(top.total.paid)}</strong></div>
        <div className="admin-cards">{top.payers.map((payer, i) => <button className="customer-row" key={payer.id} onClick={() => onOpen(payer.id)}><span className={`customer-avatar place${i < 3 ? ' first' : ''}`}>{i + 1}</span><div><strong>{who(payer)}</strong><small>{payer.username ? `@${payer.username}` : `ID ${payer.id}`} · {formatDate(payer.lastAt).slice(0, 5)}</small></div><div className="customer-sum"><strong>{money(payer.paid)}</strong><small>{payer.times} marta</small></div><ChevronRight size={16}/></button>)}</div>
        <p className="sale-post">Faqat karta orqali tushgan pul. Siz qo‘lda qo‘shgan pul va bonuslar kirmaydi.</p></>}</>;
}

function Customers({ settings, say, onChanged }: { settings: Settings; say: Say; onChanged: () => void }) {
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('balance');
  const [openId, setOpenId] = useState<number | null>(null);
  const [ranked, setRanked] = useState(false);
  const load = useCallback(() => api<{ customers: Customer[] }>(`/api/admin/customers?${new URLSearchParams({ search, sort })}`).then(data => setCustomers(data.customers)).catch(error => say(problem(error), true)), [search, sort, say]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 250); return () => window.clearTimeout(timer); }, [load]);
  return <section className="admin-section"><div className="admin-section-heading"><div><h2>{ranked ? 'Pul reytingi' : 'Mijozlar'}</h2><p>{ranked ? 'Kim qancha pul kiritgani, faqat sizga ko‘rinadi' : 'Pul yoki chegirma berish uchun mijozni bosing'}</p></div>{!ranked && customers && <span className="count-pill">{customers.length}{customers.length === 100 && '+'}</span>}</div>
    <div className="sign-switch payers-switch"><button className={ranked ? '' : 'plus'} aria-pressed={!ranked} onClick={() => setRanked(false)}><Users size={16}/> Ro‘yxat</button><button className={ranked ? 'plus' : ''} aria-pressed={ranked} onClick={() => setRanked(true)}><Trophy size={16}/> Pul reytingi</button></div>
    {ranked ? <TopPayers say={say} onOpen={setOpenId}/> : <><div className="admin-filters"><SearchBox value={search} placeholder="Ism, username yoki ID" onChange={setSearch}/><select aria-label="Tartib" value={sort} onChange={event => setSort(event.target.value)}>{sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
    {!customers ? <div className="admin-empty">Yuklanmoqda…</div> : customers.length === 0 ? <div className="admin-empty"><UserRound size={26}/><strong>Mijoz topilmadi</strong><span>Mijoz ro‘yxatda chiqishi uchun ilovani bir marta ochishi kerak</span></div>
      : <div className="admin-cards">{customers.map(customer => <button className="customer-row" key={customer.id} onClick={() => setOpenId(customer.id)}><span className="customer-avatar">{initial(who(customer))}</span><div><strong>{customer.blocked && '⛔ '}{who(customer)}{customer.adminNote && ' 📝'}</strong><small>{customer.username ? `@${customer.username}` : `ID ${customer.id}`} · {customer.timed ? whenSeen(customer.seenAt) : formatDate(customer.seenAt).slice(0, 5)}</small></div><div className="customer-sum"><strong>{money(customer.balance)}</strong><small>{customer.stars.toLocaleString('ru-RU')} ⭐</small></div><ChevronRight size={16}/></button>)}</div>}</>}
    {openId !== null && <CustomerSheet id={openId} settings={settings} say={say} onChanged={() => { void load(); onChanged(); }} onClose={() => setOpenId(null)}/>}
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
  const [news, setNews] = useState('');
  const announce = async () => {
    setBusy(true);
    try { await api('/api/admin', { action: 'gift_news', gift: news }); say('E’lon mijozlarga yuborilyapti.'); setNews(''); } catch (error) { say(problem(error), true); }
    setBusy(false);
  };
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
    <Switch name="giftNews" title="Yangi sovg‘a e’loni" hint="Telegram yangi sovg‘a chiqarsa, bot rasm bilan hamma mijozga va kanalga o‘zi yozadi" settings={data.settings} say={say} onChanged={onChanged}/>
    {on && data.gifts.length > 0 && <div className="config-row"><div><strong>Hozir e’lon qilish</strong><span>Tanlangan sovg‘a hamma mijozga va kanalga ketadi</span></div><div className="news-pick"><select aria-label="Sovg‘a" value={news} onChange={event => setNews(event.target.value)}><option value="">Tanlang</option>{data.gifts.map(gift => <option key={gift.id} value={gift.id}>{gift.emoji} {gift.name}</option>)}</select><Confirm key={news} className="admin-action" disabled={busy || !news} label="Yuborish" onConfirm={announce}/></div></div>}
    {account && <div className="delivery-test"><p>✅ {account.name} {account.username ? `(@${account.username})` : ''} ulangan</p><p>Balansida <b>{account.balance.toLocaleString('ru-RU')} ⭐</b></p>{!account.username && <p className="out">Fragment’dan Stars olish uchun akkauntga username qo‘ying</p>}</div>}
  </SettingsForm>;
}

function ChannelSettings({ data, say, onChanged }: { data: Overview; say: Say; onChanged: () => void }) {
  const row = (name: keyof Settings, title: string, hint: string) => <Switch name={name} title={title} hint={hint} settings={data.settings} say={say} onChanged={onChanged}/>;
  return <section className="admin-section config-section"><div className="admin-section-heading"><div><h2>Telegram kanal</h2><p>{data.channel ? data.channel.title : 'Ulash uchun botni kanalingizga admin qiling'}</p></div></div>
    {data.channel && <>{row('channelPosts', 'Sotuvlar kanalga chiqadi', 'Stars, sovg‘a va Premium. Mijoz ID’si yashirin, kimga yuborilgani yozilmaydi')}
      {row('channelReport', 'Kunlik hisob, 23:59 da', 'Kunda necha Stars sotilgani va necha kishi olgani')}
      {row('channelRequired', 'Majburiy obuna', data.channel.url ? 'Obuna bo‘lmaganlar xarid qila olmaydi' : 'Ishlamayapti: kanalga ochiq havola bering')}</>}
  </section>;
}

type SectionName = 'shop' | 'sale' | 'loyal' | 'card' | 'stars' | 'gifts' | 'premium' | 'rent' | 'bonus' | 'channel' | 'alerts' | 'backup';
/** The list says what every part is doing now; a press opens it. */
function SettingsTab({ data, open, busy, say, onOpen, onChanged, onBonus }: { data: Overview; open: SectionName | null; busy: boolean; say: Say; onOpen: (section: SectionName | null) => void; onChanged: () => void; onBonus: () => void }) {
  // A long list was scrolled: the opened part has to be seen from its top.
  useEffect(() => { if (open) document.querySelector('.section-back')?.scrollIntoView({ block: 'start' }); }, [open]);
  const { settings } = data, shared = { data, say, onChanged }, own = { settings, say, onChanged };
  const auto = (on: number) => on ? 'o‘zi yuboriladi' : 'qo‘lda yuborasiz';
  const alerts = [settings.morningReport, settings.alertMinutes, settings.remindUnpaid, settings.profitAlert].filter(Boolean).length;
  const list: [SectionName, string, string, typeof Star, boolean][] = [
    ['shop', 'Do‘konni ochish yoki yopish', settings.closed ? 'Hozir YOPIQ' : 'Hozir ochiq', Store, !settings.closed],
    ['card', 'To‘lov kartasi', data.card ? `Pul •••• ${data.card.slice(-4)} kartaga tushadi` : 'Karta kiritilmagan', CreditCard, Boolean(data.card)],
    ['sale', 'Chegirma', saleState(settings, data.saleItems) || 'Hozir yo‘q', Percent, saleState(settings, data.saleItems) !== ''],
    ['loyal', 'Doimiy mijoz chegirmasi', settings.loyalOn ? `Yoqilgan: ${[settings.loyalOff1, settings.loyalOff2].filter(Boolean).map(off => `−${off}%`).join(', ')}` : 'O‘chiq', Award, settings.loyalOn === 1],
    ['stars', 'Stars', `1 tasi ${money(settings.pricePerStar)}, ${auto(settings.autoDelivery)}`, Star, true],
    ['gifts', 'Sovg‘alar', settings.giftsOn ? `Sotuvda, ${auto(settings.autoGift)}` : 'Sotuvda emas', GiftIcon, settings.giftsOn === 1],
    ['premium', 'Telegram Premium', settings.premiumOn ? `Sotuvda, ${auto(settings.autoPremium)}` : settings.premiumAsk ? 'Hozircha admin orqali' : 'Ko‘rinmaydi', Crown, settings.premiumOn + settings.premiumAsk > 0],
    ['rent', 'NFT ijara', ['O‘chiq', 'Faqat admin ko‘radi', 'Hammaga ochiq'][settings.rentOn] ?? '', ImageIcon, settings.rentOn === 2],
    ['bonus', 'Keshbek va reyting', `Keshbek ${settings.cashbackPercent ? `${settings.cashbackPercent}%` : 'yo‘q'}, reyting ${settings.rankingOn ? 'yoqilgan' : 'o‘chiq'}`, Trophy, settings.cashbackPercent + settings.rankingOn > 0],
    ['channel', 'Telegram kanal', data.channel ? data.channel.title : 'Ulanmagan', Send, Boolean(data.channel)],
    ['alerts', 'Xabarlar', `4 tadan ${alerts} tasi yoqilgan`, Bell, alerts > 0],
    ['backup', 'Zaxira nusxa', settings.weeklyBackup ? 'Har dushanba o‘zi keladi' : 'Faqat so‘raganda', DatabaseBackup, settings.weeklyBackup === 1],
  ];
  if (!open) return <section className="admin-section"><div className="admin-section-heading"><div><h2>Sozlamalar</h2><p>O‘zgartirmoqchi bo‘lgan qismni bosing</p></div></div>
    <div className="admin-cards">{list.map(([name, title, state, Icon, on]) => <button className="customer-row section-row" key={name} onClick={() => onOpen(name)}><span className="customer-avatar"><Icon size={19}/></span><div><strong>{title}</strong><small className={on ? 'on' : ''}>{state}</small></div><ChevronRight size={16}/></button>)}</div></section>;
  return <><button className="admin-action section-back" onClick={() => onOpen(null)}><ArrowLeft size={16}/> Hamma sozlamalar</button>
    {open === 'shop' && <CloseShop key={data.closedText} settings={settings} text={data.closedText} say={say} onChanged={onChanged}/>}
    {open === 'card' && <><CardForm card={data.card} name={data.cardName} say={say} onChanged={onChanged}/>
      <section className="admin-section config-section"><div className="admin-section-heading"><div><h2>Avtomatik tasdiqlash</h2><p>Bot HUMO xabaridagi summani o‘qib, to‘lovni o‘zi taniydi</p></div></div><div className="config-row"><div><strong>Oxirgi HUMO xabari</strong><span>{data.notice ? formatDate(data.notice.receivedAt) : 'Telegram Business orqali hali kelmagan'}</span></div><b>{data.notice ? noticeLabels[data.notice.result] : '—'}</b></div></section></>}
    {open === 'stars' && <><SettingsForm title="Stars narxi" hint="Saqlangach darhol ishlaydi" fields={starFields} {...own}/><AutoDelivery {...shared}/></>}
    {open === 'sale' && <SaleSettings key={`${settings.saleStars}${settings.saleGifts}${settings.salePremium}${settings.saleUntil}${settings.saleSince}${JSON.stringify(data.saleItems)}`} gifts={data.gifts} saved={data.saleItems} taken={data.saleTaken} {...own}/>}
    {open === 'loyal' && <LoyalSettings {...own}/>}
    {open === 'gifts' && <GiftSettings {...shared}/>}
    {open === 'premium' && <PremiumSettings missing={data.missingDelivery} {...own}/>}
    {open === 'rent' && <RentSettings missing={data.missingRent} {...own}/>}
    {open === 'bonus' && <SettingsForm title="Keshbek va reyting" hint="Do‘st taklifi va promokodlar “Reklama” bo‘limida" fields={settings.rankingOn ? bonusFields : bonusFields.slice(0, 1)} {...own}>
      <Switch name="rankingOn" title="Haftalik reyting" hint="Karta orqali eng ko‘p pul kiritganlar ro‘yxati" {...own}/>
      {settings.weeklyBonus + settings.weeklyBonus2 + settings.weeklyBonus3 > 0 && <div className="config-row"><div><strong>O‘tgan hafta top-3 bonusi</strong><span>🥇 {money(settings.weeklyBonus)} · 🥈 {money(settings.weeklyBonus2)} · 🥉 {money(settings.weeklyBonus3)}</span></div><Confirm disabled={busy} label="Bonusni berish" onConfirm={onBonus}/></div>}</SettingsForm>}
    {open === 'channel' && <ChannelSettings {...shared}/>}
    {open === 'alerts' && <SettingsForm title="Xabarlar" hint="Bot kimga, qachon yozadi" fields={[['alertMinutes', 'Kutayotgan buyurtma', 'daqiqadan keyin sizga eslatadi, 0 — eslatmaydi']]} {...own}>
      <Switch name="morningReport" title="Ertalabki hisobot" hint="Sizga har kuni 09:00 da kechagi savdo va hamyon" {...own}/>
      <Switch name="profitAlert" title="Foyda kamaysa ogohlantirish" hint="Sizga: tannarx oshib, foyda 3 foizdan kam qolsa" {...own}/>
      <Switch name="remindUnpaid" title="To‘lamaganlarga eslatma" hint="Mijozga: to‘lov ochib, to‘lamagan bo‘lsa, bir marta yordam taklif qiladi" {...own}/></SettingsForm>}
    {open === 'backup' && <Backup {...own}/>}</>;
}

/** Says in plain words what the admin has to do with an order. */
const nextStep = (order: AdminOrder) => {
  if (isPlanned(order)) return 'Hech narsa qilmang, vaqti kelganda o‘zi yuboriladi.';
  if (order.status === 'paid') return order.delivery === 'review' ? '' : order.delivery && deliveryLabels[order.delivery] ? 'Hech narsa qilmang, o‘zi yuborilyapti.' : 'Mijoz to‘lagan. Yuboring, keyin “Yetkazildi”ni bosing.';
  if (order.claimedAt && !order.rejectedAt && ['awaiting_payment', 'expired'].includes(order.status)) return `Kartangizga aynan ${money(order.paymentAmount)} tushganmi? Tushgan bo‘lsa, “Pul tushgan”ni bosing.`;
  return '';
};

export default function AdminPage() {
  const [tab, setTab] = useState<Tab>('orders');
  const [section, setSection] = useState<SectionName | null>(null);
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
  const show = (to: Tab, part: SectionName | null = null) => { setTab(to); setSection(part); };
  const shown = (filter: string) => { setQuery(''); setStatus(filter); show('orders'); };
  const warnings = data ? [
    data.missing.length ? `Sozlanmagan: ${data.missing.join(', ')}. Buyurtma qabul qilinmaydi.` : '',
    data.webhook === null ? 'Telegram bilan aloqa yo‘q.' : !data.webhook.registered ? 'Bot webhook’i hali ulanmagan. Serverni qayta ishga tushiring.' : data.webhook.pending > 0 && data.webhook.lastError ? `Webhook xatosi: ${data.webhook.lastError}` : '',
  ].filter(Boolean) : [];
  const todo: [string, () => void][] = data ? [
    ...(data.settings.closed ? [['Do‘kon yopiq: mijozlar buyurtma bera olmaydi', () => show('settings', 'shop')] as [string, () => void]] : []),
    ...(data.stats.waiting ? [[`${data.stats.waiting} ta to‘langan buyurtma yetkazilishini kutyapti`, () => shown('paid')] as [string, () => void]] : []),
    ...(data.todo.checks ? [[`${data.todo.checks} ta mijoz “To‘ladim” degan: pul tushganini tekshiring`, () => shown('claimed')] as [string, () => void]] : []),
    ...(data.todo.lowProfit && data.settings.profitAlert ? [['Foyda juda kam: narxni ko‘taring', () => show('settings', 'stars')] as [string, () => void]] : []),
  ] : [];

  return <main className="admin-shell"><header className="admin-header"><a href="/" className="admin-back"><ArrowLeft size={18}/><span>Do‘konga qaytish</span></a><div className="admin-brand"><span>✦</span> STARNEX <b>ADMIN</b></div></header>
    {[error, ...warnings].filter(Boolean).map(text => <div className="admin-warning" key={text} role="status"><ShieldAlert size={19}/><span>{text}</span></div>)}
    {data && <>
      {(todo.length > 0 || !warnings.length) && <section className={`todo-panel${todo.length ? ' hot' : ''}`}><h2>{todo.length ? 'Hozir nima qilish kerak' : <><CircleCheck size={20}/> Hammasi joyida</>}</h2>{todo.length ? todo.map(([text, go]) => <button key={text} onClick={go}><span>{text}</span><ChevronRight size={17}/></button>) : <p>Hozir sizdan hech narsa kerak emas, do‘kon o‘zi ishlayapti.</p>}</section>}
      <section className="stats-grid">{stats.map(({ label, value, icon: Icon, note, hot }) => <article className={`stat-card${hot ? ' hot' : ''}`} key={label}><div className="stat-card-top"><span>{label}</span><Icon size={18}/></div><strong>{value}</strong><small>{note}</small></article>)}</section>
      <nav className="admin-tabs">{tabs.map(([name, label, Icon]) => <button key={name} className={tab === name ? 'active' : ''} onClick={() => show(name)}><Icon size={18}/><span>{label}</span>{name === 'orders' && data.stats.waiting > 0 && <b>{data.stats.waiting}</b>}</button>)}</nav>
      {tab === 'orders' && <section className="admin-section"><div className="admin-section-heading"><div><h2>Buyurtmalar</h2><p>Oxirgi 100 tasi</p></div><span className="count-pill">{data.orders.length}</span></div>
        <div className="admin-filters"><SearchBox value={query} placeholder="ID, username yoki summa" onChange={setQuery}/><select aria-label="Holati" value={status} onChange={event => setStatus(event.target.value)}>{filters.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        {data.orders.length === 0 ? <div className="admin-empty"><Clock3 size={26}/><strong>Buyurtma topilmadi</strong></div> : <div className="admin-cards order-grid">{data.orders.map(order => <article className={`admin-order ${order.status}`} key={order.id}>
          <div className="admin-order-top"><strong>{orderLabel(order)}</strong><span className="status-pill">{statusLabel(order)}</span></div>
          <div className="admin-order-meta"><span>{order.buyerUsername ? `@${order.buyerUsername}` : order.buyerName || order.userId}</span><span>{formatDate(order.createdAt)}</span><code>{order.id.slice(0, 8)}</code></div>
          {order.status === 'paid' && order.delivery && deliveryLabels[order.delivery] && <p className="delivery-note"><Bot size={15}/> {deliveryLabels[order.delivery]}</p>}
          {problems.has(order.id) && <p className={`delivery-note ${order.delivery === 'review' ? 'danger' : 'bad'}`}><ShieldAlert size={15}/> {order.delivery === 'review' && 'QAYTA YUBORMANG, avval tarixni tekshiring. '}{problems.get(order.id)}</p>}
          {isPlanned(order) && <p className="delivery-note"><Clock3 size={15}/> {sendTime(order.sendAt!)} da o‘zi ketadi, mijoz shu vaqtni tanlagan</p>}
          {order.note && <p className="delivery-note"><GiftIcon size={15}/> Tabrik: {order.note}</p>}
          {order.thenBuy && !order.thenOrder && <p className="delivery-note"><Bot size={15}/> {order.thenNote ? `Xarid o‘zi ketmadi: ${order.thenNote} Pul balansda.` : `To‘lovdan keyin o‘zi ketadi: ${order.thenBuy.label} → @${order.thenBuy.recipient}`}</p>}
          {nextStep(order) && <p className="next-step">{nextStep(order)}</p>}
          <div className="admin-order-bottom"><div><b>{money(order.paymentAmount)}</b><small>{order.method === 'balance' ? 'balansdan' : 'karta'}</small></div><div>{order.status === 'paid' ? paidActions(order) : ['awaiting_payment', 'expired', 'cancelled'].includes(order.status) ? <>{!order.rejectedAt && (order.claimedAt || order.status !== 'awaiting_payment') && button(order, 'reject')}{button(order, 'confirm')}</> : null}</div></div></article>)}</div>}
      </section>}
      {tab === 'customers' && <Customers settings={data.settings} say={say} onChanged={load}/>}
      {tab === 'stats' && <Monitoring say={say}/>}
      {tab === 'growth' && <Growth settings={data.settings} say={say} onChanged={load}/>}
      {tab === 'health' && <Health say={say}/>}
      {tab === 'settings' && <SettingsTab data={data} open={section} busy={busy} say={say} onOpen={setSection} onChanged={load} onBonus={() => act({ action: 'weekly_bonus' })}/>}
    </>}
    {toast && <div className={`toast admin-toast${toast.bad ? ' bad' : ''}`} role="status"><Wallet size={17}/>{toast.text}<button onClick={() => setToast(null)} aria-label="Yopish"><X size={15}/></button></div>}
    <footer className="admin-footer">STARNEX <a href="/">Do‘konga qaytish</a></footer>
  </main>;
}
