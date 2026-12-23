import { randomInt, randomUUID } from 'node:crypto';
import { getConfig } from './config';
import { transaction, type Query } from './db';
import type { TelegramWebAppUser } from './telegram-auth';

export type OrderStatus = 'awaiting_payment' | 'paid' | 'completed' | 'expired' | 'cancelled' | 'refunded';
export type Order = {
  id: string; userId: number; kind: 'stars' | 'balance'; method: 'card' | 'balance'; recipient: string; quantity: number;
  unitPrice: number; total: number; paymentAmount: number; status: OrderStatus; cashbackPercent: number;
  createdAt: Date; expiresAt: Date; claimedAt: Date | null; paidAt: Date | null; completedAt: Date | null;
};
export type AdminOrder = Order & { buyerUsername: string | null; buyerName: string | null };

/** A message that is safe to show to the person who made the request. */
export class UserError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

const columns = `o.id, o.user_id as "userId", o.kind, o.method, o.recipient, o.quantity, o.unit_price as "unitPrice", o.total,
  o.payment_amount as "paymentAmount", o.status, o.cashback_percent as "cashbackPercent", o.created_at as "createdAt",
  o.expires_at as "expiresAt", o.claimed_at as "claimedAt", o.paid_at as "paidAt", o.completed_at as "completedAt"`;
const weekStart = `(date_trunc('week', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent')`;
const MAX_OPEN_ORDERS = 3;

async function upsertUser(q: Query, user: TelegramWebAppUser) {
  await q(`insert into starnex.users(id, username, first_name) values ($1,$2,$3)
    on conflict (id) do update set username = excluded.username, first_name = excluded.first_name, updated_at = now()`,
  [user.id, user.username ?? null, user.first_name ?? null]);
}

async function changeBalance(q: Query, entry: { key: string; userId: number; orderId: string | null; type: string; amount: number }) {
  if (entry.amount === 0) return;
  const added = await q(`insert into starnex.ledger(key, user_id, order_id, type, amount) values ($1,$2,$3,$4,$5) on conflict (key) do nothing returning id`,
    [entry.key, entry.userId, entry.orderId, entry.type, entry.amount]);
  if (added.length) await q('update starnex.users set balance = balance + $2, updated_at = now() where id = $1', [entry.userId, entry.amount]);
}

const expireOrders = (q: Query) => q(`update starnex.orders set status = 'expired' where id in (
  select id from starnex.orders where status = 'awaiting_payment' and expires_at < now() for update skip locked)`);

async function lockOrder(q: Query, id: string): Promise<Order> {
  const [order] = await q<Order>(`select ${columns} from starnex.orders o where o.id = $1 for update`, [id]);
  if (!order) throw new UserError('Buyurtma topilmadi', 404);
  return order;
}

/** A card payment is recognised by its amount, so every open order gets a slightly different one. */
async function reserveAmount(q: Query, total: number) {
  await q('select pg_advisory_xact_lock(746101)');
  // Recently closed orders keep their amount reserved, so that a late notice cannot match somebody else's order.
  const used = await q<{ amount: number }>(`select payment_amount as amount from starnex.orders
    where method = 'card' and payment_amount between $1 and $2 and (status = 'awaiting_payment' or expires_at > now() - interval '2 hours')`, [total - 99, total - 1]);
  const taken = new Set(used.map(row => row.amount));
  const start = randomInt(0, 99);
  for (let i = 0; i < 99; i += 1) {
    const amount = total - (((start + i) % 99) + 1);
    if (amount > 0 && !taken.has(amount)) return amount;
  }
  throw new UserError('Hozir bu summa uchun buyurtmalar juda ko‘p. Boshqa summa tanlang yoki birozdan keyin urinib ko‘ring.', 503);
}

type NewOrder = { kind: 'stars'; method: 'card' | 'balance'; recipient: string; quantity: number } | { kind: 'balance'; amount: number };

export async function createOrder(user: TelegramWebAppUser, input: NewOrder): Promise<Order> {
  const config = getConfig();
  return transaction(async q => {
    await upsertUser(q, user);
    const [account] = await q<{ balance: number }>('select balance from starnex.users where id = $1 for update', [user.id]);
    await expireOrders(q);
    const id = randomUUID();
    const isStars = input.kind === 'stars';
    const total = isStars ? input.quantity * config.pricePerStar : input.amount;
    const method = isStars ? input.method : 'card';
    let paymentAmount = total;
    if (method === 'balance') {
      if (account.balance < total) throw new UserError('Balansingizda mablag‘ yetarli emas');
    } else {
      const [open] = await q<{ count: number }>(`select count(*)::int as count from starnex.orders where user_id = $1 and status = 'awaiting_payment'`, [user.id]);
      if (open.count >= MAX_OPEN_ORDERS) throw new UserError(`Sizda ${MAX_OPEN_ORDERS} ta to‘lanmagan buyurtma bor. Avval ularni to‘lang yoki bekor qiling.`);
      paymentAmount = await reserveAmount(q, total);
    }
    const [order] = await q<Order>(`insert into starnex.orders as o
      (id, user_id, kind, method, recipient, quantity, unit_price, total, payment_amount, cashback_percent, status, paid_at, expires_at)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, case when $4 = 'balance' then now() end, now() + make_interval(mins => $12)) returning ${columns}`,
    [id, user.id, input.kind, method, isStars ? input.recipient : '', isStars ? input.quantity : 0, isStars ? config.pricePerStar : 1, total, paymentAmount,
      isStars ? config.cashbackPercent : 0, method === 'balance' ? 'paid' : 'awaiting_payment', config.paymentMinutes]);
    if (method === 'balance') await changeBalance(q, { key: `purchase:${id}`, userId: user.id, orderId: id, type: 'purchase', amount: -total });
    return order;
  });
}

export async function getAccount(user: TelegramWebAppUser) {
  return transaction(async q => {
    await upsertUser(q, user);
    await expireOrders(q);
    const [account] = await q<{ balance: number }>('select balance from starnex.users where id = $1', [user.id]);
    const orders = await q<Order>(`select ${columns} from starnex.orders o where o.user_id = $1 order by o.created_at desc limit 50`, [user.id]);
    return { balance: account.balance, orders };
  });
}

export async function cancelOrder(userId: number, id: string) {
  return transaction(async q => {
    const order = await lockOrder(q, id);
    if (order.userId !== userId) throw new UserError('Buyurtma topilmadi', 404);
    if (order.status !== 'awaiting_payment') throw new UserError('Bu buyurtmani endi bekor qilib bo‘lmaydi');
    await q(`update starnex.orders set status = 'cancelled' where id = $1`, [id]);
  });
}

/** The buyer says the money was sent. Returns null when the admins were already told. */
export async function claimOrder(userId: number, id: string): Promise<Order | null> {
  return transaction(async q => {
    const order = await lockOrder(q, id);
    if (order.userId !== userId) throw new UserError('Buyurtma topilmadi', 404);
    if (order.status !== 'awaiting_payment' && order.status !== 'expired') return null;
    const claimed = await q(`update starnex.orders set claimed_at = now() where id = $1 and claimed_at is null returning id`, [id]);
    return claimed.length ? order : null;
  });
}

async function markPaid(q: Query, order: Order, adminId: number | null): Promise<Order> {
  // A top-up is finished once the money is in; Stars still have to be delivered.
  const status = order.kind === 'balance' ? 'completed' : 'paid';
  const [updated] = await q<Order>(`update starnex.orders o set status = $2, paid_at = now(), completed_at = case when $2 = 'completed' then now() end, closed_by = $3
    where o.id = $1 returning ${columns}`, [order.id, status, adminId]);
  if (order.kind === 'balance') await changeBalance(q, { key: `topup:${order.id}`, userId: order.userId, orderId: order.id, type: 'topup', amount: order.total });
  return updated;
}

/** Matches a bank notice to the order that was open when the money arrived. */
export async function confirmByReceipt(amount: number, paidAt: Date): Promise<Order | null> {
  const key = `humo:${Math.floor(paidAt.getTime() / 1000)}:${amount}`;
  return transaction(async q => {
    // One notice may arrive twice (webhook retry, or business message plus forward).
    await q('select pg_advisory_xact_lock(746102)');
    if ((await q('select 1 from starnex.receipts where key = $1', [key])).length) return null;
    const [order] = await q<Order>(`select ${columns} from starnex.orders o
      where o.method = 'card' and o.payment_amount = $1 and o.status in ('awaiting_payment','expired','cancelled')
        and o.created_at <= $2::timestamptz + interval '1 minute' and o.expires_at >= $2::timestamptz - interval '2 minutes'
      order by (o.status = 'awaiting_payment') desc, o.created_at desc limit 1 for update`, [amount, paidAt.toISOString()]);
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

export async function confirmManually(id: string, adminId: number) {
  return transaction(async q => {
    const order = await lockOrder(q, id);
    if (!['awaiting_payment', 'expired', 'cancelled'].includes(order.status)) throw new UserError('Bu buyurtma to‘lovi allaqachon ko‘rib chiqilgan');
    return markPaid(q, order, adminId);
  });
}

export async function completeOrder(id: string, adminId: number): Promise<{ order: Order; cashback: number }> {
  return transaction(async q => {
    const order = await lockOrder(q, id);
    if (order.kind !== 'stars' || order.status !== 'paid') throw new UserError('Bu buyurtma yetkazishni kutayotgani yo‘q');
    const [updated] = await q<Order>(`update starnex.orders o set status = 'completed', completed_at = now(), closed_by = $2 where o.id = $1 returning ${columns}`, [id, adminId]);
    const cashback = Math.floor(order.total * order.cashbackPercent / 100);
    await changeBalance(q, { key: `cashback:${id}`, userId: order.userId, orderId: id, type: 'cashback', amount: cashback });
    return { order: updated, cashback };
  });
}

export async function refundOrder(id: string, adminId: number) {
  return transaction(async q => {
    const order = await lockOrder(q, id);
    if (order.kind !== 'stars' || order.status !== 'paid') throw new UserError('Faqat to‘langan va hali yetkazilmagan buyurtmani qaytarish mumkin');
    const [updated] = await q<Order>(`update starnex.orders o set status = 'refunded', closed_by = $2 where o.id = $1 returning ${columns}`, [id, adminId]);
    await changeBalance(q, { key: `refund:${id}`, userId: order.userId, orderId: id, type: 'refund', amount: order.total });
    return updated;
  });
}

type Rank = { userId: number; name: string | null; stars: number };
const ranking = (q: Query, from: string, to: string, limit: number) => q<Rank>(`select o.user_id as "userId", u.first_name as name, sum(o.quantity)::int as stars
  from starnex.orders o join starnex.users u on u.id = o.user_id
  where o.kind = 'stars' and o.status = 'completed' and o.completed_at >= ${from} and o.completed_at < ${to}
  group by o.user_id, u.first_name order by stars desc, max(o.completed_at) limit ${limit}`);

export async function getLeaderboard(userId: number) {
  return transaction(async q => {
    const rows = await ranking(q, weekStart, `${weekStart} + interval '7 days'`, 20);
    const [week] = await q<{ endsAt: Date }>(`select ${weekStart} + interval '7 days' as "endsAt"`);
    return { endsAt: week.endsAt, leaders: rows.map(row => ({ name: row.name || 'Xaridor', stars: row.stars, isMe: row.userId === userId })) };
  });
}

export async function payWeeklyBonus() {
  const { weeklyBonus } = getConfig();
  return transaction(async q => {
    const [week] = await q<{ key: string }>(`select to_char((${weekStart} - interval '7 days') at time zone 'Asia/Tashkent', 'YYYY-MM-DD') as key`);
    await q('select pg_advisory_xact_lock(746103)');
    const prefix = `weekly:${week.key}:`;
    if ((await q('select 1 from starnex.ledger where key like $1 limit 1', [`${prefix}%`])).length) throw new UserError('O‘tgan hafta bonusi allaqachon berilgan');
    const winners = await ranking(q, `${weekStart} - interval '7 days'`, weekStart, 3);
    if (!winners.length || !weeklyBonus) throw new UserError('O‘tgan hafta uchun g‘oliblar yo‘q');
    for (const winner of winners) await changeBalance(q, { key: `${prefix}${winner.userId}`, userId: winner.userId, orderId: null, type: 'weekly_bonus', amount: weeklyBonus });
    return { amount: weeklyBonus, winners };
  });
}

export async function getAdminOverview(search: string, status: string) {
  return transaction(async q => {
    await expireOrders(q);
    const [stats] = await q<{ users: number; balances: number; waiting: number; completed: number; revenue: number }>(`select
      (select count(*) from starnex.users)::int as users,
      (select coalesce(sum(balance), 0) from starnex.users)::bigint as balances,
      (select count(*) from starnex.orders where kind = 'stars' and status = 'paid')::int as waiting,
      (select count(*) from starnex.orders where kind = 'stars' and status = 'completed')::int as completed,
      (select coalesce(sum(payment_amount), 0) from starnex.orders where method = 'card' and paid_at is not null)::bigint as revenue`);
    const orders = await q<AdminOrder>(`select ${columns}, u.username as "buyerUsername", u.first_name as "buyerName"
      from starnex.orders o join starnex.users u on u.id = o.user_id
      where ($1 = '' or strpos(lower(concat_ws(' ', o.id, o.recipient, u.username, u.id, o.payment_amount)), lower($1)) > 0)
        and ($2 = 'all' or o.status = $2 or ($2 = 'claimed' and o.claimed_at is not null and o.status in ('awaiting_payment','expired')))
      order by o.created_at desc limit 100`, [search, status]);
    const [notice] = await q<{ receivedAt: Date; result: NoticeResult }>('select received_at as "receivedAt", result from starnex.last_notice');
    return { stats, orders, notice: notice ?? null };
  });
}
