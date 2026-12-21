import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { MockPaymentProvider } from '@/lib/server/providers/payment';
import { MockStarsProvider } from '@/lib/server/providers/stars';
import { createPendingOrder } from '@/lib/server/orders';
import { verifyTelegramInitData } from '@/lib/server/telegram-auth';
import { ensureTelegramWebhook } from '@/lib/server/telegram';
import { calculateStarsPrice, MAX_STARS, MIN_STARS, PRICE_PER_STAR } from '../../../../shared/pricing';

const payments = new MockPaymentProvider();
const stars = new MockStarsProvider();

export async function POST(request: Request) {
  const schema = z.object({ initData: z.string().min(1).max(8192), username: z.string().trim().regex(/^@?[A-Za-z0-9_]{5,32}$/), quantity: z.number().int().min(MIN_STARS).max(MAX_STARS) });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid order input', details: parsed.error.flatten() }, { status: 400 });
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!botToken) return NextResponse.json({ error: 'Telegram authentication is not configured' }, { status: 503 });
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const appUrl = process.env.TELEGRAM_WEB_APP_URL?.trim();
  if (!webhookSecret || !appUrl) return NextResponse.json({ error: 'Telegram payment confirmation is not configured on the server' }, { status: 503 });
  const telegramUser = verifyTelegramInitData(parsed.data.initData, botToken);
  if (!telegramUser) return NextResponse.json({ error: 'Telegram user could not be verified' }, { status: 401 });
  try {
    await ensureTelegramWebhook(botToken, appUrl, webhookSecret);
  } catch (error) {
    console.error('Could not configure Telegram payment webhook:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'Telegram to‘lov xabarlari webhook’ga ulanmagan. Sozlamalarni tekshiring va qayta urinib ko‘ring.' }, { status: 503 });
  }
  const paymentCard = process.env.NEXT_PUBLIC_HUMO_PAYMENT_CARD || '';
  const cardDigits = paymentCard.replace(/\D/g, '');
  if (!/^[\d\s-]{16,23}$/.test(paymentCard) || cardDigits.length < 16 || cardDigits.length > 19) {
    return NextResponse.json({ error: 'HUMO receiving card is not configured' }, { status: 503 });
  }
  const { username, quantity } = parsed.data;
  if (!await stars.validateUsername(username)) return NextResponse.json({ error: 'Invalid Telegram username' }, { status: 400 });
  const id = randomUUID();
  const unitPrice = PRICE_PER_STAR;
  const total = calculateStarsPrice(quantity);
  let order;
  try {
    order = await createPendingOrder({ id, userId: String(telegramUser.id), kind: 'stars', username: username.replace(/^@/, ''), quantity, unitPrice, total, paymentStatus: 'pending', deliveryStatus: 'pending', createdAt: new Date().toISOString() });
  } catch (error) {
    console.error('Could not persist Stars order:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Buyurtmani saqlab bo‘lmadi. Qayta urinib ko‘ring.' }, { status: 503 });
  }
  const payment = await payments.createPayment({ orderId: id, amount: order.paymentAmount });
  return NextResponse.json({ order, payment, mock: true }, { status: 201 });
}
