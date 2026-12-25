import { getConfig } from '@/lib/server/config';
import { respond } from '@/lib/server/http';
import { UserError } from '@/lib/server/store';
import { telegramCall } from '@/lib/server/telegram';

export const dynamic = 'force-dynamic';

type TelegramGift = { id: string; star_count: number; total_count?: number; remaining_count?: number; is_premium?: boolean; sticker: { emoji?: string; file_id: string; is_animated: boolean; is_video: boolean; thumbnail?: { file_id: string } } };
let known: { gifts: TelegramGift[]; at: number } | undefined;
async function available() {
  if (!known || Date.now() - known.at > 10 * 60_000) known = { gifts: (await telegramCall<{ gifts: TelegramGift[] }>('getAvailableGifts', {})).gifts, at: Date.now() };
  return known.gifts;
}

/** The gifts Telegram sells right now, and with ?id= the picture of one of them (its animation with &animated=1). */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams, id = params.get('id');
  if (!id) return respond(async () => ({ gifts: (await available()).map(({ sticker, ...gift }) => ({ ...gift, emoji: sticker.emoji, animated: sticker.is_animated, video: sticker.is_video })) }));
  try {
    const gift = (await available()).find(item => item.id === id);
    if (!gift) throw new UserError('Topilmadi', 404);
    const file = params.has('animated') || !gift.sticker.thumbnail ? gift.sticker : gift.sticker.thumbnail;
    const { file_path } = await telegramCall<{ file_path: string }>('getFile', { file_id: file.file_id });
    const picture = await fetch(`${process.env.TELEGRAM_API_URL || 'https://api.telegram.org'}/file/bot${getConfig().botToken}/${file_path}`, { signal: AbortSignal.timeout(15_000) });
    if (!picture.ok) throw new Error('no picture');
    return new Response(await picture.arrayBuffer(), { headers: { 'Content-Type': file_path.endsWith('.webp') ? 'image/webp' : file_path.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream', 'Cache-Control': 'public, max-age=86400' } });
  } catch { // The address holds the bot's key, so no detail of a failure may leave the server.
    return new Response(null, { status: 404 });
  }
}
