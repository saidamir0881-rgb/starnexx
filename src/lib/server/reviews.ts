import { transaction } from './db';
import { UserError } from './store';

/** What buyers think. Every rating counts in the average; written words appear in the shop only after the admin has read them. */
export type ShopReviews = { average: number; count: number; words: { name: string; stars: number; text: string }[] };
const FEW = 3; // An average of one or two says nothing.
const firstName = (name: string | null) => name?.trim().split(/\s+/)[0].slice(0, 20) || 'Xaridor';

let shown: { value: ShopReviews | null; until: number } | undefined;
const shared = globalThis as typeof globalThis & { starnexReviewed?: number };
let seen = 0;
/** For the shop's page, which every visitor loads. */
export async function shopReviews(): Promise<ShopReviews | null> {
  if (shown && shown.until > Date.now() && seen === (shared.starnexReviewed ?? 0)) return shown.value;
  const version = shared.starnexReviewed ?? 0;
  const value = await transaction(async q => {
    const [{ average, count }] = await q<{ average: number | null; count: number }>('select round(avg(stars), 1)::float as average, count(*)::int as count from starnex.reviews');
    if (count < FEW || average === null) return null;
    const words = await q<{ name: string | null; stars: number; text: string }>(`select u.first_name as name, r.stars, r.text from starnex.reviews r join starnex.users u on u.id = r.user_id
      where r.shown and r.text is not null order by r.created_at desc limit 8`);
    return { average, count, words: words.map(row => ({ ...row, name: firstName(row.name) })) };
  });
  shown = { value, until: Date.now() + 5 * 60_000 }; seen = version;
  return value;
}
const changed = () => { shared.starnexReviewed = (shared.starnexReviewed ?? 0) + 1; };

/** Whether to ask this buyer: a frequent one is not asked after every purchase. */
export const mayAsk = (userId: number) => transaction(async q => !(await q(`select 1 from starnex.reviews where user_id = $1 and created_at > now() - interval '7 days'`, [userId])).length);

export async function rate(orderId: string, userId: number, stars: number) {
  const added = await transaction(async q => {
    const [order] = await q(`select 1 from starnex.orders where id = $1 and user_id = $2 and status = 'completed' and kind <> 'balance'`, [orderId, userId]);
    if (!order) throw new UserError('Bu buyurtmani baholab bo‘lmaydi', 404);
    return (await q('insert into starnex.reviews(order_id, user_id, stars) values ($1,$2,$3) on conflict do nothing returning 1', [orderId, userId, stars])).length > 0;
  });
  if (added) changed();
  return added;
}

/** Adds the buyer's words to their last rating. Null when there is nothing to add them to. */
export const addWords = (userId: number, text: string) => transaction(async q => (await q<{ orderId: string; stars: number }>(`update starnex.reviews set text = $2
  where order_id = (select order_id from starnex.reviews where user_id = $1 and text is null and created_at > now() - interval '7 days' order by created_at desc limit 1)
  returning order_id as "orderId", stars`, [userId, text]))[0] ?? null);

export async function showReview(orderId: string, visible: boolean) {
  const [row] = await transaction(q => q('update starnex.reviews set shown = $2 where order_id = $1 and text is not null returning 1', [orderId, visible]));
  if (!row) throw new UserError('Fikr topilmadi', 404);
  changed();
}

export const allReviews = () => transaction(async q => {
  const counts = await q<{ stars: number; count: number }>('select stars, count(*)::int as count from starnex.reviews group by stars');
  const reviews = await q(`select r.order_id as id, r.user_id as "userId", u.first_name as name, u.username, r.stars, r.text, r.shown, r.created_at as "createdAt"
    from starnex.reviews r join starnex.users u on u.id = r.user_id order by r.created_at desc limit 50`);
  return { counts: Object.fromEntries(counts.map(row => [row.stars, row.count])), reviews };
});
