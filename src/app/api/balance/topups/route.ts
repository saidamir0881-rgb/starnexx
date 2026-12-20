import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { balances, createUniquePaymentAmount, orders, saveOrders } from '@/lib/server/orders';
import { checkTelegramInitData } from '@/lib/server/telegram-auth';

export async function POST(request: Request) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return NextResponse.json({ error: 'Telegram auth is not configured' }, { status: 503 });
  const input = z.object({ initData: z.string().min(1).max(8192), amount: z.number().int().min(10000).max(10000000) }).safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: 'Summa 10 000–10 000 000 so‘m oralig‘ida butun son bo‘lishi kerak' }, { status: 400 });
  const telegramCheck = checkTelegramInitData(input.data.initData, token);
  const user = telegramCheck.user;
  if (!user) return NextResponse.json({ error: 'Telegram user could not be verified', reason: telegramCheck.reason }, { status: 401 });
  const card = process.env.NEXT_PUBLIC_HUMO_PAYMENT_CARD || '';
  const digits = card.replace(/\D/g, '');
  if (!/^[\d\s-]{16,23}$/.test(card) || digits.length < 16 || digits.length > 19) return NextResponse.json({ error: 'HUMO receiving card is not configured' }, { status: 503 });
  const id = randomUUID();
  let paymentAmount: number;
  try { paymentAmount = createUniquePaymentAmount(input.data.amount); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Unique payment amount unavailable' }, { status: 409 }); }
  const order = { id, userId: String(user.id), kind: 'balance' as const, username: user.username || '', quantity: 0, unitPrice: 1, total: input.data.amount, paymentAmount, paymentStatus: 'pending' as const, deliveryStatus: 'pending', createdAt: new Date().toISOString() };
  orders.set(id, order);
  try { saveOrders(); } catch (error) { orders.delete(id); throw error; }
  const clickUrl = process.env.CLICK_MERCHANT_ID && process.env.CLICK_SERVICE_ID
    ? `https://my.click.uz/services/pay/?service_id=${encodeURIComponent(process.env.CLICK_SERVICE_ID)}&merchant_id=${encodeURIComponent(process.env.CLICK_MERCHANT_ID)}&amount=${paymentAmount}.00&transaction_param=${encodeURIComponent(id)}&card_type=humo`
    : null;
  return NextResponse.json({ order, balance: balances.get(String(user.id)) || 0, card, cardName: process.env.NEXT_PUBLIC_HUMO_PAYMENT_CARD_NAME || '', clickUrl }, { status: 201 });
}
