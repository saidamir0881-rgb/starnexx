import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';

export async function POST(request: Request) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) return NextResponse.json({ error: 'Telegram auth is not configured.' }, { status: 503 });
  const input = z.object({ initData: z.string().min(1).max(8192) }).safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: 'Missing Telegram initData' }, { status: 400 });
  try {
    const params = new URLSearchParams(input.data.initData);
    const receivedHash = params.get('hash');
    const authDate = Number(params.get('auth_date'));
    const nowSeconds = Date.now() / 1000;
    if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash) || !Number.isFinite(authDate) || nowSeconds - authDate > 86400 || authDate > nowSeconds + 30) {
      return NextResponse.json({ error: 'Invalid or expired Telegram initData' }, { status: 401 });
    }
    params.delete('hash');
    params.delete('signature');
    const checkString = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
    const expected = createHmac('sha256', secret).update(checkString).digest();
    const actual = Buffer.from(receivedHash, 'hex');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return NextResponse.json({ error: 'Telegram initData signature mismatch' }, { status: 401 });
    const rawUser = params.get('user');
    const user = rawUser ? JSON.parse(rawUser) as { id?: number; username?: string; first_name?: string; photo_url?: string } : null;
    if (!user || !Number.isSafeInteger(user.id)) return NextResponse.json({ error: 'Telegram user data is missing or invalid' }, { status: 401 });
    return NextResponse.json({ user: { telegramId: user.id, username: user.username ?? null, firstName: user.first_name ?? null, photoUrl: user.photo_url ?? null } });
  } catch {
    return NextResponse.json({ error: 'Malformed Telegram initData' }, { status: 400 });
  }
}
