import { NextResponse } from 'next/server';
import { getBalance } from '@/lib/server/orders';
import { verifyTelegramInitData } from '@/lib/server/telegram-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const initData = request.headers.get('x-telegram-init-data');
  if (!token || !initData) return NextResponse.json({ error: 'Telegram authentication required' }, { status: 401 });
  const user = verifyTelegramInitData(initData, token);
  if (!user) return NextResponse.json({ error: 'Telegram user could not be verified' }, { status: 401 });
  return NextResponse.json({ balance: await getBalance(String(user.id)) });
}
