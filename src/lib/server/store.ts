import { rentLabel } from '@/app/rent';
import { saleOf, salePrice, type Loyal, type OwnSale, type SaleKind } from '@/app/sale';
import { premiumLabel, type PremiumMonths } from '@/app/premium';
import { giftName, giftSizes, itemLabel, planDays, type GiftSize } from '@/app/gifts';
import { closedNote, supportName } from '@/app/support';
import { randomUUID } from 'node:crypto';
import { DeliveryError } from './delivery-error';
import { currentSale, getConfig, weeklyPrizes, settingLimits, type AppConfig, type SettingName } from './config';
import { transaction, type Query } from './db';
import type { TelegramWebAppUser } from './telegram-auth';

export type OrderStatus = 'awaiting_payment' | 'paid' | 'completed' | 'expired' | 'cancelled' | 'refunded';
export type Order = {
  id: string; userId: number; kind: 'stars' | 'gift' | 'premium' | 'nft' | 'balance'; gift: string | null; giftLabel: string | null; method: 'card' | 'balance'; recipient: string; quantity: number;
  unitPrice: number; total: number; paymentAmount: number; status: OrderStatus; cashbackPercent: number;
  createdAt: Date; expiresAt: Date; claimedAt: Date | null; checkAt: Date | null; rejectedAt: Date | null; paidAt: Date | null; completedAt: Date | null;
  /** Where the automatic delivery stands; null when the order is delivered by hand. */
  delivery: DeliveryState | null;
  /** The shop's wallet was too empty to deliver it automatically. */
  outOfStock: boolean;
  /** When a rented NFT gift leaves the profile; null until the rent has begun. */
  rentEndsAt: Date | null;
  /** Bought more days for a running rental. */
  extension: boolean;
  /** The rental still runs, and this order says when it ends. */
  extendable: boolean;
  /** The buyer's words that go with a gift. */
  note: string | null;
  /** The hour the buyer chose for a gift. */
  sendAt: Date | null;
  /** Of a top-up: what is bought by itself once the money is in, the order that came of it, or why there is none. */
  thenBuy: { label: string; recipient: string; sendAt: number | null } | null; thenOrder: string | null; thenNote: string | null;
};
export type DeliveryState = 'queued' | 'preparing' | 'sending' | 'landed' | 'done' | 'failed' | 'review' | 'cancelled';
export type AdminOrder = Order & { buyerUsername: string | null; buyerName: string | null };

/** A message that is safe to show to the person who made the request. */
export class UserError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

/** The order that tells when a running rental ends: neither more days nor another payment came after it. */
const lastRental = `o.kind = 'nft' and o.status = 'completed' and exists(select 1 from starnex.rentals r where r.order_id = o.id and r.rented_at is not null and r.ends_at > now()
  and not exists(select 1 from starnex.rentals r2 join starnex.orders o2 on o2.id = r2.order_id where r2.nft = r.nft and o2.id <> o.id and o2.user_id = o.user_id and (o2.status = 'paid' or (o2.status = 'completed' and r2.ends_at > r.ends_at))))`;
const columns = `o.id, o.user_id as "userId", o.kind, o.gift, o.gift_label as "giftLabel", o.method, o.recipient, o.quantity, o.unit_price as "unitPrice", o.total,
  o.payment_amount as "paymentAmount", o.status, o.cashback_percent as "cashbackPercent", o.created_at as "createdAt",
  o.expires_at as "expiresAt", o.claimed_at as "claimedAt", o.check_at as "checkAt", o.rejected_at as "rejectedAt", o.paid_at as "paidAt", o.completed_at as "completedAt",
  (select d.state from starnex.deliveries d where d.order_id = o.id) as delivery,
  exists(select 1 from starnex.deliveries d where d.order_id = o.id and d.state = 'failed' and d.error like 'Hamyonda pul yetmaydi%') as "outOfStock",
  (select r.ends_at from starnex.rentals r where r.order_id = o.id) as "rentEndsAt",
  exists(select 1 from starnex.rentals r where r.order_id = o.id and r.extended_from is not null) as extension, (${lastRental}) as extendable,
  o.note, o.send_at as "sendAt", case when o.then_buy is not null then jsonb_build_object('label', o.then_buy->>'label', 'recipient', o.then_buy->>'recipient', 'sendAt', (o.then_buy->>'sendAt')::bigint) end as "thenBuy", o.then_order as "thenOrder", o.then_note as "thenNote"`;
const weekStart = `(date_trunc('week', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent')`;
/** Seconds before its hour that a planned gift is made ready: time to buy the Stars for it. */
const GIFT_LEAD = 60;
const MAX_OPEN_ORDERS = 3, MAX_UNPAID = 12;

async function upsertUser(q: Query, user: TelegramWebAppUser) {
  await q(`insert into starnex.users(id, username, first_name) values ($1,$2,$3)
    on conflict (id) do update set username = excluded.username, first_name = excluded.first_name, updated_at = now()`,
  [user.id, user.username ?? null, user.first_name ?? null]);
}

/** Returns false when this change was already made. */
export async function changeBalance(q: Query, entry: { key: string; userId: number; orderId: string | null; type: string; amount: number; note?: string; adminId?: number }) {
  if (entry.amount === 0) return false;
  const added = await q(`insert into starnex.ledger(key, user_id, order_id, type, amount, note, admin_id) values ($1,$2,$3,$4,$5,$6,$7) on conflict (key) do nothing returning id`,
    [entry.key, entry.userId, entry.orderId, entry.type, entry.amount, entry.note || null, entry.adminId ?? null]);
  if (added.length) await q('update starnex.users set balance = balance + $2, updated_at = now() where id = $1', [entry.userId, entry.amount]);
  return added.length > 0;
}

/** Env settings with the admin's changes on top. */
async function readShop(q: Query): Promise<AppConfig> {
  const rows = await q<{ name: string; value: number }>('select name, value from starnex.settings');
  const words = await q<{ name: string; value: string }>("select name, value from starnex.texts where name in ('card','cardName','closedText','saleItems')");
  const config: AppConfig = { ...getConfig(), ...Object.fromEntries([...rows.filter(row => row.name in settingLimits), ...words].map(row => [row.name, row.value])) };
  if (config.saleLimit && !(config.saleUntil && config.saleUntil * 1000 <= Date.now())) {
    // An open payment keeps its place for as long as the lower price is promised with it.
    const [{ taken, held }] = await q<{ taken: number; held: number }>(`select count(distinct user_id) filter (where discount > 0 and not personal)::int as taken, count(distinct user_id)::int as held from starnex.orders where created_at >= to_timestamp($1)
      and ((discount > 0 and not personal and status in ('paid','completed')) or (status in ('awaiting_payment','expired') and coalesce((then_buy->>'sale')::numeric, 0) > 0 and coalesce(then_buy->>'personal', 'false') <> 'true' and expires_at > now() - interval '30 minutes'))`, [config.saleSince]);
    Object.assign(config, { saleTaken: taken, saleLeft: Math.max(0, config.saleLimit - held) });
  }
  return config;
}
/** Whether this customer has already bought in the limited sale: everybody gets one thing. */
const usedSale = async (q: Query, userId: number, config: AppConfig) => config.saleLimit > 0 && (await q(`select 1 from starnex.orders where user_id = $1 and created_at >= to_timestamp($2) and discount > 0 and not personal and status in ('paid','completed') limit 1`, [userId, config.saleSince])).length > 0;
/** The customer's own sale, while it runs. */
export async function ownSale(q: Query, userId: number): Promise<OwnSale | null> {
  const [own] = await q<OwnSale>(`select stars, gifts, premium, coalesce(extract(epoch from until), 0)::bigint as until, uses from starnex.personal_sales
    where user_id = $1 and stars + gifts + premium > 0 and (until is null or until > now()) and (uses is null or uses > 0)`, [userId]);
  return own ?? null;
}
/** Gives one customer a sale of their own, or ends it when nothing is off. `days`: 0 without an end; `uses`: 0 for any number of purchases. */
export const setOwnSale = (userId: number, sale: Record<SaleKind, number>, days: number, uses: number, adminId: number) => transaction(q => giveOwnSale(q, userId, sale, days, uses, adminId));
export async function giveOwnSale(q: Query, userId: number, sale: Record<SaleKind, number>, days: number, uses: number, adminId: number) {
  if (!(await q('select 1 from starnex.users where id = $1 for update', [userId])).length) throw new UserError('Mijoz topilmadi', 404);
  if (!sale.stars && !sale.gifts && !sale.premium) await q('update starnex.personal_sales set stars = 0, gifts = 0, premium = 0 where user_id = $1', [userId]);
  else await q(`insert into starnex.personal_sales as p (user_id, stars, gifts, premium, until, uses, created_by) values ($1,$2,$3,$4, now() + make_interval(days => $5), $6, $7)
    on conflict (user_id) do update set stars = excluded.stars, gifts = excluded.gifts, premium = excluded.premium, until = excluded.until, uses = excluded.uses, created_by = excluded.created_by, created_at = now()`,
  [userId, sale.stars, sale.gifts, sale.premium, days || null, uses || null, adminId]);
  return ownSale(q, userId);
}
/** The steps of the regular customers' discount that are in use, the smaller first. */
const loyalSteps = (config: AppConfig) => ([[config.loyalFrom1, config.loyalOff1], [config.loyalFrom2, config.loyalOff2]] as const).filter(([from, off]) => from > 0 && off > 0).sort((a, b) => a[0] - b[0]);
/** What a customer has earned with all the money they paid in by card. Null while it is off. */
async function loyalOf(q: Query, userId: number, config: AppConfig): Promise<Loyal | null> {
  const steps = loyalSteps(config);
  if (!config.loyalOn || !steps.length) return null;
  // The sum they chose: what is really paid is a few so'm less, so that the payment can be told apart.
  const [{ paid }] = await q<{ paid: number }>(`select coalesce(sum(total), 0)::bigint as paid from starnex.orders where user_id = $1 and method = 'card' and paid_at is not null`, [userId]);
  const percent = Math.max(0, ...steps.filter(([from]) => paid >= from).map(([, off]) => off)), next = steps.find(([from, off]) => paid < from && off > percent);
  return { percent, next: next ? { percent: next[1], left: next[0] - paid } : null };
}
/** How many customers have reached each step, also while the discount is off. */
export const countLoyal = () => transaction(async q => {
  const config = await readShop(q);
  const count = async (from: number) => from ? (await q<{ people: number }>(`select count(*)::int as people from (select user_id from starnex.orders where method = 'card' and paid_at is not null group by user_id having sum(total) >= $1) p`, [from]))[0].people : 0;
  return { people: [await count(config.loyalFrom1), await count(config.loyalFrom2)] };
});
/** A purchase that came to nothing gives its turn back. */
const returnTurn = (q: Query, orderId: string) => q(`update starnex.personal_sales p set uses = p.uses + 1 from starnex.orders o where o.id = $1 and o.personal and not o.loyal and p.user_id = o.user_id and p.uses is not null and o.created_at >= p.created_at`, [orderId]);
/** How many people bought in a limited sale that has just filled up. Only once for each sale. */
export const takeSaleEnd = () => transaction(async q => (await q<{ value: number }>(`delete from starnex.settings where name = 'saleEnded' returning value`))[0]?.value ?? null);
export const getShopConfig = () => transaction(readShop);

/** Returns what really changed, as "name: old → new". */
export async function saveSettings(changes: Partial<Record<SettingName, number>>, adminId: number) {
  return transaction(async q => {
    await q('select pg_advisory_xact_lock(746104)');
    const before = await readShop(q);
    for (const [name, value] of Object.entries(changes)) {
      const [min, max] = settingLimits[name as SettingName];
      if (value < min || value > max) throw new UserError(`Qiymat ${min} dan ${max} gacha bo‘lishi kerak`, 400);
      await q(`insert into starnex.settings(name, value, updated_by) values ($1,$2,$3)
        on conflict (name) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`, [name, value, adminId]);
    }
    const shop = await readShop(q);
    if (shop.minStars > shop.maxStars) throw new UserError('Eng kam miqdor eng ko‘pidan katta bo‘lmasligi kerak', 400);
    if (shop.premiumOn && !shop.premium3 && !shop.premium6 && !shop.premium12) throw new UserError('Avval Premium narxini yozib saqlang, keyin yoqing', 400);
    return (Object.keys(changes) as SettingName[]).filter(name => before[name] !== shop[name]).map(name => `${name}: ${before[name]} → ${shop[name]}`);
  });
}

export async function saveTexts(texts: Partial<Record<'card' | 'cardName' | 'closedText' | 'saleItems', string>>, adminId: number) {
  return transaction(async q => {
    const before = await readShop(q);
    for (const [name, value] of Object.entries(texts)) await q(`insert into starnex.texts(name, value, updated_by) values ($1,$2,$3)
      on conflict (name) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`, [name, value, adminId]);
    return before;
  });
}

export async function blockCustomer(id: number, blocked: boolean) {
  return transaction(async q => {
    if (!(await q('update starnex.users set blocked = $2 where id = $1 returning 1', [id, blocked])).length) throw new UserError('Mijoz topilmadi', 404);
  });
}

const isAutomatic = (shop: AppConfig, kind: Order['kind']) => (kind === 'stars' && shop.autoDelivery === 1) || (kind === 'gift' && shop.autoGift === 1) || (kind === 'premium' && shop.autoPremium === 1) || kind === 'nft'; // A rental cannot be delivered by hand.

/** Hands a paid order to the automatic delivery when it is switched on. */
async function queueDelivery(q: Query, order: Order): Promise<Order> {
  if (order.sendAt && new Date(order.sendAt).getTime() > Date.now() + GIFT_LEAD * 1000) return order; // releaseGifts() hands it over in time.
  if (order.status !== 'paid' || !isAutomatic(await readShop(q), order.kind)) return order;
  await q(`insert into starnex.deliveries(order_id, state) values ($1, 'queued') on conflict (order_id) do nothing`, [order.id]);
  return { ...order, delivery: 'queued' };
}

/** Hands over the planned gifts whose hour is a minute away. `next`: seconds until another one is due. */
export const releaseGifts = () => transaction(async q => {
  const open = `from starnex.orders o where o.kind = 'gift' and o.status = 'paid' and o.send_at is not null and o.released_at is null and not exists(select 1 from starnex.deliveries d where d.order_id = o.id)`;
  const due = await q<Order>(`update starnex.orders o set released_at = now() where o.id in (select o.id ${open} and o.send_at <= now() + make_interval(secs => $1) for update skip locked) returning ${columns}`, [GIFT_LEAD + 1]);
  const gifts: Order[] = [];
  for (const order of due) gifts.push(await queueDelivery(q, { ...order, sendAt: null }));
  const [{ next }] = await q<{ next: number | null }>(`select extract(epoch from min(o.send_at) - now())::float8 - $1 as next ${open}`, [GIFT_LEAD]);
  return { gifts, next };
});

/** Takes an order out of the queue before it is closed by hand. Impossible once its payment may be on the way. */
async function releaseDelivery(q: Query, id: string) {
  const [delivery] = await q<{ state: DeliveryState }>('select state from starnex.deliveries where order_id = $1 for update', [id]);
  if (delivery?.state === 'sending' || delivery?.state === 'landed') throw new UserError('Buyurtma hozir avtomatik yuborilyapti. Bir necha daqiqa kuting.');
  await q(`update starnex.deliveries set state = 'cancelled', updated_at = now() where order_id = $1 and state in ('queued','preparing')`, [id]);
}

const expireOrders = (q: Query) => q(`update starnex.orders set status = 'expired' where id in (
  select id from starnex.orders where status = 'awaiting_payment' and expires_at < now() for update skip locked)`);

async function lockOrder(q: Query, id: string): Promise<Order> {
  const [order] = await q<Order>(`select ${columns} from starnex.orders o where o.id = $1 for update`, [id]);
  if (!order) throw new UserError('Buyurtma topilmadi', 404);
  return order;
}

/** A card payment is recognised by its amount, so every open order gets a slightly different one. */
async function reserveAmount(q: Query, total: number, userId: number) {
  await q('select pg_advisory_xact_lock(746101)');
  // Recently closed orders keep their amount reserved, so that a late notice cannot match somebody else's order.
  const used = await q<{ amount: number; taken: boolean }>(`select payment_amount as amount, bool_or(status = 'awaiting_payment' or expires_at > now() - interval '2 hours') as taken from starnex.orders
    where method = 'card' and payment_amount between $1 - 1 and $2 + 1 and (status = 'awaiting_payment' or expires_at > now() - interval '2 hours' or (paid_at is null and user_id <> $3 and created_at > now() - interval '1 day'))
    group by payment_amount`, [total - 99, total - 1, userId]);
  const taken = new Set(used.filter(row => row.taken).map(row => row.amount)), risky = new Set(used.map(row => row.amount));
  // The smallest difference comes first. An amount somebody else left unpaid today is the last choice: they may still pay it, hours too late.
  const amounts = Array.from({ length: 99 }, (_, i) => total - i - 1).filter(amount => amount > 0 && !taken.has(amount));
  // A slip of the finger must not pay for somebody else: neighbours of a taken amount, round sums and the full price of another open order are avoided while there are others.
  const prices = new Set((await q<{ total: number }>(`select distinct total from starnex.orders where method = 'card' and total between $1 and $2 and (status = 'awaiting_payment' or expires_at > now() - interval '2 hours')`, [total - 99, total - 1])).map(row => row.total));
  const slips = (amount: number) => taken.has(amount - 1) || taken.has(amount + 1) || amount % 100 === 0 || prices.has(amount);
  const amount = amounts.find(amount => !risky.has(amount) && !slips(amount)) ?? amounts.find(amount => !risky.has(amount)) ?? amounts[0];
  if (amount) return amount;
  throw new UserError('Hozir bu summa uchun buyurtmalar juda ko‘p. Boshqa summa tanlang yoki birozdan keyin urinib ko‘ring.', 503);
}

type Purchase = { kind: 'stars'; method: 'card' | 'balance'; recipient: string; quantity: number; unitPrice?: number }
  | { kind: 'premium'; months: PremiumMonths; method: 'card' | 'balance'; recipient: string; unitPrice?: number; /** What it costs the shop now. */ cost: number | null }
  | { kind: 'nft'; nft: string; name: string; days: number; price: number; perDay: number; method: 'balance'; recipient: string; unitPrice?: number; /** The running rental that gets these days, and when it ends without them (Unix time). */ more?: { order: string; endsAt: number } }
  | { kind: 'gift'; gift: string; method: 'card' | 'balance'; recipient: string; unitPrice?: number; note?: string; /** A whole hour to send it at (Unix time). */ sendAt?: number };
/** A purchase that can follow its top-up by itself. A rental cannot: the buyer has to link Telegram first, and the market does not wait. */
export type Following = Exclude<Purchase, { kind: 'nft' }>;
type NewOrder = Purchase | { kind: 'balance'; amount: number; buy?: Following };

/** What a purchase costs now and how it is called. Throws when it cannot be bought. `follows`: the price may have fallen since the buyer saw it. */
async function offer(q: Query, userId: number, input: Purchase, config: AppConfig, follows = false, /** What was promised with an open payment. */ promised: { sale?: number; personal?: boolean; loyal?: boolean } = {}) {
  // Two buyers must not both get the last place of a limited sale.
  if (config.saleLimit && input.kind !== 'nft') { await q('select pg_advisory_xact_lock(746110)'); config = await readShop(q); }
  const [gift] = input.kind === 'gift' ? await q<ListedGift & { stars: GiftSize }>('select id, emoji, stars from starnex.gifts where id = $1 and on_sale and stars = any($2::int[])', [input.gift, [...giftSizes]]) : [];
  if (input.kind === 'gift' && (!gift || !config.giftsOn)) throw new UserError('Bu sovg‘a hozir sotuvda yo‘q');
  if (input.kind === 'gift' && input.sendAt !== undefined) {
    const ahead = input.sendAt - Date.now() / 1000;
    // A payment by card may come a little after the hour: then the gift goes at once. Much later it is no longer what the buyer wanted.
    if (follows ? ahead < -3600 : ahead < 2 * GIFT_LEAD) throw new UserError('Tanlangan soat o‘tib ketdi. Boshqa vaqtni tanlang.');
    if (input.sendAt % 3600 || ahead > planDays * 86_400) throw new UserError(`To‘liq soatni tanlang, ko‘pi bilan ${planDays} kun oldinga`, 400);
    if (!follows && !config.autoGift) throw new UserError('Vaqtga qo‘yish hozir ishlamayapti. “Hozir”ni tanlang.');
  }
  if (input.kind === 'premium') {
    if (!config.premiumOn || !config[`premium${input.months}`]) throw new UserError('Telegram Premium hozir sotuvda yo‘q');
    // Telegram gives Premium only to those who have none, so a second one for the same person could not be delivered.
    await q('select pg_advisory_xact_lock(746108)');
    if ((await q(`select 1 from starnex.orders where kind = 'premium' and lower(recipient) = lower($1) and (status = 'paid' or (status = 'completed' and completed_at > now() - interval '15 minutes')) limit 1`, [input.recipient])).length) throw new UserError(`@${input.recipient} uchun Premium allaqachon olingan`);
  }
  if (input.kind === 'nft') {
    if (config.rentOn < (config.adminIds.includes(userId) ? 1 : 2)) throw new UserError('NFT ijara hozir sotuvda yo‘q');
    await q('select pg_advisory_xact_lock(746109)');
    if (input.more) await runningRental(q, userId, input.more.order);
    else if ((await q(`select 1 from starnex.rentals r join starnex.orders o on o.id = r.order_id where r.nft = $1 and (o.status = 'paid' or r.ends_at > now()) limit 1`, [input.nft])).length) throw new UserError('Bu NFT’ni hozirgina olib qo‘yishdi. Boshqasini tanlang.');
  }
  if (input.kind === 'stars' && (input.quantity < config.minStars || input.quantity > config.maxStars)) throw new UserError(`${config.minStars} dan ${config.maxStars} gacha Stars tanlang`, 400);
  const list = input.kind === 'nft' ? input.price : input.kind === 'premium' ? config[`premium${input.months}`] : gift ? config[`gift${gift.stars}`] : config.pricePerStar, sale = currentSale(config);
  const general = input.kind === 'nft' || await usedSale(q, userId, config) ? 0 : Math.max(promised.personal ? 0 : promised.sale ?? 0, input.kind === 'premium' ? saleOf(sale, 'premium', input.months) : gift ? saleOf(sale, 'gifts', gift.id) : saleOf(sale, 'stars', input.kind === 'stars' ? input.quantity : 0));
  // A sale of the customer's own counts when it gives more. With an open payment it is kept after its time, but never more often than allowed.
  let own = 0, loyal = 0;
  if (input.kind !== 'nft') {
    loyal = Math.max((await loyalOf(q, userId, config))?.percent ?? 0, promised.loyal ? promised.sale ?? 0 : 0);
    own = (await ownSale(q, userId))?.[input.kind === 'gift' ? 'gifts' : input.kind] ?? 0;
    if (promised.personal && !promised.loyal && promised.sale && (await q('select 1 from starnex.personal_sales where user_id = $1 and (uses is null or uses > 0)', [userId])).length) own = Math.max(own, promised.sale);
  }
  // Where a regular customer's price is as good, no turn of the personal sale is spent.
  const personal = Math.max(own, loyal) > general, percent = Math.max(own, loyal, general), unitPrice = salePrice(list, percent);
  // The buyer must pay the price they saw, not one that changed a moment ago.
  if (input.unitPrice !== undefined && (follows ? input.unitPrice < unitPrice : input.unitPrice !== unitPrice)) throw new UserError('Narx yangilandi. Yangi narxni ko‘rib, qaytadan bosing.');
  const quantity = input.kind === 'stars' ? input.quantity : input.kind === 'premium' ? input.months : input.kind === 'nft' ? input.days : gift.stars;
  return {
    percent, personal, loyal: personal && loyal >= own, discount: (list - unitPrice) * (input.kind === 'stars' ? quantity : 1), unitPrice, quantity, total: input.kind === 'stars' ? quantity * unitPrice : unitPrice, gift: input.kind === 'nft' ? input.nft : gift?.id ?? null,
    label: input.kind === 'nft' ? rentLabel(input.name, input.days, Boolean(input.more)) : gift ? `${gift.emoji} ${giftName(gift.id, gift.emoji)}` : input.kind === 'premium' ? premiumLabel(input.months) : null,
  };
}

/** Takes the price from the balance and queues the delivery. The caller has locked the buyer's row. */
async function buyFromBalance(q: Query, user: { id: number; balance: number }, input: Purchase, item: Awaited<ReturnType<typeof offer>>, config: AppConfig, id: string) {
  if (user.balance < item.total) throw new UserError('Balansingizda mablag‘ yetarli emas');
  const [order] = await q<Order>(`insert into starnex.orders as o
    (id, user_id, kind, method, recipient, quantity, unit_price, total, payment_amount, cashback_percent, status, paid_at, expires_at, gift, gift_label, cost_guess, note, discount, personal, loyal, send_at)
    values ($1,$2,$3,'balance',$4,$5,$6,$7,$7,$8,'paid', now(), now() + make_interval(mins => $9), $10, $11, $12, $13, $14, $15, $16, to_timestamp($17)) returning ${columns}`,
  [id, user.id, input.kind, input.recipient, item.quantity, item.unitPrice, item.total, config.cashbackPercent, config.paymentMinutes, item.gift, item.label, input.kind === 'premium' ? input.cost : null, input.kind === 'gift' ? input.note || null : null, item.discount, item.personal, item.loyal, input.kind === 'gift' ? input.sendAt ?? null : null]);
  if (item.personal && !item.loyal) await q('update starnex.personal_sales set uses = uses - 1 where user_id = $1 and uses > 0', [user.id]);
  if (input.kind === 'nft') await q('insert into starnex.rentals(order_id, nft, per_day, extended_from, ends_before) values ($1,$2,$3,$4,to_timestamp($5))', [id, input.nft, input.perDay, input.more?.order ?? null, input.more?.endsAt ?? null]);
  await changeBalance(q, { key: `purchase:${id}`, userId: user.id, orderId: id, type: 'purchase', amount: -item.total });
  if (item.discount && !item.personal && config.saleLimit) {
    const { saleTaken, saleLimit } = await readShop(q);
    // Written down as ended, so that a refund does not start it again.
    if (saleLimit && saleTaken >= saleLimit) await q(`insert into starnex.settings(name, value, updated_by) values ('saleUntil', $1, 0), ('saleEnded', $2, 0) on conflict (name) do update set value = excluded.value, updated_by = 0, updated_at = now()`, [Math.floor(Date.now() / 1000), saleTaken]);
  }
  return queueDelivery(q, order);
}
const sellsTo = (config: AppConfig, account: { id: number; blocked: boolean }) => {
  if (account.blocked) throw new UserError(`Akkauntingiz uchun xaridlar to‘xtatilgan. Yordam: @${supportName}`, 403);
  // The owner may still try the shop out.
  if (config.closed && !config.adminIds.includes(account.id)) throw new UserError(config.closedText || closedNote, 503);
};

/** `requestId` becomes the order's id: a request repeated after a lost answer finds the first order instead of paying again. */
export async function createOrder(user: TelegramWebAppUser, input: NewOrder, requestId?: string): Promise<{ order: Order; repeated: boolean }> {
  return transaction(async q => {
    await upsertUser(q, user);
    const [account] = await q<{ balance: number; blocked: boolean }>('select balance, blocked from starnex.users where id = $1 for update', [user.id]);
    if (requestId) {
      const [made] = await q<Order>(`select ${columns} from starnex.orders o where o.id = $1`, [requestId]);
      if (made?.userId === user.id) return { order: made, repeated: true };
      if (made) throw new UserError('Buyurtma topilmadi', 404);
    }
    const config = await readShop(q);
    sellsTo(config, { id: user.id, blocked: account.blocked });
    const id = requestId ?? randomUUID();
    if (input.kind !== 'balance') {
      const item = await offer(q, user.id, input, config);
      await expireOrders(q);
      return { order: await buyFromBalance(q, { id: user.id, balance: account.balance }, input, item, config, id), repeated: false };
    }
    const next = input.buy ? { ...input.buy, ...await offer(q, user.id, input.buy, config) } : null;
    if (next && account.balance + input.amount < next.total) throw new UserError('Bu summa xaridga yetmaydi. Ko‘proq summa yozing.', 400);
    await expireOrders(q);
    const buy = next && input.buy && { ...input.buy, unitPrice: next.unitPrice, sale: next.percent, personal: next.personal, loyal: next.loyal, label: itemLabel({ kind: input.buy.kind, gift: next.gift, giftLabel: next.label, quantity: next.quantity }) };
    // The same purchase asked for again gets the payment that is already open: two of them could both be paid.
    const [same] = buy ? await q<Order>(`select ${columns} from starnex.orders o where o.user_id = $1 and o.status = 'awaiting_payment' and o.claimed_at is null and o.total = $2 and o.then_buy - 'cost' = $3::jsonb - 'cost' and o.expires_at > now() + interval '5 minutes' order by o.created_at desc limit 1`, [user.id, input.amount, JSON.stringify(buy)]) : [];
    if (same) return { order: same, repeated: true };
    const [open] = await q<{ count: number }>(`select count(*)::int as count from starnex.orders where user_id = $1 and status = 'awaiting_payment'`, [user.id]);
    if (open.count >= MAX_OPEN_ORDERS) throw new UserError(`Sizda ${MAX_OPEN_ORDERS} ta to‘lanmagan buyurtma bor. Avval ularni to‘lang yoki bekor qiling.`);
    // Every order keeps its amount reserved for hours, and a sum has only 99 of them: one person must not take them all.
    const [idle] = await q<{ count: number }>(`select count(*)::int as count from starnex.orders where user_id = $1 and method = 'card' and paid_at is null and created_at > now() - interval '2 hours'`, [user.id]);
    if (idle.count >= MAX_UNPAID) throw new UserError(`Ko‘p to‘lov ochib, to‘lamadingiz. Birozdan keyin urinib ko‘ring yoki @${supportName} ga yozing.`, 429);
    const [order] = await q<Order>(`insert into starnex.orders as o (id, user_id, kind, method, unit_price, total, payment_amount, status, expires_at, then_buy)
      values ($1,$2,'balance','card',1,$3,$4,'awaiting_payment', now() + make_interval(mins => $5), $6::jsonb) returning ${columns}`,
    [id, user.id, input.amount, await reserveAmount(q, input.amount, user.id), config.paymentMinutes, buy ? JSON.stringify(buy) : null]);
    return { order, repeated: false };
  });
}

/** An order this buyer has already made with the same request, whose answer was lost. */
export const madeBefore = (userId: number, id: string) => transaction(async q => (await q<Order>(`select ${columns} from starnex.orders o where o.id = $1 and o.user_id = $2`, [id, userId]))[0] ?? null);

export async function getAccount(user: TelegramWebAppUser) {
  return transaction(async q => {
    await upsertUser(q, user);
    await expireOrders(q);
    const [account] = await q<{ balance: number }>('select balance from starnex.users where id = $1', [user.id]);
    const orders = await q<Order>(`select ${columns} from starnex.orders o where o.user_id = $1 and o.id in (
      select id from (select id, status, row_number() over (partition by kind order by created_at desc) as place from starnex.orders where user_id = $1) mine where place <= 40 or status in ('awaiting_payment','paid'))
      order by o.created_at desc`, [user.id]); // The newest of every kind, so that payments never push purchases out.
    // Money that arrived without an order, so that the app can announce it.
    const credits = await q<{ id: number; amount: number }>(`select id, amount from starnex.ledger
      where user_id = $1 and amount > 0 and type in ('adjustment','weekly_bonus','promo','referral') order by id desc limit 10`, [user.id]);
    const income = await q(`select id, type, amount, note, created_at as "createdAt" from starnex.ledger where user_id = $1 and type not in ('topup','purchase') order by id desc limit 40`, [user.id]);
    const [totals] = await q(`select coalesce(sum(o.total) filter (where o.kind = 'balance'), 0)::bigint as topup, coalesce(sum(o.quantity) filter (where o.kind = 'stars'), 0)::bigint as stars,
      count(*) filter (where o.kind = 'gift')::int as gifts, count(*) filter (where o.kind = 'premium')::int as premium,
      count(*) filter (where o.kind = 'nft' and not exists(select 1 from starnex.rentals r where r.order_id = o.id and r.extended_from is not null))::int as rents
      from starnex.orders o where o.user_id = $1 and o.status = 'completed'`, [user.id]);
    const config = await readShop(q);
    return { balance: account.balance, own: await ownSale(q, user.id), loyal: await loyalOf(q, user.id, config), orders, credits, income, totals, saleUsed: await usedSale(q, user.id, config) };
  });
}

export async function cancelOrder(userId: number, id: string) {
  return transaction(async q => {
    const order = await lockOrder(q, id);
    if (order.userId !== userId) throw new UserError('Buyurtma topilmadi', 404);
    if (order.kind === 'gift' && order.status === 'paid' && order.sendAt) {
      // A planned gift can be taken back until the shop begins to make it ready.
      if ((await q('select 1 from starnex.orders o where o.id = $1 and (o.released_at is not null or exists(select 1 from starnex.deliveries d where d.order_id = o.id))', [id])).length) throw new UserError('Sovg‘a yo‘lga chiqyapti, endi bekor qilib bo‘lmaydi');
      return void await giveBack(q, order, null);
    }
    if (order.status !== 'awaiting_payment') throw new UserError('Bu buyurtmani endi bekor qilib bo‘lmaydi');
    if (order.checkAt) throw new UserError('Chekingiz tekshirilyapti, biroz kuting');
    await q(`update starnex.orders set status = 'cancelled' where id = $1`, [id]);
  });
}

/** The buyer says the money was sent. Null when the order is already settled; `first` is false when it was said before. */
export async function claimOrder(userId: number, id: string): Promise<{ order: Order; first: boolean } | null> {
  return transaction(async q => {
    const order = await lockOrder(q, id);
    if (order.userId !== userId) throw new UserError('Buyurtma topilmadi', 404);
    if (order.status !== 'awaiting_payment' && order.status !== 'expired') return null;
    const claimed = await q(`update starnex.orders set claimed_at = now() where id = $1 and claimed_at is null returning id`, [id]);
    return { order, first: claimed.length > 0 };
  });
}

/** Ties a picture of the transfer to the payment it is most likely for. `repeated`: the same picture came with another order. */
export async function attachCheck(userId: number, key: string): Promise<{ order: Order; repeated: boolean } | 'none' | 'enough'> {
  return transaction(async q => {
    const [open] = await q<{ id: string; count: number }>(`select id, check_count as count from starnex.orders where user_id = $1 and method = 'card' and created_at > now() - interval '2 days'
      and status in ('awaiting_payment','expired')
      order by case when check_count >= 3 then 5 when check_at is null and claimed_at is not null then 1 when check_at is null and status = 'awaiting_payment' then 2
        when check_at is not null then 3 else 4 end, claimed_at desc nulls last, created_at desc limit 1 for update`, [userId]);
    if (!open) return 'none';
    if (open.count >= 3) return 'enough'; // Every picture reaches the admin's chat.
    const repeated = (await q(`select 1 from starnex.orders where $1 = any(string_to_array(check_key, ' ')) and id <> $2 limit 1`, [key, open.id])).length > 0;
    const [order] = await q<Order>(`update starnex.orders o set claimed_at = coalesce(claimed_at, now()), check_at = now(), check_key = concat_ws(' ', check_key, $2::text), check_count = check_count + 1 where o.id = $1 returning ${columns}`, [open.id, key]);
    return { order, repeated };
  });
}

/** The admin found no such money. A bank notice that comes later still counts. */
export async function rejectOrder(id: string, adminId: number): Promise<Order> {
  return transaction(async q => {
    const order = await lockOrder(q, id);
    if (order.rejectedAt || !['awaiting_payment', 'expired', 'cancelled'].includes(order.status)) throw new UserError('Bu to‘lov allaqachon ko‘rib chiqilgan');
    const [updated] = await q<Order>(`update starnex.orders o set status = 'cancelled', rejected_at = now(), closed_by = $2 where o.id = $1 returning ${columns}`, [id, adminId]);
    return updated;
  });
}

async function markPaid(q: Query, order: Order, adminId: number | null): Promise<Order> {
  // A top-up is finished once the money is in; Stars still have to be delivered.
  const status = order.kind === 'balance' ? 'completed' : 'paid';
  const [updated] = await q<Order>(`update starnex.orders o set status = $2, paid_at = now(), completed_at = case when $2 = 'completed' then now() end, closed_by = $3
    where o.id = $1 returning ${columns}`, [order.id, status, adminId]);
  if (order.kind !== 'balance') return queueDelivery(q, updated);
  await changeBalance(q, { key: `topup:${order.id}`, userId: order.userId, orderId: order.id, type: 'topup', amount: order.total });
  return order.thenBuy ? { ...updated, ...await buyNext(q, order) } : updated;
}

/** Makes the purchase the top-up was for. Whatever goes wrong here, the money stays on the balance. */
async function buyNext(q: Query, topup: Order): Promise<Pick<Order, 'thenOrder' | 'thenNote'>> {
  await q('savepoint next_purchase');
  let thenOrder: string | null = null, thenNote: string | null = null;
  try {
    // Cancelled or paid a day late: the buyer has probably changed their mind.
    if (topup.status === 'cancelled' || Date.now() - new Date(topup.createdAt).getTime() > 24 * 3600_000) throw new UserError('To‘lov kechikib keldi.');
    const [{ buy }] = await q<{ buy: Following & { sale?: number; personal?: boolean; loyal?: boolean } }>('select then_buy as buy from starnex.orders where id = $1', [topup.id]);
    const [account] = await q<{ id: number; balance: number; blocked: boolean }>('select id, balance, blocked from starnex.users where id = $1 for update', [topup.userId]);
    const config = await readShop(q);
    sellsTo(config, account);
    // Whoever pays in time gets the price they saw, also when the sale has just ended.
    const promised = Date.now() - new Date(topup.expiresAt).getTime() < 30 * 60_000 ? { sale: buy.sale, personal: buy.personal, loyal: buy.loyal } : {};
    thenOrder = (await buyFromBalance(q, account, buy, await offer(q, topup.userId, buy, config, true, promised), config, randomUUID())).id;
  } catch (error) {
    await q('rollback to savepoint next_purchase');
    if (!(error instanceof UserError)) console.error('Could not go on with a purchase:', error instanceof Error ? error.message : error);
    thenNote = error instanceof UserError ? error.message : 'Kutilmagan xato.';
  }
  await q('update starnex.orders set then_order = $2, then_note = $3 where id = $1', [topup.id, thenOrder, thenNote]);
  return { thenOrder, thenNote };
}
export const getOrder = (id: string) => transaction(q => lockOrder(q, id));

/** Top-ups that were opened and never paid, whose buyer has not been asked yet. At most one question a week for each. `next`: seconds until another one runs out. */
export const takeUnpaid = () => transaction(async q => {
  const { remindUnpaid } = await readShop(q);
  if (!remindUnpaid) return { unpaid: [], next: null };
  const open = `from starnex.orders o join starnex.users u on u.id = o.user_id where o.kind = 'balance' and o.status in ('awaiting_payment','expired') and o.claimed_at is null and o.check_at is null and o.nudged_at is null
    and o.expires_at > now() - interval '14 hours' and not u.blocked and not u.silent
    and not exists(select 1 from starnex.orders p where p.user_id = o.user_id and p.id <> o.id and (p.paid_at > o.created_at or p.nudged_at > now() - interval '7 days' or (p.status = 'awaiting_payment' and p.created_at > o.created_at)))`;
  const ids = await q<{ id: string }>(`select distinct on (o.user_id) o.id ${open} and o.expires_at < now() - interval '1 minute' order by o.user_id, o.created_at desc`);
  const unpaid = ids.length ? await q<Order>(`update starnex.orders o set nudged_at = now() where o.id = any($1::uuid[]) and o.nudged_at is null returning ${columns}`, [ids.map(({ id }) => id)]) : [];
  const [{ next }] = await q<{ next: number | null }>(`select ceil(extract(epoch from min(o.expires_at) - now()) + 61)::int as next ${open}`);
  return { unpaid, next };
});

const receiptKey = (amount: number, paidAt: Date) => `humo:${Math.floor(paidAt.getTime() / 1000)}:${amount}`;
const orderOfReceipt = async (q: Query, amount: number, paidAt: Date) => (await q<Order>(`select ${columns} from starnex.orders o
      where o.method = 'card' and o.payment_amount = $1 and o.status in ('awaiting_payment','expired','cancelled')
        and o.created_at <= $2::timestamptz + interval '1 minute' and o.expires_at >= $2::timestamptz - interval '2 minutes'
      order by (o.status = 'awaiting_payment') desc, o.created_at desc limit 1 for update`, [amount, paidAt.toISOString()]))[0];

/** The order that a notice seems to belong to. Nothing is confirmed. */
export const findByReceipt = (amount: number, paidAt: Date) => transaction(async q =>
  (await q('select 1 from starnex.receipts where key = $1', [receiptKey(amount, paidAt)])).length ? null : await orderOfReceipt(q, amount, paidAt) ?? null);

/** Matches a bank notice to the order that was open when the money arrived. */
export async function confirmByReceipt(amount: number, paidAt: Date): Promise<Order | null> {
  const key = receiptKey(amount, paidAt);
  return transaction(async q => {
    // One notice may arrive twice (webhook retry, or business message plus forward).
    await q('select pg_advisory_xact_lock(746102)');
    if ((await q('select 1 from starnex.receipts where key = $1', [key])).length) return null;
    const order = await orderOfReceipt(q, amount, paidAt);
    if (!order) return null;
    await q('insert into starnex.receipts(key, order_id, amount, paid_at) values ($1,$2,$3,$4)', [key, order.id, amount, paidAt.toISOString()]);
    return markPaid(q, order, null);
  });
}

export type NoticeResult = 'matched' | 'no_order' | 'unreadable';
/** Lets the admin see that bank notices reach the bot. Repeats of the same notice keep the first result. */
export async function recordNotice(receivedAt: Date, result: NoticeResult) {
  await transaction(q => q(`insert into starnex.last_notice as n (received_at, result) values ($1,$2)
    on conflict (id) do update set received_at = excluded.received_at, result = excluded.result where excluded.received_at > n.received_at`, [receivedAt.toISOString(), result]));
}

/** The buttons in the bot stay under old messages, so there a refusal is final; the panel can still take it back. */
export async function confirmManually(id: string, adminId: number, evenRejected = true) {
  return transaction(async q => {
    const order = await lockOrder(q, id);
    if (!evenRejected && order.status === 'cancelled' && order.rejectedAt) throw new UserError('Bu to‘lov rad etilgan. Adashgan bo‘lsangiz, admin panelda “Pul tushgan”ni bosing.');
    if (!['awaiting_payment', 'expired', 'cancelled'].includes(order.status)) throw new UserError('Bu buyurtma to‘lovi allaqachon ko‘rib chiqilgan');
    return markPaid(q, order, adminId);
  });
}

export type Finished = { order: Order; cashback: number; referral: { userId: number; amount: number } | null };
/** Thanks the one who invited this customer, once for each customer, when they have bought enough to earn it: else made-up friends would cost more than they bring. */
async function rewardInviter(q: Query, userId: number) {
  const { referralBonus, referralMin } = await readShop(q);
  if (!referralBonus) return null;
  const [{ spent }] = await q<{ spent: number }>(`select coalesce(sum(total), 0)::bigint as spent from starnex.orders where user_id = $1 and kind <> 'balance' and status = 'completed'`, [userId]);
  if (spent < referralMin) return null;
  const [inviter] = await q<{ id: number }>('select i.id from starnex.users u join starnex.users i on i.id = u.invited_by where u.id = $1 and not i.blocked and not u.blocked', [userId]);
  const paid = inviter && await changeBalance(q, { key: `referral:${userId}`, userId: inviter.id, orderId: null, type: 'referral', amount: referralBonus });
  return paid ? { userId: inviter.id, amount: referralBonus } : null;
}

async function finishOrder(q: Query, order: Order, adminId: number | null): Promise<Finished> {
  const [updated] = await q<Order>(`update starnex.orders o set status = 'completed', completed_at = now(), closed_by = $2 where o.id = $1 returning ${columns}`, [order.id, adminId]);
  const cashback = Math.floor(order.total * order.cashbackPercent / 100);
  await changeBalance(q, { key: `cashback:${order.id}`, userId: order.userId, orderId: order.id, type: 'cashback', amount: cashback });
  return { order: updated, cashback, referral: await rewardInviter(q, order.userId) };
}

export async function completeOrder(id: string, adminId: number): Promise<Finished> {
  return transaction(async q => {
    const order = await lockOrder(q, id);
    if (order.kind === 'balance' || order.status !== 'paid') throw new UserError('Bu buyurtma yetkazishni kutayotgani yo‘q');
    await releaseDelivery(q, id);
    return finishOrder(q, order, adminId);
  });
}

/** Closes a paid order and puts its money back on the balance. */
async function giveBack(q: Query, { id, userId, total }: Order, adminId: number | null) {
  const [updated] = await q<Order>(`update starnex.orders o set status = 'refunded', closed_by = $2 where o.id = $1 returning ${columns}`, [id, adminId]);
  await returnTurn(q, id);
  await changeBalance(q, { key: `refund:${id}`, userId, orderId: id, type: 'refund', amount: total });
  return updated;
}

export async function refundOrder(id: string, adminId: number) {
  return transaction(async q => {
    const order = await lockOrder(q, id);
    if (order.kind === 'balance' || order.status !== 'paid') throw new UserError('Faqat to‘langan va hali yetkazilmagan buyurtmani qaytarish mumkin');
    await releaseDelivery(q, id);
    return giveBack(q, order, adminId);
  });
}

export type Delivery = {
  orderId: string; state: DeliveryState; attempts: number; userId: number; kind: 'stars' | 'gift' | 'premium' | 'nft'; gift: string; note: string | null; /** The hour chosen for a gift (Unix time). */ sendAt: number | null; recipient: string; quantity: number;
  /** Of a gift: what is being paid now, and how many Stars were bought for it. */
  stage: 'topup' | 'gift' | null; bought: number | null; formId: string; sentAt: number;
  /** What the shop keeps from the order after cashback. */
  income: number;
  boc: string; bodyHash: string; seqno: number; validUntil: number; payTo: string; payNano: number; confirm: unknown; landedAt: number;
};
const deliveryColumns = `d.order_id as "orderId", d.state, d.attempts, o.user_id as "userId", o.kind, o.gift, o.note, extract(epoch from o.send_at)::bigint as "sendAt", o.recipient, o.quantity,
  d.stage, d.bought, d.form_id as "formId", extract(epoch from d.sent_at)::bigint as "sentAt",
  (o.payment_amount + o.discount - o.total * o.cashback_percent / 100)::bigint as income, d.boc, d.body_hash as "bodyHash", d.seqno, d.valid_until as "validUntil",
  d.pay_to as "payTo", d.pay_nano as "payNano", d.confirm, extract(epoch from d.landed_at)::bigint as "landedAt"`;
const deliveryJoin = 'starnex.deliveries d join starnex.orders o on o.id = d.order_id';

export const canPay = (userId: number, amount: number) => transaction(async q => (await q('select 1 from starnex.users where id = $1 and balance >= $2 and not blocked', [userId, amount])).length > 0);

/** A payment that was sent and whose outcome is not known yet. */
export async function getActiveDelivery(): Promise<Delivery | null> {
  return transaction(async q => (await q<Delivery>(`select ${deliveryColumns} from ${deliveryJoin} where d.state in ('sending','landed')`))[0] ?? null);
}

/** Takes the next order from the queue, or hands it back to the admin when automatic delivery is off. */
export async function claimDelivery(ready: Record<Delivery['kind'], boolean>): Promise<Delivery | { off: Order } | 'later' | null> {
  return transaction(async q => {
    await q('select pg_advisory_xact_lock(746105)');
    // A server that stopped while preparing had not paid yet: its later save is refused because the attempt number changes.
    await q(`update starnex.deliveries set state = 'queued' where state = 'preparing' and updated_at < now() - interval '3 minutes'`);
    if ((await q(`select 1 from starnex.deliveries where state in ('preparing','sending','landed')`)).length) return 'later';
    const [next] = await q<{ id: string; kind: Delivery['kind'] }>(`select d.order_id as id, o.kind from ${deliveryJoin} where d.state = 'queued' and d.next_at <= now() order by d.next_at limit 1 for update of d`);
    if (!next) return (await q(`select 1 from starnex.deliveries where state = 'queued' limit 1`)).length ? 'later' : null;
    if (!ready[next.kind] || !isAutomatic(await readShop(q), next.kind)) {
      await q(`update starnex.deliveries set state = 'failed', error = 'off', updated_at = now() where order_id = $1`, [next.id]);
      const [order] = await q<Order>(`select ${columns} from starnex.orders o where o.id = $1`, [next.id]);
      return { off: order };
    }
    await q(`update starnex.deliveries set state = 'preparing', attempts = attempts + 1, updated_at = now() where order_id = $1`, [next.id]);
    return (await q<Delivery>(`select ${deliveryColumns} from ${deliveryJoin} where d.order_id = $1`, [next.id]))[0];
  });
}

/** Refuses a payment that the admin or the day's limit no longer allows. */
async function allowPayment(q: Query, delivery: Delivery, quantity: number) {
  const shop = await readShop(q);
  if (!isAutomatic(shop, delivery.kind)) throw new DeliveryError('Avtomatik yuborish o‘chirilgan');
  if (delivery.kind === 'nft') { if (!shop.rentOn) throw new DeliveryError('NFT ijara o‘chirilgan'); return; }
  if (delivery.kind === 'premium') {
    const [{ sent }] = await q<{ sent: number }>(`select count(*)::int as sent from ${deliveryJoin} where o.kind = 'premium' and ${sentToday}`);
    if (sent >= shop.dailyPremium) throw new DeliveryError(`Kunlik limit tugadi: bugun ${sent} ta Premium yuborildi`);
    return;
  }
  const today = await starsSentToday(q);
  if (today + quantity > shop.dailyStars) throw new DeliveryError(`Kunlik limit tugadi: bugun ${today} ⭐ yuborildi, limit ${shop.dailyStars} ⭐`);
}

/** Saves the gift's payment form. Only after this returns true may it be paid, and only this form. */
export async function recordGift(delivery: Delivery, formId: string, before: string[]) {
  return transaction(async q => {
    if ((await lockOrder(q, delivery.orderId)).status !== 'paid') return false;
    await allowPayment(q, delivery, Math.max(delivery.quantity, delivery.bought ?? 0));
    return (await move(q, delivery, 'sending', ", stage = 'gift', form_id = $5, confirm = $6::jsonb, sent_at = now(), error = null", [formId, JSON.stringify(before)])).length > 0;
  });
}

/** The Stars for a gift have arrived: the same order goes on, before any other can spend them. */
export async function markFunded(delivery: Delivery): Promise<Delivery | null> {
  return transaction(async q => {
    if (!(await move(q, delivery, 'preparing', ', stage = null')).length) return null;
    return (await q<Delivery>(`select ${deliveryColumns} from ${deliveryJoin} where d.order_id = $1`, [delivery.orderId]))[0];
  });
}

/** Saves the signed payment. Only after this returns true may it be sent. `bought`: Stars for the shop's own account, for a gift. */
export async function recordSending(delivery: Delivery, payment: { boc: string; bodyHash: string; seqno: number; validUntil: number; payTo: string; payNano: number; cost: number; confirm: unknown }, bought: number | null = null) {
  return transaction(async q => {
    const order = await lockOrder(q, delivery.orderId);
    if (order.status !== 'paid') return false;
    await allowPayment(q, delivery, bought ?? delivery.quantity);
    const saved = await q(`update starnex.deliveries set state = 'sending', boc = $3, body_hash = $4, seqno = $5, valid_until = $6, pay_to = $7, pay_nano = $8, cost = $9,
      confirm = $10::jsonb, bought = $11, stage = case when $11::int is null then null else 'topup' end, sent_at = now(), error = null, updated_at = now() where order_id = $1 and state = 'preparing' and attempts = $2 returning 1`,
    [delivery.orderId, delivery.attempts, payment.boc, payment.bodyHash, payment.seqno, payment.validUntil, payment.payTo, payment.payNano, payment.cost, JSON.stringify(payment.confirm), bought]);
    return saved.length > 0;
  });
}

const sentToday = `d.state in ('sending','landed','done','review') and d.sent_at >= (date_trunc('day', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent')`;
const starsSentToday = async (q: Query) => (await q<{ stars: number }>(`select coalesce(sum(greatest(o.quantity, d.bought)), 0)::int as stars from ${deliveryJoin}
  where o.kind not in ('premium','nft') and ${sentToday}`))[0].stars;

/** Moves a delivery on, unless somebody else already did. */
const move = (q: Query, delivery: Delivery, state: DeliveryState, extra = '', params: unknown[] = []) =>
  q(`update starnex.deliveries set state = $4, updated_at = now() ${extra} where order_id = $1 and state = $2 and attempts = $3 returning 1`, [delivery.orderId, delivery.state, delivery.attempts, state, ...params]);

export const markLanded = (delivery: Delivery) => transaction(async q => (await move(q, delivery, 'landed', ', landed_at = now()')).length > 0);
/** A planned gift that is ready before its hour lets others go first. Its Stars are on the account; should another gift take them, new ones are bought. */
export const holdGift = (delivery: Delivery) => transaction(async q => { await move(q, delivery, 'queued', ', bought = null, next_at = to_timestamp($5)', [delivery.sendAt! - 5]); });
export const retryDelivery = (delivery: Delivery, seconds: number) => transaction(async q => { await move(q, delivery, 'queued', ', next_at = now() + make_interval(secs => $5)', [seconds]); });

/** No money left the wallet: the order goes back to manual delivery. Returns it when this call made the change. */
export async function failDelivery(delivery: Delivery, reason: string): Promise<Order | null> {
  return transaction(async q => {
    const order = await lockOrder(q, delivery.orderId);
    return (await move(q, delivery, 'failed', ', error = $5', [reason])).length ? order : null;
  });
}

/** The gift of a running rental that may get more days. */
async function runningRental(q: Query, userId: number, id: string): Promise<string> {
  const [found] = await q<{ nft: string }>(`select o.gift as nft from starnex.orders o where o.id = $1 and o.user_id = $2 and ${lastRental}`, [id, userId]);
  if (!found) throw new UserError('Bu ijarani uzaytirib bo‘lmaydi: u tugagan yoki uzaytirilyapti.');
  return found.nft;
}
export const getRunningRental = (userId: number, id: string) => transaction(q => runningRental(q, userId, id));
/** Customers may buy more days once that has worked with real money for the admin. */
export const extendingWorks = () => transaction(async q => (await q('select 1 from starnex.rentals where extended_from is not null and rented_at is not null limit 1')).length > 0);

/** Rentals that end within a day (those of a single day: within four hours) and whose renter has not been told, each once. `next`: seconds until another one is due. */
export async function takeEndingRentals(): Promise<{ ending: Order[]; next: number | null }> {
  return transaction(async q => {
    const due = `r.ends_at - case when o.quantity > 1 then interval '1 day' else interval '4 hours' end`, open = `from starnex.rentals r join starnex.orders o on o.id = r.order_id where r.reminded_at is null and ${lastRental}`;
    const ids = (await q<{ id: string }>(`select o.id ${open} and ${due} <= now() for update of r`)).map(({ id }) => id);
    if (ids.length) await q('update starnex.rentals set reminded_at = now() where order_id = any($1::uuid[])', [ids]);
    const ending = ids.length ? await q<Order>(`select ${columns} from starnex.orders o where o.id = any($1::uuid[])`, [ids]) : [];
    const [{ next }] = await q<{ next: number | null }>(`select ceil(extract(epoch from min(${due}) - now()))::int as next ${open}`);
    return { ending, next };
  });
}

/** `endsBefore`: set when the order only adds days to a rental. */
export type Rental = { nft: string; perDay: number; rentedAt: Date | null; endsAt: Date | null; endsBefore: Date | null };
export const getRental = (orderId: string) => transaction(async q => (await q<Rental>('select nft, per_day as "perDay", rented_at as "rentedAt", ends_at as "endsAt", ends_before as "endsBefore" from starnex.rentals where order_id = $1', [orderId]))[0]);
/** The market has confirmed the rent: from now on the gift only has to be shown, never paid for again. */
export const markRented = (orderId: string, endsAt: number) => transaction(async q => { await q('update starnex.rentals set rented_at = coalesce(rented_at, now()), ends_at = to_timestamp($2) where order_id = $1', [orderId, endsAt]); });
/** No money left the wallet and nobody can rent it by hand, so the buyer gets the money back at once. Null when somebody else has settled it. */
export async function returnRental(delivery: Delivery, reason: string): Promise<Order | null> {
  return transaction(async q => {
    const order = await lockOrder(q, delivery.orderId);
    if ((await q('select 1 from starnex.rentals where order_id = $1 and rented_at is not null', [order.id])).length) return null;
    if (!(await move(q, delivery, 'failed', ', error = $5', [reason])).length || order.status !== 'paid') return null;
    const [updated] = await q<Order>(`update starnex.orders o set status = 'refunded' where o.id = $1 returning ${columns}`, [order.id]);
    await changeBalance(q, { key: `refund:${order.id}`, userId: order.userId, orderId: order.id, type: 'refund', amount: order.total });
    return updated;
  });
}
/** The same for a gift planned for an hour: its buyer hears at once, not when the admin wakes up. */
export const returnGift = (delivery: Delivery, reason: string) => transaction(async q => {
  const order = await lockOrder(q, delivery.orderId);
  if (order.status !== 'paid' || !(await move(q, delivery, 'failed', ', error = $5', [reason])).length) return null;
  return giveBack(q, order, null);
});
/** The buyer has linked Telegram again and wants the gift they already rented to be shown. */
export async function showRentalAgain(userId: number, id: string) {
  await transaction(async q => {
    const order = await lockOrder(q, id);
    if (order.userId !== userId || order.kind !== 'nft') throw new UserError('Buyurtma topilmadi', 404);
    if (!(await q('select 1 from starnex.rentals where order_id = $1 and rented_at is not null', [id])).length) throw new UserError('Ijara hali boshlanmagan');
  });
  await requestDelivery(id);
}

/** The money may be gone: somebody has to look, and nothing more is sent until the admin switches it on again. */
export async function parkDelivery(delivery: Delivery, reason: string): Promise<Order | null> {
  return transaction(async q => {
    const order = await lockOrder(q, delivery.orderId);
    if (!(await move(q, delivery, 'review', ', error = $5', [reason])).length) return null;
    // A gift's own payment says nothing about the wallet; any other doubt stops everything that the wallet pays for.
    // A rental whose payment did arrive is a matter with the market only.
    const stop = [...(delivery.kind === 'nft' ? ['rentOn'] : []), ...(delivery.stage === 'gift' || (delivery.kind === 'nft' && delivery.state === 'landed') ? [] : ['autoDelivery', 'autoPremium']), ...(delivery.kind === 'gift' ? ['autoGift'] : [])];
    for (const name of stop) await q(`insert into starnex.settings(name, value, updated_by) values ($1, 0, 0) on conflict (name) do update set value = 0, updated_by = 0, updated_at = now()`, [name]);
    return order;
  });
}

/** Which version of the bot's own profile Telegram has already been given. */
export const getBotProfile = () => transaction(async q => (await q<{ value: number }>("select value from starnex.settings where name = 'botProfile'"))[0]?.value ?? 0);
export const saveBotProfile = (version: number) => transaction(async q => { await q(`insert into starnex.settings(name, value, updated_by) values ('botProfile', $1, 0)
  on conflict (name) do update set value = excluded.value, updated_at = now()`, [version]); });

/** Which version of the channel's picture has been set; negative when Telegram refused it. */
export const getChannelPhoto = () => transaction(async q => (await q<{ value: number }>("select value from starnex.settings where name = 'channelPhoto'"))[0]?.value ?? 0);
export const saveChannelPhoto = (version: number) => transaction(async q => { await q(`insert into starnex.settings(name, value, updated_by) values ('channelPhoto', $1, 0)
  on conflict (name) do update set value = excluded.value, updated_at = now()`, [version]); });

/** The Telegram channel where sales are posted, 0 when there is none. */
export const getChannelId = () => transaction(async q => (await q<{ value: number }>(`select value from starnex.settings where name = 'channelId'`))[0]?.value ?? 0);
export const saveChannelId = (id: number) => transaction(async q => { await q(`insert into starnex.settings(name, value, updated_by) values ('channelId', $1, 0)
  on conflict (name) do update set value = excluded.value, updated_at = now()`, [id]); });

/** Marks a sale as posted. False when it already was, so that no sale appears twice. */
export const claimPost = (id: string) => transaction(async q => (await q('update starnex.orders set posted_at = now() where id = $1 and posted_at is null returning id', [id])).length > 0);
export const releasePost = (id: string) => transaction(async q => { await q('update starnex.orders set posted_at = null where id = $1', [id]); });
/** Sales since automatic delivery first worked that the channel has not shown yet, oldest first. */
export const unpostedSales = () => transaction(q => q<Order>(`select * from (select ${columns} from starnex.orders o
  where o.kind <> 'balance' and o.status = 'completed' and o.posted_at is null
    and (o.kind = 'stars' or o.completed_at > now() - interval '1 day') -- Gifts were not posted before 2026-12-28: old ones must not flood the channel.
    and o.completed_at >= (select min(f.completed_at) from starnex.orders f join starnex.deliveries d on d.order_id = f.id where d.state = 'done')
  order by o.completed_at desc limit 10) s order by "completedAt"`));

/** Which sale of its day a delivered order was, and how long the buyer waited after paying. */
export const saleNumber = (id: string) => transaction(async q => (await q<{ number: number; seconds: number; today: boolean }>(`select
    (o.completed_at at time zone 'Asia/Tashkent')::date = (now() at time zone 'Asia/Tashkent')::date as today,
    greatest(1, round(extract(epoch from o.completed_at - o.paid_at)))::int as seconds,
    (select count(*) from starnex.orders s where s.kind <> 'balance' and s.status = 'completed' and s.completed_at <= o.completed_at
      and s.completed_at >= date_trunc('day', o.completed_at at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent')::int as number
  from starnex.orders o where o.id = $1`, [id]))[0]);

/** Takes on the daily reports up to this day (counted since 1970) and returns the first one still to post. The very first call only sets the start. */
export const takeReports = (day: number) => transaction(async q => {
  await q("insert into starnex.settings(name, value, updated_by) values ('reportedDay', $1, 0) on conflict (name) do nothing", [day]);
  const [{ value }] = await q<{ value: number }>("select value from starnex.settings where name = 'reportedDay' for update");
  if (value < day) await q("update starnex.settings set value = $1, updated_at = now() where name = 'reportedDay'", [day]);
  return value + 1;
});
/** A report could not be posted: this is the last day that was. */
export const returnReports = (day: number) => transaction(async q => { await q("update starnex.settings set value = $1, updated_at = now() where name = 'reportedDay'", [day]); });
export const salesOfDay = (from: Date, to: Date) => transaction(async q => (await q<{ stars: number; gifts: number; premium: number; rentals: number; buyers: number }>(`select coalesce(sum(quantity) filter (where kind = 'stars'), 0)::int as stars, count(*) filter (where kind = 'gift')::int as gifts, count(*) filter (where kind = 'premium')::int as premium, count(*) filter (where kind = 'nft')::int as rentals, count(distinct user_id)::int as buyers
  from starnex.orders where kind <> 'balance' and status = 'completed' and completed_at >= $1 and completed_at < $2`, [from.toISOString(), to.toISOString()]))[0]);

/** Paid orders and pictures of transfers that wait for the admin. Each is handed out once; `next` is when the following one is due. */
export const takeLateOrders = () => transaction(async q => {
  const { alertMinutes } = await readShop(q);
  if (!alertMinutes) return { late: [], next: null };
  const waiting = `from starnex.orders o where o.alerted_at is null and ((o.kind <> 'balance' and o.status = 'paid' and (o.send_at is null or o.send_at <= now())) or (o.check_at is not null and o.status in ('awaiting_payment','expired')))`;
  const since = `(case when o.status = 'paid' then greatest(o.paid_at, o.send_at) else o.check_at end)`;
  const late = await q<Order>(`update starnex.orders o set alerted_at = now() where o.id in (select o.id ${waiting} and ${since} <= now() - make_interval(mins => $1) for update skip locked) returning ${columns}`, [alertMinutes]);
  const [{ seconds }] = await q<{ seconds: number | null }>(`select extract(epoch from min(${since}) + make_interval(mins => $1) - now())::float8 as seconds ${waiting}`, [alertMinutes]);
  return { late, next: seconds };
});
/** Everything that waits for the admin's hand. */
export const countWaiting = () => transaction(async q => (await q<{ orders: number; checks: number }>(`select count(*) filter (where kind <> 'balance' and status = 'paid' and (send_at is null or send_at <= now()))::int as orders,
  count(*) filter (where claimed_at is not null and status in ('awaiting_payment','expired') and created_at > now() - interval '3 days')::int as checks from starnex.orders`))[0]);
/** True for one caller a day: the admin's morning report goes out once, also while two servers overlap. */
export const takeMorning = (day: number) => transaction(async q => (await q(`insert into starnex.settings as s (name, value, updated_by) values ('morningDay', $1, 0)
  on conflict (name) do update set value = excluded.value, updated_at = now() where s.value < excluded.value returning 1`, [day])).length > 0);
export const returnMorning = (day: number) => transaction(async q => { await q("update starnex.settings set value = $1 where name = 'morningDay'", [day - 1]); });
export const saveWalletDay = (day: string, ton: number, stars: number) => transaction(async q => { await q('insert into starnex.wallet_days(day, ton, stars) values ($1::date, $2, $3) on conflict (day) do nothing', [day, ton, stars]); });
export const usernameOf = (id: number) => transaction(async q => (await q<{ username: string | null }>('select username from starnex.users where id = $1', [id]))[0]?.username ?? null);

export type ListedGift = { id: string; emoji: string; stars: number };
export const giftsOnSale = () => transaction(q => q<ListedGift>('select id, emoji, stars from starnex.gifts where on_sale'));
/** Saves what Telegram sells now and tells what changed. The first list ever is no news. */
export const saveGiftList = (gifts: ListedGift[]) => transaction(async q => {
  await q('select pg_advisory_xact_lock(746106)');
  const before = await q<ListedGift & { on: boolean; rested: boolean }>(`select id, emoji, stars, on_sale as "on", updated_at < now() - interval '3 days' as rested from starnex.gifts`);
  const was = new Map(before.map(gift => [gift.id, gift])), now = new Set(gifts.map(gift => gift.id));
  const removed = before.filter(gift => gift.on && !now.has(gift.id));
  for (const { id } of removed) await q('update starnex.gifts set on_sale = false, updated_at = now() where id = $1', [id]);
  for (const { id, emoji, stars } of gifts) {
    const old = was.get(id);
    if (!old?.on || old.stars !== stars || old.emoji !== emoji) await q(`insert into starnex.gifts(id, emoji, stars) values ($1,$2,$3)
      on conflict (id) do update set emoji = excluded.emoji, stars = excluded.stars, on_sale = true, updated_at = now()`, [id, emoji, stars]);
  }
  const added = gifts.filter(gift => !was.get(gift.id)?.on);
  // One that was missing for an hour is no news to customers.
  return { first: !before.length, added, fresh: added.filter(gift => was.get(gift.id)?.rested ?? true), removed };
});
/** Marks gifts as announced and returns those that may be: each once a month, and without `asked` customers hear of new gifts at most twice a day. */
export const claimGiftNews = (ids: string[], asked: boolean) => transaction(async q => {
  await q('select pg_advisory_xact_lock(746106)');
  if (!asked && (await q(`select 1 from starnex.gifts where announced_at > now() - interval '12 hours' limit 1`)).length) return [];
  return q<ListedGift>(`update starnex.gifts set announced_at = now() where id = any($1::text[]) and on_sale and (announced_at is null or announced_at < now() - ($2::int * interval '1 hour')) returning id, emoji, stars`, [ids, asked ? 1 : 720]);
});
export const returnGiftNews = (ids: string[]) => transaction(async q => { await q('update starnex.gifts set announced_at = null where id = any($1::text[])', [ids]); });

/** Remembers whether something is sold too close to its cost. True when that has just changed. */
export const noteLowProfit = (low: boolean) => transaction(async q => (await q(low
  ? `insert into starnex.settings(name, value, updated_by) values ('profitLow', 1, 0) on conflict (name) do update set value = 1, updated_at = now() where settings.value = 0 returning name`
  : `update starnex.settings set value = 0, updated_at = now() where name = 'profitLow' and value = 1 returning name`)).length > 0);
/** Remembers whether Fragment is reachable with the shop's login. True when that has just changed. */
export async function noteFragmentLogin(lost: boolean) {
  return transaction(async q => (await q(lost
    ? `insert into starnex.settings(name, value, updated_by) values ('fragmentLost', 1, 0)
       on conflict (name) do update set value = 1, updated_at = now() where settings.value = 0 returning name`
    : `update starnex.settings set value = 0, updated_at = now() where name = 'fragmentLost' and value = 1 returning name`)).length > 0);
}

export async function finishDelivery(delivery: Delivery) {
  return transaction(async q => {
    const order = await lockOrder(q, delivery.orderId);
    if (!(await move(q, delivery, 'done')).length || order.status !== 'paid') return null;
    return finishOrder(q, order, null);
  });
}

/** The admin sends an order through the queue: one that was never queued, or whose payment certainly did not leave. */
export async function requestDelivery(id: string) {
  return transaction(async q => {
    const order = await lockOrder(q, id);
    if (order.kind === 'balance' || order.status !== 'paid') throw new UserError('Bu buyurtma yetkazishni kutayotgani yo‘q');
    if (!isAutomatic(await readShop(q), order.kind)) throw new UserError('Avval avtomatik yuborishni yoqing');
    await q('update starnex.orders set send_at = null where id = $1', [id]); // The admin means now.
    const queued = await q(`insert into starnex.deliveries as d (order_id, state) values ($1, 'queued')
      on conflict (order_id) do update set state = 'queued', attempts = d.attempts + 1, next_at = now(), error = null, stage = null, bought = null, updated_at = now() where d.state = 'failed' returning 1`, [id]);
    if (!queued.length) throw new UserError('Bu buyurtma allaqachon yuborilyapti yoki tekshirishni kutyapti');
  });
}

type Rank = { userId: number; name: string | null; amount: number };
/** Who paid the most money in by card, whether the bank's notice or the admin with a receipt confirmed it. What the admin added by hand, bonuses and cashback do not count.
 *  Until 28 December 2026 the ranking counted Stars, and the prizes of those weeks go by that. */
const ranking = (q: Query, from: string, to: string, limit: number, byStars = false) => q<Rank>(`select o.user_id as "userId", u.first_name as name, sum(${byStars ? 'o.quantity' : 'o.total'})::bigint as amount
  from starnex.orders o join starnex.users u on u.id = o.user_id
  where ${byStars ? "o.kind = 'stars'" : "o.kind = 'balance' and o.method = 'card'"} and o.status = 'completed' and o.completed_at >= ${from} and o.completed_at < ${to}
  group by o.user_id, u.first_name order by amount desc, max(o.completed_at) limit ${limit}`);

export async function getLeaderboard(userId: number) {
  return transaction(async q => {
    const rows = await ranking(q, weekStart, `${weekStart} + interval '7 days'`, 20);
    const [week] = await q<{ endsAt: Date }>(`select ${weekStart} + interval '7 days' as "endsAt"`);
    return { endsAt: week.endsAt, leaders: rows.map(row => ({ name: row.name || 'Xaridor', amount: row.amount, isMe: row.userId === userId })) };
  });
}

export async function payWeeklyBonus() {
  return transaction(async q => {
    const prizes = weeklyPrizes(await readShop(q));
    const [week] = await q<{ key: string }>(`select to_char((${weekStart} - interval '7 days') at time zone 'Asia/Tashkent', 'YYYY-MM-DD') as key`);
    await q('select pg_advisory_xact_lock(746103)');
    const prefix = `weekly:${week.key}:`;
    if ((await q('select 1 from starnex.ledger where key like $1 limit 1', [`${prefix}%`])).length) throw new UserError('O‘tgan hafta bonusi allaqachon berilgan');
    const leaders = await ranking(q, `${weekStart} - interval '7 days'`, weekStart, prizes.length, week.key < '2026-12-28');
    const winners = leaders.map(({ userId }, i) => ({ userId, place: i + 1, amount: prizes[i] })).filter(winner => winner.amount > 0);
    if (!winners.length) throw new UserError('O‘tgan hafta uchun g‘oliblar yo‘q');
    for (const winner of winners) await changeBalance(q, { key: `${prefix}${winner.userId}`, userId: winner.userId, orderId: null, type: 'weekly_bonus', amount: winner.amount });
    return winners;
  });
}

/** Adds money to a customer or takes it away. The request id makes a repeated press harmless. */
export async function adjustBalance(input: { userId: number; amount: number; note: string; requestId: string }, adminId: number) {
  return transaction(async q => {
    const [account] = await q<{ balance: number }>('select balance from starnex.users where id = $1 for update', [input.userId]);
    if (!account) throw new UserError('Mijoz topilmadi', 404);
    const key = `adjust:${input.requestId}`;
    if ((await q('select 1 from starnex.ledger where key = $1', [key])).length) return { changed: false, balance: account.balance };
    if (account.balance + input.amount < 0) throw new UserError('Mijoz balansida buncha mablag‘ yo‘q');
    const changed = await changeBalance(q, { key, userId: input.userId, orderId: null, type: 'adjustment', amount: input.amount, note: input.note, adminId });
    return { changed, balance: account.balance + input.amount };
  });
}

export type Customer = { blocked: boolean; adminNote: string | null; id: number; username: string | null; name: string | null; balance: number; createdAt: Date; seenAt: Date; /** The hour of seenAt is known too. */ timed: boolean; orders: number; stars: number; spent: number };
/** Older customers have no hour written down until they come again. */
const lastSeen = 'coalesce((select max(e.at) from starnex.entries e where e.user_id = u.id), u.updated_at)';
const customerColumns = `u.blocked, u.admin_note as "adminNote", u.id, u.username, u.first_name as name, u.balance, u.created_at as "createdAt", ${lastSeen} as "seenAt", exists (select 1 from starnex.entries e where e.user_id = u.id) as timed,
  coalesce(s.orders, 0)::int as orders, coalesce(s.stars, 0)::int as stars, coalesce(s.spent, 0)::bigint as spent
  from starnex.users u left join (select user_id, count(*) as orders, sum(quantity) as stars, sum(total) as spent
    from starnex.orders where kind = 'stars' and status in ('paid','completed') group by user_id) s on s.user_id = u.id`;
const customerSorts = { recent: '"seenAt" desc', balance: 'u.balance desc, u.updated_at desc', stars: 'stars desc, u.id' };
export type CustomerSort = keyof typeof customerSorts;

export async function getCustomers(search: string, sort: CustomerSort) {
  return transaction(q => q<Customer>(`select ${customerColumns}
    where $1 = '' or strpos(lower(concat_ws(' ', u.id, u.username, u.first_name)), lower($1)) > 0
    order by ${customerSorts[sort]} limit 100`, [search]));
}

export const setCustomerNote = (id: number, note: string) => transaction(async q => {
  if (!(await q('update starnex.users set admin_note = $2 where id = $1 returning 1', [id, note || null])).length) throw new UserError('Mijoz topilmadi', 404);
});

export type TopSpan = 'day' | 'week' | 'month' | 'all';
/** Who has paid the most by card, only for the admin. Money that the admin gave by hand and bonuses are not counted. */
export async function getTopPayers(span: TopSpan) {
  const since = span === 'all' ? '' : `and o.paid_at >= (date_trunc('${span}', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent')`;
  const paid = `from starnex.orders o join starnex.users u on u.id = o.user_id where o.method = 'card' and o.paid_at is not null ${since}`;
  return transaction(async q => {
    const payers = await q<{ id: number; username: string | null; name: string | null; paid: number; times: number; lastAt: Date }>(`select u.id, u.username, u.first_name as name, sum(o.payment_amount)::bigint as paid, count(*)::int as times, max(o.paid_at) as "lastAt" ${paid}
      group by u.id order by paid desc, "lastAt" limit 100`);
    const [total] = await q<{ paid: number; people: number }>(`select coalesce(sum(o.payment_amount), 0)::bigint as paid, count(distinct o.user_id)::int as people ${paid}`);
    return { payers, total };
  });
}

export async function getCustomer(id: number) {
  return transaction(async q => {
    const [customer] = await q<Customer>(`select ${customerColumns} where u.id = $1`, [id]);
    if (!customer) throw new UserError('Mijoz topilmadi', 404);
    const history = await q<{ id: number; type: string; amount: number; note: string | null; createdAt: Date }>(`select id, type, amount, note, created_at as "createdAt"
      from starnex.ledger where user_id = $1 order by id desc limit 50`, [id]);
    const entries = await q<{ at: Date }>('select at from starnex.entries where user_id = $1 order by at desc limit 50', [id]);
    // Before the hours were kept, only the days were.
    const days = await q<{ day: string }>(`select to_char(v.day, 'DD.MM.YYYY') as day from starnex.visits v where v.user_id = $1
      and v.day < coalesce((select min(e.at at time zone 'Asia/Tashkent')::date from starnex.entries e where e.user_id = $1), 'infinity') order by v.day desc limit 30`, [id]);
    return { customer, history, entries: entries.map(({ at }) => at), days: days.map(({ day }) => day), own: await ownSale(q, id) };
  });
}

/** Refused payments leave the main list; the search and the "cancelled" filter still find them. */
export async function getAdminOverview(search: string, status: string) {
  return transaction(async q => {
    await expireOrders(q);
    const today = `(date_trunc('day', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent')`;
    const [stats] = await q<{ users: number; balances: number; waiting: number; completed: number; revenue: number; todayRevenue: number; todayStars: number }>(`select
      (select coalesce(sum(payment_amount), 0) from starnex.orders where method = 'card' and paid_at >= ${today})::bigint as "todayRevenue",
      (select coalesce(sum(quantity), 0) from starnex.orders where kind = 'stars' and status in ('paid','completed') and paid_at >= ${today})::int as "todayStars",
      (select count(*) from starnex.users)::int as users,
      (select coalesce(sum(balance), 0) from starnex.users)::bigint as balances,
      (select count(*) from starnex.orders where kind <> 'balance' and status = 'paid' and (send_at is null or send_at <= now()))::int as waiting,
      (select count(*) from starnex.orders where kind <> 'balance' and status = 'completed')::int as completed,
      (select coalesce(sum(payment_amount), 0) from starnex.orders where method = 'card' and paid_at is not null)::bigint as revenue`);
    const orders = await q<AdminOrder>(`select ${columns}, u.username as "buyerUsername", u.first_name as "buyerName"
      from starnex.orders o join starnex.users u on u.id = o.user_id
      where ($1 = '' or strpos(lower(concat_ws(' ', o.id, o.recipient, u.username, u.id, o.payment_amount)), lower($1)) > 0)
        and (($2 = 'all' and ($1 <> '' or o.status <> 'cancelled' or o.rejected_at is null)) or o.status = $2 or ($2 = 'claimed' and o.claimed_at is not null and o.status in ('awaiting_payment','expired')))
      order by o.created_at desc limit 100`, [search, status]);
    const starsToday = await starsSentToday(q);
    const problems = await q<{ id: string; error: string }>(`select d.order_id as id, d.error from ${deliveryJoin} where o.status = 'paid' and d.state in ('failed','review') and d.error <> 'off'`);
    const [notice] = await q<{ receivedAt: Date; result: NoticeResult }>('select received_at as "receivedAt", result from starnex.last_notice');
    const [todo] = await q<{ checks: number; lowProfit: boolean }>(`select (select count(*) from starnex.orders where claimed_at is not null and status in ('awaiting_payment','expired') and created_at > now() - interval '3 days')::int as checks,
      exists(select 1 from starnex.settings where name = 'profitLow' and value = 1) as "lowProfit"`);
    return { stats, orders, notice: notice ?? null, starsToday, problems, todo };
  });
}
