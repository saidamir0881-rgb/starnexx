import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { config } from './config';
import { MockPaymentProvider } from './providers/payment';
import { MockStarsProvider } from './providers/stars';
import { handleTelegramUpdate, startTelegramBot, type TelegramUpdate } from './telegram-bot';

const app = express();
const payments = new MockPaymentProvider();
const stars = new MockStarsProvider();
const orders = new Map<string, { id: string; userId: string; username: string; quantity: number; unitPrice: number; total: number; paymentStatus: string; deliveryStatus: string; createdAt: string }>();
app.use(cors({ origin: process.env.FRONTEND_ORIGIN || 'http://localhost:3000' }));
app.use(express.json({ limit: '64kb' }));

app.get('/health', (_req, res) => res.json({ ok: true, app: config.appName, mode: 'demo' }));
app.get('/api/config', (_req, res) => res.json({ pricePerStar: config.pricePerStar, minStars: config.minStars, maxStars: config.maxStars, paymentMode: 'mock', starsProvider: 'mock', demo: true }));
app.post('/api/telegram/auth', (req, res) => {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) return res.status(503).json({ error: 'Telegram auth is unavailable in demo mode; no Telegram identity was accepted.' });
  const input = z.object({ initData: z.string().min(1).max(8192) }).safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: 'Missing Telegram initData' });
  try {
    const params = new URLSearchParams(input.data.initData);
    const receivedHash = params.get('hash');
    const authDate = Number(params.get('auth_date'));
    const nowSeconds = Date.now() / 1000;
    if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash) || !Number.isFinite(authDate) || nowSeconds - authDate > 86400 || authDate > nowSeconds + 30) return res.status(401).json({ error: 'Invalid or expired Telegram initData' });
    params.delete('hash');
    params.delete('signature');
    const dataCheckString = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
    const expectedHash = createHmac('sha256', secret).update(dataCheckString).digest();
    const actualHash = Buffer.from(receivedHash, 'hex');
    if (actualHash.length !== expectedHash.length || !timingSafeEqual(actualHash, expectedHash)) return res.status(401).json({ error: 'Telegram initData signature mismatch' });
    const rawUser = params.get('user');
    const user = rawUser ? JSON.parse(rawUser) as { id?: number; username?: string; first_name?: string; photo_url?: string } : null;
    if (!user || !Number.isSafeInteger(user.id)) return res.status(401).json({ error: 'Telegram user data is missing or invalid' });
    return res.json({ user: { telegramId: user.id, username: user.username ?? null, firstName: user.first_name ?? null, photoUrl: user.photo_url ?? null } });
  } catch { return res.status(400).json({ error: 'Malformed Telegram initData' }); }
});
app.post('/api/telegram/webhook', async (req, res) => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const suppliedSecret = req.header('x-telegram-bot-api-secret-token') || '';
  if (!token || !secret) return res.status(503).json({ error: 'Telegram webhook is not configured' });
  const expected = Buffer.from(secret);
  const actual = Buffer.from(suppliedSecret);
  if (expected.length !== actual.length || !timingSafeEqual(actual, expected)) return res.status(401).json({ error: 'Invalid webhook secret' });
  const appUrl = process.env.TELEGRAM_WEB_APP_URL;
  if (!appUrl) return res.status(503).json({ error: 'Telegram Mini App URL is not configured' });
  try {
    await handleTelegramUpdate(token, appUrl, req.body as TelegramUpdate);
    return res.json({ ok: true });
  } catch (error) {
    console.error('Telegram webhook handler failed:', error instanceof Error ? error.message : error);
    return res.status(502).json({ error: 'Telegram update could not be handled' });
  }
});
app.post('/api/orders', async (req, res) => {
  const schema = z.object({ username: z.string().trim().regex(/^@?[A-Za-z0-9_]{5,32}$/), quantity: z.number().int().min(config.minStars).max(config.maxStars) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid order input', details: parsed.error.flatten() });
  const { username, quantity } = parsed.data;
  if (!await stars.validateUsername(username)) return res.status(400).json({ error: 'Invalid Telegram username' });
  const id = randomUUID(); const total = quantity * config.pricePerStar;
  const order = { id, userId: 'demo-user', username: username.replace(/^@/, ''), quantity, unitPrice: config.pricePerStar, total, paymentStatus: 'pending', deliveryStatus: 'pending', createdAt: new Date().toISOString() };
  orders.set(id, order);
  const payment = await payments.createPayment({ orderId: id, amount: total });
  // Intentional: the mock payment remains pending and Stars are never delivered.
  res.status(201).json({ order, payment, demo: true });
});
app.get('/api/orders/:id', (req, res) => { const order = orders.get(req.params.id); return order ? res.json({ order, demo: true }) : res.status(404).json({ error: 'Order not found' }); });
app.get('/api/orders', (_req, res) => res.json({ orders: [...orders.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), demo: true }));
app.post('/api/webhooks/payment', express.raw({ type: 'application/json' }), (_req, res) => res.status(501).json({ error: 'No payment webhook contract configured; no payment can be confirmed.' }));

if (process.env.VERCEL !== '1') {
  app.listen(config.port, () => {
    console.log(`${config.appName} demo API listening on http://localhost:${config.port}`);
    startTelegramBot();
  });
}
export default app;
