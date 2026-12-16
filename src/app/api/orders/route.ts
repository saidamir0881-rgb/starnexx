import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { MockPaymentProvider } from '@/lib/server/providers/payment';
import { MockStarsProvider } from '@/lib/server/providers/stars';
import { orders } from '@/lib/server/orders';
import { calculateStarsPrice, MAX_STARS, MIN_STARS, PRICE_PER_STAR } from '../../../../shared/pricing';

const payments = new MockPaymentProvider();
const stars = new MockStarsProvider();

export async function POST(request: Request) {
  const schema = z.object({ username: z.string().trim().regex(/^@?[A-Za-z0-9_]{5,32}$/), quantity: z.number().int().min(MIN_STARS).max(MAX_STARS) });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid order input', details: parsed.error.flatten() }, { status: 400 });
  const { username, quantity } = parsed.data;
  if (!await stars.validateUsername(username)) return NextResponse.json({ error: 'Invalid Telegram username' }, { status: 400 });
  const id = randomUUID();
  const unitPrice = PRICE_PER_STAR;
  const total = calculateStarsPrice(quantity);
  const order = { id, userId: 'demo-user', username: username.replace(/^@/, ''), quantity, unitPrice, total, paymentStatus: 'pending', deliveryStatus: 'pending', createdAt: new Date().toISOString() };
  orders.set(id, order);
  const payment = await payments.createPayment({ orderId: id, amount: total });
  return NextResponse.json({ order, payment, demo: true }, { status: 201 });
}

export function GET() {
  return NextResponse.json({ orders: [...orders.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), demo: true });
}
