import { createHmac, timingSafeEqual } from 'node:crypto';

export type TelegramWebAppUser = {
  id: number;
  username?: string;
  first_name?: string;
  photo_url?: string;
};

export function verifyTelegramInitData(initData: string, botToken: string): TelegramWebAppUser | null {
  try {
    const params = new URLSearchParams(initData);
    const receivedHash = params.get('hash');
    const authDate = Number(params.get('auth_date'));
    const nowSeconds = Date.now() / 1000;
    if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash) || !Number.isFinite(authDate) || nowSeconds - authDate > 86400 || authDate > nowSeconds + 30) return null;
    params.delete('hash');
    params.delete('signature');
    const checkString = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
    const expected = createHmac('sha256', secret).update(checkString).digest();
    const actual = Buffer.from(receivedHash, 'hex');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const rawUser = params.get('user');
    const user = rawUser ? JSON.parse(rawUser) as TelegramWebAppUser : null;
    return user && Number.isSafeInteger(user.id) ? user : null;
  } catch {
    return null;
  }
}
