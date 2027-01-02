import { randomUUID } from 'node:crypto';
import { getBotName } from './channel';
import { getConfig, type AppConfig } from './config';
import { transaction, type Query } from './db';
import { audienceName, readAudience } from '@/app/audience';
import type { SaleKind } from '@/app/sale';
import { changeBalance, giveOwnSale, UserError } from './store';
import { notifyAdmins, ownSaleLines, telegramCall, telegramUpload } from './telegram';

/** Brings customers: messages to everyone, links for advertising, promo codes and invitations. */
const sold = `o.kind <> 'balance' and o.status = 'completed'`;

/** Somebody wrote to the bot. The link they came by counts only the first time the shop sees them. */
export async function noteStart(user: { id: number; username?: string; first_name?: string }, link: string) {
  await transaction(async q => {
    const inviter = Number(link.match(/^r(\d{1,15})$/)?.[1] ?? 0);
    const [known] = inviter && inviter !== user.id ? await q('select 1 from starnex.users where id = $1', [inviter]) : [];
    const [source] = await q<{ code: string }>('select code from starnex.sources where code = $1', [link.toLowerCase()]);
    await q(`insert into starnex.users(id, username, first_name, source, invited_by) values ($1,$2,$3,$4,$5)
      on conflict (id) do update set username = excluded.username, first_name = excluded.first_name, silent = false, updated_at = now()`,
    [user.id, user.username ?? null, user.first_name ?? null, known ? 'dost' : source?.code ?? null, known ? inviter : null]);
  });
}

export async function getReferral(userId: number, { referralJoin: join, referralBuy: buy, referralFriends: most }: AppConfig) {
  const [row] = await transaction(q => q<{ invited: number; rewarded: number; earned: number }>(`select (select count(*) from starnex.users where invited_by = $1)::int as invited,
    (select count(distinct regexp_replace(key, '^.*:', '')) from starnex.ledger where user_id = $1 and type = 'referral')::int as rewarded,
    (select coalesce(sum(amount), 0) from starnex.ledger where user_id = $1 and type = 'referral')::bigint as earned`, [userId]));
  return { join, buy, most, link: `https://t.me/${await getBotName()}?start=r${userId}`, ...row };
}

const wrong = new Map<number, number[]>();
export async function redeemPromo(userId: number, typed: string) {
  const code = typed.trim().toUpperCase(), tries = (wrong.get(userId) ?? []).filter(at => at > Date.now() - 10 * 60_000);
  if (tries.length >= 8) throw new UserError('Juda ko‘p urinish. 10 daqiqadan keyin qayta kiriting.', 429);
  const miss = (text: string) => {
    if (wrong.size > 5000) wrong.clear();
    wrong.set(userId, [...tries, Date.now()]);
    return new UserError(text, 404);
  };
  return transaction(async q => {
    const [promo] = await q<{ amount: number; full: boolean; over: boolean; active: boolean; newOnly: boolean }>(`select amount, uses >= max_uses as full, expires_at <= now() as over, active, new_only as "newOnly"
      from starnex.promos where code = $1 for update`, [code]);
    if (!promo || !promo.active) throw miss('Bunday promokod yo‘q');
    const [user] = await q<{ blocked: boolean; buyer: boolean }>(`select blocked, exists(select 1 from starnex.orders o where o.user_id = u.id and ${sold}) as buyer from starnex.users u where id = $1 for update`, [userId]);
    if (!user || user.blocked) throw new UserError('Akkauntingiz uchun promokod ishlamaydi', 403);
    if ((await q('select 1 from starnex.ledger where key = $1', [`promo:${code}:${userId}`])).length) throw new UserError('Bu promokodni avval ishlatgansiz');
    if (promo.over) throw new UserError('Promokod muddati tugagan');
    if (promo.full) throw new UserError('Promokod tugab qoldi');
    if (promo.newOnly && user.buyer) throw new UserError('Bu promokod faqat yangi mijozlar uchun');
    await changeBalance(q, { key: `promo:${code}:${userId}`, userId, orderId: null, type: 'promo', amount: promo.amount, note: code });
    await q('update starnex.promos set uses = uses + 1 where code = $1', [code]);
    return promo.amount;
  });
}

export async function createPromo(promo: { code: string; amount: number; uses: number; days: number; newOnly: boolean }) {
  await transaction(async q => {
    const made = await q(`insert into starnex.promos(code, amount, max_uses, new_only, expires_at) values ($1,$2,$3,$4, now() + make_interval(days => $5)) on conflict do nothing returning 1`,
      [promo.code, promo.amount, promo.uses, promo.newOnly, promo.days]);
    if (!made.length) throw new UserError('Bunday promokod bor, boshqa nom tanlang');
  });
}
export const switchPromo = (code: string, active: boolean) => transaction(async q => {
  if (!(await q('update starnex.promos set active = $2 where code = $1 returning 1', [code, active])).length) throw new UserError('Promokod topilmadi', 404);
});
export const addSource = (code: string, name: string) => transaction(async q => {
  if (code === 'dost' || /^r\d+$/.test(code) || !(await q('insert into starnex.sources(code, name) values ($1,$2) on conflict do nothing returning 1', [code, name])).length) throw new UserError('Bunday havola bor, boshqa nom tanlang');
});

export type Broadcast = { id: string; text: string; photo: boolean; video: boolean; button: boolean; state: 'draft' | 'sending' | 'done' | 'stopped'; sent: number; failed: number; createdAt: Date; audience: string; people: number | null };
/** A personal sale that everybody in the group gets with the message. */
export type GroupSale = Record<SaleKind, number> & { days: number; uses: number };

const bought = `exists(select 1 from starnex.orders o where o.user_id = u.id and o.kind <> 'balance' and o.status in ('paid','completed'))`;
/** The condition for starnex.users u. Whoever has a personal sale already keeps it and gets no second one. */
function belongs(audience: string, withSale: boolean) {
  const group = readAudience(audience);
  if (!group) throw new UserError('Kimga yuborishni tanlang', 400);
  const n = Math.trunc(group.n), who = {
    all: 'true', fresh: `not ${bought}`, buyers: bought,
    asleep: `${bought} and u.updated_at < now() - interval '${n} days'`,
    top: `(select coalesce(sum(o.total), 0) from starnex.orders o where o.user_id = u.id and o.method = 'card' and o.paid_at is not null) >= ${n}`,
    balance: `u.balance >= ${n}`,
    rent: `exists(select 1 from starnex.orders o where o.user_id = u.id and o.kind = 'nft' and o.status in ('paid','completed'))`,
  }[group.kind];
  return `not u.blocked and not u.silent and ${who}${withSale ? ' and not exists(select 1 from starnex.personal_sales p where p.user_id = u.id and p.stars + p.gifts + p.premium > 0 and (p.until is null or p.until > now()) and (p.uses is null or p.uses > 0))' : ''}`;
}
const countPeople = async (q: Query, audience: string, withSale: boolean) => (await q<{ count: number }>(`select count(*)::int as count from starnex.users u where ${belongs(audience, withSale)}`))[0].count;
/** How many a message would reach, and who the first of them are. */
export const getReach = (audience: string, withSale: boolean) => transaction(async q => ({
  reach: await countPeople(q, audience, withSale),
  people: await q(`select u.id, u.username, u.first_name as name, u.balance, u.updated_at as "seenAt" from starnex.users u where ${belongs(audience, withSale)} order by u.updated_at desc limit 20`),
}));

export async function getGrowth() {
  const bot = await getBotName().catch(() => null);
  return transaction(async q => {
    const sources = await q<{ code: string | null; name: string | null; users: number; buyers: number; sales: number }>(`with p as (select u.id, u.source, coalesce(sum(o.total), 0)::bigint as spent, count(o.id) as orders
        from starnex.users u left join starnex.orders o on o.user_id = u.id and ${sold} group by u.id, u.source)
      select s.code, s.name, count(p.id)::int as users, count(p.id) filter (where p.orders > 0)::int as buyers, coalesce(sum(p.spent), 0)::bigint as sales
      from (select code, name, created_at from starnex.sources union all select 'dost', 'Do‘st taklifi', now() union all select null, 'Boshqa yoki avvalgi', now() + interval '1 day') s
      left join p on p.source is not distinct from s.code group by s.code, s.name, s.created_at order by s.created_at, s.code`);
    const promos = await q<{ code: string; amount: number; maxUses: number; uses: number; newOnly: boolean; active: boolean; expiresAt: Date }>(`select code, amount, max_uses as "maxUses", uses, new_only as "newOnly", active, expires_at as "expiresAt"
      from starnex.promos order by created_at desc limit 50`);
    const broadcasts = await q<Broadcast>(`select id, text, photo is not null as photo, video, button, state, sent, failed, created_at as "createdAt", audience, people from starnex.broadcasts order by created_at desc limit 10`);
    const [{ reach }] = await q<{ reach: number }>('select count(*)::int as reach from starnex.users where not blocked and not silent');
    const [invited] = await q<{ people: number; paid: number }>(`select (select count(*) from starnex.users where invited_by is not null)::int as people, (select coalesce(sum(amount), 0) from starnex.ledger where type = 'referral')::bigint as paid`);
    return { bot, sources, promos, broadcasts, reach, invited };
  });
}

type Message = { text: string; /** The number Telegram gave the picture or the video. */ photo: string | null; video?: boolean; button: boolean; /** Sent without a sound. */ quiet?: boolean };
const buttons = (on: boolean) => on ? { reply_markup: { inline_keyboard: [[{ text: '⭐ Do‘konni ochish', web_app: { url: getConfig().openUrl } }]] } } : {};
const post = (chat: number, { text, photo, video, button, quiet }: Message) => telegramCall(photo ? video ? 'sendVideo' : 'sendPhoto' : 'sendMessage', { chat_id: chat, ...(photo ? { [video ? 'video' : 'photo']: photo, caption: text } : { text }), ...buttons(button), ...(quiet ? { disable_notification: true } : {}) });

/** What the admin's browser knows of the video: without it Telegram shows a big one as a square without a picture. */
export type Clip = { file: Blob; width: number; height: number; seconds: number; cover: Blob | null };

/** The admin gets the message first, exactly as customers will. Telegram keeps the picture or the video and gives back its number. */
export async function draftBroadcast(adminId: number, words: string, button: boolean, picture: Blob | null, audience = 'all', sale: GroupSale | null = null, clip: Clip | null = null) {
  belongs(audience, false);
  const text = sale ? [words, '', '🎁 Faqat siz uchun chegirma:', ...ownSaleLines({ ...sale, uses: sale.uses || null, until: sale.days ? Math.floor(Date.now() / 1000) + sale.days * 86400 : 0 })].join('\n') : words;
  if (text.length > (picture || clip ? 1024 : 4096)) throw new UserError(picture || clip ? 'Rasmli yoki videoli xabar 1024 belgidan oshmasin' : 'Xabar juda uzun', 400);
  let photo: string | null = null;
  if (picture || clip) {
    const form = new FormData();
    form.set('chat_id', String(adminId)); form.set('caption', text); 
    if (clip) {
      form.set('video', clip.file, 'video.mp4'); form.set('supports_streaming', 'true');
      if (clip.width && clip.height) { form.set('width', String(clip.width)); form.set('height', String(clip.height)); }
      if (clip.seconds) form.set('duration', String(clip.seconds));
      if (clip.cover) form.set('thumbnail', clip.cover, 'muqova.jpg');
    } else form.set('photo', picture!, 'rasm.jpg');
    const markup = buttons(button).reply_markup;
    if (markup) form.set('reply_markup', JSON.stringify(markup));
    const thing = clip ? 'video' : 'rasm';
    const answer = await telegramUpload(clip ? 'sendVideo' : 'sendPhoto', form, clip ? 90_000 : undefined).catch(error => { throw new UserError(`Telegram ${thing}ni olmadi: ${error instanceof Error ? error.message : error}`, 400); }) as { photo?: { file_id: string }[]; video?: { file_id: string } };
    photo = (clip ? answer.video : answer.photo?.at(-1))?.file_id ?? null;
    if (!photo) throw new UserError(`Telegram ${thing}ni qabul qilmadi. Boshqa ${thing} tanlang.`, 400);
  } else await post(adminId, { text, photo, button }).catch(error => { throw new UserError(`Sinov xabari ketmadi: ${error instanceof Error ? error.message : error}`, 400); });
  const id = randomUUID();
  await transaction(q => q(`insert into starnex.broadcasts(id, text, photo, button, state, created_by, audience, sale, video) values ($1,$2,$3,$4,'draft',$5,$6,$7::jsonb,$8)`, [id, text, photo, button, adminId, audience, sale && JSON.stringify(sale), Boolean(clip)]));
  return id;
}

/** A message the shop sends by itself. It waits behind one that is being sent. */
export async function broadcastAlone(text: string, photo: string | null) {
  await transaction(q => q(`insert into starnex.broadcasts(id, text, photo, button, state, created_by) values ($1,$2,$3,true,'sending',0)`, [randomUUID(), text, photo]));
  runBroadcasts();
}

export async function startBroadcast(id: string) {
  await transaction(async q => {
    await q('select pg_advisory_xact_lock(746107)');
    if ((await q(`select 1 from starnex.broadcasts where state = 'sending'`)).length) throw new UserError('Oldingi xabar hali yuborilyapti. Tugashini kuting.');
    const [draft] = await q<{ audience: string; sale: GroupSale | null }>(`select audience, sale from starnex.broadcasts where id = $1 and state = 'draft' for update`, [id]);
    if (!draft) throw new UserError('Bu xabar allaqachon yuborilgan');
    const people = await countPeople(q, draft.audience, Boolean(draft.sale));
    if (!people) throw new UserError('Bu guruhda hozir hech kim yo‘q');
    await q(`update starnex.broadcasts set state = 'sending', people = $2 where id = $1`, [id, people]);
  });
  runBroadcasts();
}
export const stopBroadcast = (id: string) => transaction(async q => {
  if (!(await q(`update starnex.broadcasts set state = 'stopped', finished_at = now() where id = $1 and state = 'sending' returning 1`, [id])).length) throw new UserError('Xabar allaqachon tugagan');
});

/** Takes the next customer. The place in the list is saved before the message leaves, so a restart never writes to anybody twice. */
const nextReader = () => transaction(async q => {
  const [message] = await q<Message & { id: string; cursor: number; audience: string; sale: GroupSale | null; by: number }>(`select id, text, photo, video, button, cursor, audience, sale, created_by as by, created_by = 0 and extract(hour from now() at time zone 'Asia/Tashkent') not between 8 and 22 as quiet from starnex.broadcasts where state = 'sending' order by created_at limit 1 for update`);
  if (!message) return null;
  const [{ reader }] = await q<{ reader: number | null }>(`select min(u.id) as reader from starnex.users u where u.id > $1 and ${belongs(message.audience, Boolean(message.sale))}`, [message.cursor]);
  if (reader !== null) {
    // The lower prices are there before the message that promises them.
    if (message.sale) await giveOwnSale(q, reader, message.sale, message.sale.days, message.sale.uses, message.by);
    await q('update starnex.broadcasts set cursor = $2 where id = $1', [message.id, reader]); return { message, reader, result: null };
  }
  const [result] = await q<{ sent: number; failed: number }>(`update starnex.broadcasts set state = 'done', finished_at = now() where id = $1 returning sent, failed`, [message.id]);
  return { message, reader: null, result };
});

async function broadcast() {
  for (;;) {
    const next = await nextReader();
    if (!next) return;
    const { message, reader, result } = next;
    if (reader === null) { await notifyAdmins(`📣 ${message.audience === 'all' ? 'Xabar hammaga yuborildi' : `Xabar yuborildi: ${audienceName(message.audience)}`}\n\n✅ Yetdi: ${result!.sent}\n🚫 Yetmadi: ${result!.failed} (botni bloklagan yoki ochmagan)`); continue; }
    let ok = false, silent = false;
    for (let attempt = 0; attempt < 4 && !ok; attempt += 1) {
      try { await post(reader, message); ok = true; } catch (error) {
        const reason = error instanceof Error ? error.message : '', pause = Number(reason.match(/retry after (\d+)/i)?.[1] ?? 0);
        if (pause) { await new Promise(resolve => setTimeout(resolve, (pause + 1) * 1000)); continue; }
        silent = /blocked|deactivated|initiate conversation|chat not found/i.test(reason);
        break;
      }
    }
    await transaction(async q => {
      await q(`update starnex.broadcasts set ${ok ? 'sent = sent + 1' : 'failed = failed + 1'} where id = $1`, [message.id]);
      if (!ok && message.sale) await giveOwnSale(q, reader, { stars: 0, gifts: 0, premium: 0 }, 0, 0, message.by); // They never heard of it.
      if (silent) await q('update starnex.users set silent = true where id = $1', [reader]);
    });
    await new Promise(resolve => setTimeout(resolve, 50)); // Telegram allows about 30 messages a second.
  }
}

const shared = globalThis as typeof globalThis & { starnexBroadcast?: Promise<void> };
export function runBroadcasts() {
  shared.starnexBroadcast ??= broadcast().catch(error => console.error('Broadcast failed:', error instanceof Error ? error.message : error)).finally(() => { shared.starnexBroadcast = undefined; });
}
