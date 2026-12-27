import { DeliveryError } from './delivery-error';
import { paymentComment, sameAddress, type Payment } from './ton';

/** Talks to fragment.com the way its own page does (its script, December 2026). There is no official API. */
const cookieNames = { stel_token: 'FRAGMENT_STEL_TOKEN', stel_ton_token: 'FRAGMENT_STEL_TON_TOKEN' };
export const missingFragmentSettings = () => [cookieNames.stel_token, cookieNames.stel_ton_token].filter(name => !process.env[name]?.trim());

const site = () => (process.env.FRAGMENT_URL || 'https://fragment.com').replace(/\/$/, '');
const agent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
/** `session` is a cookie that the page hands out: its API hash works only together with it. `found` are Fragment's own ids of recent buyers.
 * Kept for the whole process, because every route may load its own copy of this file. */
const state = (globalThis as typeof globalThis & { starnexFragment?: { hash: string; hashAt: number; session: string; found: Map<string, { id: string; until: number }> } }).starnexFragment
  ??= { hash: '', hashAt: 0, session: '', found: new Map() };
const { found } = state;
const cookies = () => [...Object.entries(cookieNames).map(([name, key]) => `${name}=${process.env[key]?.trim().replace(/[;\r\n]/g, '')}`), state.session].filter(Boolean).join('; ');

async function request(path: string, init: RequestInit) {
  const response = await fetch(site() + path, { ...init, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(20_000), headers: { 'user-agent': agent, cookie: cookies(), ...init.headers } })
    .catch(() => { throw new DeliveryError('Fragment’ga ulanib bo‘lmadi', true); });
  if (response.status === 401 || response.status === 403) throw new DeliveryError('Fragment kirishni rad etdi. Cookie’larni yangilang.');
  if (response.status !== 200) throw new DeliveryError(`Fragment javob bermadi (${response.status})`, true);
  return response;
}

async function readHash() {
  const response = await request('/stars/buy', { headers: { referer: `${site()}/stars` } });
  const page = await response.text();
  state.session = response.headers.getSetCookie().map(line => line.split(';')[0]).find(pair => /^stel_ssid=./.test(pair)) ?? state.session;
  const hash = page.match(/\/api\?hash=([a-f0-9]+)/)?.[1];
  if (!hash) throw new DeliveryError('Fragment sahifasi o‘zgargan, avtomatik yuborib bo‘lmaydi');
  if (!/"logged_in"\s*:\s*true/.test(page)) throw new DeliveryError('Fragment’dan chiqib ketilgan. Qayta kirib, cookie’larni yangilang.');
  state.hashAt = Date.now();
  return hash;
}

/** Throws when Fragment no longer knows the shop. */
export const checkLogin = async () => { state.hash = await readHash(); };

type Answer = Record<string, unknown> & { error?: string };
async function call(method: string, data: Record<string, string>): Promise<Answer> {
  for (let fresh = !state.hash; ; fresh = true) {
    if (fresh) state.hash = await readHash();
    const response = await request(`/api?hash=${state.hash}`, {
      method: 'POST', body: new URLSearchParams({ method, ...data }),
      headers: { accept: 'application/json, text/javascript, */*; q=0.01', origin: site(), referer: `${site()}/stars/buy`, 'x-requested-with': 'XMLHttpRequest' },
    });
    const answer = await response.json().catch(() => null) as Answer | null;
    if (!answer || typeof answer !== 'object') throw new DeliveryError('Fragment javobi tushunarsiz', true);
    if (answer.error && /bad request/i.test(answer.error) && !fresh) continue; // The page hash went stale.
    if (answer.error && /access denied/i.test(answer.error)) throw new DeliveryError('Fragment’dan chiqib ketilgan. Qayta kirib, cookie’larni yangilang.');
    return answer;
  }
}

function check(answer: Answer) {
  if (!answer.error) return;
  const text = String(answer.error).replace(/<[^>]+>/g, ' ').replace(/&#0?39;/g, '’').slice(0, 200);
  throw new DeliveryError(`Fragment: ${text}`, /server error|session expired|too many/i.test(text));
}

export type Invoice = Payment & { validUntil: number; confirm: { method: string; params: Record<string, string> } | null };

/** What is bought for somebody: Stars, or Premium for a number of months. */
export type Purchase = { kind: 'stars' | 'premium'; username: string; quantity: number };

/** Not remembered: whether somebody may get Premium changes from one moment to the next. */
async function findPremiumBuyer({ username, quantity }: Purchase) {
  const search = await call('searchPremiumGiftRecipient', { query: username, months: String(quantity) });
  if (/already subscribed/i.test(search.error ?? '')) throw new DeliveryError(`@${username} da Telegram Premium allaqachon bor, muddati tugamaguncha berib bo‘lmaydi`);
  const id = (search.found as { recipient?: string } | undefined)?.recipient;
  if (!id) { check(search); throw new DeliveryError(`@${username} Fragment’da topilmadi`); }
  return id;
}

async function findBuyer(username: string) {
  const key = username.toLowerCase(), saved = found.get(key);
  if (saved && saved.until > Date.now()) return saved.id;
  const search = await call('searchStarsRecipient', { query: username, quantity: '' });
  const id = (search.found as { recipient?: string } | undefined)?.recipient;
  if (!id) { check(search); throw new DeliveryError(`@${username} Fragment’da topilmadi`); }
  if (found.size > 500) found.clear();
  found.set(key, { id, until: Date.now() + 10 * 60_000 });
  return id;
}

/** Does the slow first steps while the buyer is still paying. */
export async function warmFragment(username?: string) {
  if (!state.hash || Date.now() - state.hashAt > 10 * 60_000) await checkLogin();
  if (username) await findBuyer(username);
}

/** Asks Fragment for a payment and checks every part of it. No money moves here. */
export async function createInvoice(purchase: Purchase, walletAddress: string): Promise<Invoice> {
  const { username, quantity } = purchase, premium = purchase.kind === 'premium';
  const known = !premium && found.has(username.toLowerCase());
  const begin = async () => premium ? call('initGiftPremiumRequest', { recipient: await findPremiumBuyer(purchase), months: String(quantity), payment_method: 'ton' })
    : call('initBuyStarsRequest', { recipient: await findBuyer(username), quantity: String(quantity), payment_method: 'ton' });
  let started = await begin();
  if (known && started.error) { found.delete(username.toLowerCase()); started = await begin(); } // The remembered id may be out of date.
  if (started.need_ton) throw new DeliveryError('Fragment’ga TON hamyon ulanmagan');
  check(started);
  if (!started.req_id) throw new DeliveryError('Fragment buyurtma ochmadi', true);

  const link = await call(premium ? 'getGiftPremiumLink' : 'getBuyStarsLink', { id: String(started.req_id), show_sender: '0', transaction: '1' });
  if (link.need_verify) throw new DeliveryError('Fragment shaxsni tasdiqlashni (KYC) so‘rayapti. Fragment saytida tasdiqlang.');
  check(link);
  const transaction = link.transaction as { from?: string; validUntil?: number | string; messages?: { address?: string; amount?: string; payload?: string }[] } | undefined;
  const [message, ...others] = transaction?.messages ?? [];
  if (!message?.address || !/^\d+$/.test(String(message.amount)) || !message.payload || others.length) throw new DeliveryError('Fragment to‘lovi kutilgan ko‘rinishda emas');
  if (transaction?.from && !sameAddress(transaction.from, walletAddress)) throw new DeliveryError('Fragment’ga boshqa hamyon ulangan. Do‘kon hamyonini ulang.');
  const comment = paymentComment(message.payload), months = comment.match(/^\s*Telegram Premium for (\d+) (month|year)s?\b/i);
  const amount = premium ? months && Number(months[1]) * (months[2].toLowerCase() === 'year' ? 12 : 1) : Number(comment.match(/^\s*([\d\s,.]+)\s*Telegram Stars/i)?.[1].replace(/\D/g, ''));
  if (amount !== quantity) throw new DeliveryError('Fragment to‘lovi buyurtma miqdoriga mos emas');
  return {
    to: message.address, amount: BigInt(message.amount!), payload: message.payload,
    validUntil: Number(transaction?.validUntil) || Math.floor(Date.now() / 1000) + 300,
    confirm: link.confirm_method ? { method: String(link.confirm_method), params: Object.fromEntries(Object.entries((link.confirm_params ?? {}) as object).map(([key, value]) => [key, String(value)])) } : null,
  };
}

/** Tells Fragment about the payment, as its page does. Fragment also sees it on the chain by itself. */
export const reportPayment = (confirm: NonNullable<Invoice['confirm']>, boc: string) => call(confirm.method, { ...confirm.params, boc });

/** True once Fragment has finished processing the last payment. */
export async function purchaseFinished(mode: string, kind: Purchase['kind']) {
  const answer = await call(kind === 'premium' ? 'updatePremiumState' : 'updateStarsBuyState', { mode, lv: 'false', dh: String(Math.floor(Math.random() * 2e9)) });
  check(answer);
  return { done: answer.need_update !== undefined && !answer.need_update, mode: typeof answer.mode === 'string' ? answer.mode : mode };
}
