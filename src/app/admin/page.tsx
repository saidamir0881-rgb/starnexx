'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, CircleDollarSign, Clock3, PackageCheck, Search, ShieldAlert, Users, Wallet, XCircle } from 'lucide-react';
import { api, formatDate, money, statusLabel, type Order } from '../client';

type AdminOrder = Order & { buyerUsername: string | null; buyerName: string | null };
type Overview = {
  stats: { users: number; balances: number; waiting: number; completed: number; revenue: number };
  orders: AdminOrder[];
  settings: { pricePerStar: number; minStars: number; maxStars: number; cashbackPercent: number; weeklyBonus: number };
  missing: string[];
  notice: { receivedAt: string; result: 'matched' | 'no_order' | 'unreadable' } | null;
  webhook: { registered: boolean; pending: number; lastError: string | null } | null;
};
type Command = { action: 'confirm' | 'complete' | 'refund'; id: string } | { action: 'weekly_bonus' };
const labels = { confirm: 'Pul tushgan', complete: 'Yetkazildi', refund: 'Balansga qaytarish' };
const noticeLabels = { matched: 'buyurtma tasdiqlandi', no_order: 'mos buyurtma yo‘q', unreadable: 'kirim xabari emas yoki o‘qilmadi' };
const filters = [['all', 'Barchasi'], ['paid', 'Yetkazish kerak'], ['claimed', 'Mijoz to‘ladim degan'], ['awaiting_payment', 'To‘lov kutilmoqda'], ['completed', 'Bajarilgan'], ['expired', 'Muddati tugagan'], ['cancelled', 'Bekor qilingan'], ['refunded', 'Qaytarilgan']];

export default function AdminPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  // The first press asks, the second press acts: these actions move money.
  const [armed, setArmed] = useState('');

  const load = useCallback(async () => {
    try { setData(await api<Overview>(`/api/admin?${new URLSearchParams({ search: query, status })}`)); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Xatolik'); }
  }, [query, status]);
  useEffect(() => {
    const first = window.setTimeout(() => void load(), 250);
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 15_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  const press = async (key: string, command: Command) => {
    if (armed !== key) return setArmed(key);
    setArmed(''); setBusy(true); setMessage('');
    try { await api('/api/admin', command); setMessage('Saqlandi.'); } catch (e) { setMessage(e instanceof Error ? e.message : 'Xatolik'); }
    await load(); setBusy(false);
  };
  const button = (order: AdminOrder, action: keyof typeof labels) => {
    const key = `${action}:${order.id}`;
    return <button key={key} className={`admin-action${armed === key ? ' armed' : ''}`} disabled={busy} onClick={() => press(key, { action, id: order.id })}>{armed === key ? 'Tasdiqlaysizmi?' : labels[action]}</button>;
  };

  const stats = data ? [
    { label: 'Yetkazish kerak', value: String(data.stats.waiting), icon: Clock3, note: 'To‘langan buyurtmalar' },
    { label: 'Yetkazilgan', value: String(data.stats.completed), icon: PackageCheck, note: 'Stars buyurtmalari' },
    { label: 'Tushum', value: money(data.stats.revenue), icon: CircleDollarSign, note: 'Kartaga tushgan jami' },
    { label: 'Mijozlar balansi', value: money(data.stats.balances), icon: Wallet, note: 'Hali sarflanmagan' },
    { label: 'Foydalanuvchilar', value: String(data.stats.users), icon: Users, note: 'Jami' },
  ] : [];
  const warnings = data ? [
    data.missing.length ? `Sozlanmagan: ${data.missing.join(', ')}. Buyurtma qabul qilinmaydi.` : '',
    data.webhook === null ? 'Telegram bilan aloqa yo‘q.' : !data.webhook.registered ? 'Bot webhook’i hali ulanmagan. Serverni qayta ishga tushiring.' : data.webhook.pending > 0 && data.webhook.lastError ? `Webhook xatosi: ${data.webhook.lastError}` : '',
  ].filter(Boolean) : [];

  return <main className="admin-shell"><header className="admin-header"><a href="/" className="admin-back"><ArrowLeft size={18}/><span>Do‘konga qaytish</span></a><div className="admin-brand"><span>✦</span> STARNEX <b>ADMIN</b></div></header>
    <section className="admin-title"><div><span className="eyebrow">BOSHQARUV PANELI</span><h1>Umumiy ko‘rinish</h1><p>Buyurtmalar va to‘lovlar.</p></div></section>
    {[error, message, ...warnings].filter(Boolean).map(text => <div className="admin-warning" key={text} role="status"><ShieldAlert size={19}/><span>{text}</span></div>)}
    {data && <>
      <section className="stats-grid">{stats.map(({ label, value, icon: Icon, note }) => <article className="stat-card" key={label}><div className="stat-card-top"><span>{label}</span><Icon size={18}/></div><strong>{value}</strong><small>{note}</small></article>)}</section>
      <section className="admin-section"><div className="admin-section-heading"><div><h2>Buyurtmalar</h2><p>Oxirgi 100 tasi</p></div><span className="count-pill">{data.orders.length}</span></div>
        <div className="admin-filters"><label><Search size={16}/><input placeholder="ID, username yoki summa" value={query} onChange={event => setQuery(event.target.value)}/>{query && <button onClick={() => setQuery('')} aria-label="Tozalash"><XCircle size={15}/></button>}</label><select value={status} onChange={event => setStatus(event.target.value)}>{filters.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        {data.orders.length === 0 ? <div className="admin-empty"><Clock3 size={26}/><strong>Buyurtma topilmadi</strong></div> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Mijoz</th><th>Buyurtma</th><th>To‘lov</th><th>Holati</th><th>Vaqt</th><th>Amal</th></tr></thead><tbody>{data.orders.map(order => <tr key={order.id}>
          <td>{order.buyerUsername ? `@${order.buyerUsername}` : order.buyerName || '—'}<br/><code>{order.userId}</code></td>
          <td>{order.kind === 'balance' ? 'Balans to‘ldirish' : `${order.quantity} ⭐ → @${order.recipient}`}<br/><code>{order.id.slice(0, 8)}</code></td>
          <td>{money(order.paymentAmount)}<br/><small>{order.method === 'balance' ? 'Balansdan' : 'Karta'}</small></td>
          <td><span className="status-pill">{statusLabel(order)}</span></td><td>{formatDate(order.createdAt)}</td>
          <td>{order.status === 'paid' ? <>{button(order, 'complete')} {button(order, 'refund')}</> : ['awaiting_payment', 'expired', 'cancelled'].includes(order.status) ? button(order, 'confirm') : '—'}</td></tr>)}</tbody></table></div>}
      </section>
      <section className="admin-section config-section"><div className="admin-section-heading"><div><h2>Sozlamalar</h2><p>Server env qiymatlari orqali o‘zgaradi</p></div></div>
        <div className="config-row"><div><strong>1 Star narxi</strong><span>PRICE_PER_STAR</span></div><b>{money(data.settings.pricePerStar)}</b></div>
        <div className="config-row"><div><strong>Miqdor chegarasi</strong><span>MIN_STARS, MAX_STARS</span></div><b>{data.settings.minStars.toLocaleString('ru-RU')} — {data.settings.maxStars.toLocaleString('ru-RU')}</b></div>
        <div className="config-row"><div><strong>Keshbek</strong><span>CASHBACK_PERCENT</span></div><b>{data.settings.cashbackPercent}%</b></div>
        <div className="config-row"><div><strong>Avtomatik tasdiqlash</strong><span>{data.notice ? `Oxirgi HUMO xabari: ${formatDate(data.notice.receivedAt)}` : 'Telegram Business orqali HUMO xabari hali kelmagan'}</span></div><b>{data.notice ? noticeLabels[data.notice.result] : '—'}</b></div>
        {data.settings.weeklyBonus > 0 && <div className="config-row"><div><strong>O‘tgan hafta top-3 bonusi</strong><span>Har biriga {money(data.settings.weeklyBonus)}</span></div><button className={`admin-action${armed === 'weekly' ? ' armed' : ''}`} disabled={busy} onClick={() => press('weekly', { action: 'weekly_bonus' })}>{armed === 'weekly' ? 'Tasdiqlaysizmi?' : 'Bonusni berish'}</button></div>}
      </section></>}
    <footer className="admin-footer">STARNEX <a href="/">Do‘konga qaytish</a></footer>
  </main>;
}
