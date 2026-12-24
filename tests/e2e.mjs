// Runs the real app against an embedded Postgres and a fake Telegram server. Never touches the real bot.
// TEST_DATABASE_URL=<empty database> tests the production build (run `npm run build` first) on a real Postgres instead.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TOKEN = '1:test', SECRET = 'test-secret', ADMIN = 900, OUTSIDER = 666, PORT = Number(process.env.TEST_PORT || 3111);
const databaseUrl = process.env.TEST_DATABASE_URL || '';
const base = `http://localhost:${PORT}`;
const sent = [];
const telegram = createServer((request, response) => {
  let raw = '';
  request.on('data', chunk => { raw += chunk; });
  request.on('end', () => {
    const method = request.url.split('/').pop(), body = JSON.parse(raw || '{}');
    sent.push({ method, body });
    const result = method === 'getBusinessConnection' ? { user: { id: body.business_connection_id === 'owner' ? ADMIN : OUTSIDER } } : {};
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ ok: true, result }));
  });
});
await new Promise(resolve => telegram.listen(0, resolve));

const dataDir = mkdtempSync(join(tmpdir(), 'starnex-test-'));
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', databaseUrl ? 'start' : 'dev', '-p', String(PORT)], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, DATABASE_URL: databaseUrl, STARNEX_DATA_DIR: dataDir, TELEGRAM_API_URL: `http://localhost:${telegram.address().port}`, TELEGRAM_BOT_TOKEN: TOKEN,
    TELEGRAM_WEBHOOK_SECRET: SECRET, TELEGRAM_WEB_APP_URL: 'https://example.test', ADMIN_TELEGRAM_IDS: String(ADMIN), HUMO_PAYMENT_CARD: '9860 0000 0000 0000',
    PRICE_PER_STAR: '200', MIN_STARS: '50', MAX_STARS: '10000', CASHBACK_PERCENT: '1', WEEKLY_BONUS: '10000', PAYMENT_WINDOW_MINUTES: '30' },
});
let log = '';
app.stdout.on('data', d => { log += d; }); app.stderr.on('data', d => { log += d; });

function initData(id, token = TOKEN) {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id, first_name: `U${id}`, username: `user${id}` }) });
  const check = [...params].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  params.set('hash', createHmac('sha256', createHmac('sha256', 'WebAppData').update(token).digest()).update(check).digest('hex'));
  return params.toString();
}
async function call(userId, path, body, auth = initData(userId)) {
  const response = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'x-telegram-init-data': auth, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: response.status, ...await response.json() };
}
async function hook(update, secret = SECRET) {
  const response = await fetch(`${base}/api/telegram/webhook`, { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret, 'content-type': 'application/json' }, body: JSON.stringify({ update_id: 1, ...update }) });
  return response.status;
}
const humo = { id: 5, is_bot: true, username: 'HUMOcardbot' };
const notice = amount => `🎉 To'ldirish\n➕ ${amount.toLocaleString('ru-RU')},00 UZS\n📍 CLICK EWALLET HUMO>T\n💳 HUMOCARD *0000`;
const now = () => Math.floor(Date.now() / 1000);
const business = (amount, date = now(), connection = 'owner') => hook({ business_message: { message_id: 1, date, chat: { id: 5 }, from: humo, business_connection_id: connection, text: notice(amount) } });
const forward = (from, amount, date = now()) => hook({ message: { message_id: 1, date: now(), chat: { id: from, type: 'private' }, from: { id: from }, forward_origin: { type: 'user', date, sender_user: humo }, text: notice(amount) } });
const press = (from, data) => hook({ callback_query: { id: 'q', from: { id: from }, data } });
const me = async id => call(id, '/api/me');
const statusOf = async (id, order) => (await me(id)).orders.find(o => o.id === order.id).status;
const topup = async (id, amount) => (await call(id, '/api/orders', { kind: 'balance', amount })).order;
const stars = (id, method, quantity = 50) => call(id, '/api/orders', { kind: 'stars', method, recipient: 'receiver', quantity });

const tests = {
  async 'registers the webhook on a production start only'() {
    assert.equal(sent.some(m => m.method === 'setWebhook'), Boolean(databaseUrl));
  },
  async 'rejects forged and missing logins'() {
    assert.equal((await call(1, '/api/me', undefined, initData(1, '1:other'))).status, 401);
    assert.equal((await call(1, '/api/me', undefined, '')).status, 401);
    assert.equal(await hook({}, 'wrong'), 401);
  },
  async 'top-up is credited once by the owner notice'() {
    const order = await topup(1, 20000);
    assert.ok(order.paymentAmount < 20000 && order.paymentAmount >= 19901);
    const paidAt = now() + 600; // paid ten minutes after ordering
    await business(order.paymentAmount, paidAt); await business(order.paymentAmount, paidAt); await forward(ADMIN, order.paymentAmount, paidAt);
    assert.equal((await me(1)).balance, 20000);
    assert.equal(await statusOf(1, order), 'completed');
  },
  async 'automatic Stars payment reaches buyer and admin'() {
    const { order } = await stars(7, 'card');
    await business(order.paymentAmount, now() + 60);
    assert.equal(await statusOf(7, order), 'paid');
    assert.ok(sent.some(m => m.body.chat_id === 7 && m.body.text.includes('tasdiqlandi')));
    assert.ok(sent.some(m => m.body.chat_id === ADMIN && m.body.text.includes(order.id)));
    assert.equal(await hook({ business_connection: { id: 'owner', user: { id: ADMIN }, is_enabled: true } }), 200);
    assert.ok((await call(ADMIN, '/api/admin')).notice);
  },
  async 'notices from strangers never confirm a payment'() {
    const order = await topup(2, 30000);
    await forward(2, order.paymentAmount); await business(order.paymentAmount, now(), 'stranger'); await press(2, `paid:${order.id}`);
    await business(order.paymentAmount + 100); await business(order.paymentAmount, now() - 3600); await business(order.paymentAmount, now() + 7200);
    assert.equal((await me(2)).balance, 0);
    assert.equal(await statusOf(2, order), 'awaiting_payment');
  },
  async 'balance purchase, delivery and cashback'() {
    const { order } = await stars(1, 'balance');
    assert.equal(order.status, 'paid');
    assert.equal((await me(1)).balance, 10000);
    assert.ok(sent.some(m => m.method === 'sendMessage' && m.body.chat_id === ADMIN && m.body.text.includes(order.id)));
    await Promise.all([press(ADMIN, `done:${order.id}`), press(ADMIN, `done:${order.id}`)]);
    assert.equal((await me(1)).balance, 10100);
    assert.equal(await statusOf(1, order), 'completed');
    const { leaders } = await call(1, '/api/leaderboard');
    assert.deepEqual(leaders, [{ name: 'U1', stars: 50, isMe: true }]);
  },
  async 'parallel purchases cannot overspend'() {
    const results = await Promise.all([1, 2, 3, 4].map(() => stars(1, 'balance')));
    assert.deepEqual(results.map(r => r.status).sort(), [201, 409, 409, 409]);
    assert.equal((await me(1)).balance, 100);
    const { order } = results.find(r => r.status === 201);
    assert.equal((await call(ADMIN, '/api/admin', { action: 'refund', id: order.id })).status, 200);
    assert.equal((await call(ADMIN, '/api/admin', { action: 'refund', id: order.id })).status, 409);
    assert.equal((await me(1)).balance, 10100);
  },
  async 'card purchase through the I-paid button'() {
    const { order } = await stars(3, 'card');
    assert.equal((await call(1, `/api/orders/${order.id}`, { action: 'cancel' })).status, 404);
    assert.equal((await call(3, `/api/orders/${order.id}`, { action: 'claim' })).status, 200);
    assert.ok(sent.some(m => JSON.stringify(m.body).includes(`paid:${order.id}`)));
    await press(ADMIN, `paid:${order.id}`);
    assert.equal(await statusOf(3, order), 'paid');
  },
  async 'limits open orders and keeps amounts unique'() {
    const results = await Promise.all([1, 2, 3, 4].map(() => call(4, '/api/orders', { kind: 'balance', amount: 50000 })));
    assert.equal(results.filter(r => r.status === 201).length, 3);
    assert.equal(new Set(results.filter(r => r.order).map(r => r.order.paymentAmount)).size, 3);
  },
  async 'validates input'() {
    assert.equal((await stars(5, 'card', 49)).status, 400);
    assert.equal((await stars(5, 'card', 50.5)).status, 400);
    assert.equal((await call(5, '/api/orders', { kind: 'balance', amount: -1 })).status, 400);
    assert.equal((await stars(5, 'balance')).status, 409);
  },
  async 'admin panel is closed to customers'() {
    assert.equal((await call(1, '/api/admin')).status, 403);
    assert.equal((await call(1, '/api/admin', { action: 'weekly_bonus' })).status, 403);
    const overview = await call(ADMIN, '/api/admin?search=user1');
    assert.equal(overview.status, 200);
    assert.ok(overview.orders.length > 0 && overview.orders.every(o => o.buyerUsername === 'user1'));
    assert.deepEqual(overview.missing, []);
    assert.equal((await call(ADMIN, '/api/admin', { action: 'weekly_bonus' })).status, 409);
  },
  async 'admin changes a balance once, with a trace'() {
    await me(8);
    const add = { action: 'adjust', userId: 8, amount: 15000, note: 'Sovg‘a', requestId: crypto.randomUUID() };
    assert.equal((await call(8, '/api/admin', add)).status, 403);
    const results = await Promise.all([1, 2, 3].map(() => call(ADMIN, '/api/admin', add)));
    assert.deepEqual(results.map(r => r.status), [200, 200, 200]);
    const account = await me(8);
    assert.equal(account.balance, 15000);
    assert.deepEqual(account.credits.map(c => c.amount), [15000]);
    assert.equal(sent.filter(m => m.body.chat_id === 8 && m.body.text.includes('Sovg‘a')).length, 1);
    const change = amount => call(ADMIN, '/api/admin', { action: 'adjust', userId: 8, amount, note: '', requestId: crypto.randomUUID() });
    assert.equal((await change(-15001)).status, 409);
    assert.equal((await change(0)).status, 400);
    assert.equal((await change(1.5)).status, 400);
    assert.equal((await change(-5000)).balance, 10000);
    assert.equal((await call(ADMIN, '/api/admin', { ...add, userId: 12345, requestId: crypto.randomUUID() })).status, 404);
    const { customer, history } = await call(ADMIN, '/api/admin/customers?id=8');
    assert.equal(customer.balance, 10000);
    assert.deepEqual(history.map(h => [h.type, h.amount, h.note]), [['adjustment', -5000, null], ['adjustment', 15000, 'Sovg‘a']]);
  },
  async 'admin sees customers, customers do not'() {
    assert.equal((await call(1, '/api/admin/customers')).status, 403);
    assert.equal((await call(1, '/api/admin/customers?id=8')).status, 403);
    const { customers } = await call(ADMIN, '/api/admin/customers?search=@USER8');
    assert.deepEqual(customers.map(c => c.id), [8]);
    const byBalance = (await call(ADMIN, '/api/admin/customers?sort=balance')).customers.map(c => c.balance);
    assert.deepEqual(byBalance, [...byBalance].sort((a, b) => b - a));
    assert.equal((await call(ADMIN, '/api/admin/customers?sort=drop')).status, 200);
  },
  async 'admin settings apply at once and protect the shown price'() {
    const save = values => call(ADMIN, '/api/admin', { action: 'settings', values });
    assert.equal((await call(8, '/api/admin', { action: 'settings', values: { pricePerStar: 1 } })).status, 403);
    assert.equal((await save({ pricePerStar: 100, cashbackPercent: 2 })).status, 200);
    assert.equal((await call(8, '/api/config')).pricePerStar, 100);
    const buy = unitPrice => call(8, '/api/orders', { kind: 'stars', method: 'balance', recipient: 'receiver', quantity: 50, unitPrice });
    assert.equal((await buy(200)).status, 409);
    assert.equal((await me(8)).balance, 10000);
    assert.equal((await buy(100)).order.total, 5000);
    for (const values of [{ pricePerStar: 0 }, { cashbackPercent: 51 }, { minStars: 20000 }, { botToken: 1 }]) assert.equal((await save(values)).status, 400);
    const config = await call(8, '/api/config');
    assert.deepEqual([config.pricePerStar, config.cashbackPercent, config.minStars], [100, 2, 50]);
  },
};

let failed = 0;
try {
  for (let i = 0; ; i += 1) {
    if (await fetch(`${base}/health`).then(r => r.ok, () => false)) break;
    if (i > 60) throw new Error('App did not start');
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  for (const [name, test] of Object.entries(tests)) {
    try { await test(); console.log(`ok   ${name}`); } catch (error) { failed += 1; console.log(`FAIL ${name}\n${error.stack}`); }
  }
  if (process.env.KEEP_OPEN) { console.log(`Open at ${base}\ncustomer: ${initData(1)}\nadmin: ${initData(ADMIN)}`); await new Promise(() => {}); }
} catch (error) { failed += 1; console.log(error); } finally {
  if (failed) console.log(log.slice(-6000));
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(app.pid), '/t', '/f']); else app.kill();
  telegram.close(); telegram.closeAllConnections();
  await new Promise(resolve => setTimeout(resolve, 500));
  try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* still locked on Windows */ }
}
process.exit(failed ? 1 : 0);
