import { rentBands, rentFee, rentPrice, type RentItem, type RentLink, type RentPage, type RentTerms } from '@/app/rent';
import type { AppConfig } from './config';
import { DeliveryError } from './delivery-error';
import { UserError } from './store';
import type { TelegramWebAppUser } from './telegram-auth';
import { missingWalletSettings, sameAddress, tonPrice, type Payment } from './ton';

/** NFT gifts of other people, rented on Marketapp and shown on the buyer's own profile. The API is described at https://api.marketapp.org/docs/ */
const env = () => ({ token: process.env.MARKETAPP_TOKEN?.trim() || '', base: (process.env.MARKETAPP_URL || 'https://api.marketapp.org').replace(/\/$/, '') });
/** The token belongs to the wallet that made it, and only that wallet can pay: it has to be the shop's own. */
export const missingRentSettings = () => [...(env().token ? [] : ['MARKETAPP_TOKEN']), ...missingWalletSettings()];

/** `status` 0: no answer at all. */
export class MarketError extends Error {
  constructor(readonly status: number, message: string, /** Seconds the market wants to be left alone. */ readonly after = 0) { super(message); }
  /** Worth asking again: nothing was refused. */
  get passing() { return this.status === 0 || this.status === 429 || this.status >= 500; }
}

/** The market words its refusals in more than one way. */
function reason(data: unknown) {
  const { detail, reason, message, error } = (data ?? {}) as Record<string, unknown>, found = [detail, reason, message, error].find(Boolean) ?? data;
  return (typeof found === 'string' ? found : JSON.stringify(found) ?? '').slice(0, 300);
}

async function ask<T>(path: string, body?: unknown, seconds = 20): Promise<T> {
  const { token, base } = env();
  const response = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST', headers: { authorization: token, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(seconds * 1000), cache: 'no-store',
  }).catch(() => { throw new MarketError(0, 'Marketapp javob bermadi'); });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new MarketError(response.ok ? 0 : response.status, data ? reason(data) : `Marketapp javobi: ${response.status}`, Number(response.headers.get('retry-after')) || 0);
  return data as T;
}

/** The kinds of gifts that are rented most, in that order (Marketapp's own figures, December 2026). They come first; the market names all the others. */
const popular = `EQBG-g6ahkAUGWpefWbx-D_9sQ8oWbvy6puuq78U2c4NUDFS EQAHWCcCPemUaTE5FCrsMkD07LdYIlitIJqi-IYNHldKEhCH EQATuUGdvrjLvTWE5ppVFOVCqU2dlCLUnKTsu0n1JYm9la10 EQD9ikZq6xPgKjzmdBG0G0S80RvUJjbwgHrPZXDKc_wsE84w
EQBI07PXew94YQz7GwN72nPNGF6htSTOJkuU4Kx_bjTZv32U EQAoJw7BpOcBD3y9voMuEQ-qhS3K4gtM-6EePLxkzk8iSifX EQA72Uevr_MHvzYwSCHJUK-uC6kd-w8kbxzhJ49WIiG-o6CD EQACcQpR2fmdeENWdE2YGQWHVxSTyA8Zq4_k7rk_IaxCRXNe
EQAl7z15dToc3k4Znk77i9laWPU3HvNXkwhn76fgHcUi9YSa EQA4i58iuS9DUYRtUZ97sZo5mnkbiYUBpWXQOe3dEUCcP1W8 EQAZjuUJmbP-V4Ryowjexh7bIcdNrrojr0WKSpdggB0zbst5 EQCNsmpHqRSY_Dxnyh6P0MMO7zcABf8sVvG0wr245pBzO3B3
EQC1gud6QO8NdJjVrqr7qFBMO0oQsktkvzhmIRoMKo8vxiyL EQCE80Aln8YfldnQLwWMvOfloLGgmPY0eGDJz9ufG3gRui3D EQDIReleOkTxCD4g_XEm8xj0LYNg6-zMsTGAAwCA-vEbkGBu EQBEngWldzev9oqzctu59Go9afX8HF8HksZ9pJ7x1bRJXsc7
EQDaj18cd61VLZHCHsM7sKbfxBudD3gaSfcN02olVnQ3BCIB EQBSIId7sMmlqN8oBGaMNtUeuaLeSQPUR1ByMwpnfWL3hhZq EQC4XEulxb05Le5gF6esMtDWT5XZ6tlzlMBQGNsqffxpdC5U EQDvZ_9Z3tJ9k6eELLtTeuQAz4yOOWyYFZfzqNv2dGJiHvrF
EQDsiZuliQn_FTUeyCVaVhojljY7LmimdUtJK1SntGTzff5z EQAIwEMO6wB8Iby8Va0EQGPkDWcVc6uUmMOfXmEyqZmM93sl EQCrGA9slCoksgD-NyRDjtHySKN0Ts8k6hdueJkUkZZdD4_K EQC6zjid8vJNEWqcXk10XjsdDLRKbcPZzbHusuEW6FokOWIm
EQCg0hbGPZjRBdcrE4yyPfMkdpZsYlVzlWQffqgT0r-r_4ya EQAXHW9KVYYgDmLaUNcgzNPZ4WKGek97-ldsd0fPUHg4K7SU EQCWh1lPltyTwCWxCXm4umL5tPZoXR8kTIcT-pd0JqoadLHo EQDCPq7QSUvCmq7kBhmDulxVdeFHKFc1wT9MQxnesanl1Hql
EQDc08YxzZWtlKAohSybNc3kXAkAPPtHch-jY_E6KMQ3b1mn EQBUvskEvmWdp_V6HX-2Tyfp4mFSzMzdg9TaUz6zKVz6Ov3f EQA_kx2WOydXWzYUYO1DP80aHl4yhlLGYhxjPAtRPNjMgfYM`.split(/\s+/);

type Listing = { nft_address: string; nft_name: string; attributes?: { trait_type: string; value: unknown }[]; min_duration: number; max_duration: number; price_per_day: string; listed_at?: number | null; is_sellable_during_rent?: boolean };
type Kept = RentItem & { kind: string; /** When it was put up for rent. */ since: number };
const DAY = 86_400;

const FEE_TON = 0.066; // What a rental costs in fees (0.055 TON in December 2026) and a fifth more.
export async function rentTerms(shop: AppConfig): Promise<RentTerms> {
  const rate = await tonPrice(shop.tonRate);
  return { rate, fee: Math.max(shop.rentFee, Math.ceil(FEE_TON * rate)), daily: shop.rentDaily, percent: shop.rentPercent, cashback: shop.cashbackPercent, max: shop.rentMax };
}

const pictureOf = (kind: string, number: string) => `https://nft.fragment.com/gift/${kind.toLowerCase().replace(/[^a-z0-9]/g, '')}-${number}.medium.jpg`;
function keep(listing: Listing): Kept | null {
  const perDay = Number(listing.price_per_day), name = String(listing.nft_name).slice(0, 60), [, kind, number] = name.match(/^(.+?)\s*#(\d+)$/) ?? [];
  const from = Math.max(1, Math.ceil(listing.min_duration / DAY)), to = Math.floor(listing.max_duration / DAY);
  // A gift that may be sold while it is rented could vanish from the buyer's profile early.
  if (listing.is_sellable_during_rent || !kind || !Number.isSafeInteger(perDay) || perDay <= 0 || !(to >= from)) return null;
  const trait = (type: string) => String(listing.attributes?.find(item => item.trait_type === type)?.value ?? '').slice(0, 40);
  return { id: listing.nft_address, name, kind, picture: pictureOf(kind, number), perDay, from, to, since: (listing.listed_at ?? 0) * 1000, model: trait('Model'), backdrop: trait('Backdrop') };
}

type Shelf = { kinds: Map<string, Kept[]>; order: string[]; /** When the last full reading ended; 0 while the first is on its way. */ at: number; /** Kinds that somebody looked into: read further than the cheapest hundred. */ deep: Map<string, number> };
const shared = globalThis as typeof globalThis & { starnexRents?: Shelf; starnexRentLoad?: Promise<void>; starnexRented?: Map<string, number>; starnexRentDeep?: Map<string, Promise<void>> };
const shelf: Shelf = shared.starnexRents ??= { kinds: new Map(), order: popular, at: 0, deep: new Map() };
/** Gifts that have just been taken here, or that the market refused, until its list no longer has them. */
const taken: Map<string, number> = shared.starnexRented ??= new Map();
export const hideRent = (id: string) => { if (taken.size > 1000) taken.clear(); taken.set(id, Date.now()); };

const fresh = Number(process.env.RENT_CHECK_MS) || 15 * 60_000, pause = Math.min(fresh, 2500);
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function readPage(address: string, cursor?: string | null) {
  const query = new URLSearchParams({ collection_address: address, sort_by: 'price_per_day', limit: '100', ...(cursor ? { cursor } : {}) });
  for (let attempt = 1; ; attempt += 1) {
    try { return await ask<{ items: Listing[]; cursor: string | null }>(`/v1/rent/gifts/?${query}`); }
    catch (error) { if (!(error instanceof MarketError) || !error.passing || attempt === 3) throw error; await wait(pause * attempt); }
  }
}
const sift = (items: Listing[]) => items.flatMap(item => keep(item) ?? []);

/** Reads the cheapest hundred of every kind. What does not answer keeps its last list. */
async function load() {
  const all = await ask<{ address: string }[]>('/v1/collections/gifts/').then(rows => rows.map(({ address }) => address).filter(address => typeof address === 'string'), () => []);
  // The same address may be written in two ways; the market's own way is asked for.
  const first = popular.map(address => all.find(other => sameAddress(other, address)) ?? address);
  shelf.order = [...first, ...all.filter(address => !first.includes(address))];
  const queue = [...shelf.order];
  let answers = 0, refused: unknown;
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let address = queue.shift(); address; address = queue.shift()) {
      if (Date.now() - (shelf.deep.get(address) ?? 0) < fresh) { answers += 1; continue; }
      try { shelf.kinds.set(address, sift((await readPage(address)).items)); shelf.deep.delete(address); answers += 1; }
      catch (error) { refused = error; if (error instanceof MarketError && [401, 403].includes(error.status)) queue.length = 0; }
    }
  }));
  if (!answers) throw refused;
  shelf.at = Date.now();
}
const old = () => Date.now() - shelf.at >= 6 * fresh;
/** Reads the list when the server starts, before the first customer asks for it. */
export async function warmRents(shop: AppConfig) { if (shop.rentOn && !missingRentSettings().length) await ready(60_000); }
/** Makes sure there is something to show. Later readings go on behind the customer's back: a gift that is gone is refused before any money moves. */
async function ready(patience: number) {
  if (Date.now() - shelf.at < fresh) return;
  const loading = shared.starnexRentLoad ??= load().finally(() => { shared.starnexRentLoad = undefined; });
  if (!old()) return void loading.catch(() => {});
  await Promise.race([loading, wait(patience)]); // The first customer sees what is there so far, and the rest a moment later.
}
/** Up to a thousand of one kind, for whoever looks into it. */
async function deepen(address: string) {
  if (Date.now() - (shelf.deep.get(address) ?? 0) < fresh || (shelf.kinds.get(address)?.length ?? 0) < 60) return;
  const running: Map<string, Promise<void>> = shared.starnexRentDeep ??= new Map();
  const work = running.get(address) ?? (async () => {
    const found: Kept[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 10; page += 1) {
      const answer: { items: Listing[]; cursor: string | null } = await readPage(address, cursor);
      found.push(...sift(answer.items)); cursor = answer.cursor;
      if (!cursor || !answer.items.length) break;
    }
    shelf.kinds.set(address, [...new Map(found.map(item => [item.id, item])).values()]); shelf.deep.set(address, Date.now());
  })().finally(() => running.delete(address));
  running.set(address, work);
  await Promise.race([work.catch(() => {}), wait(8000)]);
}
/** Fragment lets a gift move between profiles only a few times a day. One that was put up for rent less than a day ago may have used
 *  them up and would reach the buyer's profile a day late, so it waits. */
const present = (address: string) => (shelf.kinds.get(address) ?? []).filter(item => (taken.get(item.id) ?? 0) < Date.now() - 6 * fresh && item.since < Date.now() - DAY * 1000);

export type RentFilter = { kind: string; model: string; backdrop: string; band: string; sort: string; search: string; page: number };
const PAGE = 30;
const names = (items: Kept[], of: 'model' | 'backdrop') => [...new Set(items.map(item => item[of]).filter(Boolean))].sort();
const bare = ({ id, name, picture, perDay, from, to, model, backdrop }: Kept): RentItem => ({ id, name, picture, perDay, from, to, model, backdrop });

/** One page of the gifts that fit the filter, each at the price of its shortest rental. */
export async function rentPage(shop: AppConfig, filter: RentFilter): Promise<RentPage> {
  const [terms] = await Promise.all([rentTerms(shop), ready(1200)]);
  const chosen = filter.kind && shelf.order.find(address => shelf.kinds.get(address)?.[0]?.kind === filter.kind);
  if (chosen) await deepen(chosen);
  const [, , low, high] = rentBands.find(([name]) => name === filter.band) ?? rentBands[0], search = filter.search.trim().toLowerCase().replace(/^#/, '');
  const fee = rentFee(terms); // The bands count what the card shows.
  const priced = shelf.order.map((address, place) => present(address).map(item => ({ item, place, price: rentPrice(item.perDay, item.from, terms) }))
    .filter(({ price }) => price <= terms.max).sort((a, b) => a.price - b.price || a.item.perDay - b.item.perDay));
  const inKind = filter.kind ? priced.flat().filter(({ item }) => item.kind === filter.kind) : priced.flat();
  // Each kind's cheapest first, then each kind's second: the shelf begins with a bit of everything.
  const ranked = priced.flatMap(list => list.map((entry, rank) => ({ ...entry, rank })));
  const found = ranked.filter(({ item, price }) => (!filter.kind || item.kind === filter.kind) && (!filter.model || item.model === filter.model) && (!filter.backdrop || item.backdrop === filter.backdrop)
    && price - fee >= low && price - fee <= high && (!search || item.name.toLowerCase().includes(search)));
  found.sort(filter.sort === 'cheap' ? (a, b) => a.price - b.price || a.place - b.place : filter.sort === 'dear' ? (a, b) => b.price - a.price || a.place - b.place : (a, b) => a.rank - b.rank || a.place - b.place);
  const loading = old();
  return {
    open: loading || priced.some(list => list.length), loading, terms, total: found.length, items: found.slice(filter.page * PAGE, (filter.page + 1) * PAGE).map(({ item }) => bare(item)),
    kinds: filter.page ? [] : priced.filter(list => list.length).map(list => ({ name: list[0].item.kind, count: list.length })),
    models: filter.page || !filter.kind ? [] : names(inKind.map(({ item }) => item), 'model'), backdrops: filter.page ? [] : names(inKind.map(({ item }) => item), 'backdrop'),
  };
}

/** A gift by its address, while it is on the shelf. */
export async function findRent(id: string): Promise<RentItem | null> {
  await ready(6000);
  for (const address of shelf.order) { const item = present(address).find(item => item.id === id); if (item) return bare(item); }
  return null;
}

type Connection = { status: 'waiting' | 'consumed' | 'refresh' | 'confirmed' | 'ready'; link?: string | null; telegram?: { id?: number | null; username?: string } | null };
/** Links the buyer's Telegram, so that a rented gift can be shown on it. `begin` may open a new link, otherwise the last one is looked after. */
export async function linkTelegram(user: TelegramWebAppUser, begin: boolean): Promise<RentLink> {
  const customer = { customer_id: String(user.id) };
  const found = await (begin ? ask<Connection>('/v1/rent/tg/connect/', customer) : ask<Connection>(`/v1/rent/tg/status/?${new URLSearchParams(customer)}`)).catch(error => {
    if (!(error instanceof MarketError)) throw error;
    console.warn('Telegram link refused:', error.status, error.message);
    // Every link that nobody confirms makes the next one wait longer.
    if (error.status === 429 || error.after) throw new UserError(`Telegram hozir yangi havola bermayapti. ${Math.max(1, Math.ceil(error.after / 60))} daqiqadan keyin qayta bosing.`, 429);
    throw error.passing ? new UserError('Hozir ulab bo‘lmadi. Birozdan keyin qayta bosing.', 503) : new UserError('Tasdiqlanmadi. Qaytadan “Telegram’ni ulash”ni bosing.', 400);
  });
  if (found.status !== 'ready' && found.status !== 'confirmed') return { ready: false, link: found.link?.startsWith('https://t.me/') ? found.link : null };
  // The gift is for the buyer's own profile only. Whoever confirmed with another account starts again.
  const { id, username } = found.telegram ?? {};
  if (id ? id !== user.id : !username || username.toLowerCase() !== user.username?.toLowerCase()) {
    await ask('/v1/rent/tg/disconnect/', customer).catch(() => {});
    throw new UserError('Boshqa akkaunt tasdiqlandi. NFT faqat o‘z profilingizga olinadi: shu akkaunt bilan tasdiqlang.', 403);
  }
  return { ready: true, link: null };
}

/** The payment that starts the rent, or with `extend` gives a running one more days. Marketapp prepares it, so everything in it is checked before the wallet signs. */
export async function rentPayment(nft: string, perDay: number, days: number, extend = false): Promise<Payment & { validUntil: number }> {
  const { transaction } = await ask<{ transaction: { validUntil: number; messages: { address: string; amount: string; payload: string | null; stateInit?: string | null }[] } }>(
    `/v1/rent/${encodeURIComponent(nft)}/${extend ? 'extend' : 'pay'}/`, { duration: days * DAY, price_per_day: String(perDay), ...(extend ? {} : { sale_during_rent: false }) })
    .catch(error => { throw error instanceof MarketError ? new DeliveryError(error.passing ? error.message : `Marketapp rad etdi: ${error.message}`, error.passing) : error; });
  const [message, ...more] = transaction?.messages ?? [];
  if (!message?.payload || more.length || message.stateInit || !/^\d+$/.test(message.amount) || !sameAddress(message.address, message.address)) throw new DeliveryError('Marketapp to‘lovi kutilgandek emas');
  const amount = BigInt(message.amount), most = BigInt(perDay) * BigInt(days) + 200_000_000n; // Up to 0.2 TON for the network; about half of it comes back.
  if (amount > most) throw new DeliveryError(`Marketapp ko‘p so‘rayapti: ${Number(amount) / 1e9} TON, ko‘pi bilan ${Number(most) / 1e9} TON kerak edi`);
  return { to: message.address, amount, payload: message.payload, validUntil: Number(transaction.validUntil) || 0 };
}

type Rented = { nft_address: string; nft_name: string; end_time: number; price_per_day: string; extend_duration: number };
/** A gift that the shop rents now. The market lists the last touched first, so `pages` matters only for older ones. */
async function rentedNow(nft: string, pages: number): Promise<Rented | null> {
  let cursor: string | null = null;
  for (let page = 0; page < pages; page += 1) {
    const answer: { items: Rented[]; cursor?: string | null } = await ask(`/v1/rent/my-rented/?${new URLSearchParams({ limit: '100', ...(cursor ? { cursor } : {}) })}`);
    const found = answer.items.find(item => sameAddress(item.nft_address, nft));
    if (found) return found;
    cursor = answer.cursor ?? null;
    if (!cursor || !answer.items.length) break;
  }
  return null;
}
/** When the rent that the shop has paid for ends, or null when the market does not know of it yet. */
export const rentedUntil = async (nft: string): Promise<number | null> => (await rentedNow(nft, 1))?.end_time ?? null;

/** What more days of a running rental cost and how many its owner still allows (`to` may be 0); null when the rental is over. */
export async function moreDays(nft: string): Promise<{ item: RentItem; endsAt: number } | null> {
  const rented = await rentedNow(nft, 20), perDay = Number(rented?.price_per_day);
  if (!rented || rented.end_time * 1000 < Date.now() + 10 * 60_000 || !Number.isSafeInteger(perDay) || perDay <= 0) return null;
  const name = String(rented.nft_name).slice(0, 60), [, kind, number] = name.match(/^(.+?)\s*#(\d+)$/) ?? [];
  return { item: { id: nft, name, picture: kind ? pictureOf(kind, number) : '', perDay, from: 1, to: Math.max(0, Math.floor((rented.extend_duration || 0) / DAY)), model: '', backdrop: '' }, endsAt: rented.end_time };
}

/** Shows the rented gift on the buyer's profile. The market allows three tries an hour for a gift. */
export const showRented = (nft: string, userId: number) => ask<{ displayed: string }>(`/v1/rent/tg/${encodeURIComponent(nft)}/display/`, { customer_id: String(userId) }, 30);

/** For the admin: whether the token works, what is on offer and what the wallet can pay. */
export async function testRent(shop: AppConfig) {
  await ask('/v1/rent/my-rented/?limit=1').catch(error => { throw new UserError(error instanceof MarketError && [401, 403].includes(error.status) ? 'MARKETAPP_TOKEN noto‘g‘ri yoki eskirgan' : 'Marketapp javob bermadi. Birozdan keyin urinib ko‘ring.', 503); });
  const { items, total, terms, kinds, loading } = await rentPage(shop, { kind: '', model: '', backdrop: '', band: 'all', sort: 'cheap', search: '', page: 0 }).catch(() => { throw new UserError('Ijaradagi NFT’lar ro‘yxatini olib bo‘lmadi', 503); });
  const [cheapest] = items;
  return { count: total, kinds: kinds.length, loading, cheapest: cheapest && terms ? { name: cheapest.name, days: cheapest.from, price: rentPrice(cheapest.perDay, cheapest.from, terms) } : null };
}
