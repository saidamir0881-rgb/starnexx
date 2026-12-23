import { NextResponse } from 'next/server';
import { getConfig } from './config';
import { UserError } from './store';
import { checkTelegramInitData, type TelegramWebAppUser } from './telegram-auth';

export function requireUser(request: Request): TelegramWebAppUser {
  const { botToken } = getConfig();
  if (!botToken) throw new UserError('Bot tokeni serverda sozlanmagan', 503);
  const { user } = checkTelegramInitData(request.headers.get('x-telegram-init-data') || '', botToken);
  if (!user) throw new UserError('Telegram orqali kirish tasdiqlanmadi. Ilovani botdan qayta oching.', 401);
  return user;
}

export function requireAdmin(request: Request): TelegramWebAppUser {
  const user = requireUser(request);
  if (!getConfig().adminIds.includes(user.id)) throw new UserError('Bu bo‘lim faqat adminlar uchun', 403);
  return user;
}

/** Runs a route: expected problems reach the user, unexpected ones only reach the log. */
export async function respond(run: () => Promise<unknown>, status = 200) {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    return NextResponse.json(await run(), { status, headers });
  } catch (error) {
    if (error instanceof UserError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    console.error('Request failed:', error);
    return NextResponse.json({ error: 'Serverda xatolik yuz berdi. Birozdan keyin qayta urinib ko‘ring.' }, { status: 500, headers });
  }
}
