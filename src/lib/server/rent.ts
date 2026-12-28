import { rentDays, type RentItem, type RentLink, type RentTerm } from '@/app/rent';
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
  constructor(readonly status: number, message: string) { super(message); }
  /** Worth asking again: nothing was refused. */
  get passing() { return this.status === 0 || this.status === 429 || this.status >= 500; }
}

async function ask<T>(path: string, body?: unknown, seconds = 20): Promise<T> {
  const { token, base } = env();
  const response = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST', headers: { authorization: token, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(seconds * 1000), cache: 'no-store',
  }).catch(() => { throw new MarketError(0, 'Marketapp javob bermadi'); });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new MarketError(response.ok ? 0 : response.status, typeof data?.detail === 'string' ? data.detail.slice(0, 200) : `Marketapp javobi: ${response.status}`);
  return data as T;
}

/** The kinds of gifts that are rented most, in that order (Marketapp's own figures, December 2026). The shop shows the cheapest one of each. */
const collections = `EQBG-g6ahkAUGWpefWbx-D_9sQ8oWbvy6puuq78U2c4NUDFS EQAHWCcCPemUaTE5FCrsMkD07LdYIlitIJqi-IYNHldKEhCH EQATuUGdvrjLvTWE5ppVFOVCqU2dlCLUnKTsu0n1JYm9la10 EQD9ikZq6xPgKjzmdBG0G0S80RvUJjbwgHrPZXDKc_wsE84w
EQBI07PXew94YQz7GwN72nPNGF6htSTOJkuU4Kx_bjTZv32U EQAoJw7BpOcBD3y9voMuEQ-qhS3K4gtM-6EePLxkzk8iSifX EQA72Uevr_MHvzYwSCHJUK-uC6kd-w8kbxzhJ49WIiG-o6CD EQACcQpR2fmdeENWdE2YGQWHVxSTyA8Zq4_k7rk_IaxCRXNe
EQAl7z15dToc3k4Znk77i9laWPU3HvNXkwhn76fgHcUi9YSa EQA4i58iuS9DUYRtUZ97sZo5mnkbiYUBpWXQOe3dEUCcP1W8 EQAZjuUJmbP-V4Ryowjexh7bIcdNrrojr0WKSpdggB0zbst5 EQCNsmpHqRSY_Dxnyh6P0MMO7zcABf8sVvG0wr245pBzO3B3
EQC1gud6QO8NdJjVrqr7qFBMO0oQsktkvzhmIRoMKo8vxiyL EQCE80Aln8YfldnQLwWMvOfloLGgmPY0eGDJz9ufG3gRui3D EQDIReleOkTxCD4g_XEm8xj0LYNg6-zMsTGAAwCA-vEbkGBu EQBEngWldzev9oqzctu59Go9afX8HF8HksZ9pJ7x1bRJXsc7
EQDaj18cd61VLZHCHsM7sKbfxBudD3gaSfcN02olVnQ3BCIB EQBSIId7sMmlqN8oBGaMNtUeuaLeSQPUR1ByMwpnfWL3hhZq EQC4XEulxb05Le5gF6esMtDWT5XZ6tlzlMBQGNsqffxpdC5U EQDvZ_9Z3tJ9k6eELLtTeuQAz4yOOWyYFZfzqNv2dGJiHvrF
EQDsiZuliQn_FTUeyCVaVhojljY7LmimdUtJK1SntGTzff5z EQAIwEMO6wB8Iby8Va0EQGPkDWcVc6uUmMOfXmEyqZmM93sl EQCrGA9slCoksgD-NyRDjtHySKN0Ts8k6hdueJkUkZZdD4_K EQC6zjid8vJNEWqcXk10XjsdDLRKbcPZzbHusuEW6FokOWIm
EQCg0hbGPZjRBdcrE4yyPfMkdpZsYlVzlWQffqgT0r-r_4ya EQAXHW9KVYYgDmLaUNcgzNPZ4WKGek97-ldsd0fPUHg4K7SU EQCWh1lPltyTwCWxCXm4umL5tPZoXR8kTIcT-pd0JqoadLHo EQDCPq7QSUvCmq7kBhmDulxVdeFHKFc1wT9MQxnesanl1Hql
EQDc08YxzZWtlKAohSybNc3kXAkAPPtHch-jY_E6KMQ3b1mn EQBUvskEvmWdp_V6HX-2Tyfp4mFSzMzdg9TaUz6zKVz6Ov3f EQA_kx2WOydXWzYUYO1DP80aHl4yhlLGYhxjPAtRPNjMgfYM`.split(/\s+/);

type Listing = { nft_address: string; nft_name: string; min_duration: number; max_duration: number; price_per_day: string; is_sellable_during_rent?: boolean };
export type RentOffer = RentItem & { /** Nanotons for a day. */ perDay: number };
const DAY = 86_400;

/** What the buyer pays: the rent itself, the network's fee, and the shop's share, which grows with the days or with the price. */
export function rentPrice(perDay: number, days: number, rate: number, shop: AppConfig) {
  const rent = perDay / 1e9 * rate * days;
  return Math.ceil((rent + shop.rentFee + Math.max(shop.rentDaily * days, rent * shop.rentPercent / 100)) / 100) * 100;
}
/** Dear gifts may be taken for fewer days. */
const shortest = (perDay: number, rate: number, shop: AppConfig) => perDay / 1e9 * rate > shop.rentDear ? 5 : 10;

const pictureOf = (name: string) => {
  const [, title, number] = name.match(/^(.+?)\s*#(\d+)$/) ?? [];
  return title ? `https://nft.fragment.com/gift/${title.toLowerCase().replace(/[^a-z0-9]/g, '')}-${number}.medium.jpg` : '';
};

function offerOf(listing: Listing, rate: number, shop: AppConfig): RentOffer | null {
  const perDay = Number(listing.price_per_day), name = String(listing.nft_name).slice(0, 60), picture = pictureOf(name);
  // A gift that may be sold while it is rented could vanish from the buyer's profile early.
  if (listing.is_sellable_during_rent || !Number.isSafeInteger(perDay) || perDay <= 0 || !picture) return null;
  const terms: RentTerm[] = rentDays.filter(days => days >= shortest(perDay, rate, shop) && days * DAY >= listing.min_duration && days * DAY <= listing.max_duration)
    .map(days => ({ days, price: rentPrice(perDay, days, rate, shop) })).filter(term => term.price <= shop.rentMax);
  return terms.length ? { id: listing.nft_address, name, picture, perDay, terms } : null;
}

type Shelf = { listings: Listing[][]; at: number };
const shared = globalThis as typeof globalThis & { starnexRents?: Shelf; starnexRentLoad?: Promise<Shelf>; starnexRented?: Map<string, number> };
/** Gifts that have just been taken here, until the market's list no longer has them. */
const taken = shared.starnexRented ??= new Map();
export const hideRent = (id: string) => { if (taken.size > 1000) taken.clear(); taken.set(id, Date.now()); };

const fresh = Number(process.env.RENT_CHECK_MS) || 10 * 60_000;
async function load(): Promise<Shelf> {
  const listings: Listing[][] = [], waiting = collections.map((address, i) => ({ address, i }));
  let refused: unknown, answers = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const query = new URLSearchParams({ collection_address: next.address, sort_by: 'price_per_day', limit: '50' });
      try { listings[next.i] = (await ask<{ items: Listing[] }>(`/v1/rent/gifts/?${query}`)).items; answers += 1; }
      catch (error) { refused = error; if (error instanceof MarketError && [401, 403].includes(error.status)) return; }
    }
  }));
  if (!answers) throw refused;
  return { listings, at: Date.now() };
}
async function shelf(): Promise<Shelf> {
  const known = shared.starnexRents;
  if (known && Date.now() - known.at < fresh) return known;
  const loading = shared.starnexRentLoad ??= load().then(found => shared.starnexRents = found).finally(() => { shared.starnexRentLoad = undefined; });
  // An old list is shown while a new one is on its way: a gift that is gone is refused before any money moves.
  if (known && Date.now() - known.at < 6 * fresh) { loading.catch(() => {}); return known; }
  return loading;
}

/** The cheapest gift of each kind, the best known kinds first. */
export async function rentOffers(shop: AppConfig): Promise<RentOffer[]> {
  const [{ listings, at }, rate] = await Promise.all([shelf(), tonPrice(shop.tonRate)]);
  return listings.flatMap(items => items?.filter(item => (taken.get(item.nft_address) ?? 0) < at).flatMap(item => offerOf(item, rate, shop) ?? []).sort((a, b) => a.perDay - b.perDay)[0] ?? []);
}

type Connection = { status: 'waiting' | 'consumed' | 'refresh' | 'confirmed' | 'ready'; link?: string | null; telegram?: { id?: number | null; username?: string } | null };
/** Links the buyer's Telegram, so that a rented gift can be shown on it. `begin` may open a new link, otherwise the last one is looked after. */
export async function linkTelegram(user: TelegramWebAppUser, begin: boolean): Promise<RentLink> {
  const customer = { customer_id: String(user.id) };
  const found = await (begin ? ask<Connection>('/v1/rent/tg/connect/', customer) : ask<Connection>(`/v1/rent/tg/status/?${new URLSearchParams(customer)}`)).catch(error => {
    if (!(error instanceof MarketError)) throw error;
    console.warn('Telegram link refused:', error.status, error.message);
    if (error.status === 429) throw new UserError('Ko‘p urinildi. Bir necha daqiqadan keyin qayta bosing.', 429);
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

/** The payment that starts the rent. Marketapp prepares it, so everything in it is checked before the wallet signs. */
export async function rentPayment(nft: string, perDay: number, days: number): Promise<Payment & { validUntil: number }> {
  const { transaction } = await ask<{ transaction: { validUntil: number; messages: { address: string; amount: string; payload: string | null; stateInit?: string | null }[] } }>(
    `/v1/rent/${encodeURIComponent(nft)}/pay/`, { duration: days * DAY, price_per_day: String(perDay), sale_during_rent: false })
    .catch(error => { throw error instanceof MarketError ? new DeliveryError(error.passing ? error.message : `Marketapp rad etdi: ${error.message}`, error.passing) : error; });
  const [message, ...more] = transaction?.messages ?? [];
  if (!message?.payload || more.length || message.stateInit || !/^\d+$/.test(message.amount) || !sameAddress(message.address, message.address)) throw new DeliveryError('Marketapp to‘lovi kutilgandek emas');
  const amount = BigInt(message.amount), most = BigInt(perDay) * BigInt(days) + 200_000_000n; // Up to 0.2 TON for the network; about half of it comes back.
  if (amount > most) throw new DeliveryError(`Marketapp ko‘p so‘rayapti: ${Number(amount) / 1e9} TON, ko‘pi bilan ${Number(most) / 1e9} TON kerak edi`);
  return { to: message.address, amount, payload: message.payload, validUntil: Number(transaction.validUntil) || 0 };
}

/** When the rent that the shop has paid for ends, or null when the market does not know of it yet. */
export async function rentedUntil(nft: string): Promise<number | null> {
  const { items } = await ask<{ items: { nft_address: string; end_time: number }[] }>('/v1/rent/my-rented/?limit=100');
  return items.find(item => sameAddress(item.nft_address, nft))?.end_time ?? null;
}

/** Shows the rented gift on the buyer's profile. The market allows three tries an hour for a gift. */
export const showRented = (nft: string, userId: number) => ask<{ displayed: string }>(`/v1/rent/tg/${encodeURIComponent(nft)}/display/`, { customer_id: String(userId) }, 30);

/** For the admin: whether the token works, what is on offer and what the wallet can pay. */
export async function testRent(shop: AppConfig) {
  await ask('/v1/rent/my-rented/?limit=1').catch(error => { throw new UserError(error instanceof MarketError && [401, 403].includes(error.status) ? 'MARKETAPP_TOKEN noto‘g‘ri yoki eskirgan' : 'Marketapp javob bermadi. Birozdan keyin urinib ko‘ring.', 503); });
  const offers = await rentOffers(shop).catch(() => { throw new UserError('Ijaradagi NFT’lar ro‘yxatini olib bo‘lmadi', 503); });
  const cheapest = [...offers].sort((a, b) => a.terms[0].price - b.terms[0].price)[0];
  return { count: offers.length, cheapest: cheapest ? { name: cheapest.name, ...cheapest.terms[0] } : null };
}
