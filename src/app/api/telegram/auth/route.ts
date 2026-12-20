import { NextResponse } from 'next/server';
import { z } from 'zod';
import { checkTelegramInitData } from '@/lib/server/telegram-auth';

export async function GET() {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!botToken) return NextResponse.json({ ok: false, error: 'Bot token is not configured.' }, { status: 503 });
  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/getMe`, { cache: 'no-store' });
    const result = await response.json() as { ok?: boolean; result?: { username?: string }; description?: string };
    if (!response.ok || !result.ok || !result.result?.username) {
      return NextResponse.json({ ok: false, error: 'Telegram rejected the configured bot token.' }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
    }
    return NextResponse.json({ ok: true, botUsername: `@${result.result.username}` }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ ok: false, error: 'Could not reach Telegram.' }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
}

export async function POST(request: Request) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!botToken) return NextResponse.json({ error: 'Telegram auth is not configured.' }, { status: 503 });
  const input = z.object({ initData: z.string().min(1).max(8192) }).safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: 'Missing Telegram initData' }, { status: 400 });
  const telegramCheck = checkTelegramInitData(input.data.initData, botToken);
  const user = telegramCheck.user;
  if (!user) return NextResponse.json({ error: 'Invalid or expired Telegram initData', reason: telegramCheck.reason }, { status: 401 });
  let username = user.username ?? null;
  let photoUrl = user.photo_url ?? null;
  try {
    if (!username) {
      const response = await fetch(`https://api.telegram.org/bot${botToken}/getChat`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: user.id }), cache: 'no-store',
      });
      const result = await response.json() as { ok?: boolean; result?: { username?: string } };
      if (result.ok && result.result?.username) username = result.result.username;
    }
    if (!photoUrl) {
      const photosResponse = await fetch(`https://api.telegram.org/bot${botToken}/getUserProfilePhotos`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user_id: user.id, limit: 1 }), cache: 'no-store',
      });
      const photos = await photosResponse.json() as { ok?: boolean; result?: { photos?: Array<Array<{ file_id: string }>> } };
      const fileId = photos.result?.photos?.[0]?.at(-1)?.file_id;
      if (photos.ok && fileId) {
        const fileResponse = await fetch(`https://api.telegram.org/bot${botToken}/getFile`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ file_id: fileId }), cache: 'no-store',
        });
        const file = await fileResponse.json() as { ok?: boolean; result?: { file_path?: string } };
        if (file.ok && file.result?.file_path) {
          const imageResponse = await fetch(`https://api.telegram.org/file/bot${botToken}/${file.result.file_path}`, { cache: 'no-store' });
          const contentType = imageResponse.headers.get('content-type') || 'image/jpeg';
          if (imageResponse.ok && contentType.startsWith('image/')) {
            const base64 = Buffer.from(await imageResponse.arrayBuffer()).toString('base64');
            photoUrl = `data:${contentType};base64,${base64}`;
          }
        }
      }
    }
  } catch { /* Username and profile photo may not be available through Telegram yet. */ }
  return NextResponse.json({ user: { telegramId: user.id, username, firstName: user.first_name ?? null, photoUrl } }, { headers: { 'Cache-Control': 'no-store' } });
}
