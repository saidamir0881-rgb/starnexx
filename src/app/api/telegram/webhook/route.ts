import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { readJson } from '@/lib/server/guard';
import { getConfig } from '@/lib/server/config';
import { handleTelegramUpdate, type TelegramUpdate } from '@/lib/server/telegram';

export async function POST(request: Request) {
  const { botToken, webhookSecret, appUrl } = getConfig();
  if (!botToken || !webhookSecret || !appUrl) return NextResponse.json({ error: 'Telegram webhook is not configured' }, { status: 503 });
  const expected = Buffer.from(webhookSecret);
  const supplied = Buffer.from(request.headers.get('x-telegram-bot-api-secret-token') || '');
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return NextResponse.json({ error: 'Invalid webhook secret' }, { status: 401 });
  try {
    const update = await readJson(request, 1024 * 1024) as TelegramUpdate | null;
    if (!update || typeof update !== 'object') throw new Error('unreadable update'); // Telegram sends it again.
    await handleTelegramUpdate(update);
    return NextResponse.json({ ok: true });
  } catch (error) {
    // A non-200 answer makes Telegram send the update again.
    console.error('Telegram webhook handler failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Telegram update could not be handled' }, { status: 502 });
  }
}
