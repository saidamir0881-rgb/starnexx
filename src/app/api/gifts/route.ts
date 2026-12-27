import { getConfig } from '@/lib/server/config';
import { limitVisitor } from '@/lib/server/guard';
import { giftFile } from '@/lib/server/gift-list';

export const dynamic = 'force-dynamic';

/** There are a dozen gifts; without this every request would make Telegram send the file again. */
const kept = new Map<string, { body: ArrayBuffer; type: string; until: number }>();
/** Telegram's picture of a gift (its animation with &animated=1) that is too new to have one in public/gifts/. */
export async function GET(request: Request) {
  try {
    limitVisitor(request);
    const params = new URL(request.url).searchParams, key = `${params.has('animated')}:${params.get('id')}`;
    const send = ({ body, type }: { body: ArrayBuffer; type: string }) => new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' } });
    const ready = kept.get(key);
    if (ready && ready.until > Date.now()) return send(ready);
    const path = await giftFile(params.get('id') ?? '', params.has('animated') ? 'moving' : 'still');
    if (!path) throw new Error('unknown gift');
    const picture = await fetch(`${process.env.TELEGRAM_API_URL?.trim() || 'https://api.telegram.org'}/file/bot${getConfig().botToken}/${path}`, { signal: AbortSignal.timeout(15_000) });
    if (!picture.ok) throw new Error('no picture');
    const file = { body: await picture.arrayBuffer(), type: path.endsWith('.jpg') ? 'image/jpeg' : path.endsWith('.webp') ? 'image/webp' : 'application/octet-stream', until: Date.now() + 3600_000 };
    if (kept.size >= 60) kept.clear();
    if (file.body.byteLength < 500_000) kept.set(key, file);
    return send(file);
  } catch { // The address holds the bot's key, so no detail of a failure may leave the server.
    return new Response(null, { status: 404 });
  }
}
