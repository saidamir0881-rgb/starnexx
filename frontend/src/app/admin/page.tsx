'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CircleDollarSign, Clock3, PackageCheck, Search, ShieldAlert, Users, XCircle } from 'lucide-react';

type Order = { id: string; username: string; quantity: number; total: number; status: string; date: string };
const fmt = (n: number) => `${n.toLocaleString('ru-RU')} so'm`;

export default function AdminPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [pricing, setPricing] = useState({ price: 200, min: 1, max: 10000 });
  useEffect(() => { try { setOrders(JSON.parse(localStorage.getItem('starnex-orders') || '[]')); } catch { setOrders([]); } fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'}/api/config`).then(r=>r.ok?r.json():null).then(d=>{if(d?.demo)setPricing({price:d.pricePerStar,min:d.minStars,max:d.maxStars})}).catch(()=>{}); }, []);
  const filtered = useMemo(() => orders.filter(o => (!query || `${o.id} ${o.username}`.toLowerCase().includes(query.toLowerCase())) && (status === 'all' || o.status === status)), [orders, query, status]);
  const stats = [
    { label: 'Foydalanuvchilar', value: '0', icon: Users, note: 'Yangi demo muhit' },
    { label: 'Buyurtmalar', value: String(orders.length), icon: Clock3, note: 'Mahalliy demo yozuvlari' },
    { label: 'Bajarilgan', value: '0', icon: PackageCheck, note: 'Haqiqiy yetkazib berish yo‘q' },
    { label: 'Demo tushum', value: fmt(0), icon: CircleDollarSign, note: 'To‘lov qabul qilinmagan' },
  ];
  return <main className="admin-shell"><header className="admin-header"><a href="/" className="admin-back"><ArrowLeft size={18}/><span>Do‘konga qaytish</span></a><div className="admin-brand"><span>✦</span> STARNEX <b>ADMIN</b></div><span className="demo-pill"><i className="live-dot"/> DEMO</span></header>
    <section className="admin-title"><div><span className="eyebrow">BOSHQARUV PANELI</span><h1>Umumiy ko‘rinish</h1><p>Demo muhitidagi buyurtma va xizmat holati.</p></div></section>
    <div className="admin-warning"><ShieldAlert size={19}/><span><strong>Demo administrator paneli.</strong> Autentifikatsiya, Supabase va real savdo ulangan emas. Buyurtma holatini o‘zgartirish va to‘lovni tasdiqlash o‘chirilgan.</span></div>
    <section className="stats-grid">{stats.map(({label,value,icon:Icon,note})=><article className="stat-card" key={label}><div className="stat-card-top"><span>{label}</span><Icon size={18}/></div><strong>{value}</strong><small>{note}</small></article>)}</section>
    <section className="admin-section"><div className="admin-section-heading"><div><h2>Oxirgi buyurtmalar</h2><p>{orders.length} buyurtma · brauzerda saqlangan</p></div><span className="count-pill">{orders.length}</span></div>
      <div className="admin-filters"><label><Search size={16}/><input placeholder="ID yoki username qidirish" value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button onClick={()=>setQuery('')}><XCircle size={15}/></button>}</label><select value={status} onChange={e=>setStatus(e.target.value)}><option value="all">Barcha holatlar</option><option value="Demo — to‘lov kutilmoqda">To‘lov kutilmoqda</option></select></div>
      {filtered.length===0?<div className="admin-empty"><Clock3 size={26}/><strong>{orders.length?'Natija topilmadi':'Buyurtmalar yo‘q'}</strong><span>Do‘kondagi demo buyurtmalar shu yerda ko‘rinadi.</span></div>:<div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Buyurtma</th><th>Telegram</th><th>Stars</th><th>Summa</th><th>Holati</th><th>Vaqt</th></tr></thead><tbody>{filtered.map(o=><tr key={o.id}><td><code>{o.id}</code></td><td>@{o.username||'—'}</td><td>{o.quantity}</td><td>{fmt(o.total)}</td><td><span className="status-pill">{o.status}</span></td><td>{o.date}</td></tr>)}</tbody></table></div>}
    </section>
    <section className="admin-section config-section"><div className="admin-section-heading"><div><h2>Mahsulot sozlamalari</h2><p>Markaziy narx konfiguratsiyasi</p></div></div><div className="config-row"><div><strong>Telegram Stars</strong><span>1 Stars uchun belgilangan narx</span></div><b>{fmt(pricing.price)}</b></div><div className="config-row"><div><strong>Miqdor chegarasi</strong><span>Minimal va maksimal buyurtma</span></div><b>{pricing.min.toLocaleString('ru-RU')} — {pricing.max.toLocaleString('ru-RU')}</b></div><div className="config-row"><div><strong>Provayderlar</strong><span>To‘lov / Stars yetkazib berish</span></div><b className="provider-demo">Mock / Mock</b></div></section>
    <footer className="admin-footer">STARNEX · demo muhit <a href="/">Do‘konga qaytish</a></footer>
  </main>;
}
