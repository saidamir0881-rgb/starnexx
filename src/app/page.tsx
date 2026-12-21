'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowLeft, ArrowRight, BadgeCheck, Check, ChevronRight, CircleHelp, Clock3, Copy, Gift, Headphones, History, Info, Languages, Menu, Plus, ShieldCheck, ShoppingBag, Sparkles, Star, TicketPercent, Trophy, UserRound, Wallet, X, Zap } from 'lucide-react';

declare global { interface Window { Telegram?: { WebApp?: { initData?: string; initDataUnsafe?: { user?: { id: number; username?: string; first_name?: string; photo_url?: string } }; ready?: () => void; expand?: () => void; HapticFeedback?: { selectionChanged?: () => void; notificationOccurred?: (kind: string) => void }; BackButton?: { show?: () => void; hide?: () => void; onClick?: (fn: () => void) => void; offClick?: (fn: () => void) => void }; MainButton?: { hide?: () => void }; themeParams?: { bg_color?: string; text_color?: string } } } } }

const presets = [50, 75, 100, 180, 250, 350, 500, 750, 1000];
type Order = { id: string; kind?: 'stars' | 'balance'; username: string; quantity: number; total: number; paymentAmount?: number; paymentStatus?: 'pending' | 'confirmed' | 'failed'; status: string; date: string };
type Tab = 'Do\'kon' | 'Reyting' | 'Bonuslar' | 'Tarix';
const money = (n: number) => `${n.toLocaleString('ru-RU')} so'm`;

function Stars({ size = 26 }: { size?: number }) { return <span className="star-emoji" style={{ fontSize: size }}>⭐</span>; }
function UserAvatar({ identity, large = false }: { identity: { username: string | null; firstName: string | null; photoUrl: string | null } | null; large?: boolean }) {
  const name = identity?.username ? `@${identity.username}` : 'Telegram username';
  const style = identity?.photoUrl ? { backgroundImage: `url(${JSON.stringify(identity.photoUrl)})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined;
  return <div className={`avatar${large ? ' large' : ''}`} style={style} role={identity?.photoUrl ? 'img' : undefined} aria-label={identity?.photoUrl ? name : undefined}>{identity?.photoUrl ? null : <UserRound size={large ? 27 : 23}/>}</div>;
}

export default function Home() {
  const [tab, setTab] = useState<Tab>('Do\'kon');
  const [quantity, setQuantity] = useState(50);
  const [username, setUsername] = useState('');
  const [modal, setModal] = useState<'buy' | 'topup' | 'profile' | 'help' | null>(null);
  const [step, setStep] = useState(1);
  const [notice, setNotice] = useState('');
  const [balance, setBalance] = useState(0);
  const [pricePerStar, setPricePerStar] = useState(200);
  const [humoPaymentCard, setHumoPaymentCard] = useState<string | null>(null);
  const [minStars, setMinStars] = useState(1);
  const [maxStars, setMaxStars] = useState(10000);
  const [orders, setOrders] = useState<Order[]>([]);
  const [paymentOrder, setPaymentOrder] = useState<Order | null>(null);
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [topup, setTopup] = useState('10000');
  const [topupStep, setTopupStep] = useState(1);
  const [topupOrder, setTopupOrder] = useState<(Order & { card: string; cardName: string; clickUrl: string | null }) | null>(null);
  const [creatingTopup, setCreatingTopup] = useState(false);
  const [copied, setCopied] = useState(false);
  const [telegramIdentity, setTelegramIdentity] = useState<{ telegramId: number; username: string | null; firstName: string | null; photoUrl: string | null } | null>(null);
  const [telegramAuth, setTelegramAuth] = useState<'checking' | 'verified' | 'failed'>('checking');

  useEffect(() => {
    try { setOrders(JSON.parse(localStorage.getItem('starnex-orders') || '[]')); } catch { /* no saved order history */ }
    const webApp = window.Telegram?.WebApp;
    webApp?.ready?.(); webApp?.expand?.(); webApp?.MainButton?.hide?.();
    const launchUser = webApp?.initDataUnsafe?.user;
    if (webApp?.initData && launchUser) {
      setTelegramIdentity({ telegramId: launchUser.id, username: launchUser.username ?? null, firstName: launchUser.first_name ?? null, photoUrl: launchUser.photo_url ?? null });
    }
    if (webApp?.initData) {
      setTelegramAuth('checking');
      fetch('/api/balance', { headers: { 'x-telegram-init-data': webApp.initData } }).then(response => response.ok ? response.json() : null).then(data => {
        if (Number.isFinite(data?.balance)) setBalance(data.balance);
      }).catch(() => {});
      fetch(`${process.env.NEXT_PUBLIC_API_URL || ''}/api/telegram/auth`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData: webApp.initData }),
      }).then(response => { if (!response.ok) throw new Error('Telegram auth failed'); return response.json(); }).then(data => {
        if (!data?.user) throw new Error('Telegram user missing');
        setTelegramIdentity(data.user); setTelegramAuth('verified');
      }).catch(() => { setTelegramAuth('failed'); });
    } else setTelegramAuth('failed');
    if (webApp?.themeParams?.bg_color) document.documentElement.style.setProperty('--telegram-bg', webApp.themeParams.bg_color);
    fetch(`${process.env.NEXT_PUBLIC_API_URL || ''}/api/config`).then(response => response.ok ? response.json() : null).then(data => { if (data && Number.isFinite(data.pricePerStar)) { setPricePerStar(data.pricePerStar); setMinStars(data.minStars); setMaxStars(data.maxStars); } if (typeof data?.humoPaymentCard === 'string') setHumoPaymentCard(data.humoPaymentCard); }).catch(() => {});
  }, []);
  const profileName = telegramIdentity?.username
    ? `@${telegramIdentity.username}`
    : telegramIdentity?.firstName && !/demo/i.test(telegramIdentity.firstName)
      ? telegramIdentity.firstName
      : telegramAuth === 'failed'
        ? 'Telegram botidan oching'
        : 'Profil yuklanmoqda';
  useEffect(() => {
    const back = () => { if (modal) setModal(null); else if (tab !== 'Do\'kon') setTab('Do\'kon'); };
    const button = window.Telegram?.WebApp?.BackButton;
    if (modal || tab !== 'Do\'kon') { button?.show?.(); button?.onClick?.(back); } else button?.hide?.();
    return () => button?.offClick?.(back);
  }, [modal, tab]);
  const total = useMemo(() => quantity * pricePerStar, [quantity, pricePerStar]);
  const flash = (text: string) => { setNotice(text); window.setTimeout(() => setNotice(''), 3000); };
  const haptic = () => window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.();
  const pendingOrderIds = orders.filter(order => order.paymentStatus === 'pending').map(order => order.id).join(',');
  useEffect(() => {
    if (!pendingOrderIds) return;
    let active = true;
    const refreshPendingOrders = async () => {
      const refreshed = await Promise.all(pendingOrderIds.split(',').map(async id => {
        try {
          const response = await fetch(`/api/orders/${encodeURIComponent(id)}`, { headers: { 'x-telegram-init-data': window.Telegram?.WebApp?.initData || '' } });
          if (!response.ok) return null;
          const data = await response.json();
          return data?.order ? { id, paymentStatus: data.order.paymentStatus as Order['paymentStatus'] } : null;
        } catch { return null; }
      }));
      if (!active) return;
      const statuses = new Map(refreshed.filter((item): item is { id: string; paymentStatus: Order['paymentStatus'] } => Boolean(item)).map(item => [item.id, item.paymentStatus]));
      if (![...statuses.values()].some(status => status !== 'pending')) return;
      setOrders(current => {
        const next = current.map(order => {
          const paymentStatus = statuses.get(order.id);
          return paymentStatus && paymentStatus !== order.paymentStatus
            ? { ...order, paymentStatus, status: paymentStatus === 'confirmed' ? 'To‘lov tasdiqlandi' : order.status }
            : order;
        });
        localStorage.setItem('starnex-orders', JSON.stringify(next));
        return next;
      });
      setPaymentOrder(current => {
        if (!current) return current;
        const paymentStatus = statuses.get(current.id);
        return paymentStatus && paymentStatus !== current.paymentStatus
          ? { ...current, paymentStatus, status: paymentStatus === 'confirmed' ? 'To‘lov tasdiqlandi' : current.status }
          : current;
      });
      setTopupOrder(current => {
        if (!current) return current;
        const paymentStatus = statuses.get(current.id);
        return paymentStatus && paymentStatus !== current.paymentStatus ? { ...current, paymentStatus } : current;
      });
      if ([...statuses.values()].includes('confirmed')) {
        void fetch('/api/balance', { headers: { 'x-telegram-init-data': window.Telegram?.WebApp?.initData || '' } })
          .then(response => response.ok ? response.json() : null)
          .then(data => { if (Number.isFinite(data?.balance)) setBalance(data.balance); })
          .catch(() => {});
      }
    };
    void refreshPendingOrders();
    const timer = window.setInterval(() => void refreshPendingOrders(), 4000);
    return () => { active = false; window.clearInterval(timer); };
  }, [pendingOrderIds]);
  const openBuy = (amount = quantity) => { setQuantity(amount); setUsername(''); setStep(1); setPaymentOrder(null); setModal('buy'); };
  const openTopup = () => { setTopup('10000'); setTopupStep(1); setTopupOrder(null); setModal('topup'); };
  const completeOrder = async () => {
    if (creatingOrder) return;
    setCreatingOrder(true);
    try {
      const initData = window.Telegram?.WebApp?.initData;
      if (!initData) throw new Error('Buyurtma berish uchun Mini App’ni Telegram ichidan oching.');
      const response = await fetch('/api/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData, username, quantity }) });
      const data = await response.json();
      if (!response.ok || !data?.order?.id || !Number.isFinite(data.order.paymentAmount)) throw new Error(data?.error || 'Buyurtmani yaratib bo‘lmadi.');
      const order: Order = {
        id: data.order.id,
        username: data.order.username,
        quantity: data.order.quantity,
        total: data.order.total,
        paymentAmount: data.order.paymentAmount,
        paymentStatus: 'pending',
        status: 'To‘lov kutilmoqda',
        date: new Date(data.order.createdAt).toLocaleString('uz-UZ'),
      };
      const next = [order, ...orders];
      setOrders(next); localStorage.setItem('starnex-orders', JSON.stringify(next));
      setPaymentOrder(order); setStep(4); flash('Buyurtma yaratildi. Ko‘rsatilgan summani aniq yuboring.');
    } catch (error) {
      flash(error instanceof Error ? error.message : 'Buyurtmani yaratib bo‘lmadi.');
    } finally {
      setCreatingOrder(false);
    }
  };
  const createTopup = async () => {
    if (creatingTopup) return;
    const amount = Number(topup);
    if (!Number.isInteger(amount) || amount < 10000 || amount > 10000000) return flash('Summani 10 000 – 10 000 000 so‘m oralig‘ida kiriting.');
    const initData = window.Telegram?.WebApp?.initData;
    if (!initData) return flash('Balans to‘ldirish uchun Mini App’ni Telegram ichidan oching.');
    setCreatingTopup(true);
    try {
      const response = await fetch('/api/balance/topups', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData, amount }) });
      const data = await response.json();
      if (!response.ok || !data?.order?.id) throw new Error(data?.reason ? `${data.error || 'To‘lov buyurtmasini yaratib bo‘lmadi.'} (${data.reason})` : data?.error || 'To‘lov buyurtmasini yaratib bo‘lmadi.');
      const order: Order = { id: data.order.id, kind: 'balance', username: '', quantity: 0, total: data.order.total, paymentAmount: data.order.paymentAmount, paymentStatus: 'pending', status: 'To‘lov kutilmoqda', date: new Date(data.order.createdAt).toLocaleString('uz-UZ') };
      const next = [order, ...orders]; setOrders(next); localStorage.setItem('starnex-orders', JSON.stringify(next));
      setTopupOrder({ ...order, card: data.card, cardName: data.cardName || '', clickUrl: data.clickUrl }); setTopupStep(2);
      flash('Buyurtma yaratildi. O‘tkazmada noyob summani aynan yuboring.');
    } catch (error) { flash(error instanceof Error ? error.message : 'To‘lov buyurtmasini yaratib bo‘lmadi.'); }
    finally { setCreatingTopup(false); }
  };

  return <main className="app-shell">
    <header className="topbar"><button className="brand" onClick={() => setTab('Do\'kon')}><span className="brand-mark"><Sparkles size={19}/></span> STARNEX</button><div className="top-actions"><a className="icon-button admin-shortcut" href="/admin" aria-label="Admin panel" title="Admin panel"><Menu size={18}/></a><button className="language" onClick={() => flash('Hozircha faqat o‘zbek tili mavjud.')}><span>🇺🇿</span> UZ <ChevronRight size={15}/></button><button className="icon-button" onClick={() => setModal('help')} aria-label="Yordam"><Headphones size={19}/></button><button className="icon-button profile-mini" onClick={() => setModal('profile')} aria-label="Profil"><UserRound size={18}/></button></div></header>

    {tab === 'Do\'kon' && <>
      <section className="welcome-row"><UserAvatar identity={telegramIdentity}/><div className="welcome-copy"><span>{telegramIdentity ? 'Salom,' : telegramAuth === 'checking' ? 'Telegram tekshirilmoqda' : 'Telegram Mini App'}</span><strong>{profileName}</strong></div></section>
      <section className="balance-card"><div className="balance-star"><Star size={122} fill="currentColor" strokeWidth={1}/></div><div className="balance-top"><span><Wallet size={17}/> BALANS</span><button className="cashback" onClick={() => setTab('Bonuslar')}>Keshbek 1% <ChevronRight size={15}/></button></div><div className="balance-amount">{balance.toLocaleString('ru-RU')} <small>so'm</small></div><button className="primary-button" onClick={openTopup}><Plus size={22}/> Balansni to'ldirish</button></section>
      <section className="benefits"><div><Zap/><strong>Tez yetkazish</strong></div><div><ShieldCheck/><strong>Ishonchli</strong></div><div><TicketPercent/><strong>Arzon narx</strong></div></section>
      <button className="weekly-card" onClick={() => setTab('Reyting')}><div className="trophy-tile">🏆</div><div><strong>Haftaning top-3 xaridoriga<br/>10 000 so'm bonus</strong><span>Xarid qiling — reytingga kiring ·<br/> Tugashiga 3 kun 5 soat</span></div><ChevronRight className="weekly-arrow"/></button>
      <section className="section-heading"><div><h1>Telegram Stars</h1><span>1 Star = {money(pricePerStar)}</span></div><button className="text-link" onClick={() => setModal('help')}>Stars nima uchun kerak? <CircleHelp size={16}/></button></section>
      <div className="product-list">{presets.map((n, i) => <button className="product-row" key={n} onClick={() => openBuy(n)}><div className="stars-art"><Stars size={i > 5 ? 24 : 31}/>{n >= 100 ? <Stars size={24}/> : null}{n >= 250 ? <Stars size={20}/> : null}</div><div className="product-info"><strong>{n}</strong><span>Stars</span></div><span className="price-chip">{money(n * pricePerStar)}</span>{n === 250 && <span className="popular-tag">Ommabop</span>}<ChevronRight className="row-arrow" size={17}/></button>)}</div>
      <section className="custom-card"><div className="custom-copy"><div className="eyebrow"><Sparkles size={15}/> O'ZINGIZ TANLANG</div><h2>Istalgan miqdorda<br/>Stars xarid qiling</h2><p>Miqdorni kiriting — narx darhol hisoblanadi.</p></div><button onClick={() => openBuy(50)} className="secondary-button">Miqdorni tanlash <ArrowRight size={17}/></button></section>
    </>}

    {tab === 'Reyting' && <section className="page-content"><PageTitle title="Haftalik reyting" subtitle="Eng faol xaridorlar va ularning natijalari"/><div className="hero-panel ranking-hero"><Trophy size={48}/><strong>Hafta yakunida top-3 ga<br/>10 000 so'm bonus</strong><span>Reyting har hafta yangilanadi</span></div><div className="empty-state ranking-empty"><div className="empty-icon"><Trophy size={28}/></div><strong>Reyting hozircha bo‘sh</strong><p>Barcha xaridorlar 0 Stars dan boshlaydi. Xaridlar amalga oshganda reyting shakllanadi.</p></div></section>}

    {tab === 'Bonuslar' && <section className="page-content"><PageTitle title="Bonuslar" subtitle="Xaridlaringiz uchun qo'shimcha imkoniyatlar"/><div className="hero-panel bonus-hero"><Gift size={43}/><strong>Har bir xariddan 1% keshbek</strong><span>Keshbek hisoblash xizmati hozircha ulanmagan</span></div><div className="list-card bonus-detail"><div className="bonus-icon"><TicketPercent/></div><div><strong>Haftalik top-3</strong><p>Hafta yakunida eng faol xaridorlar 10 000 so'mgacha bonus oladi.</p></div><span className="green-label">Faol</span></div><div className="list-card bonus-detail"><div className="bonus-icon"><Sparkles/></div><div><strong>Taklif bonusi</strong><p>Taklif bonusi xizmati hozircha ulanmagan.</p></div><button className="copy-button" onClick={() => { navigator.clipboard?.writeText('https://t.me/starnex_app'); flash('Bot havolasi nusxalandi'); }}><Copy size={17}/></button></div></section>}

    {tab === 'Tarix' && <section className="page-content"><PageTitle title="Buyurtmalar tarixi" subtitle="Barcha buyurtmalaringiz bir joyda"/><div className="history-filter"><span>Barcha buyurtmalar</span><span className="count-pill">{orders.length}</span></div>{orders.length === 0 ? <div className="empty-state"><div className="empty-icon"><History size={30}/></div><strong>Hozircha buyurtmalar yo'q</strong><p>Telegram Stars xarid qilganingizdan so'ng buyurtmalar shu yerda ko'rinadi.</p><button className="primary-button" onClick={() => setTab('Do\'kon')}>Do'konga o'tish <ArrowRight size={17}/></button></div> : <div className="order-list">{orders.map(order=><article className="order-card" key={order.id}><div className="order-card-top"><div className="order-stars"><Stars size={23}/><strong>{order.kind==='balance'?'Balansni to‘ldirish':`${order.quantity} Stars`}</strong></div><span className="status-pill">{order.paymentStatus === 'confirmed' ? 'To‘lov tasdiqlandi' : order.status}</span></div><div className="order-meta"><span>{order.kind==='balance'?'Balans hisobiga':order.username ? '@'+order.username : 'Telegram username'}</span><span>{order.date}</span></div><div className="order-bottom"><code>{order.id}</code><strong>{money(order.paymentAmount ?? order.total)}</strong></div></article>)}</div>}</section>}

    <nav className="bottom-nav">{([{ name: 'Do\'kon' as Tab, icon: ShoppingBag }, { name: 'Reyting' as Tab, icon: Trophy }, { name: 'Bonuslar' as Tab, icon: Gift }, { name: 'Tarix' as Tab, icon: Clock3 }]).map(({name,icon:Icon})=><button key={name} className={tab===name?'active':''} onClick={()=>{haptic();setTab(name)}}><Icon size={21}/><span>{name}</span></button>)}</nav>
    <footer className="footer">@starnex_uz <span>· TELEGRAM STARS</span></footer>

    {notice && <div className="toast"><Info size={17}/>{notice}<button onClick={()=>setNotice('')}><X size={15}/></button></div>}

    {modal && <div className="modal-backdrop" onClick={()=>setModal(null)}><section className={`modal ${modal==='buy'?'buy-modal':''}`} onClick={e=>e.stopPropagation()}><div className="modal-handle"/><div className="modal-header"><div><span className="eyebrow">STARNEX</span><h2>{modal==='buy'?(step===1?'Stars miqdorini tanlang':step===2?'Telegram username':step===3?'Buyurtmani tasdiqlang':'To‘lov kutilmoqda'):modal==='topup'?'Balansni to‘ldirish':modal==='profile'?'Profil':'Yordam markazi'}</h2></div><button className="icon-button" onClick={()=>setModal(null)}><X size={20}/></button></div>
      {modal==='buy' && <>
        {step===1 && <><label className="field-label" htmlFor="quantity">Stars miqdori</label><div className="quantity-input"><input id="quantity" type="number" min={minStars} max={maxStars} step="1" value={quantity} onChange={e=>setQuantity(e.target.value===''?0:Number(e.target.value))}/><span>⭐ Stars</span></div><div className="form-hint">{minStars.toLocaleString('ru-RU')} dan {maxStars.toLocaleString('ru-RU')} gacha butun son kiriting</div><div className="preset-grid">{[50,100,250,500,1000].map(n=><button className={quantity===n?'selected':''} key={n} onClick={()=>setQuantity(n)}>{n.toLocaleString('ru-RU')}</button>)}</div><div className="price-summary"><span>Jami</span><strong>{money(total)}</strong></div><div className="service-note"><Info size={17}/><span>To'lov va Stars yetkazib berish xizmatlari hozircha ulanmagan.</span></div><button className="primary-button" disabled={!Number.isInteger(quantity)||quantity<minStars||quantity>maxStars} onClick={()=>setStep(2)}>Davom etish <ArrowRight size={18}/></button></>}
        {step===2 && <><label className="field-label" htmlFor="username">Telegram username</label><div className="username-input"><span>@</span><input id="username" placeholder="username" value={username} onChange={e=>setUsername(e.target.value.replace(/^@/, '').replace(/[^a-zA-Z0-9_]/g,''))}/></div><div className="form-hint">Stars yuboriladigan akkaunt nomi (masalan, @username)</div><div className="price-summary"><span>{quantity} Stars</span><strong>{money(total)}</strong></div><div className="modal-actions"><button className="back-button" onClick={()=>setStep(1)}><ArrowLeft size={17}/> Orqaga</button><button className="primary-button" disabled={username.length<5} onClick={()=>setStep(3)}>Davom etish <ArrowRight size={18}/></button></div></>}
        {step===3 && <><div className="review-list"><div><span>Telegram username</span><strong>@{username}</strong></div><div><span>Stars miqdori</span><strong>{quantity} ⭐</strong></div><div><span>1 ta Star narxi</span><strong>{money(pricePerStar)}</strong></div><div className="review-total"><span>Asosiy summa</span><strong>{money(total)}</strong></div></div><div className="service-note warning"><Info size={17}/><span>{humoPaymentCard ? 'Buyurtma uchun alohida to‘lov summasi ajratiladi. Humo xabarini @starnex_app botiga forward qilgach tekshiriladi.' : 'Qabul qiluvchi HUMO karta raqami hali sozlanmagan. Buyurtma berishdan oldin NEXT_PUBLIC_HUMO_PAYMENT_CARD qiymatini .env.local fayliga kiriting.'}</span></div><div className="modal-actions"><button className="back-button" onClick={()=>setStep(2)}><ArrowLeft size={17}/> Orqaga</button><button className="primary-button" disabled={creatingOrder||!humoPaymentCard} onClick={completeOrder}>{creatingOrder?'Buyurtma yaratilmoqda…':'Buyurtma yaratish'}</button></div></>}
        {step===4 && paymentOrder && <><div className="payment-confirmation"><span className="eyebrow">TO‘LOV SUMMASI</span><strong>{money(paymentOrder.paymentAmount ?? paymentOrder.total)}</strong><p>Aynan shu summani HUMO kartaga o‘tkazing. Keyin @HUMOcardbot yuborgan kirim xabarini @starnex_app botiga forward qiling — bot summani tekshiradi.</p>{humoPaymentCard ? <div className="payment-card-number"><span>HUMO karta</span><strong>{humoPaymentCard}</strong><button className="copy-button" onClick={()=>{navigator.clipboard?.writeText(humoPaymentCard);flash('Karta raqami nusxalandi')}}><Copy size={16}/></button></div> : <div className="service-note warning"><Info size={17}/> Qabul qiluvchi karta raqami hali sozlanmagan. To‘lov yubormang.</div>}{paymentOrder.paymentStatus==='confirmed'&&<div className="service-note"><Check size={18}/> To‘lov tasdiqlandi</div>}</div><div className="modal-actions"><button className="primary-button" onClick={()=>{setModal(null);setTab('Tarix')}}>Buyurtma holatini ko‘rish <ArrowRight size={17}/></button></div></>}
      </>}
      {modal==='topup' && topupStep===1 && <><label className="field-label" htmlFor="topup">Summa (so'm)</label><div className="quantity-input"><input id="topup" type="number" min="10000" max="10000000" step="1" value={topup} onChange={e=>setTopup(e.target.value)}/><span>so'm</span></div><div className="form-hint">Kamida 10 000 so'm</div><div className="preset-grid">{[10000,20000,30000,50000,75000,100000].map(n=><button className={Number(topup)===n?'selected':''} key={n} onClick={()=>setTopup(String(n))}>{n.toLocaleString('ru-RU')}</button>)}</div><button className="primary-button" disabled={creatingTopup||!humoPaymentCard} onClick={createTopup}>{creatingTopup?'Tayyorlanmoqda…':'Davom etish'} <ArrowRight size={18}/></button>{!humoPaymentCard&&<div className="form-hint">To‘lov kartasi sozlanmagan.</div>}</>}
      {modal==='topup' && topupStep===2 && topupOrder && <><div className="payment-confirmation"><span className="eyebrow">1. AYNAN SHU SUMMANI O‘TKAZING</span><strong>{money(topupOrder.paymentAmount||0)}</strong><p>Yaxlitlamang. To‘lovdan keyin @HUMOcardbot yuborgan kirim xabarini @starnex_app botiga forward qiling.</p><div className="payment-card-number"><span>2. Kartaga o‘tkazing{topupOrder.cardName?` · ${topupOrder.cardName}`:''}</span><strong>{topupOrder.card}</strong><button className="copy-button" onClick={()=>{navigator.clipboard?.writeText(topupOrder.card);flash('Karta raqami nusxalandi')}}><Copy size={16}/></button></div>{topupOrder.clickUrl?<a className="primary-button" href={topupOrder.clickUrl} target="_blank" rel="noreferrer">🔵 Click orqali to‘lash</a>:<div className="form-hint">Click to‘lovi ulanmagan. Hozir kartadan o‘tkazishingiz mumkin.</div>}<div className={`service-note${topupOrder.paymentStatus==='confirmed'?' success-pop':''}`}><Info size={17}/><span>{topupOrder.paymentStatus==='confirmed'?`🎉 To‘lov tasdiqlandi! Balansga ${money(topupOrder.total)} qo‘shildi.`:`Balansga ${money(topupOrder.total)} tushadi. Humo xabarini botga forward qilgach tasdiqlanadi.`}</span></div></div><button className="primary-button" onClick={()=>{setModal(null);setTab('Tarix')}}>Holatni ko‘rish <ArrowRight size={17}/></button></>}
      {modal==='profile' && <><div className="profile-panel"><UserAvatar identity={telegramIdentity} large/><div><span>Telegram akkaunt</span><strong>{profileName}</strong><small>{telegramAuth==='verified'?'Telegram orqali tasdiqlandi':telegramAuth==='checking'?'Telegram tasdiqlanmoqda…':telegramAuth==='failed'?'Telegram tasdiqlanmadi':'Akkaunt ma’lumoti mavjud emas'}</small></div></div><div className="profile-menu"><button onClick={()=>{setModal(null);setTab('Tarix')}}><History/>Buyurtmalar tarixi<ChevronRight/></button><button onClick={()=>flash('Til sozlamasi: o‘zbek tili')}><Languages/>Til sozlamalari<ChevronRight/></button><button onClick={()=>flash('Hisob sozlamalari hozircha ulanmagan')}><ShieldCheck/>Xavfsizlik va maxfiylik<ChevronRight/></button></div></>}
      {modal==='help' && <><div className="help-box"><span className="help-star">⭐</span><div><strong>Telegram Stars nima?</strong><p>Stars — Telegram ichidagi raqamli mahsulotlar, bot va mini applarda ishlatiladigan virtual valyuta.</p></div></div><div className="help-box"><Zap/><div><strong>Qanday buyurtma beraman?</strong><p>Miqdorni tanlang va username kiriting. Buyurtma ma’lumoti hozircha shu qurilmadagi tarixda saqlanadi.</p></div></div><div className="service-note warning"><Info size={17}/><span>Haqiqiy to‘lov va Stars yetkazib berish xizmati ulanmagan.</span></div><button className="primary-button" onClick={()=>setModal(null)}>Tushundim <Check size={18}/></button></>}
    </section></div>}
  </main>;
}

function PageTitle({title,subtitle}:{title:string;subtitle:string}) { return <div className="page-title"><div><span className="eyebrow">STARNEX</span><h1>{title}</h1><p>{subtitle}</p></div><div className="page-title-icon"><Trophy size={22}/></div></div>; }
