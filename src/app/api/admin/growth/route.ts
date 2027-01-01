import { z } from 'zod';
import { addSource, createPromo, draftBroadcast, getGrowth, getReach, startBroadcast, stopBroadcast, switchPromo, type Clip } from '@/lib/server/growth';
import { mostSale } from '@/app/sale';
import { readJson } from '@/lib/server/guard';
import { requireAdmin, respond } from '@/lib/server/http';
import { allReviews, showReview } from '@/lib/server/reviews';
import { audit } from '@/lib/server/stats';
import { UserError } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return respond(async () => {
    requireAdmin(request);
    const params = new URL(request.url).searchParams, audience = params.get('audience');
    if (audience !== null) return getReach(audience, params.get('sale') === '1');
    const [growth, reviews] = await Promise.all([getGrowth(), allReviews()]); return { ...growth, ...reviews };
  });
}

const percent = z.number().int().min(0).max(mostSale);
const groupSale = z.object({ stars: percent, gifts: percent, premium: percent, days: z.number().int().min(0).max(365), uses: z.number().int().min(0).max(1000) }).strict().refine(sale => sale.stars + sale.gifts + sale.premium > 0);
const readSale = (value: FormDataEntryValue | null) => {
  if (value === null || value === '') return null;
  let data: unknown;
  try { data = JSON.parse(String(value)); } catch { data = null; }
  const sale = groupSale.safeParse(data);
  if (!sale.success) throw new UserError('Chegirma noto‘g‘ri yozilgan', 400);
  return sale.data;
};

const mostVideo = 30_000_000;

/** Only a real JPEG, PNG or WebP goes to Telegram as a picture. */
async function readPicture(file: FormDataEntryValue | null) {
  if (!(file instanceof Blob) || !file.size) return null;
  if (file.size > 8_000_000) throw new UserError('Rasm 8 MB dan kichik bo‘lsin', 400);
  const start = Buffer.from(await file.slice(0, 12).arrayBuffer());
  const known = start.subarray(0, 3).toString('hex') === 'ffd8ff' || start.subarray(1, 4).toString() === 'PNG' || start.subarray(8, 12).toString() === 'WEBP';
  if (!known) throw new UserError('JPG, PNG yoki WebP rasm tanlang', 400);
  return file;
}

/** Only a real MP4 goes to Telegram as a video; its sizes and first picture come from the admin's browser. */
async function readClip(form: FormData): Promise<Clip | null> {
  const file = form.get('video');
  if (!(file instanceof Blob) || !file.size) return null;
  if (file.size > mostVideo) throw new UserError('Video 30 MB dan kichik bo‘lsin', 400);
  const start = Buffer.from(await file.slice(0, 12).arrayBuffer());
  if (start.subarray(4, 8).toString() !== 'ftyp' || start.subarray(8, 10).toString() === 'qt') throw new UserError('MP4 video tanlang', 400);
  const whole = (name: string, most: number) => { const n = Math.round(Number(form.get(name))); return n > 0 && n <= most ? n : 0; };
  const cover = form.get('cover'), small = cover instanceof Blob && cover.size > 0 && cover.size <= 200_000 && Buffer.from(await cover.slice(0, 3).arrayBuffer()).toString('hex') === 'ffd8ff';
  return { file, width: whole('width', 8000), height: whole('height', 8000), seconds: whole('seconds', 3600), cover: small ? cover : null };
}

export function POST(request: Request) {
  return respond(async () => {
    const admin = requireAdmin(request);
    if (request.headers.get('content-type')?.startsWith('multipart/')) {
      if (!(Number(request.headers.get('content-length')) <= mostVideo + 1_000_000)) throw new UserError('Fayl juda katta: rasm 8 MB, video 30 MB gacha', 400);
      const form = await request.formData().catch(() => { throw new UserError('So‘rov noto‘g‘ri', 400); });
      const text = String(form.get('text') ?? '').trim(), clip = await readClip(form), picture = clip ? null : await readPicture(form.get('photo'));
      if (!text) throw new UserError('Xabar matnini yozing', 400);
      return { ok: true, id: await draftBroadcast(admin.id, text, form.get('button') === '1', picture, String(form.get('audience') ?? 'all'), readSale(form.get('sale')), clip) };
    }
    const input = z.discriminatedUnion('action', [
      z.object({ action: z.enum(['send', 'stop']), id: z.string().uuid() }),
      z.object({ action: z.literal('promo'), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{3,20}$/), amount: z.number().int().min(100).max(100_000), uses: z.number().int().min(1).max(10_000), days: z.number().int().min(1).max(365), newOnly: z.boolean() }),
      z.object({ action: z.literal('review'), id: z.string().uuid(), shown: z.boolean() }),
      z.object({ action: z.literal('promo_switch'), code: z.string().max(20), active: z.boolean() }),
      z.object({ action: z.literal('source'), code: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{1,19}$/), name: z.string().trim().min(2).max(40) }),
    ]).safeParse(await readJson(request));
    if (!input.success) throw new UserError('Ma’lumotlar noto‘g‘ri. Nomlarda faqat lotin harfi va raqam bo‘lsin.', 400);
    const command = input.data;
    if (command.action === 'send') { await startBroadcast(command.id); void audit(admin.id, 'broadcast', command.id.slice(0, 8)); }
    else if (command.action === 'stop') { await stopBroadcast(command.id); void audit(admin.id, 'broadcast_stop', command.id.slice(0, 8)); }
    else if (command.action === 'promo') { await createPromo(command); void audit(admin.id, 'promo', `${command.code}: ${command.amount} × ${command.uses}, ${command.days} kun`); }
    else if (command.action === 'review') { await showReview(command.id, command.shown); void audit(admin.id, 'review', `${command.id.slice(0, 8)} · ${command.shown ? 'ko‘rsatildi' : 'yashirildi'}`); }
    else if (command.action === 'promo_switch') { await switchPromo(command.code, command.active); void audit(admin.id, 'promo_switch', `${command.code}: ${command.active ? 'yoqildi' : 'o‘chirildi'}`); }
    else if (command.action === 'source') { await addSource(command.code, command.name); void audit(admin.id, 'source', `${command.name} (${command.code})`); }
    return { ok: true };
  });
}
