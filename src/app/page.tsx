'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, ChevronRight, CircleHelp, Clock3, Copy, CreditCard, Gift as GiftIcon, Headphones, History, Info, Menu, Pencil, Plus, ShieldCheck, ShoppingBag, Snowflake, Star, TicketPercent, Trophy, UserRound, Wallet, X, Zap } from 'lucide-react';
import { api, formatDate, money, statusLabel, type Order } from './client';
import { giftsOnSale, itemLabel, orderLabel, type Gift, type GiftSize } from './gifts';
import { supportName, supportUrl } from './support';
import { Celebration, CountUp, PayTimer, useParties, type Credit } from './celebrate';
import { NewYearGreeting, Snow, useFestive } from './festive';

const presets = [50, 75, 100, 180, 250, 350, 500, 750, 1000];
type Recipient = { username: string; status: 'found' | 'missing' | 'unknown'; name?: string; photo?: string | null };

/** Shows whose account the Stars will go to, before any money is paid. */
function RecipientCheck({ username, complete, wrong, checked }: { username: string; complete: boolean; wrong: boolean; checked: Recipient | null }) {
  const [broken, setBroken] = useState('');
  if (!username) return null;
  if (wrong) return <div className="recipient-check wrong" role="alert"><X size={18}/><div><strong>To‘g‘ri username kiriting</strong><small>Telegram’da bunday foydalanuvchi yo‘q</small></div></div>;
  if (!complete) return <div className="recipient-check hint"><Info size={18}/><small>Username kamida 4 ta belgidan iborat</small></div>;
  if (!checked) return <div className="recipient-check" role="status"><span className="recipient-photo loading"/><div><strong>Tekshirilmoqda…</strong><small>@{username}</small></div></div>;
  if (checked.status !== 'found') return <div className="recipient-check hint" role="status"><Info size={18}/><small>Hozir tekshirib bo‘lmadi. Username to‘g‘riligiga ishonch hosil qiling.</small></div>;
  const photo = checked.photo && broken !== checked.photo ? checked.photo : null;
  return <div className="recipient-check right" role="status" key={checked.username}>{photo ? <img className="recipient-photo" src={photo} alt="" referrerPolicy="no-referrer" onError={() => setBroken(photo)}/> : <span className="recipient-photo">{(checked.name || username).slice(0, 1).toUpperCase()}</span>}
    <div><strong>{checked.name}</strong><small>@{checked.username}</small></div><span className="recipient-ok"><Check size={15}/></span></div>;
}

type Identity = { telegramId: number; username: string | null; firstName: string | null; photoUrl: string | null };
type Tab = 'Do\'kon' | 'Reyting' | 'Bonuslar' | 'Tarix';
type Modal = 'buy' | 'topup' | 'pay' | 'profile' | 'help' | null;
type Account = { balance: number; orders: Order[]; credits: Credit[]; join: { title: string; url: string } | null; card: string | null; cardName: string; isAdmin: boolean };
const medals = ['🥇', '🥈', '🥉'];
type Config = { pricePerStar: number; minStars: number; maxStars: number; cashbackPercent: number; weeklyPrizes: number[]; gifts: Record<GiftSize, number> | null; paymentsReady: boolean };
type Leaderboard = { endsAt: string; leaders: Array<{ name: string; stars: number; isMe: boolean }> };

function Stars({ size = 26 }: { size?: number }) {
  return <svg className="star-art" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="star-fill" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ffe27a"/><stop offset=".5" stopColor="#ffbf35"/><stop offset="1" stopColor="#ff9416"/></linearGradient></defs><path d="M24 4.5l5.9 12.3 13.4 1.8-9.8 9.4 2.4 13.4L24 35l-11.9 6.4 2.4-13.4-9.8-9.4 13.4-1.8z" fill="url(#star-fill)" stroke="#e07f10" strokeWidth="2.4" strokeLinejoin="round"/><path d="M23 11l-3.7 8.2-8.6 1.3" fill="none" stroke="#fff6cf" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" opacity=".85"/></svg>;
}
const starCount = (quantity: number) => quantity < 75 ? 1 : quantity < 150 ? 2 : quantity < 350 ? 3 : 4;
const cleanUsername = (value: string) => value.replace(/^(https?:\/\/)?t\.me\//, '').replace(/[^a-zA-Z0-9_]/g, '');
function UserAvatar({ identity, large = false }: { identity: Identity | null; large?: boolean }) {
  const style = identity?.photoUrl ? { backgroundImage: `url(${JSON.stringify(identity.photoUrl)})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined;
  return <div className={`avatar${large ? ' large' : ''}`} style={style}>{identity?.photoUrl ? null : <UserRound size={large ? 27 : 23}/>}</div>;
}
function timeLeft(endsAt: string) {
  const hours = Math.max(0, Math.floor((Date.parse(endsAt) - Date.now()) / 3_600_000));
  return `${Math.floor(hours / 24)} kun ${hours % 24} soat`;
}

export default function Home() {
  const [tab, setTab] = useState<Tab>('Do\'kon');
  const [modal, setModal] = useState<Modal>(null);
  const [editing, setEditing] = useState(false);
  const [custom, setCustom] = useState('');
  const { year, snow, toggleSnow } = useFestive();
  const [quantity, setQuantity] = useState(50);
  const [gift, setGift] = useState<Gift | null>(null);
  const [username, setUsername] = useState('');
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [method, setMethod] = useState<'card' | 'balance'>('card');
  const [topup, setTopup] = useState('10000');
  const [payOrderId, setPayOrderId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [config, setConfig] = useState<Config | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [authError, setAuthError] = useState('');

  const { party, next } = useParties(account?.orders, account?.credits, identity?.telegramId);
  const [greet, setGreet] = useState(true);
  const [gain, setGain] = useState(0);
  // Money news matters more than the greeting, so it does not wait for it.
  useEffect(() => { if (party) setGreet(false); }, [party]);
  const closeParty = useCallback(() => {
    next();
    setModal(current => current === 'pay' ? null : current);
    if (party?.kind === 'topup') { setTab('Do\'kon'); setGain(party.amount); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  }, [party, next]);
  useEffect(() => {
    if (!gain) return;
    const timer = window.setTimeout(() => setGain(0), 2600);
    return () => window.clearTimeout(timer);
  }, [gain]);

  const flash = useCallback((text: string) => setNotice(text), []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const loadConfig = useCallback(() => api<Config>('/api/config').then(setConfig).catch(error => flash(error.message)), [flash]);
  const refresh = useCallback(async () => {
    try { setAccount(await api<Account>('/api/me')); setAuthError(''); }
    catch (error) { setAuthError(error instanceof Error ? error.message : 'Xatolik'); }
  }, []);

  useEffect(() => {
    void loadConfig();
    const webApp = window.Telegram?.WebApp;
    if (!webApp?.initData) { setAuthError('Telegram botidan oching'); return; }
    webApp.ready?.(); webApp.expand?.();
    const user = webApp.initDataUnsafe?.user;
    if (user) setIdentity({ telegramId: user.id, username: user.username ?? null, firstName: user.first_name ?? null, photoUrl: user.photo_url ?? null });
    void refresh();
    api<Leaderboard>('/api/leaderboard').then(setBoard).catch(() => {});
    api<{ user: Identity }>('/api/telegram/auth', { initData: webApp.initData }).then(data => setIdentity(data.user)).catch(() => {});
  }, [refresh, loadConfig]);

  // Balance and prices may have changed while the app was in the background.
  useEffect(() => {
    const look = () => { if (!document.hidden && window.Telegram?.WebApp?.initData) { void refresh(); void loadConfig(); } };
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [refresh, loadConfig]);

  useEffect(() => { if (tab === 'Reyting' && window.Telegram?.WebApp?.initData) api<Leaderboard>('/api/leaderboard').then(setBoard).catch(() => {}); }, [tab]);

  // While something is in progress, keep its state fresh.
  const hasOpenOrders = Boolean(account?.orders.some(order => order.status === 'awaiting_payment' || order.status === 'paid'));
  // Automatic delivery takes seconds; an old paid order waits for the admin instead.
  const isArriving = Boolean(account?.orders.some(order => order.status === 'paid' && order.kind !== 'gift' && Date.now() - Date.parse(order.createdAt) < 45 * 60_000));
  useEffect(() => {
    if (!hasOpenOrders) return;
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, isArriving ? 2000 : 5000);
    return () => window.clearInterval(timer);
  }, [hasOpenOrders, isArriving, refresh]);

  useEffect(() => {
    const button = window.Telegram?.WebApp?.BackButton;
    const back = () => { if (modal) setModal(null); else setTab('Do\'kon'); };
    if (modal || tab !== 'Do\'kon') { button?.show?.(); button?.onClick?.(back); } else button?.hide?.();
    return () => button?.offClick?.(back);
  }, [modal, tab]);

  const price = config?.pricePerStar ?? 0;
  const minStars = config?.minStars ?? 50;
  const maxStars = config?.maxStars ?? 10_000;
  const prizes = config?.weeklyPrizes ?? [], hasPrizes = prizes.some(Boolean);
  const balance = account?.balance ?? 0;
  const orders = account?.orders ?? [];
  const giftPrice = (item: Gift) => config?.gifts?.[item.stars] ?? 0;
  const total = gift ? giftPrice(gift) : quantity * price;
  const payOrder = orders.find(order => order.id === payOrderId) ?? null;
  const ready = Boolean(account && config?.paymentsReady);
  const profileName = identity?.username ? `@${identity.username}` : identity?.firstName || authError || 'Profil yuklanmoqda';
  const usernameOk = /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(username);
  useEffect(() => {
    if (!usernameOk) return;
    let current = true;
    // Waits for a pause in typing, so that half a username is not looked up.
    const timer = window.setTimeout(() => {
      api<Omit<Recipient, 'username'>>(`/api/recipient?username=${username}`).catch(() => ({ status: 'unknown' as const }))
        .then(result => { if (current) setRecipient({ ...result, username }); });
    }, 450);
    return () => { current = false; window.clearTimeout(timer); };
  }, [username, usernameOk]);
  const checked = usernameOk && recipient?.username === username ? recipient : null;
  const usernameWrong = checked?.status === 'missing' || /^[^A-Za-z]/.test(username);
  const topupAmount = Number(topup);
  const quantityOk = (n: number) => Number.isInteger(n) && n >= minStars && n <= maxStars;
  const customAmount = Number(custom);
  // The balance may stop being enough while the amount is edited.
  const payMethod = method === 'balance' && balance >= total ? 'balance' : 'card';

  const start = (next: 'buy' | 'topup', amount?: number, item: Gift | null = null) => {
    if (!ready) return flash(authError || (config && !config.paymentsReady ? 'Do‘kon hozircha buyurtma qabul qilmayapti.' : 'Yuklanmoqda, biroz kuting.'));
    if (next === 'buy') { const n = amount ?? minStars; setQuantity(n); setGift(item); setUsername(''); setMethod(balance >= (item ? giftPrice(item) : n * price) ? 'balance' : 'card'); setEditing(false); }
    else setTopup('10000');
    setModal(next);
  };
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try { await work(); } catch (error) { flash(error instanceof Error ? error.message : 'Xatolik yuz berdi.'); } finally { setBusy(false); }
  };
  const submit = (body: unknown) => run(async () => {
    const { order } = await api<{ order: Order }>('/api/orders', body).catch(error => { void loadConfig(); void refresh(); throw error; });
    setAccount(current => current && { ...current, orders: [order, ...current.orders] });
    setPayOrderId(order.id); setModal('pay');
    void refresh();
  });
  const act = (id: string, action: 'claim' | 'cancel') => run(async () => {
    await api(`/api/orders/${id}`, { action });
    await refresh();
    if (action === 'cancel') setModal(null);
    flash(action === 'cancel' ? 'Buyurtma bekor qilindi.' : 'Xabar yuborildi. To‘lov tekshirilmoqda.');
  });
  const copy = (text: string, message: string) => { navigator.clipboard.writeText(text).then(() => flash(message)).catch(() => flash('Nusxalab bo‘lmadi.')); };
  const openLink = (url: string) => {
    const webApp = window.Telegram?.WebApp;
    if (!webApp?.openTelegramLink || !webApp.initData) { window.open(url, '_blank', 'noopener'); return; }
    // On phones Telegram obeys only the address it opened first, the waiting page in splash/, and ignores the shop's
    // commands. An ordinary link to t.me works from any address.
    if (/^(ios|android)/.test(webApp.platform ?? '')) { window.location.href = url; return; }
    webApp.openTelegramLink(url);
    // On a computer the chat opens behind this window, so the window has to go or nothing seems to happen.
    window.setTimeout(() => webApp.close?.(), 500);
  };
  const openChannel = (url: string) => { openLink(url); void api('/api/join', {}).catch(() => {}); };
  const openSupport = (orderId?: string) => openLink(supportUrl(orderId));
  const checkJoined = () => run(async () => {
    const fresh = await api<Account>('/api/me');
    setAccount(fresh);
    flash(fresh.join ? 'Hali obuna bo‘lmadingiz. Kanalga qo‘shilib, qayta bosing.' : 'Rahmat! Endi xarid qilishingiz mumkin.');
  });

  const modalTitle = modal === 'buy' ? (gift ? 'Sovg‘a yuborish' : 'Stars xarid qilish')
    : modal === 'topup' ? 'Balansni to‘ldirish' : modal === 'pay' ? (payOrder ? statusLabel(payOrder) : 'Buyurtma') : modal === 'profile' ? 'Profil' : 'Yordam markazi';

  return <main className="app-shell">
    {snow && <Snow paused={modal !== null || party !== null}/>}
    {party && <Celebration key={party.id} party={party} star={<Stars size={64}/>} onClose={closeParty}/>}
    {year && greet && <NewYearGreeting year={year} name={identity?.firstName ?? null}/>}
    <header className="home-header"><button className="home-user" onClick={() => setModal('profile')} aria-label="Profil"><UserAvatar identity={identity}/><span className="welcome-copy"><span>{year ? '🎄 Yangi yilingiz bilan' : 'Xush kelibsiz'}</span><strong>{identity?.firstName || profileName}</strong></span></button><div className="top-actions">{account?.isAdmin && <a className="icon-button admin-shortcut" href="/admin" aria-label="Admin panel"><Menu size={18}/></a>}<button className={`icon-button snow-toggle${snow ? ' on' : ''}`} onClick={toggleSnow} aria-label="Qor rejimi" aria-pressed={snow}><Snowflake size={19}/></button><button className="icon-button" onClick={() => setModal('help')} aria-label="Yordam"><Headphones size={19}/></button></div></header>

    {tab === 'Do\'kon' && <>
      {config && !config.paymentsReady && <div className="service-note warning"><Info size={17}/><span>Do‘kon hozircha buyurtma qabul qilmayapti.</span></div>}
      <section className={`balance-card${gain ? ' gained' : ''}`}><div className="balance-star"><Star size={122} fill="currentColor" strokeWidth={1}/></div><div className="balance-top"><span><Wallet size={17}/> BALANS</span>{Boolean(config?.cashbackPercent) && <button className="cashback" onClick={() => setTab('Bonuslar')}>Keshbek {config?.cashbackPercent}% <ChevronRight size={15}/></button>}</div><div className="balance-bottom"><div className="balance-amount"><CountUp value={balance} hold={party !== null}/> <small>so'm</small>{gain > 0 && <span className="gain">+{money(gain)}</span>}</div><button className="primary-button" onClick={() => start('topup')}><Plus size={20}/> To‘ldirish</button></div></section>
      {hasPrizes && <button className="weekly-card" onClick={() => setTab('Reyting')}><span className="weekly-icon">🏆</span><div><strong>Haftalik bonus: {money(Math.max(...prizes))} gacha</strong><span>{board ? `Tugashiga ${timeLeft(board.endsAt)}` : 'Xarid qiling — reytingga kiring'}</span></div><ChevronRight className="weekly-arrow"/></button>}
      {config?.gifts && <button className="weekly-card" onClick={() => document.getElementById('gifts')?.scrollIntoView({ behavior: 'smooth' })}><img className="weekly-gift" src="/gifts/angel-bear.webp" alt="" width={42} height={42}/><div><strong>Do‘stingizga sovg‘a yuboring</strong><span>Yurakcha, atirgul, ayiqcha: {money(Math.min(...Object.values(config.gifts)))}dan</span></div><ChevronRight className="weekly-arrow"/></button>}
      <section className="section-heading"><div><h1>Telegram Stars</h1>{config && <span>1 Star = {money(price)}</span>}</div><button className="text-link" onClick={() => setModal('help')}>Stars nima uchun kerak? <CircleHelp size={16}/></button></section>
      {!config && <div className="product-list" aria-label="Yuklanmoqda">{[0, 1, 2, 3].map(n => <div className="product-row skeleton" key={n}><i/><b/><em/></div>)}</div>}
      {config && <div className="product-list">{presets.filter(quantityOk).map((n, i) => <button className={`product-row${n === 250 ? ' popular' : ''}`} key={n} style={{ animationDelay: `${i * 45}ms` }} onClick={() => start('buy', n)}><div className={`stars-art count-${starCount(n)}`}>{Array.from({ length: starCount(n) }, (_, star) => <Stars key={star} size={starCount(n) === 4 ? 26 : 32}/>)}</div><div className="product-info"><strong>{n.toLocaleString('ru-RU')}</strong><span>Stars{n === 250 && <em className="popular-tag">Ommabop</em>}</span></div><span className="price-chip">{money(n * price)}</span></button>)}</div>}
      {config && <form className="custom-amount" onSubmit={event => { event.preventDefault(); if (quantityOk(customAmount)) start('buy', customAmount); }}><label htmlFor="custom">Boshqa miqdor ({minStars.toLocaleString('ru-RU')}–{maxStars.toLocaleString('ru-RU')})</label><div><span className="custom-field"><Stars size={22}/><input id="custom" type="number" inputMode="numeric" step="1" placeholder="Masalan, 300" value={custom} onChange={event => setCustom(event.target.value)}/></span><button className={quantityOk(customAmount) ? 'ready' : ''} disabled={!quantityOk(customAmount)}>Olish</button></div>{custom !== '' && <small className={quantityOk(customAmount) ? 'ok' : ''}>{quantityOk(customAmount) ? `Narxi: ${money(customAmount * price)}` : `${minStars.toLocaleString('ru-RU')} dan ${maxStars.toLocaleString('ru-RU')} gacha butun son kiriting`}</small>}</form>}
      {config?.gifts && <><section className="section-heading" id="gifts"><div><h1>Sovg‘alar</h1><span>Do‘stingizning Telegram profiliga boradi</span></div></section>
        <div className="gift-grid">{giftsOnSale.map(item => <button className="gift-card" key={item.id} onClick={() => start('buy', undefined, item)}><img className="gift-art" src={`/gifts/${item.id}.webp`} alt="" width={76} height={76} loading="lazy"/><strong>{item.name}</strong><span className="price-chip">{money(giftPrice(item))}</span></button>)}</div></>}
      <section className="benefits"><div><Zap/><strong>Tez yetkazish</strong></div><div><ShieldCheck/><strong>Ishonchli</strong></div><div><TicketPercent/><strong>Arzon narx</strong></div></section>
    </>}

    {tab === 'Reyting' && <section className="page-content"><PageTitle title="Haftalik reyting" subtitle="Shu hafta eng ko‘p Stars olgan xaridorlar"/>
      {hasPrizes && <div className="hero-panel ranking-hero"><Trophy size={48}/><strong>Hafta yakunidagi bonuslar</strong><div className="prizes">{prizes.map((prize, i) => prize > 0 && <div key={i}><b>{medals[i]}</b><em>{money(prize)}</em></div>)}</div><span>{board ? `Tugashiga ${timeLeft(board.endsAt)}` : 'Reyting har hafta yangilanadi'}</span></div>}
      {board?.leaders.length ? <div className="order-list">{board.leaders.map((leader, i) => <article className="order-card" key={i}><div className="order-card-top"><div className="order-stars"><strong>{medals[i] ?? `${i + 1}.`} {leader.name}{leader.isMe ? ' (siz)' : ''}</strong></div><strong>{leader.stars.toLocaleString('ru-RU')} ⭐</strong></div></article>)}</div>
        : <div className="empty-state ranking-empty"><div className="empty-icon"><Trophy size={28}/></div><strong>Bu hafta hali xaridlar yo‘q</strong><p>Birinchi bo‘lib Stars xarid qiling va reytingni boshlang.</p></div>}</section>}

    {tab === 'Bonuslar' && <section className="page-content"><PageTitle title="Bonuslar" subtitle="Xaridlaringiz uchun qo'shimcha imkoniyatlar"/>
      {config?.cashbackPercent ? <div className="hero-panel bonus-hero"><GiftIcon size={43}/><strong>Har bir xariddan {config.cashbackPercent}% keshbek</strong><span>Stars yetkazilgach balansingizga tushadi</span></div> : null}
      {hasPrizes ? <div className="list-card bonus-detail"><div className="bonus-icon"><TicketPercent/></div><div><strong>Haftalik top-3</strong><p>Hafta yakunida eng ko‘p Stars olganlarga: {prizes.map((prize, i) => prize && `${i + 1}-o‘rin ${money(prize)}`).filter(Boolean).join(', ')}.</p></div><span className="green-label">Faol</span></div> : null}
      {!config?.cashbackPercent && !hasPrizes && <div className="empty-state"><strong>Hozircha bonuslar yo‘q</strong></div>}</section>}

    {tab === 'Tarix' && <section className="page-content"><PageTitle title="Buyurtmalar tarixi" subtitle="Oxirgi 50 ta buyurtmangiz"/><div className="history-filter"><span>Barcha buyurtmalar</span><span className="count-pill">{orders.length}</span></div>
      {orders.length === 0 ? <div className="empty-state"><div className="empty-icon"><History size={30}/></div><strong>{authError || 'Hozircha buyurtmalar yo‘q'}</strong><p>Telegram Stars xarid qilganingizdan so'ng buyurtmalar shu yerda ko'rinadi.</p><button className="primary-button" onClick={() => setTab('Do\'kon')}>Do'konga o'tish <ArrowRight size={17}/></button></div>
        : <div className="order-list">{orders.map(order => <article className="order-card" key={order.id} role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => { setPayOrderId(order.id); setModal('pay'); }} onKeyDown={event => { if (event.key === 'Enter') { setPayOrderId(order.id); setModal('pay'); } }}><div className="order-card-top"><div className="order-stars">{order.kind === 'gift' ? <strong>{itemLabel(order)}</strong> : <><Stars size={23}/><strong>{order.kind === 'balance' ? 'Balansni to‘ldirish' : `${order.quantity} Stars`}</strong></>}</div><span className="status-pill">{statusLabel(order)}</span></div><div className="order-meta"><span>{order.kind === 'balance' ? 'Balans hisobiga' : `@${order.recipient}`}</span><span>{formatDate(order.createdAt)}</span></div><div className="order-bottom"><code>{order.id.slice(0, 8)}</code><strong>{money(order.paymentAmount)}</strong></div></article>)}</div>}</section>}

    <nav className="bottom-nav">{([{ name: 'Do\'kon' as Tab, icon: ShoppingBag }, { name: 'Reyting' as Tab, icon: Trophy }, { name: 'Bonuslar' as Tab, icon: GiftIcon }, { name: 'Tarix' as Tab, icon: Clock3 }]).map(({ name, icon: Icon }) => <button key={name} className={tab === name ? 'active' : ''} onClick={() => { window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.(); setTab(name); }}><Icon size={21}/><span>{name}</span></button>)}</nav>
    <footer className="footer">@{supportName} <span>· TELEGRAM STARS</span></footer>

    {notice && <div className="toast" role="status"><Info size={17}/>{notice}<button onClick={() => setNotice('')} aria-label="Yopish"><X size={15}/></button></div>}

    {account?.join && !modal && !party && <div className="modal-backdrop"><section className="modal join-gate" role="dialog" aria-modal="true" aria-label="Kanalga obuna"><span className="join-icon">📢</span><h2>Kanalimizga obuna bo‘ling</h2><p>Xarid qilish uchun <b>{account.join.title}</b> kanaliga qo‘shiling. Har bir sotuv o‘sha yerda chiqadi.</p>
      <button className="primary-button shine" onClick={() => openChannel(account.join!.url)}>Kanalga o‘tish <ArrowRight size={18}/></button><button className="back-button" disabled={busy} onClick={checkJoined}><Check size={16}/> {busy ? 'Tekshirilmoqda…' : 'Obuna bo‘ldim'}</button><button className="support-link" onClick={() => openSupport()}><Headphones size={15}/> Yordamga yozing</button></section></div>}

    {modal && <div className="modal-backdrop" onClick={() => setModal(null)}><section className={`modal ${modal === 'buy' ? 'buy-modal' : ''}`} role="dialog" aria-modal="true" aria-label={modalTitle} onClick={event => event.stopPropagation()}><div className="modal-handle"/><div className="modal-header">{modal === 'buy' ? <span/> : <div><span className="eyebrow">STARNEX</span><h2>{modalTitle}</h2></div>}<button className="icon-button" onClick={() => setModal(null)} aria-label="Yopish"><X size={20}/></button></div>
      {modal === 'buy' && <><div className="buy-hero">{gift ? <><img className="gift-art large" src={`/gifts/${gift.id}.webp`} alt="" width={132} height={132}/><h2>{gift.name}</h2><span>Telegram sovg‘asi</span></> : <><div className={`buy-stars count-${starCount(quantity)}`} key={starCount(quantity)}>{Array.from({ length: starCount(quantity) }, (_, star) => <Stars key={star} size={starCount(quantity) === 1 ? 92 : 68}/>)}</div>{editing
          ? <><label className="quantity-input"><input id="quantity" aria-label="Stars miqdori" autoFocus type="number" inputMode="numeric" min={minStars} max={maxStars} step="1" value={quantity || ''} onChange={event => setQuantity(Number(event.target.value))}/><span>Stars</span></label><div className="form-hint">{minStars.toLocaleString('ru-RU')} dan {maxStars.toLocaleString('ru-RU')} gacha butun son kiriting</div></>
          : <><h2>{quantity.toLocaleString('ru-RU')} Stars</h2><span>Telegram Stars</span></>}</>}</div>
        <label className="field-label" htmlFor="username">Kimga yuboramiz?</label><div className={`username-input${usernameWrong ? ' wrong' : checked?.status === 'found' ? ' right' : ''}`}><span>@</span><input id="username" placeholder="username" autoCapitalize="none" autoCorrect="off" autoComplete="off" value={username} onChange={event => setUsername(cleanUsername(event.target.value))}/>{identity?.username && <button onClick={() => setUsername(identity.username!)}>O‘zimga</button>}</div>
        <RecipientCheck username={username} complete={usernameOk} wrong={usernameWrong} checked={checked}/>
        {gift && <div className="service-note"><GiftIcon size={17}/><span>Sovg‘ani sizning o‘rningizga STARNEX yuboradi. Qabul qiluvchi yuborgan akkauntni ko‘radi, boshqalarga ismi ko‘rinmaydi.</span></div>}
        <span className="field-label">To‘lov usuli</span><div className="preset-grid pay-methods"><button className={payMethod === 'balance' ? 'selected' : ''} disabled={balance < total} onClick={() => setMethod('balance')}><Wallet size={16}/> Balans<small>{money(balance)}</small></button><button className={payMethod === 'card' ? 'selected' : ''} onClick={() => setMethod('card')}><CreditCard size={16}/> HUMO karta<small>O‘tkazma orqali</small></button></div>
        <div className="review-list"><div><span>Kimga</span><strong>{usernameOk ? `@${username}` : '—'}</strong></div><div className="review-total"><span>Narx</span><strong>{money(total)}</strong></div></div>
        <button className="primary-button shine" disabled={busy || (!gift && !quantityOk(quantity)) || !checked || checked.status === 'missing'} onClick={() => submit(gift ? { kind: 'gift', gift: gift.id, method: payMethod, recipient: username, unitPrice: total } : { kind: 'stars', method: payMethod, recipient: username, quantity, unitPrice: price })}>{busy ? 'Kuting…' : payMethod === 'balance' ? 'Balansdan to‘lash' : 'Buyurtma berish'} <ArrowRight size={18}/></button>
        {!gift && !editing && <button className="edit-amount" onClick={() => setEditing(true)}><Pencil size={16}/> Boshqa miqdor kiritish</button>}</>}
      {modal === 'topup' && <><label className="field-label" htmlFor="topup">Summa (so'm)</label><div className="quantity-input"><input id="topup" type="number" inputMode="numeric" min="10000" max="10000000" step="1" value={topup} onChange={event => setTopup(event.target.value)}/><span>so'm</span></div><div className="form-hint">10 000 dan 10 000 000 so'mgacha</div><div className="preset-grid">{[10000, 20000, 30000, 50000, 75000, 100000].map(n => <button className={topupAmount === n ? 'selected' : ''} key={n} onClick={() => setTopup(String(n))}>{n.toLocaleString('ru-RU')}</button>)}</div><button className="primary-button" disabled={busy || !Number.isInteger(topupAmount) || topupAmount < 10_000 || topupAmount > 10_000_000} onClick={() => submit({ kind: 'balance', amount: topupAmount })}>{busy ? 'Kuting…' : 'Davom etish'} <ArrowRight size={18}/></button></>}
      {modal === 'pay' && payOrder && (payOrder.status === 'awaiting_payment' ? <><div className="payment-confirmation"><span className="eyebrow">AYNAN SHU SUMMANI O‘TKAZING</span><strong>{money(payOrder.paymentAmount)}</strong><button className="back-button" onClick={() => copy(String(payOrder.paymentAmount), 'Summa nusxalandi')}><Copy size={16}/> Summani nusxalash</button><p>Yaxlitlamang: to‘lov shu summa orqali taniladi. {formatDate(payOrder.expiresAt).slice(-5)} gacha to‘lang.</p><div className="payment-card-number"><span>HUMO karta{account?.cardName ? ` · ${account.cardName}` : ''}</span><strong>{account?.card}</strong><button className="copy-button" aria-label="Karta raqamini nusxalash" onClick={() => copy((account?.card || '').replace(/\D/g, ''), 'Karta raqami nusxalandi')}><Copy size={16}/></button></div>{!payOrder.claimedAt && <PayTimer order={payOrder}/>}{payOrder.claimedAt && <div className="service-note"><Clock3 size={17}/><span>To‘lovingiz tekshirilmoqda. Natija bot orqali keladi.</span></div>}</div>{!payOrder.claimedAt && <div className="modal-actions"><button className="back-button" disabled={busy} onClick={() => act(payOrder.id, 'cancel')}>Bekor qilish</button><button className="primary-button" disabled={busy} onClick={() => act(payOrder.id, 'claim')}>To‘lov qildim <Check size={18}/></button></div>}</>
        : <><div className="review-list"><div><span>Buyurtma</span><strong>{orderLabel(payOrder)}</strong></div><div><span>To‘lov</span><strong>{money(payOrder.paymentAmount)}</strong></div><div><span>Holati</span><strong>{statusLabel(payOrder)}</strong></div></div>
          {payOrder.status === 'paid' && <div className="service-note success-pop"><Check size={18}/><span>To‘lov qabul qilindi. {payOrder.kind === 'gift' ? 'Sovg‘a' : 'Stars'} yuborilgach bot xabar beradi.</span></div>}
          {payOrder.status === 'completed' && <div className="service-note success-pop"><Check size={18}/><span>{payOrder.kind === 'balance' ? `Balansingizga ${money(payOrder.total)} qo‘shildi.` : payOrder.kind === 'gift' ? 'Sovg‘a yetkazildi.' : 'Stars yetkazildi.'}</span></div>}
          {payOrder.status === 'expired' && <div className="service-note warning"><Info size={17}/><span>To‘lov vaqti tugadi, endi pul o‘tkazmang. {payOrder.claimedAt ? 'Yuborgan to‘lovingiz tekshirilmoqda.' : 'Agar pul o‘tkazgan bo‘lsangiz, xabar bering.'}</span></div>}
          {payOrder.status === 'expired' && !payOrder.claimedAt ? <button className="primary-button" disabled={busy} onClick={() => act(payOrder.id, 'claim')}>Pul o‘tkazganman</button> : <button className="primary-button" onClick={() => setModal(null)}>Yopish</button>}</>)}
      {modal === 'pay' && payOrder && <button className="support-link" onClick={() => openSupport(payOrder.id)}><Headphones size={15}/> Muammo bormi? Yordamga yozing</button>}
      {modal === 'profile' && <><div className="profile-panel"><UserAvatar identity={identity} large/><div><span>Telegram akkaunt</span><strong>{profileName}</strong><small>{account ? 'Telegram orqali tasdiqlandi' : authError || 'Telegram tasdiqlanmoqda…'}</small></div></div><div className="profile-menu"><button onClick={() => { setModal(null); setTab('Tarix'); }}><History/>Buyurtmalar tarixi<ChevronRight/></button><button onClick={() => openSupport()}><Headphones/>Yordam xizmati<ChevronRight/></button></div></>}
      {modal === 'help' && <><div className="help-box"><span className="help-star">⭐</span><div><strong>Telegram Stars nima?</strong><p>Stars — Telegram ichidagi raqamli mahsulotlar, bot va mini applarda ishlatiladigan virtual valyuta.</p></div></div><div className="help-box"><Zap/><div><strong>Qanday buyurtma beraman?</strong><p>Miqdor va username’ni kiriting, ko‘rsatilgan summani aynan o‘tkazing va “To‘lov qildim”ni bosing. Natija bot orqali keladi.</p></div></div><div className="help-box"><Headphones/><div><strong>Muammo bo‘ldimi?</strong><p>Qanday savol bo‘lsa ham @{supportName} ga yozing. To‘lov chekini ham yuborsangiz, tezroq hal bo‘ladi.</p></div></div><button className="primary-button" onClick={() => openSupport()}>Yordam xizmatiga yozish <Headphones size={18}/></button></>}
    </section></div>}
  </main>;
}

function PageTitle({ title, subtitle }: { title: string; subtitle: string }) { return <div className="page-title"><div><span className="eyebrow">STARNEX</span><h1>{title}</h1><p>{subtitle}</p></div><div className="page-title-icon"><Trophy size={22}/></div></div>; }
