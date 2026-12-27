import { NextResponse } from 'next/server';
import { getConfig } from './config';
import { limitUser } from './guard';
import { UserError } from './store';
import { adminLoginSeconds, checkTelegramInitData, type TelegramWebAppUser } from './telegram-auth';

function login(request: Request, seconds?: number) {
  const { botToken } = getConfig();
  if (!botToken) throw new UserError('Bot tokeni serverda sozlanmagan', 503);
  const { user } = checkTelegramInitData(request.headers.get('x-telegram-init-data') || '', botToken, seconds);
  if (!user) throw new UserError('Telegram orqali kirish tasdiqlanmadi. Ilovani botdan qayta oching.', 401);
  limitUser(user.id, 600); // The shop itself asks about 80 times a minute at most.
  return user;
}

export const requireUser = (request: Request): TelegramWebAppUser => login(request);

/** A login that was copied from somewhere opens the panel for a few hours at most. */
export function requireAdmin(request: Request): TelegramWebAppUser {
  const user = login(request, adminLoginSeconds);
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
