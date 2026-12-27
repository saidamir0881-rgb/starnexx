import { premiumMonths } from '@/app/premium';
import { UserError } from './store';

/** `premium`: this person already has Telegram Premium, and Fragment sells it only to those who have none.
 * `unknown` means that Fragment did not answer: the shop then trusts the buyer instead of closing. */
export type Recipient = { status: 'found'; name: string; photo: string | null } | { status: 'missing' | 'unknown' | 'premium' };

const site = () => (process.env.FRAGMENT_URL || 'https://fragment.com').replace(/\/$/, '');
const agent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const page = '/stars/buy';
const load = (path: string, init?: RequestInit) => fetch(site() + path, { ...init, cache: 'no-store', signal: AbortSignal.timeout(8000), headers: { 'user-agent': agent, ...init?.headers } });
const decode = (text: string) => text.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** A visitor's session: the search needs no login, and stays apart from the one that pays. */
let visit: { hash: string; cookie: string } | undefined;
async function openVisit() {
  const response = await load(page);
  const hash = (await response.text()).match(/\/api\?hash=([a-f0-9]+)/)?.[1];
  if (!hash) throw new Error(`no API hash on the page (${response.status})`);
  return { hash, cookie: response.headers.getSetCookie().map(line => line.split(';')[0]).join('; ') };
}

async function search(username: string, premium: boolean): Promise<Recipient> {
  for (let fresh = !visit; ; fresh = true) {
    if (fresh) visit = await openVisit();
    const response = await load(`/api?hash=${visit!.hash}`, {
      method: 'POST', body: new URLSearchParams(premium ? { method: 'searchPremiumGiftRecipient', query: username, months: '3' } : { method: 'searchStarsRecipient', query: username, quantity: '' }),
      headers: { cookie: visit!.cookie, origin: site(), referer: site() + page, 'x-requested-with': 'XMLHttpRequest' },
    });
    const answer = await response.json() as { error?: string; found?: { recipient?: string; name?: string; photo?: string } };
    if (answer.found?.recipient) {
      const photo = decode(answer.found.photo?.match(/src="([^"]+)"/)?.[1] ?? '');
      return { status: 'found', name: decode(answer.found.name || `@${username}`).slice(0, 80), photo: /^(https:\/\/|data:image\/)/.test(photo) ? photo : null };
    }
    // Channels, groups and bots cannot receive Stars either.
    if (/no telegram users found|assigned to a user/i.test(answer.error || '')) return { status: 'missing' };
    if (premium && /already subscribed/i.test(answer.error || '')) return { status: 'premium' };
    if (fresh) throw new Error(answer.error || `status ${response.status}`);
  }
}

const known = new Map<string, { result: Recipient; until: number }>();
const asked = new Map<number, { count: number; until: number }>();

export async function findRecipient(input: string, userId: number, premium = false): Promise<Recipient> {
  const username = input.toLowerCase();
  if (!/^[a-z][a-z0-9_]{3,31}$/.test(username)) return { status: 'missing' };
  const key = premium ? `premium:${username}` : username, saved = known.get(key);
  if (saved && saved.until > Date.now()) return saved.result;
  // Too many searches would get the shop blocked by Fragment.
  let quota = asked.get(userId);
  if (!quota || quota.until < Date.now()) { if (asked.size > 5000) asked.clear(); asked.set(userId, quota = { count: 0, until: Date.now() + 60_000 }); }
  if ((quota.count += 1) > 20) throw new UserError('Juda ko‘p tekshirildi. Bir daqiqadan keyin urinib ko‘ring.', 429);
  const result = await search(username, premium).catch((error): Recipient => {
    visit = undefined;
    console.error('Username check failed:', error instanceof Error ? error.message : error);
    return { status: 'unknown' };
  });
  if (result.status !== 'unknown') {
    if (known.size > 500) known.clear();
    known.set(key, { result, until: Date.now() + (result.status === 'found' && !premium ? 600_000 : 60_000) });
  }
  return result;
}

let costs: { ton: Record<number, number>; until: number } | undefined;
/** What Fragment asks for 3, 6 and 12 months of Premium right now, in TON. */
export async function premiumCosts() {
  if (costs && costs.until > Date.now()) return costs.ton;
  const html = await (await load('/premium/gift')).text(), ton: Record<number, number> = {};
  for (const [, months, value] of html.matchAll(/name="months" value="(\d+)"[^]*?icon-ton">([^]*?)<\/div>/g)) ton[Number(months)] = Number(value.replace(/<[^>]+>|[\s,]/g, ''));
  if (!premiumMonths.every(months => ton[months] > 0)) throw new Error('Fragment’s Premium page has changed');
  costs = { ton, until: Date.now() + 10 * 60_000 };
  return ton;
}
