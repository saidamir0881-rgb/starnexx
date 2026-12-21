import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createPendingOrder, getBalance } from '@/lib/server/orders';
import { checkTelegramInitData } from '@/lib/server/telegram-auth';
import { ensureTelegramWebhook } from '@/lib/server/telegram';

export async function POST(request: Request) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return NextResponse.json({ error: 'Telegram auth is not configured' }, { status: 503 });
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const appUrl = process.env.TELEGRAM_WEB_APP_URL?.trim();
  if (!webhookSecret || !appUrl) return NextResponse.json({ error: 'Telegram payment confirmation is not configured on the server' }, { status: 503 });
  const input = z.object({ initData: z.string().min(1).max(8192), amount: z.number().int().min(10000).max(10000000) }).safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: 'Summa 10 000–10 000 000 so‘m oralig‘ida butun son bo‘lishi kerak' }, { status: 400 });
  const telegramCheck = checkTelegramInitData(input.data.initData, token);
  const user = telegramCheck.user;
  if (!user) return NextResponse.json({ error: 'Telegram user could not be verified', reason: telegramCheck.reason }, { status: 401 });
  try {
    await ensureTelegramWebhook(token, appUrl, webhookSecret);
  } catch (error) {
    console.error('Could not configure Telegram payment webhook:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'Telegram to‘lov xabarlari webhook’ga ulanmagan. Sozlamalarni tekshiring va qayta urinib ko‘ring.' }, { status: 503 });
  }
  const card = process.env.NEXT_PUBLIC_HUMO_PAYMENT_CARD || '';
  const digits = card.replace(/\D/g, '');
  if (!/^[\d\s-]{16,23}$/.test(card) || digits.length < 16 || digits.length > 19) return NextResponse.json({ error: 'HUMO receiving card is not configured' }, { status: 503 });
  let order;
  try {
    order = await createPendingOrder({ id: randomUUID(), userId: String(user.id), kind: 'balance', username: user.username || '', quantity: 0, unitPrice: 1, total: input.data.amount, paymentStatus: 'pending', deliveryStatus: 'pending', createdAt: new Date().toISOString() });
  } catch (error) {
    const reason = error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown storage error';
    console.error('Could not persist balance top-up:', reason);
    return NextResponse.json({ error: 'To‘lov buyurtmasini saqlab bo‘lmadi. Qayta urinib ko‘ring.', reason }, { status: 503 });
  }
  const clickUrl = process.env.CLICK_MERCHANT_ID && process.env.CLICK_SERVICE_ID
    ? `https://my.click.uz/services/pay/?service_id=${encodeURIComponent(process.env.CLICK_SERVICE_ID)}&merchant_id=${encodeURIComponent(process.env.CLICK_MERCHANT_ID)}&amount=${order.paymentAmount}.00&transaction_param=${encodeURIComponent(order.id)}&card_type=humo`
    : null;
  return NextResponse.json({ order, balance: await getBalance(String(user.id)), card, cardName: process.env.NEXT_PUBLIC_HUMO_PAYMENT_CARD_NAME || '', clickUrl }, { status: 201 });
}
