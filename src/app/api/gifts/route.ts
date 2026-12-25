import { getConfig } from '@/lib/server/config';
import { giftFile } from '@/lib/server/gift-list';

export const dynamic = 'force-dynamic';

/** Telegram's picture of a gift that is too new to have one in public/gifts/. */
export async function GET(request: Request) {
  try {
    const path = await giftFile(new URL(request.url).searchParams.get('id') ?? '');
    if (!path) throw new Error('unknown gift');
    const picture = await fetch(`${process.env.TELEGRAM_API_URL?.trim() || 'https://api.telegram.org'}/file/bot${getConfig().botToken}/${path}`, { signal: AbortSignal.timeout(15_000) });
    if (!picture.ok) throw new Error('no picture');
    return new Response(await picture.arrayBuffer(), { headers: { 'Content-Type': path.endsWith('.jpg') ? 'image/jpeg' : 'image/webp', 'Cache-Control': 'public, max-age=86400' } });
  } catch { // The address holds the bot's key, so no detail of a failure may leave the server.
    return new Response(null, { status: 404 });
  }
}
