'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronRight, Clock3, Copy, Gift as GiftIcon, Headphones, History, Info, Menu, Pencil, Plus, RotateCcw, ShieldCheck, ShoppingBag, Star, TicketPercent, Trophy, UserRound, Wallet, X, Zap, Snowflake } from 'lucide-react';
import { BankCard } from './bank-card';
import { api, formatDate, isPlanned, leastTopup, money, mostTopup, statusLabel, topupFor, type Order } from './client';
import { noteAllowed, noteIdeas, noteLength, orderLabel, sendTime, type Gift } from './gifts';
import { GiftTime } from './gift-time';
import type { PremiumPlan } from './premium';
import type { RentItem, RentMore, RentPage, RentTerms } from './rent';
import { HistoryPage, type Income, type Totals } from './history';
import { RentAgain, RentOrder, RentShelf, RentWait } from './rent-shelf';
import { Reviews, type ShopReviews } from './reviews';
import { PremiumArt, PremiumAsk, PremiumNews, PremiumShelf } from './premium-shelf';
import { GiftArt, GiftShelf, ShelfSwitch, StarShelf, Stars, starCount, type Shelf } from './shelf';
import { saleTime, saleOf, salePrice, type Loyal, type OwnSale, type Sale } from './sale';
import { premiumUrl, supportName, supportUrl } from './support';
import { Celebration, CountUp, DeliveryTrack, PayTimer, useParties, type Credit } from './celebrate';
import { Forest, Garland, NewYearCountdown, NewYearGreeting, Snow, useFestive, Welcome } from './festive';

const presets = [50, 75, 100, 180, 250, 350, 500, 750, 1000];
type Recipient = { username: string; status: 'found' | 'missing' | 'unknown' | 'premium'; premium: boolean; name?: string; photo?: string | null };

/** Shows whose account the Stars will go to, before any money is paid. */
function RecipientCheck({ username, own, premium, complete, wrong, checked }: { username: string; /** The buyer's own account. */ own: boolean; premium: boolean; complete: boolean; wrong: boolean; checked: Recipient | null }) {
  const [broken, setBroken] = useState('');
  if (!username) return null;
  if (wrong) return <div className="recipient-check wrong" role="alert"><X size={18}/><div><strong>To‘g‘ri username kiriting</strong><small>Telegram’da bunday foydalanuvchi yo‘q</small></div></div>;
  if (!complete) return <div className="recipient-check hint"><Info size={18}/><small>Username kamida 4 ta belgidan iborat</small></div>;
  if (!checked) return <div className="recipient-check" role="status"><span className="recipient-photo loading"/><div><strong>Tekshirilmoqda…</strong><small>@{username}</small></div></div>;
  if (checked.status === 'premium') return <div className="recipient-check has-premium" role="alert"><PremiumArt size={34}/><div><strong>{own ? 'Sizda Telegram Premium bor' : `@${username} da Telegram Premium bor`}</strong><small>{own ? 'Premiumingiz tugagach oling' : 'Uning Premium’i tugagach oling'}: Telegram muddati tugamasdan yangisini bermaydi.</small></div></div>;
  if (checked.status !== 'found' && premium) return <div className="recipient-check hint" role="status"><Info size={18}/><small>Hozir tekshirib bo‘lmadi, qayta urinyapmiz. Premium bor-yo‘qligini bilmasdan sota olmaymiz.</small></div>;
  if (checked.status !== 'found') return <div className="recipient-check hint" role="status"><Info size={18}/><small>Hozir tekshirib bo‘lmadi. Username to‘g‘riligiga ishonch hosil qiling.</small></div>;
  const photo = checked.photo && broken !== checked.photo ? checked.photo : null;
  return <div className="recipient-check right" role="status" key={checked.username}>{photo ? <img className="recipient-photo" src={photo} alt="" referrerPolicy="no-referrer" onError={() => setBroken(photo)}/> : <span className="recipient-photo">{(checked.name || username).slice(0, 1).toUpperCase()}</span>}
    <div><strong>{checked.name}</strong><small>@{checked.username}</small></div><span className="recipient-ok"><Check size={15}/></span></div>;
}

type Identity = { telegramId: number; username: string | null; firstName: string | null; photoUrl: string | null };
type Tab = 'Do‘kon' | 'Reyting' | 'Bonuslar' | 'Tarix';
type Modal = 'buy' | 'rent' | 'topup' | 'pay' | 'profile' | 'help' | null;
type Account = { /** What a regular customer gets. Null while the shop has no such thing. */ loyal: Loyal | null; /** Rentals are open to this customer. */ renting: boolean; /** Running rentals may get more days. */ extending: boolean; balance: number; orders: Order[]; credits: Credit[]; /** A sale only for this customer. */ own: OwnSale | null; income: Income[]; totals: Totals; /** Already bought in the limited sale: full prices from now on. */ saleUsed: boolean; join: { title: string; url: string } | null; referral: { /** So'm when the friend joins the channel, and when their first purchase is delivered. */ join: number; buy: number; /** Friends that count. */ most: number; link: string; invited: number; rewarded: number; earned: number } | null; card: string | null; cardName: string; isAdmin: boolean };
const medals = ['🥇', '🥈', '🥉'];
type Config = { pricePerStar: number; /** Before any sale. */ starList: number; sale: Sale | null; /** The sale for everybody, without the customer's own. */ general?: Sale | null; minStars: number; maxStars: number; cashbackPercent: number; /** The weekly ranking is shown. */ ranking: boolean; weeklyPrizes: number[]; gifts: Gift[]; /** A gift can be planned for an hour. */ giftTimes: boolean; premium: PremiumPlan[]; /** Premium has no price yet and is sold by the admin in a chat. */ premiumAsk: boolean; renting: boolean; /** The place for a promo code is shown. */ promo: boolean; reviews: ShopReviews | null; waitingPage: string | null; closed: string | null; paymentsReady: boolean };
type Leaderboard = { endsAt: string; leaders: Array<{ name: string; /** So'm put in this week. */ amount: number; isMe: boolean }> };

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
  const [tab, setTab] = useState<Tab>('Do‘kon');
  const [modal, setModal] = useState<Modal>(null);
  const [editing, setEditing] = useState(false);
  const [custom, setCustom] = useState('');
  const [quantity, setQuantity] = useState(50);
  const [gift, setGift] = useState<Gift | null>(null);
  const [plan, setPlan] = useState<PremiumPlan | null>(null);
  const [shelf, setShelf] = useState<Shelf>('stars');
  const [rents, setRents] = useState<RentPage | null>(null);
  /** `resume`: the shop was reloaded while the buyer confirmed in Telegram. */
  const [rent, setRent] = useState<{ item: RentItem; terms: RentTerms; resume: boolean; /** The running rental that gets more days. */ more?: { order: string; endsAt: string } } | null>(null);
  const [premiumSeen, setPremiumSeen] = useState(true);
  useEffect(() => { try { setPremiumSeen(localStorage.getItem('premium-seen') === '1'); } catch { /* storage may be blocked */ } }, []);
  const [username, setUsername] = useState('');
  const [sendAt, setSendAt] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [topup, setTopup] = useState(String(leastTopup));
  const [payOrderId, setPayOrderId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [shop, setConfig] = useState<Config | null>(null);
  const { dated, year, snowy, snow, toggleSnow } = useFestive();
  const [account, setAccount] = useState<Account | null>(null);
  // What is left of a limited sale goes down before the customer's eyes.
  const counting = Boolean(shop?.sale?.limit);
  useEffect(() => {
    if (!counting) return;
    const timer = window.setInterval(() => { if (!document.hidden) api<Config>('/api/config').then(setConfig, () => {}); }, 15_000);
    return () => window.clearInterval(timer);
  }, [counting]);
  const saleUsed = Boolean(account?.saleUsed && shop?.sale?.limit);
  const config = useMemo(() => {
    const full = <T extends { price: number; was?: number }>({ was, ...item }: T) => ({ ...item, price: was ?? item.price }) as T;
    if (!shop) return shop;
    const own = account?.own, loyal = account?.loyal?.percent ?? 0, general = saleUsed ? null : shop.sale;
    if (!own && !loyal) return { ...shop, sale: general, general, ...(saleUsed ? { gifts: shop.gifts.map(full), premium: shop.premium.map(full) } : {}) };
    // The customer's own sale beside the one for everybody: each thing costs the lower price.
    const most = (kind: 'stars' | 'gifts' | 'premium') => Math.max(own?.[kind] ?? 0, loyal, general?.[kind] ?? 0), sale: Sale = { until: 0, limit: 0, left: 0, items: {}, ...general, stars: most('stars'), gifts: most('gifts'), premium: most('premium') };
    const off = <T extends { price: number; was?: number }>(item: T, kind: 'gifts' | 'premium', id: string | number) => { const plain = full(item), price = salePrice(plain.price, saleOf(sale, kind, id)); return price < plain.price ? { ...plain, price, was: plain.price } : plain; };
    return { ...shop, sale, general, gifts: shop.gifts.map(gift => off(gift, 'gifts', gift.id)), premium: shop.premium.map(plan => off(plan, 'premium', plan.months)) };
  }, [shop, saleUsed, account?.own, account?.loyal?.percent]);
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [authError, setAuthError] = useState('');

  const [promo, setPromo] = useState('');
  const { party, next } = useParties(account?.orders, account?.credits, identity?.telegramId);
  const [greet, setGreet] = useState(1);
  const [gain, setGain] = useState(0);
  // Money news matters more than the greeting, so it does not wait for it.
  useEffect(() => { if (party) setGreet(0); }, [party]);
  const closeParty = useCallback(() => {
    next();
    // After paying the buyer watches the order on its way; once it is there, the window has done its work.
    if (party?.orderId && (party.kind === 'paid' || party.kind === 'late')) { setPayOrderId(party.orderId); setModal('pay'); }
    else setModal(current => current === 'pay' ? null : current);
    if (party?.kind === 'topup') { setTab('Do‘kon'); setGain(party.amount); window.scrollTo({ top: 0, behavior: 'smooth' }); }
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
    try {
      if (new URLSearchParams(window.location.search).has('waited')) sessionStorage.setItem('waited', '1');
      if (sessionStorage.getItem('left')) { sessionStorage.removeItem('left'); setGreet(0); } // Back from a chat, greeted already.
    } catch { /* storage may be blocked */ }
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

  /** `id`: a gift whose present price is wanted too. */
  const loadRents = useCallback((id?: string | null) => api<RentPage & { one?: RentItem | null }>(`/api/rent${id ? `?id=${encodeURIComponent(id)}` : ''}`).then(page => {
    setRents(page);
    const { one, terms } = page;
    if (one && terms) setRent(now => now?.item.id === one.id ? { ...now, item: one, terms } : now);
    return page;
  }).catch(() => null), []);
  const known = identity !== null;
  useEffect(() => {
    if (!known) return;
    let left: string | null = null;
    // The buyer closed the shop to confirm in the bot's chat, or it was reloaded meanwhile.
    try { const [id, at] = (localStorage.getItem('renting') ?? '').split(' '); if (Date.now() - Number(at) < 5 * 60_000) left = id; localStorage.removeItem('renting'); } catch { /* storage may be blocked */ }
    void loadRents(left).then(page => { if (page?.one && page.terms) { setShelf('rent'); setRent({ item: page.one, terms: page.terms, resume: true }); setModal('rent'); } });
  }, [known, loadRents]);

  useEffect(() => { window.scrollTo(0, 0); }, [tab]);
  // The first answers may be lost while the server wakes up or the phone has no internet: without them the shop is empty.
  const lacking = !config || (!account && !!identity);
  useEffect(() => {
    if (!lacking) return;
    const timer = window.setInterval(() => { if (document.hidden) return; if (!config) void loadConfig(); if (!account && identity) void refresh(); }, 5000);
    return () => window.clearInterval(timer);
  }, [lacking, config, account, identity, loadConfig, refresh]);

  useEffect(() => { if (tab === 'Reyting' && window.Telegram?.WebApp?.initData) api<Leaderboard>('/api/leaderboard').then(setBoard).catch(() => {}); }, [tab]);

  // While something is in progress, keep its state fresh.
  const hasOpenOrders = Boolean(account?.orders.some(order => order.status === 'awaiting_payment' || order.status === 'paid'));
  // Automatic delivery takes seconds; an old paid order waits for the admin instead.
  const isArriving = Boolean(account?.orders.some(order => order.status === 'paid' && !isPlanned(order) && Date.now() - Date.parse(order.createdAt) < 45 * 60_000));
  const onlyPlanned = Boolean(account?.orders.every(order => (order.status !== 'awaiting_payment' && order.status !== 'paid') || isPlanned(order)));
  const isSending = Boolean(account?.orders.some(order => order.status === 'paid' && ['queued', 'preparing', 'sending', 'landed'].includes(order.delivery ?? '')));
  useEffect(() => {
    if (!hasOpenOrders) return;
    let busy = false;
    const timer = window.setInterval(() => { if (document.hidden || busy) return; busy = true; void refresh().finally(() => { busy = false; }); }, isSending ? 800 : isArriving ? 2000 : onlyPlanned ? 20_000 : 5000);
    return () => window.clearInterval(timer);
  }, [hasOpenOrders, isArriving, isSending, onlyPlanned, refresh]);

  useEffect(() => {
    const button = window.Telegram?.WebApp?.BackButton;
    const back = () => { if (modal) setModal(null); else setTab('Do‘kon'); };
    if (modal || tab !== 'Do‘kon') { button?.show?.(); button?.onClick?.(back); } else button?.hide?.();
    return () => button?.offClick?.(back);
  }, [modal, tab]);

  useEffect(() => {
    if (!modal) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setModal(null); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [modal]);

  const starFor = (n: number) => salePrice(config?.starList ?? 0, saleOf(config?.sale, 'stars', n)), price = starFor(quantity);
  const minStars = config?.minStars ?? 50;
  const maxStars = config?.maxStars ?? 10_000;
  const prizes = config?.weeklyPrizes ?? [], hasPrizes = prizes.some(Boolean);
  const hasBonuses = Boolean(config?.cashbackPercent || hasPrizes || account?.referral || account?.loyal || config?.promo);
  const tabs = [{ name: 'Do‘kon' as Tab, icon: ShoppingBag }, ...(config?.ranking ? [{ name: 'Reyting' as Tab, icon: Trophy }] : []), ...(hasBonuses ? [{ name: 'Bonuslar' as Tab, icon: GiftIcon }] : []), { name: 'Tarix' as Tab, icon: Clock3 }];
  const balance = account?.balance ?? 0;
  const orders = account?.orders ?? [];
  const gifts = config?.gifts ?? [];
  const plans = config?.premium ?? [];
  const shelves: Shelf[] = ['stars', ...(plans.length || config?.premiumAsk ? ['premium' as const] : []), ...(gifts.length ? ['gifts' as const] : []), ...((rents ? rents.open : config?.renting || account?.renting) ? ['rent' as const] : [])]; // The market's list may take seconds; its button does not wait for it.
  const shown = shelves.includes(shelf) ? shelf : 'stars';
  const general = config?.general, own = shown !== 'rent' && account?.own?.[shown] ? account.own : null;
  const saleOff = general && shown !== 'rent' ? Math.max(general[shown], ...Object.entries(general.items).filter(([key]) => key.startsWith(`${shown}:`)).map(([, percent]) => percent)) : 0;
  const openShelf = (next: Shelf) => {
    window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.();
    setShelf(next);
    if (next === 'premium') { setPremiumSeen(true); try { localStorage.setItem('premium-seen', '1'); } catch { /* storage may be blocked */ } }
  };
  const total = plan ? plan.price : gift ? gift.price : quantity * price, was = plan ? plan.was ?? 0 : gift ? gift.was ?? 0 : quantity * (config?.starList ?? 0);
  const payOrder = orders.find(order => order.id === payOrderId) ?? null;
  const ready = Boolean(account && config?.paymentsReady);
  const profileName = identity?.username ? `@${identity.username}` : identity?.firstName || authError || 'Profil yuklanmoqda';
  const usernameOk = /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(username);
  const forPremium = plan !== null, [again, setAgain] = useState(0);
  // Lets the shop open the invoice before the button is pressed, so that the Stars leave at once.
  const wanted = useRef(0);
  wanted.current = gift || plan ? 0 : quantity;
  const giftId = useRef(''); // Lets the server get ready to give it.
  giftId.current = gift?.id ?? '';
  useEffect(() => {
    if (!usernameOk) return;
    let current = true;
    // Waits for a pause in typing, so that half a username is not looked up.
    const timer = window.setTimeout(() => {
      api<Omit<Recipient, 'username'>>(`/api/recipient?username=${username}${forPremium ? '&premium=1' : giftId.current ? `&gift=${giftId.current}` : wanted.current ? `&quantity=${wanted.current}` : ''}`).catch(() => ({ status: 'unknown' as const }))
        .then(result => { if (current) setRecipient({ ...result, username, premium: forPremium }); });
    }, again ? 4000 : 450);
    return () => { current = false; window.clearTimeout(timer); };
  }, [username, usernameOk, forPremium, again]);
  const checked = usernameOk && recipient?.username === username && recipient.premium === forPremium ? recipient : null;
  // Premium is not sold without an answer, so it is asked for again.
  useEffect(() => { setAgain(0); }, [username, forPremium]);
  useEffect(() => { if (forPremium && modal === 'buy' && recipient?.status === 'unknown') setAgain(count => Math.min(5, count + 1)); }, [recipient, forPremium, modal]);
  const usernameWrong = checked?.status === 'missing' || /^[^A-Za-z]/.test(username);
  const topupAmount = Number(topup);
  const quantityOk = (n: number) => Number.isInteger(n) && n >= minStars && n <= maxStars;
  const customAmount = Number(custom);
  const short = Math.max(0, total - balance);

  const start = (next: 'buy' | 'topup', amount?: number, item: Gift | null = null, months: PremiumPlan | null = null, to = '') => {
    if (!ready) return flash(authError || (config && !config.paymentsReady ? 'Do‘kon hozircha buyurtma qabul qilmayapti.' : 'Yuklanmoqda, biroz kuting.'));
    if (config?.closed && !account?.isAdmin) return flash(config.closed);
    if (next === 'buy') { const n = amount ?? minStars; setQuantity(n); setGift(item); setPlan(months); setUsername(to); setNote(''); setSendAt(null); setEditing(false); }
    else setTopup(String(amount ?? leastTopup));
    setModal(next);
  };
  /** The same order once more, at today's price. Null when it is no longer sold. */
  const repeat = (order: Order) => {
    if (order.kind === 'stars') return quantityOk(order.quantity) ? () => start('buy', order.quantity, null, null, order.recipient) : null;
    const item = order.kind === 'gift' ? gifts.find(gift => gift.id === order.gift) : undefined, months = order.kind === 'premium' ? plans.find(plan => plan.months === order.quantity) : undefined;
    return item || months ? () => start('buy', undefined, item ?? null, months ?? null, order.recipient) : null;
  };
  const buying = plan ? { kind: 'premium', months: plan.months, recipient: username, unitPrice: plan.price } : gift ? { kind: 'gift', gift: gift.id, recipient: username, unitPrice: total, ...(note.trim() ? { note: note.trim() } : {}), ...(sendAt && config?.giftTimes ? { sendAt } : {}) } : { kind: 'stars', recipient: username, quantity, unitPrice: price };
  const noteWrong = gift !== null && !noteAllowed(note);
  const startRent = (item: RentItem, terms: RentTerms) => {
    if (!ready) return flash(authError || 'Yuklanmoqda, biroz kuting.');
    if (config?.closed && !account?.isAdmin) return flash(config.closed);
    setRent({ item, terms, resume: false }); setModal('rent');
  };
  const askMore = (order: string) => api<RentMore>(`/api/rent?extend=${order}`).then(({ item, terms, endsAt }) => ({ item, terms, resume: false, more: { order, endsAt } }));
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try { await work(); } catch (error) { flash(error instanceof Error ? error.message : 'Xatolik yuz berdi.'); } finally { setBusy(false); }
  };
  // The same order pressed again after a lost answer carries the same id, so it cannot be paid twice.
  const attempt = useRef<{ key: string; id?: string } | null>(null);
  const submit = (body: object) => run(async () => {
    const key = JSON.stringify(body);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID?.() };
    const { order } = await api<{ order: Order }>('/api/orders', { ...body, requestId: attempt.current.id }).catch(error => { void loadConfig(); void refresh(); if ('extend' in body && body.extend) { const id = String(body.extend); askMore(id).then(fresh => setRent(now => now?.more?.order === id ? fresh : now), () => {}); } else if ('nft' in body) void loadRents(String(body.nft)); throw error; });
    attempt.current = null;
    setAccount(current => current && { ...current, orders: [order, ...current.orders.filter(other => other.id !== order.id)] });
    setPayOrderId(order.id); setModal('pay');
    if (order.kind === 'nft') try { localStorage.removeItem('renting'); } catch { /* storage may be blocked */ }
    if (order.kind === 'nft') void loadRents(); // Nobody else can take this one now.
    void refresh();
    if (shop?.sale?.limit) void loadConfig(); // One place less.
  });
  const act = (id: string, action: 'claim' | 'cancel', planned = false) => run(async () => {
    const { chat } = await api<{ chat?: string | null }>(`/api/orders/${id}`, { action });
    await refresh();
    if (action === 'cancel') setModal(null);
    if (action === 'cancel') return flash(planned ? 'Bekor qilindi, pul balansingizga qaytdi.' : 'Buyurtma bekor qilindi.');
    if (chat === '') return flash('Telegramda bot chatini ochib, chekni o‘sha yerga yuboring.');
    if (!chat) return;
    flash('Endi to‘lov chekini botga yuboring.');
    window.setTimeout(() => openLink(chat), 900);
  });
  const redeem = () => run(async () => {
    await api('/api/promo', { code: promo });
    setPromo('');
    await refresh(); // The new money announces itself.
  });
  const copy = (text: string, message: string) => navigator.clipboard.writeText(text).then(() => { flash(message); return true; }).catch(() => { flash('Nusxalab bo‘lmadi.'); return false; });
  const openLink = (url: string) => {
    const webApp = window.Telegram?.WebApp;
    if (!webApp?.openTelegramLink || !webApp.initData) { window.open(url, '_blank', 'noopener'); return; }
    const phone = /^(ios|android)/.test(webApp.platform ?? '');
    // Telegram obeys only the address it opened first. After the waiting page in splash/ the shop's own commands are
    // ignored, on computers too, so that page gives them for the shop and comes back. In a browser's frame they work.
    let waited = false;
    try { waited = sessionStorage.getItem('waited') === '1'; if (waited) sessionStorage.setItem('left', '1'); } catch { /* storage may be blocked */ }
    if (config?.waitingPage && waited && window.parent === window) {
      const { pathname, search } = new URL(url);
      window.location.href = `${config.waitingPage}?${new URLSearchParams({ tg: pathname + search, ...(phone ? {} : { close: '1' }) })}`;
      return;
    }
    webApp.openTelegramLink(url);
    // On a computer the chat opens behind this window, so the window has to go or nothing seems to happen.
    if (!phone) window.setTimeout(() => webApp.close?.(), 500);
  };
  /** Opens the page that links Telegram in the outside browser: from inside itself Telegram does not take that link. */
  const openConfirm = useCallback((url: string) => {
    try { if (modal === 'rent' && rent) localStorage.setItem('renting', `${rent.item.id} ${Date.now()}`); } catch { /* storage may be blocked */ }
    const webApp = window.Telegram?.WebApp;
    if (!webApp?.openLink || !webApp.initData) { window.open(url, '_blank', 'noopener'); return; }
    let waited = false;
    try { waited = sessionStorage.getItem('waited') === '1'; if (waited) sessionStorage.setItem('left', '1'); } catch { /* storage may be blocked */ }
    // Through the waiting page, for the same reason as in openLink.
    if (config?.waitingPage && waited && window.parent === window) window.location.href = `${config.waitingPage}?${new URLSearchParams({ ulash: decodeURIComponent(new URL(url).hash.slice(1)) })}`;
    else webApp.openLink(url, webApp.platform === 'android' ? { try_browser: 'chrome' } : undefined);
  }, [modal, rent, config?.waitingPage]);
  const openChannel = (url: string) => { openLink(url); void api('/api/join', {}).catch(() => {}); };
  const openSupport = (orderId?: string) => openLink(supportUrl(orderId));
  const checkJoined = () => run(async () => {
    const fresh = await api<Account>('/api/me');
    setAccount(fresh);
    flash(fresh.join ? 'Hali obuna bo‘lmadingiz. Kanalga qo‘shilib, qayta bosing.' : 'Rahmat! Endi xarid qilishingiz mumkin.');
  });

  const modalTitle = modal === 'rent' ? (rent?.more ? 'Ijarani uzaytirish' : 'NFT ijara') : modal === 'buy' ? (plan ? 'Telegram Premium' : gift ? 'Sovg‘a yuborish' : 'Stars xarid qilish')
    : modal === 'topup' ? 'Balansni to‘ldirish' : modal === 'pay' ? (payOrder ? statusLabel(payOrder) : 'Buyurtma') : modal === 'profile' ? 'Profil' : 'Yordam markazi';

  return <main className="app-shell">
    {snowy && snow && <Snow paused={modal !== null || party !== null}/>}
    {party && <Celebration key={party.id} party={party} star={<Stars size={64}/>} onClose={closeParty}/>}
    {snowy && <Forest/>}
    {dated && !year && greet > 0 && <Welcome name={identity?.firstName ?? null}/>}
    {year && greet > 0 && <NewYearGreeting key={greet} year={year} name={identity?.firstName ?? null}/>}
    <header className="home-header"><button className="home-user" onClick={() => setModal('profile')} aria-label="Profil"><UserAvatar identity={identity}/><span className="welcome-copy"><span>{year ? '🎄 Yangi yilingiz bilan' : 'Xush kelibsiz'}</span><strong>{identity?.firstName || profileName}</strong></span></button><div className="top-actions">{account?.isAdmin && <a className="icon-button admin-shortcut" href="/admin" aria-label="Admin panel"><Menu size={18}/></a>}{snowy && <button className={`icon-button snow-toggle${snow ? ' on' : ''}`} onClick={toggleSnow} aria-label="Qor" aria-pressed={snow}><Snowflake size={19}/></button>}<button className="icon-button" onClick={() => setModal('help')} aria-label="Yordam"><Headphones size={19}/></button></div></header>
    {year && <Garland/>}

    {tab === 'Do‘kon' && <>
      {year && <NewYearCountdown year={year} onShow={() => { if (!party) setGreet(count => count + 1); }}/>}
      {config?.closed && <div className="service-note warning closed-note"><Info size={18}/><span>{config.closed}</span></div>}
      {config && !config.paymentsReady && <div className="service-note warning"><Info size={17}/><span>Do‘kon hozircha buyurtma qabul qilmayapti.</span></div>}
      <section className={`balance-card${gain ? ' gained' : ''}`}><div className="balance-star"><Star size={122} fill="currentColor" strokeWidth={1}/></div><div className="balance-top"><span><Wallet size={17}/> BALANS</span>{Boolean(config?.cashbackPercent) && <button className="cashback" onClick={() => setTab('Bonuslar')}>Keshbek {config?.cashbackPercent}% <ChevronRight size={15}/></button>}</div><div className="balance-bottom"><div className="balance-amount">{account || (authError && !identity) ? <CountUp value={balance} hold={party !== null}/> : <span aria-label="Yuklanmoqda">…</span>} <small>so‘m</small>{gain > 0 && <span className="gain">+{money(gain)}</span>}</div><button className="primary-button" onClick={() => start('topup')}><Plus size={20}/> To‘ldirish</button></div></section>
      {hasPrizes && <button className="weekly-card" onClick={() => setTab('Reyting')}><span className="weekly-icon">🏆</span><div><strong>Haftalik bonus: {money(Math.max(...prizes))} gacha</strong><span>{board ? `Tugashiga ${timeLeft(board.endsAt)}` : 'Balansni to‘ldiring — reytingga kiring'}</span></div><ChevronRight className="weekly-arrow"/></button>}
      {plans.length > 0 && !premiumSeen && <PremiumNews onOpen={() => openShelf('premium')}/>}
      {shelves.length > 1 && <ShelfSwitch shelf={shown} shelves={shelves} fresh={plans.length > 0 && !premiumSeen} onChange={openShelf}/>}
      {!config && <div className="shelf-grid" aria-label="Yuklanmoqda">{[0, 1, 2, 3].map(n => <div className="skeleton-card" key={n}/>)}</div>}
      {own && shown !== 'rent' && <div className="sale-strip"><strong>−{own[shown]}%</strong><span>🎁 Faqat siz uchun{own.until > 0 && `, ${saleTime(own.until)} qoldi`}<small>{own.uses ? `${own.uses} ta xaridga` : 'Xohlagancha xaridga'}</small></span></div>}
      {Boolean(account?.loyal?.percent) && shown !== 'rent' && account!.loyal!.percent > (own?.[shown] ?? 0) && <div className="sale-strip"><strong>−{account!.loyal!.percent}%</strong><span>⭐ Doimiy mijoz chegirmasi<small>Har bir xaridingizga</small></span></div>}
      {general && saleOff > 0 && <div className="sale-strip"><strong>−{saleOff}%</strong><span>{shown !== 'rent' && general[shown] < saleOff ? 'Ayrim mahsulotlarga chegirma' : 'Chegirma'}{general.until > 0 && `, ${saleTime(general.until)} qoldi`}{general.limit > 0 && <small>Har kimga bittadan, {general.left.toLocaleString('ru-RU')} ta qoldi</small>}</span></div>}
      {config && <div className={`shelf ${shown === 'stars' ? 'from-left' : 'from-right'}`} key={shown}>{shown === 'premium' && !plans.length ? <PremiumAsk onAsk={() => openLink(premiumUrl)}/> : shown === 'premium' ? <PremiumShelf plans={plans} onPick={plan => start('buy', undefined, null, plan)}/> : shown === 'rent' ? rents ? <RentShelf first={rents} onPick={startRent}/> : <><div className="shelf-note"><span>NFT’lar yuklanmoqda…</span></div><RentWait/></> : shown === 'gifts' ? <GiftShelf sale={config.sale} gifts={gifts} paused={modal !== null || party !== null} onPick={item => start('buy', undefined, item)}/> : <StarShelf list={config.starList} sale={config.sale} amounts={presets.filter(quantityOk)} onPick={n => start('buy', n)} onHelp={() => setModal('help')}/>}</div>}
      {config && shown === 'stars' && <form className="custom-amount" onSubmit={event => { event.preventDefault(); if (quantityOk(customAmount)) start('buy', customAmount); }}><label htmlFor="custom">Boshqa miqdor ({minStars.toLocaleString('ru-RU')}–{maxStars.toLocaleString('ru-RU')})</label><div><span className="custom-field"><Stars size={22}/><input id="custom" type="number" inputMode="numeric" step="1" placeholder="Masalan, 300" value={custom} onChange={event => setCustom(event.target.value)}/></span><button className={quantityOk(customAmount) ? 'ready' : ''} disabled={!quantityOk(customAmount)}>Olish</button></div>{custom !== '' && <small className={quantityOk(customAmount) ? 'ok' : ''}>{quantityOk(customAmount) ? `Narxi: ${money(customAmount * starFor(customAmount))}` : `${minStars.toLocaleString('ru-RU')} dan ${maxStars.toLocaleString('ru-RU')} gacha butun son kiriting`}</small>}</form>}
      <section className="benefits"><div><Zap/><strong>Tez yetkazish</strong></div><div><ShieldCheck/><strong>Ishonchli</strong></div><div><TicketPercent/><strong>Arzon narx</strong></div></section>
      {config?.reviews && <Reviews reviews={config.reviews}/>}
    </>}

    {tab === 'Reyting' && <section className="page-content"><PageTitle title="Haftalik reyting" subtitle="Shu hafta balansini eng ko‘p to‘ldirganlar"/>
      {hasPrizes && <div className="hero-panel ranking-hero"><Trophy size={48}/><strong>Hafta yakunidagi bonuslar</strong><div className="prizes">{prizes.map((prize, i) => prize > 0 && <div key={i}><b>{medals[i]}</b><em>{money(prize)}</em></div>)}</div><span>{board ? `Tugashiga ${timeLeft(board.endsAt)}` : 'Reyting har hafta yangilanadi'}</span></div>}
      <p className="rent-rule">Karta orqali to‘ldirgan pulingiz hisoblanadi. Bonus, keshbek va admin qo‘shgan pul kirmaydi.</p>
      {board?.leaders.length ? <div className="order-list">{board.leaders.map((leader, i) => <article className="order-card" key={i}><div className="order-card-top"><div className="order-stars"><strong>{medals[i] ?? `${i + 1}.`} {leader.name}{leader.isMe ? ' (siz)' : ''}</strong></div><strong>{money(leader.amount)}</strong></div></article>)}</div>
        : <div className="empty-state ranking-empty"><div className="empty-icon"><Trophy size={28}/></div><strong>Bu hafta hali hech kim yo‘q</strong><p>Birinchi bo‘lib balansingizni to‘ldiring va reytingni boshlang.</p></div>}</section>}

    {tab === 'Bonuslar' && <section className="page-content"><PageTitle icon={GiftIcon} title="Bonuslar" subtitle="Xaridlaringiz uchun qo‘shimcha imkoniyatlar"/>
      {config?.cashbackPercent ? <div className="hero-panel bonus-hero"><GiftIcon size={43}/><strong>Har bir xariddan {config.cashbackPercent}% keshbek</strong><span>Stars yetkazilgach balansingizga tushadi</span></div> : null}
      {hasPrizes ? <div className="list-card bonus-detail"><div className="bonus-icon"><TicketPercent/></div><div><strong>Haftalik top-3</strong><p>Hafta yakunida balansini karta orqali eng ko‘p to‘ldirganlarga: {prizes.map((prize, i) => prize && `${i + 1}-o‘rin ${money(prize)}`).filter(Boolean).join(', ')}.</p></div><span className="green-label">Faol</span></div> : null}
      {account?.loyal && <div className="list-card bonus-box"><strong>⭐ Doimiy mijoz chegirmasi</strong>{account.loyal.percent > 0 && <p>Sizga hamma Stars, sovg‘a va Premium <b>{account.loyal.percent}% arzon</b>.</p>}{account.loyal.next && <p>Balansni jami yana <b>{money(account.loyal.next.left)}</b> to‘ldirsangiz, {account.loyal.percent > 0 ? 'chegirma' : 'har xaridingiz'} <b>{account.loyal.next.percent}%</b> {account.loyal.percent > 0 ? 'bo‘ladi' : 'arzon bo‘ladi'}.</p>}</div>}
      {account?.referral && <div className="list-card bonus-box"><strong>👥 Har bir do‘st uchun {money(account.referral.join + account.referral.buy)}{account.referral.join > 0 && account.referral.buy > 0 ? 'gacha' : ''}</strong><p>Do‘stingiz havolangiz orqali kirib, {account.referral.join > 0 && <>kanalga obuna bo‘lsa <b>{money(account.referral.join)}</b></>}{account.referral.join > 0 && account.referral.buy > 0 && ', '}{account.referral.buy > 0 && <>birinchi xaridini olsa {account.referral.join > 0 && 'yana '}<b>{money(account.referral.buy)}</b></>} sizga tushadi. {account.referral.most} tagacha do‘st.</p>{account.referral.invited > 0 && <p>Taklif qilganlar: <b>{account.referral.invited}</b>, bonus berilgani: <b>{account.referral.rewarded}/{account.referral.most}</b>, olgan bonusingiz: <b>{money(account.referral.earned)}</b></p>}
        <div className="modal-actions"><button className="back-button" onClick={() => copy(account.referral!.link, 'Havola nusxalandi')}><Copy size={16}/> Nusxalash</button><button className="primary-button" onClick={() => openLink(`https://t.me/share/url?${new URLSearchParams({ url: account.referral!.link, text: 'Telegram Stars va sovg‘alarni so‘mda, arzon va tez oling ⭐' })}`)}>Ulashish <ArrowRight size={17}/></button></div></div>}
      {config?.promo && <form className="list-card bonus-box" onSubmit={event => { event.preventDefault(); if (promo.trim()) void redeem(); }}><strong>🎟 Promokod</strong><p>Kod bo‘lsa, yozing: puli darhol balansingizga tushadi.</p><div className="promo-line"><input className="note-input" aria-label="Promokod" autoCapitalize="characters" autoCorrect="off" autoComplete="off" maxLength={20} placeholder="Promokod" value={promo} onChange={event => setPromo(event.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))}/><button className="primary-button" disabled={busy || !promo}>{busy ? 'Kuting…' : 'Olish'}</button></div></form>}</section>}

    {tab === 'Tarix' && <section className="page-content"><PageTitle icon={History} title="Tarix" subtitle="Pul va xaridlaringiz alohida turadi"/>
      <HistoryPage orders={orders} income={account?.income ?? []} totals={account?.totals ?? null} gifts={gifts} trouble={account ? '' : authError} loading={!account} shelves={shelves} busy={busy} repeat={repeat} onTopup={() => start('topup')}
        onShop={next => { setTab('Do‘kon'); if (next && shelves.includes(next)) openShelf(next); }} open={order => { setPayOrderId(order.id); setModal('pay'); }}
        extend={account?.extending ? order => void run(async () => { setRent(await askMore(order.id)); setModal('rent'); }) : null}/></section>}


    <nav className="bottom-nav" style={{ gridTemplateColumns: `repeat(${tabs.length},1fr)` }}>{tabs.map(({ name, icon: Icon }) => <button key={name} className={tab === name ? 'active' : ''} onClick={() => { window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.(); setTab(name); }}><Icon size={21}/><span>{name}</span></button>)}</nav>
    <footer className="footer"><button onClick={() => openSupport()}><Headphones size={14}/> Yordam: @{supportName}</button></footer>

    {notice && <div className={`toast${modal || account?.join ? ' high' : ''}`} role="status"><Info size={17}/>{notice}<button onClick={() => setNotice('')} aria-label="Yopish"><X size={15}/></button></div>}

    {account?.join && !modal && !party && <div className="modal-backdrop"><section className="modal join-gate" role="dialog" aria-modal="true" aria-label="Kanalga obuna"><span className="join-icon">📢</span><h2>Kanalimizga obuna bo‘ling</h2><p>Xarid qilish uchun <b>{account.join.title}</b> kanaliga qo‘shiling. Har bir sotuv o‘sha yerda chiqadi.</p>
      <button className="primary-button shine" onClick={() => openChannel(account.join!.url)}>Kanalga o‘tish <ArrowRight size={18}/></button><button className="back-button" disabled={busy} onClick={checkJoined}><Check size={16}/> {busy ? 'Tekshirilmoqda…' : 'Obuna bo‘ldim'}</button><button className="support-link" onClick={() => openSupport()}><Headphones size={15}/> Yordamga yozing</button></section></div>}

    {modal && <div className="modal-backdrop" onClick={() => setModal(null)}><section className={`modal ${modal === 'buy' || modal === 'rent' ? 'buy-modal' : ''}`} role="dialog" aria-modal="true" aria-label={modalTitle} onClick={event => event.stopPropagation()}><div className="modal-handle"/><div className="modal-header">{modal === 'buy' || modal === 'rent' ? <span/> : <div><span className="eyebrow">STARNEX</span><h2>{modalTitle}</h2></div>}<button className="icon-button" onClick={() => setModal(null)} aria-label="Yopish"><X size={20}/></button></div>
      {modal === 'buy' && <><div className="buy-hero">{plan ? <><span className="gift-hero premium-hero" style={{ '--tint': '#f3bd45' } as React.CSSProperties}><PremiumArt size={128}/></span><h2>{plan.months} oylik Premium</h2><span>Telegram Premium</span></> : gift ? <><span className="gift-hero" style={{ '--tint': gift.tint } as React.CSSProperties}><GiftArt gift={gift} size={156} play loop/></span><h2>{gift.name}</h2><span>Telegram sovg‘asi</span></> : <><div className={`buy-stars count-${starCount(quantity)}`} key={starCount(quantity)}>{Array.from({ length: starCount(quantity) }, (_, star) => <Stars key={star} size={starCount(quantity) === 1 ? 92 : 68}/>)}</div>{editing
          ? <><label className="quantity-input"><input id="quantity" aria-label="Stars miqdori" autoFocus type="number" inputMode="numeric" min={minStars} max={maxStars} step="1" value={quantity || ''} onChange={event => setQuantity(Number(event.target.value))}/><span>Stars</span></label><div className="form-hint">{minStars.toLocaleString('ru-RU')} dan {maxStars.toLocaleString('ru-RU')} gacha butun son kiriting</div></>
          : <><h2>{quantity.toLocaleString('ru-RU')} Stars</h2><span>Telegram Stars</span></>}</>}</div>
        <label className="field-label" htmlFor="username">Kimga yuboramiz?</label><div className={`username-input${usernameWrong || checked?.status === 'premium' ? ' wrong' : checked?.status === 'found' ? ' right' : ''}`}><span>@</span><input id="username" placeholder="username" autoCapitalize="none" autoCorrect="off" autoComplete="off" value={username} onChange={event => setUsername(cleanUsername(event.target.value))}/>{identity?.username && <button onClick={() => setUsername(identity.username!)}>O‘zimga</button>}</div>
        <RecipientCheck username={username} own={username.toLowerCase() === identity?.username?.toLowerCase()} premium={forPremium} complete={usernameOk} wrong={usernameWrong} checked={checked}/>
        {gift && <div className="gift-note"><label className="field-label" htmlFor="gift-note">Tabrik yozuvi <small>shart emas</small></label><input className="note-input" id="gift-note" maxLength={noteLength} autoComplete="off" placeholder="Masalan: Tug‘ilgan kuning bilan!" value={note} onChange={event => setNote(event.target.value)}/>
          {noteWrong ? <p className="adjust-error">Havola yoki @username yozib bo‘lmaydi</p> : <div className="note-ideas">{noteIdeas.map(idea => <button key={idea} className={note === idea ? 'selected' : ''} onClick={() => setNote(note === idea ? '' : idea)}>{idea}</button>)}</div>}</div>}
        {gift && config?.giftTimes && <GiftTime value={sendAt} onChange={setSendAt}/>}
        {gift && <div className="service-note"><GiftIcon size={17}/><span>Sovg‘ani sizning o‘rningizga STARNEX yuboradi. Qabul qiluvchi yuborgan akkauntni ko‘radi, boshqalarga ismi ko‘rinmaydi.</span></div>}
        <div className="review-list"><div><span>Kimga</span><strong>{usernameOk ? `@${username}` : '—'}</strong></div><div><span>Balansingiz</span><strong>{money(balance)}</strong></div>{was > total && <div><span>Avvalgi narx</span><strong><s className="was">{money(was)}</s></strong></div>}<div className="review-total"><span>Narx</span><strong>{money(total)}</strong></div></div>
        {short > 0 && <div className="service-note"><Zap size={17}/><span>{balance > 0 ? `Balansingizda ${money(short)} yetmaydi. ` : ''}Kartadan <b>{money(topupFor(short))}</b> o‘tkazasiz, {gift && sendAt ? <>pul tushsa, sovg‘a <b>{sendTime(sendAt * 1000)}</b> da o‘zi ketadi.</> : 'pul tushishi bilan xarid o‘zi yo‘lga chiqadi.'}{topupFor(short) > short ? ` Ortgan ${money(topupFor(short) - short)} balansingizda qoladi.` : ''}</span></div>}
        <button className="primary-button shine" disabled={busy || noteWrong || (!gift && !plan && !quantityOk(quantity)) || !checked || checked.status === 'missing' || (plan !== null && checked.status !== 'found')} onClick={() => submit(short > 0 ? { kind: 'balance', amount: topupFor(short), buy: buying } : { ...buying, method: 'balance' })}>{busy ? 'Kuting…' : !username ? 'Avval username kiriting' : short > 0 ? `Kartadan to‘lash, ${money(topupFor(short))}` : 'Balansdan to‘lash'} <ArrowRight size={18}/></button>
        {!gift && !plan && !editing && <button className="edit-amount" onClick={() => setEditing(true)}><Pencil size={16}/> Boshqa miqdor kiritish</button>}</>}
      {modal === 'rent' && rent && <RentOrder key={rent.more?.order ?? rent.item.id} endsAt={rent.more?.endsAt} item={rent.item} terms={rent.terms} balance={balance} busy={busy} resume={rent.resume} openLink={openConfirm} flash={flash}
        onTopup={short => start('topup', topupFor(short))} onPay={(days, price) => submit({ kind: 'nft', nft: rent.item.id, days, method: 'balance', unitPrice: price, extend: rent.more?.order })}/>}
      {modal === 'topup' && <><label className="field-label" htmlFor="topup">Summa (so‘m)</label><div className="quantity-input"><input id="topup" type="number" inputMode="numeric" min={leastTopup} max={mostTopup} step="1" value={topup} onChange={event => setTopup(event.target.value)}/><span>so‘m</span></div><div className="form-hint">{leastTopup.toLocaleString('ru-RU')} dan {mostTopup.toLocaleString('ru-RU')} so‘mgacha</div><div className="preset-grid">{[5000, 10000, 20000, 30000, 50000, 100000].map(n => <button className={topupAmount === n ? 'selected' : ''} key={n} onClick={() => setTopup(String(n))}>{n.toLocaleString('ru-RU')}</button>)}</div><button className="primary-button" disabled={busy || !Number.isInteger(topupAmount) || topupAmount < leastTopup || topupAmount > mostTopup} onClick={() => submit({ kind: 'balance', amount: topupAmount })}>{busy ? 'Kuting…' : 'Davom etish'} <ArrowRight size={18}/></button></>}
      {modal === 'pay' && payOrder && (payOrder.status === 'awaiting_payment' ? <><div className="payment-confirmation"><span className="eyebrow">AYNAN SHU SUMMANI O‘TKAZING</span><strong>{money(payOrder.paymentAmount)}</strong><button className="back-button" onClick={() => copy(String(payOrder.paymentAmount), 'Summa nusxalandi')}><Copy size={16}/> Summani nusxalash</button><p>{payOrder.thenBuy ? <>Pul tushishi bilan <b>{payOrder.thenBuy.label} → @{payOrder.thenBuy.recipient}</b> {payOrder.thenBuy.sendAt ? `${sendTime(payOrder.thenBuy.sendAt * 1000)} da o‘zi ketadi.` : 'o‘zi yo‘lga chiqadi.'}</> : <>Balansingizga <b>{money(payOrder.total)}</b> tushadi.</>} {formatDate(payOrder.expiresAt).slice(-5)} gacha to‘lang.</p><div className="exact-note"><Info size={17}/><span>Aynan <b>{money(payOrder.paymentAmount)}</b> tashlang. Boshqa summa tashlasangiz, pul balansingizga o‘zi tushmaydi.</span></div><BankCard number={account?.card ?? ''} name={account?.cardName ?? ''} onCopy={() => copy((account?.card || '').replace(/\D/g, ''), 'Karta raqami nusxalandi')}/>{!payOrder.claimedAt && <PayTimer order={payOrder}/>}{payOrder.claimedAt && <div className="service-note"><Clock3 size={17}/><span>{payOrder.checkAt ? 'Chekingiz adminda, tekshirilyapti. Natija bot orqali keladi.' : 'To‘lov chekini botga yuboring: admin tekshirib, tasdiqlaydi.'}</span></div>}</div>{payOrder.claimedAt && !payOrder.checkAt && <button className="primary-button" disabled={busy} onClick={() => act(payOrder.id, 'claim')}>Chekni botga yuborish <ArrowRight size={18}/></button>}{!payOrder.claimedAt && <div className="modal-actions"><button className="back-button" disabled={busy} onClick={() => act(payOrder.id, 'cancel')}>Bekor qilish</button><button className="primary-button" disabled={busy} onClick={() => act(payOrder.id, 'claim')}>To‘ladim <Check size={18}/></button></div>}</>
        : <>{payOrder.kind !== 'balance' && (payOrder.status === 'paid' || payOrder.status === 'completed') && <DeliveryTrack order={payOrder} star={<Stars size={30}/>}/>}<div className="review-list"><div><span>Buyurtma</span><strong>{orderLabel(payOrder).replace('🖼 ', '')}</strong></div><div><span>To‘lov</span><strong>{money(payOrder.paymentAmount)}</strong></div><div><span>Holati</span><strong>{statusLabel(payOrder)}</strong></div></div>
          {payOrder.kind === 'nft' && payOrder.status === 'paid' && payOrder.delivery === 'failed' && payOrder.rentEndsAt && <RentAgain order={payOrder.id} openLink={openConfirm} flash={flash} onDone={() => void refresh()}/>}
          {payOrder.extendable && account?.extending && <button className="primary-button shine rent-more" disabled={busy} onClick={() => run(async () => { setRent(await askMore(payOrder.id)); setModal('rent'); })}><Clock3 size={18}/> {busy ? 'Kuting…' : 'Ijarani uzaytirish'}</button>}
          {payOrder.kind === 'balance' && payOrder.status === 'completed' && <div className="service-note success-pop"><Check size={18}/><span>Balansingizga {money(payOrder.total)} qo‘shildi.{payOrder.thenOrder && payOrder.thenBuy ? ` ${payOrder.thenBuy.label} shu puldan olindi.` : ''}</span></div>}
          {payOrder.thenNote && <div className="service-note warning"><Info size={17}/><span>Xarid o‘zi ketmadi: {payOrder.thenNote} Pulingiz balansda, qaytadan olishingiz mumkin.</span></div>}
          {isPlanned(payOrder) && <CancelPlan key={payOrder.id} busy={busy} onCancel={() => act(payOrder.id, 'cancel', true)}/>}
          {payOrder.note && <div className="service-note"><GiftIcon size={17}/><span>Tabrik: {payOrder.note}</span></div>}
          {payOrder.status === 'completed' && repeat(payOrder) && <button className="primary-button again-button" onClick={repeat(payOrder)!}><RotateCcw size={17}/> Yana olish</button>}
          {payOrder.status === 'expired' && <div className="service-note warning"><Info size={17}/><span>To‘lov vaqti tugadi, endi pul o‘tkazmang. {payOrder.checkAt ? 'Chekingiz tekshirilmoqda.' : 'Agar pul o‘tkazgan bo‘lsangiz, chekni botga yuboring.'}</span></div>}
          {payOrder.rejectedAt && payOrder.status === 'cancelled' && <div className="service-note warning"><Info size={17}/><span>Admin bunday kirimni topmadi. Pul haqiqatan ketgan bo‘lsa, chek bilan yordamga yozing.</span></div>}
          {payOrder.status === 'expired' && !payOrder.checkAt ? <button className="primary-button" disabled={busy} onClick={() => act(payOrder.id, 'claim')}>Pul o‘tkazganman, chek yuboraman</button> : <button className={(payOrder.extendable && account?.extending) || (payOrder.status === 'completed' && repeat(payOrder)) ? 'edit-amount' : 'primary-button'} onClick={() => setModal(null)}>Yopish</button>}</>)}
      {modal === 'pay' && payOrder && <button className="support-link" onClick={() => openSupport(payOrder.id)}><Headphones size={15}/> Muammo bormi? Yordamga yozing</button>}
      {modal === 'profile' && <><div className="profile-panel"><UserAvatar identity={identity} large/><div><span>Telegram akkaunt</span><strong>{profileName}</strong><small>{account ? 'Telegram orqali tasdiqlandi' : authError || 'Telegram tasdiqlanmoqda…'}</small></div></div><div className="profile-menu"><button onClick={() => { setModal(null); setTab('Tarix'); }}><History/>Buyurtmalar tarixi<ChevronRight/></button><button onClick={() => openSupport()}><Headphones/>Yordam xizmati<ChevronRight/></button></div></>}
      {modal === 'help' && <><div className="help-box"><span className="help-star">⭐</span><div><strong>Telegram Stars nima?</strong><p>Stars — Telegram ichidagi raqamli mahsulotlar, bot va mini applarda ishlatiladigan virtual valyuta.</p></div></div><div className="help-box"><Zap/><div><strong>Qanday buyurtma beraman?</strong><p>Stars yoki sovg‘ani tanlang, username yozing va ko‘rsatilgan summani aynan o‘tkazing. Pul tushishi bilan xarid o‘zi yo‘lga chiqadi. 5 daqiqada tushmasa, “To‘ladim”ni bosib, chekni botga yuboring.</p></div></div><div className="help-box"><Headphones/><div><strong>Muammo bo‘ldimi?</strong><p>Qanday savol bo‘lsa ham @{supportName} ga yozing. To‘lov chekini ham yuborsangiz, tezroq hal bo‘ladi.</p></div></div><button className="primary-button" onClick={() => openSupport()}>Yordam xizmatiga yozish <Headphones size={18}/></button></>}
    </section></div>}
  </main>;
}

/** Asks once more before a planned gift is called off. */
function CancelPlan({ busy, onCancel }: { busy: boolean; onCancel: () => void }) {
  const [asked, setAsked] = useState(false);
  return asked ? <div className="cancel-plan"><p>Sovg‘a yuborilmaydi, pul balansingizga qaytadi. Bekor qilaymi?</p><div><button className="back-button" disabled={busy} onClick={() => setAsked(false)}>Yo‘q</button><button className="back-button danger" disabled={busy} onClick={onCancel}>{busy ? 'Kuting…' : 'Ha, bekor qilish'}</button></div></div>
    : <button className="back-button cancel-ask" onClick={() => setAsked(true)}><X size={16}/> Sovg‘ani bekor qilish</button>;
}

function PageTitle({ title, subtitle, icon: Icon = Trophy }: { title: string; subtitle: string; icon?: typeof Trophy }) { return <div className="page-title"><div><span className="eyebrow">STARNEX</span><h1>{title}</h1><p>{subtitle}</p></div><div className="page-title-icon"><Icon size={22}/></div></div>; }
