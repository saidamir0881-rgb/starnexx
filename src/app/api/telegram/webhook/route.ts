import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { handleTelegramUpdate, type TelegramUpdate } from '@/lib/server/telegram';

export async function POST(request: Request) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const supplied = request.headers.get('x-telegram-bot-api-secret-token') || '';
  if (!token || !secret) return NextResponse.json({ error: 'Telegram webhook is not configured' }, { status: 503 });
  const expectedBytes = Buffer.from(secret);
  const suppliedBytes = Buffer.from(supplied);
  if (expectedBytes.length !== suppliedBytes.length || !timingSafeEqual(expectedBytes, suppliedBytes)) return NextResponse.json({ error: 'Invalid webhook secret' }, { status: 401 });
  const appUrl = process.env.TELEGRAM_WEB_APP_URL;
  if (!appUrl) return NextResponse.json({ error: 'Telegram Mini App URL is not configured' }, { status: 503 });
  try {
    const update = await request.json() as TelegramUpdate;
    console.info('Telegram webhook update:', { updateId: update.update_id, kind: update.business_message ? 'business_message' : update.message ? 'message' : update.business_connection ? 'business_connection' : 'other' });
    await handleTelegramUpdate(token, appUrl, update);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Telegram webhook handler failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Telegram update could not be handled' }, { status: 502 });
  }
}
