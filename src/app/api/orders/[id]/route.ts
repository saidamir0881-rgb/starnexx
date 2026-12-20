import { NextResponse } from 'next/server';
import { orders } from '@/lib/server/orders';
import { verifyTelegramInitData } from '@/lib/server/telegram-auth';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const initData = _request.headers.get('x-telegram-init-data');
  if (!botToken || !initData) return NextResponse.json({ error: 'Telegram authentication required' }, { status: 401 });
  const telegramUser = verifyTelegramInitData(initData, botToken);
  if (!telegramUser) return NextResponse.json({ error: 'Telegram user could not be verified' }, { status: 401 });
  const order = orders.get(id);
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  if (order.userId !== String(telegramUser.id)) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  return NextResponse.json({ order });
}
