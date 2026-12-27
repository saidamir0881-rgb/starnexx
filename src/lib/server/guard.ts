import { UserError } from './store';

/** Keeps one visitor from using up the shop's small server. Counted in memory: there is a single server. */
type Window = { count: number; until: number };
const shared = globalThis as typeof globalThis & { starnexLimits?: Map<string, Window> };
const windows = shared.starnexLimits ??= new Map();

/** False once `key` has come more than `most` times within a minute. */
export function allow(key: string, most: number) {
  const now = Date.now();
  let window = windows.get(key);
  if (!window || window.until < now) {
    if (windows.size > 20_000) for (const [old, { until }] of windows) if (until < now) windows.delete(old);
    if (windows.size > 50_000) windows.clear();
    windows.set(key, window = { count: 0, until: now + 60_000 });
  }
  return (window.count += 1) <= most;
}

const tooMany = () => new UserError('Juda ko‘p so‘rov. Bir daqiqadan keyin urinib ko‘ring.', 429);
export function limitUser(userId: number, most: number, what = 'all') { if (!allow(`user:${what}:${userId}`, most)) throw tooMany(); }

/** For addresses that need no login. Mobile operators put many customers behind one address, so the limit is generous. */
export function limitVisitor(request: Request, most = 900) {
  const address = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0].trim();
  if (address && !allow(`from:${address.slice(0, 64)}`, most)) throw tooMany();
}

/** The body as JSON, or null. Reading stops at the limit, so that a huge body cannot fill the server's memory. */
export async function readJson(request: Request, most = 64 * 1024): Promise<unknown> {
  if (Number(request.headers.get('content-length')) > most) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const parts: Uint8Array[] = [];
  try {
    for (let size = 0; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > most) { await reader.cancel().catch(() => {}); return null; }
      parts.push(value);
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } catch { return null; }
}
