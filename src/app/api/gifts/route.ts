import { getConfig } from '@/lib/server/config';
import { giftFile } from '@/lib/server/gift-list';

export const dynamic = 'force-dynamic';

/** Telegram's picture of a gift (its animation with &animated=1) that is too new to have one in public/gifts/. */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const path = await giftFile(params.get('id') ?? '', params.has('animated') ? 'moving' : 'still');
    if (!path) throw new Error('unknown gift');
    const picture = await fetch(`${process.env.TELEGRAM_API_URL?.trim() || 'https://api.telegram.org'}/file/bot${getConfig().botToken}/${path}`, { signal: AbortSignal.timeout(15_000) });
    if (!picture.ok) throw new Error('no picture');
    return new Response(await picture.arrayBuffer(), { headers: { 'Content-Type': path.endsWith('.jpg') ? 'image/jpeg' : path.endsWith('.webp') ? 'image/webp' : 'application/octet-stream', 'Cache-Control': 'public, max-age=86400' } });
  } catch { // The address holds the bot's key, so no detail of a failure may leave the server.
    return new Response(null, { status: 404 });
  }
}
