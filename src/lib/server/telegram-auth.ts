import { createHmac, timingSafeEqual } from 'node:crypto';

export type TelegramWebAppUser = {
  id: number;
  username?: string;
  first_name?: string;
  photo_url?: string;
};

export type TelegramInitDataCheck = { user: TelegramWebAppUser | null; reason: 'ok' | 'missing_hash' | 'invalid_hash' | 'missing_or_invalid_auth_date' | 'auth_date_expired' | 'auth_date_in_future' | 'hash_mismatch' | 'invalid_user' };

/** How long a login counts: a day for customers, less for the admin panel. */
export const adminLoginSeconds = 8 * 3600;
export function checkTelegramInitData(initData: string, botToken: string, seconds = 86400): TelegramInitDataCheck {
  try {
    const params = new URLSearchParams(initData);
    const receivedHash = params.get('hash');
    const authDate = Number(params.get('auth_date'));
    const nowSeconds = Date.now() / 1000;
    if (!receivedHash) return { user: null, reason: 'missing_hash' };
    if (!/^[a-f0-9]{64}$/i.test(receivedHash)) return { user: null, reason: 'invalid_hash' };
    if (!params.has('auth_date') || !Number.isFinite(authDate) || authDate <= 0) return { user: null, reason: 'missing_or_invalid_auth_date' };
    if (nowSeconds - authDate > seconds) return { user: null, reason: 'auth_date_expired' };
    if (authDate > nowSeconds + 30) return { user: null, reason: 'auth_date_in_future' };
    params.delete('hash');
    const checkString = [...params.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => `${key}=${value}`).join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
    const expected = createHmac('sha256', secret).update(checkString).digest();
    const actual = Buffer.from(receivedHash, 'hex');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return { user: null, reason: 'hash_mismatch' };
    const rawUser = params.get('user');
    const user = rawUser ? JSON.parse(rawUser) as TelegramWebAppUser : null;
    return user && Number.isSafeInteger(user.id) && user.id > 0 ? { user, reason: 'ok' } : { user: null, reason: 'invalid_user' };
  } catch {
    return { user: null, reason: 'invalid_user' };
  }
}

export function verifyTelegramInitData(initData: string, botToken: string): TelegramWebAppUser | null {
  return checkTelegramInitData(initData, botToken).user;
}
