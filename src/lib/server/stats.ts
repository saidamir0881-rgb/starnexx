import { transaction, type Query } from './db';
import { UserError } from './store';

/** Tashkent has no summer time, so its day always begins at the same UTC hour. Days are written YYYY-MM-DD. */
const DAY = 24 * 60 * 60_000, zone = 5 * 60 * 60_000, tz = `at time zone 'Asia/Tashkent'`;
export const dayOf = (at: number) => new Date(at + zone).toISOString().slice(0, 10);
export const startOf = (day: string) => new Date(`${day}T00:00:00+05:00`);
export const shiftDay = (day: string, days: number) => dayOf(startOf(day).getTime() + days * DAY);

const active = new Map<number, { at: number; saved: number }>();
/** Writes down when a customer came in. While the shop stays open it is the same visit, touched once a minute at most. */
export async function noteEntry(userId: number) {
  const now = Date.now(), last = active.get(userId);
  if (last && now - last.at < 30 * 60_000 && now - last.saved < 60_000) { last.at = now; return; }
  if (active.size > 5000) active.clear();
  active.set(userId, { at: now, saved: now });
  try {
    await transaction(q => q(`with same as (update starnex.entries set last_at = now()
        where id = (select id from starnex.entries where user_id = $1 order by at desc limit 1) and last_at > now() - interval '30 minutes' returning 1)
      insert into starnex.entries(user_id) select $1 where not exists (select 1 from same)`, [userId]));
  } catch (error) { active.delete(userId); throw error; }
}

const seen = new Map<number, string>();
/** Counts who opened the shop on a day. The shop asks for news every few seconds, so only the first time is written. */
export async function noteVisit(userId: number) {
  const day = dayOf(Date.now());
  if (seen.get(userId) === day) return;
  if (seen.size > 5000) seen.clear();
  seen.set(userId, day);
  await transaction(q => q('insert into starnex.visits(day, user_id) values ($1::date, $2) on conflict do nothing', [day, userId]));
}

export type Totals = {
  income: number; sales: number; stars: number; gifts: number; premium: number; rentals: number; orders: number; buyers: number; newUsers: number; visitors: number; unpaid: number; refunds: number; refunded: number;
  cashback: number; bonuses: number; cost: number; /** Orders whose real cost is unknown, as they were delivered by hand. */ guessed: number; profit: number | null;
};

const sold = `o.kind <> 'balance' and o.status = 'completed'`;
/** What an order cost the shop: known when it was paid from the wallet, otherwise reckoned from the usual price of a Star ($3), and for Premium from Fragment's price of that day. */
const cost = `case when d.state = 'done' and d.cost is not null then d.cost when o.kind = 'premium' then coalesce(o.cost_guess, o.total) when o.kind = 'nft' then coalesce(d.cost, o.total) else o.quantity * $3::numeric end`;

/** So'm per Star over the latest automatic purchases. */
async function starCost(q: Query) {
  const [row] = await q<{ price: number | null }>(`select (sum(cost)::float8 / nullif(sum(quantity), 0))::float8 as price from (select d.cost, o.quantity from starnex.deliveries d
    join starnex.orders o on o.id = d.order_id where d.state = 'done' and d.cost is not null and o.kind not in ('premium','nft') order by d.updated_at desc limit 20) s`);
  return row.price;
}

async function totals(q: Query, from: Date, to: Date, price: number | null): Promise<Totals> {
  const [row] = await q<Omit<Totals, 'profit'>>(`select
    (select coalesce(sum(payment_amount), 0) from starnex.orders where method = 'card' and paid_at >= $1 and paid_at < $2)::bigint as income,
    s.*,
    (select count(*) from starnex.users where created_at >= $1 and created_at < $2)::int as "newUsers",
    (select count(distinct user_id) from starnex.visits where day >= ($1::timestamptz ${tz})::date and day <= (($2::timestamptz - interval '1 millisecond') ${tz})::date)::int as visitors,
    (select count(*) from starnex.orders where method = 'card' and status in ('expired','cancelled') and created_at >= $1 and created_at < $2)::int as unpaid,
    l.*
    from (select coalesce(sum(o.total), 0)::bigint as sales, coalesce(sum(o.quantity) filter (where o.kind = 'stars'), 0)::int as stars,
        count(*) filter (where o.kind = 'gift')::int as gifts, count(*) filter (where o.kind = 'premium')::int as premium, count(*) filter (where o.kind = 'nft')::int as rentals, count(*)::int as orders, count(distinct o.user_id)::int as buyers,
        coalesce(round(sum(${cost})), 0)::bigint as cost, count(*) filter (where o.kind not in ('premium','nft') and (d.state is distinct from 'done' or d.cost is null))::int as guessed
      from starnex.orders o left join starnex.deliveries d on d.order_id = o.id where ${sold} and o.completed_at >= $1 and o.completed_at < $2) s,
    (select count(*) filter (where type = 'refund')::int as refunds, coalesce(sum(amount) filter (where type = 'refund'), 0)::bigint as refunded,
        coalesce(sum(amount) filter (where type = 'cashback'), 0)::bigint as cashback,
        coalesce(sum(amount) filter (where type in ('weekly_bonus','promo','referral')), 0)::bigint as bonuses
      from starnex.ledger where created_at >= $1 and created_at < $2) l`, [from.toISOString(), to.toISOString(), price ?? 0]);
  // Without a single known purchase there is nothing to reckon with.
  return { ...row, profit: price === null && row.guessed > 0 ? null : row.sales - row.cost - row.cashback - row.bonuses };
}

export type Day = { day: string; sales: number; stars: number; gifts: number; orders: number; profit: number | null };
export type Goods = { name: string; kind: string; count: number; sales: number; profit: number | null };
export type Happening = { at: Date; type: 'topup' | 'sold' | 'refund' | 'rejected' | 'problem'; text: string; amount: number | null; who: string };

export async function getStats(from: string, to: string) {
  const start = startOf(from), today = dayOf(Date.now());
  if (Number.isNaN(start.getTime()) || Number.isNaN(startOf(to).getTime()) || from > to) throw new UserError('Sana noto‘g‘ri', 400);
  const days = Math.round((startOf(to).getTime() - start.getTime()) / DAY) + 1;
  if (days > 92) throw new UserError('Ko‘pi bilan 92 kun tanlang', 400);
  const end = new Date(startOf(to).getTime() + DAY);
  // A day that is not over is compared with the same hours of the days before it.
  const until = to >= today ? new Date(Math.max(start.getTime(), Math.min(end.getTime(), Date.now()))) : end, back = days * DAY;
  return transaction(async q => {
    const price = await starCost(q);
    const now = await totals(q, start, end, price);
    const before = await totals(q, new Date(start.getTime() - back), new Date(until.getTime() - back), price);
    const range = [start.toISOString(), end.toISOString()];
    const rows = await q<Day & { cost: number; guessed: number }>(`select to_char(o.completed_at ${tz}, 'YYYY-MM-DD') as day, sum(o.total)::bigint as sales, coalesce(sum(o.quantity) filter (where o.kind = 'stars'), 0)::int as stars,
        count(*) filter (where o.kind = 'gift')::int as gifts, count(*)::int as orders, round(sum(${cost}))::bigint as cost, count(*) filter (where o.kind not in ('premium','nft') and (d.state is distinct from 'done' or d.cost is null))::int as guessed
      from starnex.orders o left join starnex.deliveries d on d.order_id = o.id where ${sold} and o.completed_at >= $1 and o.completed_at < $2 group by 1`, [...range, price ?? 0]);
    // What sells and what it leaves: every pack of Stars, gift, Premium plan and rented NFT.
    const lots = await q<{ kind: string; name: string | null; count: number; sales: number; cost: number; guessed: number }>(`select o.kind, case when o.kind = 'stars' then o.quantity::text else o.gift_label end as name, count(*)::int as count, sum(o.total)::bigint as sales,
        round(sum(${cost}))::bigint as cost, count(*) filter (where o.kind not in ('premium','nft') and (d.state is distinct from 'done' or d.cost is null))::int as guessed
      from starnex.orders o left join starnex.deliveries d on d.order_id = o.id where ${sold} and o.completed_at >= $1 and o.completed_at < $2 group by 1, 2`, [...range, price ?? 0]);
    const goods = new Map<string, Goods>();
    for (const lot of lots) {
      // One NFT is rented for different times, and every gift of a collection has a number.
      const name = lot.kind === 'stars' ? `⭐ ${Number(lot.name).toLocaleString('ru-RU')} Stars` : lot.kind === 'nft' ? (lot.name ?? '🖼 NFT').replace(/( #\d+)?, (yana )?\d+ kun$/, '') : lot.name ?? '🎁 Sovg‘a';
      const row = goods.get(lot.kind + name) ?? { name, kind: lot.kind, count: 0, sales: 0, profit: 0 }, unknown = row.profit === null || (price === null && lot.guessed > 0);
      goods.set(lot.kind + name, { ...row, count: row.count + lot.count, sales: row.sales + lot.sales, profit: unknown ? null : row.profit! + lot.sales - lot.cost });
    }
    const given = await q<{ day: string; amount: number }>(`select to_char(created_at ${tz}, 'YYYY-MM-DD') as day, sum(amount)::bigint as amount from starnex.ledger
      where type in ('cashback','weekly_bonus','promo','referral') and created_at >= $1 and created_at < $2 group by 1`, range);
    const list: Day[] = Array.from({ length: days }, (_, i) => {
      const day = shiftDay(from, i), row = rows.find(item => item.day === day), extra = given.find(item => item.day === day)?.amount ?? 0;
      if (!row) return { day, sales: 0, stars: 0, gifts: 0, orders: 0, profit: -extra };
      return { day, sales: row.sales, stars: row.stars, gifts: row.gifts, orders: row.orders, profit: price === null && row.guessed > 0 ? null : row.sales - row.cost - extra };
    });
    const busy = await q<{ hour: number; orders: number }>(`select extract(hour from o.created_at ${tz})::int as hour, count(*)::int as orders from starnex.orders o
      where o.kind <> 'balance' and o.status in ('paid','completed') and o.created_at >= $1 and o.created_at < $2 group by 1`, range);
    const hours = Array.from({ length: 24 }, (_, hour) => busy.find(row => row.hour === hour)?.orders ?? 0);
    // The way of this period's visitors: opened the shop, asked to pay, paid, got the purchase.
    const [funnel] = await q<{ visited: number; tried: number; paid: number; bought: number }>(`with v as (select distinct user_id from starnex.visits where day between $3::date and $4::date)
      select (select count(*) from v)::int as visited,
        (select count(distinct o.user_id) from starnex.orders o join v using (user_id) where o.created_at >= $1 and o.created_at < $2)::int as tried,
        (select count(distinct o.user_id) from starnex.orders o join v using (user_id) where o.method = 'card' and o.paid_at >= $1 and o.paid_at < $2)::int as paid,
        (select count(distinct o.user_id) from starnex.orders o join v using (user_id) where ${sold} and o.completed_at >= $1 and o.completed_at < $2)::int as bought`, [...range, from, to]);
    const [{ since }] = await q<{ since: string | null }>(`select to_char(min(day), 'YYYY-MM-DD') as since from starnex.visits`);
    const wallet = await q<{ day: string; ton: number; stars: number }>(`select to_char(day, 'YYYY-MM-DD') as day, ton::float8 as ton, stars from starnex.wallet_days where day between $1::date and $2::date order by day desc`, [from, to]);
    const happenings = days > 1 ? [] : await q<Happening>(`select h.at, h.type, h.text, h.amount, coalesce('@' || u.username, u.first_name, u.id::text) as who from (
        select paid_at as at, 'topup' as type, 'Balans to‘ldirildi' as text, payment_amount as amount, user_id from starnex.orders where method = 'card' and paid_at >= $1 and paid_at < $2
        union all select completed_at, 'sold', (case when kind = 'stars' then quantity || ' ⭐' else coalesce(gift_label, 'Sovg‘a') end) || (case when kind = 'nft' then '' else ' → @' || recipient end), total, user_id from starnex.orders o where ${sold} and completed_at >= $1 and completed_at < $2
        union all select created_at, 'refund', 'Puli balansga qaytarildi', amount, user_id from starnex.ledger where type = 'refund' and created_at >= $1 and created_at < $2
        union all select rejected_at, 'rejected', 'To‘lov rad etildi', payment_amount, user_id from starnex.orders where rejected_at >= $1 and rejected_at < $2
        union all select d.updated_at, 'problem', coalesce(nullif(d.error, 'off'), 'Avtomatik yuborish o‘chiq edi'), o.total, o.user_id from starnex.deliveries d join starnex.orders o on o.id = d.order_id
          where d.state in ('failed','review') and d.updated_at >= $1 and d.updated_at < $2
      ) h join starnex.users u on u.id = h.user_id order by h.at desc limit 300`, range);
    return { from, to, today, now, before, days: list, goods: [...goods.values()].sort((a, b) => b.count - a.count || b.sales - a.sales), hours, funnel, visitsSince: since, wallet, starPrice: price && Math.round(price), happenings };
  });
}

export type Act = { id: number; at: Date; admin: string; action: string; detail: string };
/** Remembers what an admin did. The work itself is already saved, so a failure here must not look like one there. */
export const audit = (adminId: number, action: string, detail = '') => transaction(q => q('insert into starnex.audit(admin_id, action, detail) values ($1,$2,$3)', [adminId, action, detail.slice(0, 500)]))
  .catch(error => console.error('Could not note an admin action:', error instanceof Error ? error.message : error));
export const getAudit = () => transaction(q => q<Act>(`select a.id, a.at, coalesce('@' || u.username, u.first_name, a.admin_id::text) as admin, a.action, a.detail
  from starnex.audit a left join starnex.users u on u.id = a.admin_id order by a.id desc limit 200`));
