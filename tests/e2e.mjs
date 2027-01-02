// Runs the real app against an embedded Postgres and a fake Telegram server. Never touches the real bot.
// TEST_DATABASE_URL=<empty database> tests the production build (run `npm run build` first) on a real Postgres instead.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeWorld, market, walletAddress, world, worldEnv } from './fake-fragment.mjs';
import { longestRent, rentFee, rentPrice } from '../src/app/rent.ts'; // What the shop itself counts with.

const TOKEN = '1:test', SECRET = 'test-secret', ADMIN = 900, OUTSIDER = 666, PORT = Number(process.env.TEST_PORT || 3111);
const databaseUrl = process.env.TEST_DATABASE_URL || '';
const base = `http://localhost:${PORT}`;
const sent = [];
const gift = (id, emoji, star_count, more) => ({ id, star_count, sticker: { emoji, file_id: `file${id}` }, ...more });
const giftIds = { heart: '5170145012310081615', bear: '5170233102089322756', angel: '5868290979907241513', cup: '5168043875654172773', rose: '5168103777563050263' };
let catalog = [gift(giftIds.angel, '🧸', 50), gift(giftIds.heart, '💝', 15), gift(giftIds.cup, '🏆', 100), gift(giftIds.rose, '🌹', 25), gift('limited', '🐸', 50, { total_count: 1000 }), gift('premium', '👑', 50, { is_premium: true })];
const channel = { id: -1001234567890, members: new Set(), down: false, locked: true };
let dropped = 0;
const telegram = createServer((request, response) => {
  let raw = '';
  request.on('data', chunk => { raw += chunk; });
  request.on('end', () => {
    if (request.url.startsWith('/file/')) return response.end(readFileSync('public/gifts/newyear-bear.tgs'));
    const method = request.url.split('/').pop(), body = request.headers['content-type']?.startsWith('multipart/') ? { form: raw } : JSON.parse(raw || '{}');
    if (body.chat_id === 32 && (dropped += 1) <= 2) return request.socket.destroy();
    sent.push({ method, body });
    if (method === 'sendMessage' && body.chat_id === 33) return response.end('{"ok":false,"description":"bot was blocked by the user"}');
    if (method === 'sendPhoto' && body.chat_id === 31) return response.end('{"ok":false,"description":"no picture"}');
    if (method === 'getChatMember' && channel.down) return response.end('{"ok":false,"description":"Internal Server Error"}');
    if (method === 'setChatPhoto' && channel.locked) return response.end('{"ok":false,"description":"not enough rights"}');
    if (method === 'getAvailableGifts' && !catalog) return response.end('{"ok":false,"description":"down"}');
    const result = method === 'sendVideo' && body.form ? { video: { file_id: 'film' } } : method === 'sendPhoto' && body.form ? { photo: [{ file_id: 'small' }, { file_id: 'big' }] } : method === 'getAvailableGifts' ? { gifts: catalog } : method === 'getFile' ? { file_path: 'stickers/file_1.webp' } : method === 'getChat' ? { title: 'Sotuvlar', username: 'sotuvlar' } : method === 'getMe' ? { username: 'shop_bot' }
      : method === 'getChatMember' ? { status: channel.members.has(body.user_id) ? 'member' : 'left' } : method === 'getBusinessConnection' ? { user: { id: body.business_connection_id === 'owner' ? ADMIN : OUTSIDER } } : {};
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ ok: true, result }));
  });
});
await new Promise(resolve => telegram.listen(0, resolve));

const dataDir = mkdtempSync(join(tmpdir(), 'starnex-test-'));
const launch = more => spawn(process.execPath, ['node_modules/next/dist/bin/next', databaseUrl ? 'start' : 'dev', '-p', String(PORT)], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, DATABASE_URL: databaseUrl, STARNEX_DATA_DIR: dataDir, TELEGRAM_API_URL: `http://localhost:${telegram.address().port}`, TELEGRAM_BOT_TOKEN: TOKEN,
    TELEGRAM_WEBHOOK_SECRET: SECRET, TELEGRAM_WEB_APP_URL: 'https://example.test', TELEGRAM_OPEN_URL: 'https://wait.example.test', ADMIN_TELEGRAM_IDS: String(ADMIN), HUMO_PAYMENT_CARD: '9860 0000 0000 0000',
    PRICE_PER_STAR: '200', MIN_STARS: '50', MAX_STARS: '10000', CASHBACK_PERCENT: '1', WEEKLY_BONUS: '10000', PAYMENT_WINDOW_MINUTES: '30', GIFT_CHECK_MS: '400', MORNING_HOUR: '0', UNPAID_ALWAYS: '1', ...worldEnv, ...more },
});
let log = '', app;
function startApp(more) { app = launch(more); app.stdout.on('data', d => { log += d; }); app.stderr.on('data', d => { log += d; }); }
function stopApp() { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(app.pid), '/t', '/f']); else app.kill('SIGKILL'); }
async function untilReady() {
  for (let i = 0; ; i += 1) {
    if (await fetch(`${base}/health`).then(r => r.ok, () => false)) return;
    if (i > 60) throw new Error('App did not start');
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
}
startApp();
/** Straight to the database; only while the app is stopped, because the embedded one allows a single user. */
async function sql(text) {
  if (databaseUrl) { const { default: pg } = await import('pg'); const client = new pg.Client(databaseUrl); await client.connect(); await client.query(text); await client.end(); }
  else { const { PGlite } = await import('@electric-sql/pglite'); const db = await PGlite.create(join(dataDir, 'pg')); await db.query(text); await db.close(); }
}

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

const admin = body => call(ADMIN, '/api/admin', body);
const shop = async values => assert.equal((await admin({ action: 'settings', values })).status, 200);
const fund = (userId, amount) => admin({ action: 'adjust', userId, amount, note: '', requestId: crypto.randomUUID() });
const buy = async (quantity = 50, recipient = 'receiver') => { const { order } = await call(20, '/api/orders', { kind: 'stars', method: 'balance', recipient, quantity }); assert.equal(order?.status, 'paid'); return order; };
const told = (id, ...texts) => sent.some(m => m.body.chat_id === id && texts.every(text => m.body.text?.includes(text)));
// A message leaves just after the state it reports is saved.
const heard = async (...what) => { for (let i = 0; i < 40 && !told(...what); i += 1) await new Promise(resolve => setTimeout(resolve, 50)); return told(...what); };
const setChannel = (from, status = 'administrator', more = {}) => hook({ my_chat_member: { chat: { id: channel.id, type: 'channel', title: 'Sotuvlar' }, from: { id: from }, date: now(), new_chat_member: { status, can_post_messages: status === 'administrator', ...more } } });
const paidFor = last => world.payments.at(-last).quantity;
async function settled(order, state) {
  let found;
  for (const end = Date.now() + 30_000; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 150))) {
    found = (await me(20)).orders.find(o => o.id === order.id);
    if (found.delivery === state) return;
  }
  assert.fail(`delivery is ${found.delivery}, expected ${state}`);
}

const tests = {
  async 'registers the webhook on a production start only'() {
    assert.equal(sent.some(m => m.method === 'setWebhook'), Boolean(databaseUrl));
  },
  async 'the bot greets, shows balance and orders, and publishes its profile'() {
    const write = (id, text) => hook({ message: { message_id: 1, date: now(), chat: { id, type: 'private' }, from: { id, first_name: 'Ali' }, text } });
    const last = id => sent.filter(m => m.body.chat_id === id).at(-1);
    await write(30, '/start');
    assert.equal(last(30).method, 'sendPhoto');
    assert.match(last(30).body.photo, /\/bot\/welcome\.jpg\?v=\d+$/);
    assert.match(last(30).body.caption, /Salom, Ali![^]*200 so‘m/);
    assert.ok(last(30).body.reply_markup.inline_keyboard[0][0].web_app.url);
    await write(31, 'salom');
    assert.equal(last(31).method, 'sendMessage'); // The picture failed, the greeting did not.
    await write(32, '/help');
    assert.deepEqual([dropped, last(32)?.method], [3, 'sendMessage']); // Two broken connections, one message.
    await press(30, 'show:balance'); assert.match(last(30).body.text, /Balansingiz: 0 so‘m/);
    await write(30, '/orders'); assert.match(last(30).body.text, /hali buyurtma yo‘q/);
    const order = await topup(30, 10000);
    await press(30, 'show:orders'); assert.match(last(30).body.text, /Balans to‘ldirish[^]*To‘lov kutilmoqda/);
    await call(30, `/api/orders/${order.id}`, { action: 'cancel' });
    await press(30, 'show:help'); assert.match(last(30).body.text, /To‘ladim/);
    await press(30, 'show:support'); assert.match(last(30).body.reply_markup.inline_keyboard[0][0].url, /^https:\/\/t\.me\/\w+$/);
    for (const file of ['avatar', 'welcome', 'channel']) assert.equal((await fetch(`${base}/bot/${file}.jpg`)).headers.get('content-type'), 'image/jpeg');
    if (databaseUrl) for (const method of ['setChatMenuButton', 'setMyCommands', 'setMyDescription', 'setMyShortDescription', 'setMyProfilePhoto']) assert.ok(sent.some(m => m.method === method), method);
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
  async 'Stars and gifts are bought from the balance only'() {
    const refused = await stars(7, 'card');
    assert.equal(refused.status, 409); assert.match(refused.error, /balansingizni to‘ldiring/);
    assert.equal((await me(7)).orders.length, 0);
    const first = await topup(7, 10000);
    await business(first.paymentAmount, now() + 60);
    assert.ok(sent.some(m => m.body.chat_id === ADMIN && m.body.text?.includes('avtomatik tasdiqlandi')));
    const { order } = await stars(7, 'balance');
    assert.equal(await statusOf(7, order), 'paid');
    assert.ok(sent.some(m => m.body.chat_id === 7 && m.body.text?.includes('tasdiqlandi')));
    assert.ok(sent.some(m => m.body.chat_id === ADMIN && m.body.text?.includes(order.id)));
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
    assert.ok(sent.some(m => m.method === 'sendMessage' && m.body.chat_id === ADMIN && m.body.text?.includes(order.id)));
    await Promise.all([press(ADMIN, `done:${order.id}`), press(ADMIN, `done:${order.id}`)]);
    assert.equal((await me(1)).balance, 10100);
    assert.equal(await statusOf(1, order), 'completed');
    const { leaders } = await call(1, '/api/leaderboard');
    assert.deepEqual(leaders, [{ name: 'U1', amount: 20_000, isMe: true }, { name: 'U7', amount: 10_000, isMe: false }]);
  },
  async 'a purchase repeated after a lost answer is paid once'() {
    await me(35); await fund(35, 50_000);
    const body = { kind: 'stars', method: 'balance', recipient: 'receiver', quantity: 50, requestId: crypto.randomUUID() };
    const results = await Promise.all([1, 2, 3].map(() => call(35, '/api/orders', body)));
    assert.deepEqual(results.map(r => [r.status, r.order.id]), [1, 2, 3].map(() => [201, body.requestId]));
    assert.equal((await me(35)).balance, 40_000);
    assert.equal(sent.filter(m => m.body.chat_id === ADMIN && m.body.text?.includes(body.requestId)).length, 1);
    assert.equal((await call(36, '/api/orders', body)).status, 404);
    assert.equal((await admin({ action: 'refund', id: body.requestId })).status, 200);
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
  async 'a payment without a bank notice is settled by the admin from its picture'() {
    const picture = (id, key, more = {}) => hook({ message: { message_id: 1, date: now(), chat: { id, type: 'private' }, from: { id, username: `user${id}` }, photo: [{ file_id: 'small', file_unique_id: 's' }, { file_id: `file-${key}`, file_unique_id: key }], ...more } });
    const claim = (id, order) => call(id, `/api/orders/${order.id}`, { action: 'claim' });
    const checks = order => sent.filter(m => m.body.chat_id === ADMIN && JSON.stringify(m.body.reply_markup ?? '').includes(`paid:${order.id}`));
    await picture(3, 'early'); assert.ok(told(3, 'chek kutilayotgan to‘lov yo‘q'));
    const order = await topup(3, 20000);
    assert.equal((await call(1, `/api/orders/${order.id}`, { action: 'cancel' })).status, 404);
    assert.equal((await claim(1, order)).status, 404);
    assert.equal((await claim(3, order)).chat, 'https://t.me/shop_bot');
    assert.ok(told(3, 'chekini shu yerga yuboring')); assert.equal(checks(order).length, 0);
    await picture(3, 'one', { forward_origin: { type: 'user', date: now(), sender_user: { id: 77 } } });
    const [check] = checks(order);
    assert.deepEqual([check.method, check.body.photo], ['sendPhoto', 'file-one']);
    assert.match(check.body.caption, /@user3/); assert.ok(!check.body.caption.includes('DIQQAT'));
    assert.ok(JSON.stringify(check.body.reply_markup).includes(`reject:${order.id}`));
    assert.ok((await me(3)).orders[0].checkAt);
    // Only the admin decides, and only once.
    await press(3, `paid:${order.id}`); await press(3, `reject:${order.id}`);
    assert.equal(await statusOf(3, order), 'awaiting_payment');
    await Promise.all([press(ADMIN, `paid:${order.id}`), press(ADMIN, `paid:${order.id}`)]); await press(ADMIN, `reject:${order.id}`);
    assert.equal(await statusOf(3, order), 'completed'); assert.equal((await me(3)).balance, 20000);
    // The same picture again is pointed out; a refused payment adds nothing, unless the bank's own notice comes after all.
    const second = await topup(3, 30000);
    await claim(3, second); await picture(3, 'one');
    assert.match(checks(second)[0].body.caption, /DIQQAT/);
    await hook({ message: { message_id: 1, date: now(), chat: { id: 3, type: 'private' }, from: { id: 3 }, document: { file_id: 'pdf', file_unique_id: 'p', mime_type: 'application/pdf' } } });
    assert.equal(checks(second)[1].method, 'sendDocument');
    await picture(3, 'three'); await picture(3, 'four'); assert.equal(checks(second).length, 3);
    await press(ADMIN, `reject:${second.id}`);
    assert.ok(told(3, 'tasdiqlanmadi')); assert.equal((await me(3)).balance, 20000);
    assert.deepEqual((({ status, rejectedAt }) => [status, Boolean(rejectedAt)])((await me(3)).orders[0]), ['cancelled', true]);
    await business(second.paymentAmount, now() + 60);
    assert.equal((await me(3)).balance, 50000);
    // A refusal is final under the bot's old buttons, but the panel can take it back.
    const wrong = await topup(3, 60000); await claim(3, wrong); await picture(3, 'three');
    assert.match(checks(wrong)[0].body.caption, /DIQQAT/); // Every earlier picture is remembered, not just the last.
    assert.equal((await call(3, `/api/orders/${wrong.id}`, { action: 'cancel' })).status, 409);
    await press(ADMIN, `reject:${wrong.id}`); await press(ADMIN, `paid:${wrong.id}`);
    assert.equal((await me(3)).balance, 50000);
    assert.equal((await admin({ action: 'confirm', id: wrong.id })).status, 200);
    assert.equal((await me(3)).balance, 110000);
    await hook({ message: { message_id: 1, date: now(), chat: { id: 3, type: 'private' }, from: { id: 3 }, document: { file_id: 'zip', file_unique_id: 'z', mime_type: 'application/zip' } } });
    assert.ok(told(3, 'rasm (skrinshot) yoki PDF'));
    // Sent without pressing the button first, and beside an older payment that already has its picture.
    const older = await topup(34, 10000); await claim(34, older); await picture(34, 'older');
    const newer = await topup(34, 20000); await picture(34, 'newer');
    assert.deepEqual([checks(older).length, checks(newer).length], [1, 1]);
    // The panel can refuse too, but not twice.
    const third = await topup(3, 40000); await claim(3, third);
    assert.equal((await call(3, '/api/admin', { action: 'reject', id: third.id })).status, 403);
    assert.deepEqual([(await admin({ action: 'reject', id: third.id })).status, (await admin({ action: 'reject', id: third.id })).status], [200, 409]);
    // A payment nobody made leaves the list quietly, and can still be found and taken back.
    const empty = await topup(3, 30000); await call(3, `/api/orders/${empty.id}`, { action: 'cancel' });
    const listed = async (query = '') => (await call(ADMIN, `/api/admin${query}`)).orders.some(order => order.id === empty.id), letters = sent.length;
    assert.equal(await listed(), true);
    assert.equal((await admin({ action: 'reject', id: empty.id })).status, 200);
    assert.deepEqual([await listed(), await listed('?status=cancelled'), await listed(`?search=${empty.id}`)], [false, true, true]);
    assert.equal(sent.slice(letters).filter(m => m.body.chat_id === 3).length, 0);
    // A buyer the bot cannot write to is still seen by the admin.
    const silent = await topup(33, 10000); await claim(33, silent);
    assert.match(checks(silent)[0].body.text, /chek yo‘q/);
  },
  async 'limits open orders and keeps amounts unique'() {
    const results = await Promise.all([1, 2, 3, 4].map(() => call(4, '/api/orders', { kind: 'balance', amount: 50000 })));
    assert.equal(results.filter(r => r.status === 201).length, 3);
    assert.equal(new Set(results.filter(r => r.order).map(r => r.order.paymentAmount)).size, 3);
  },
  async 'validates input'() {
    assert.equal((await stars(5, 'balance', 49)).status, 400);
    assert.equal((await stars(5, 'balance', 50.5)).status, 400);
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
    assert.equal(sent.filter(m => m.body.chat_id === 8 && m.body.text?.includes('Sovg‘a')).length, 1);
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
    assert.equal((await call(8, '/api/config')).waitingPage, 'https://wait.example.test');
    const buy = unitPrice => call(8, '/api/orders', { kind: 'stars', method: 'balance', recipient: 'receiver', quantity: 50, unitPrice });
    assert.equal((await buy(200)).status, 409);
    assert.equal((await me(8)).balance, 10000);
    assert.equal((await buy(100)).order.total, 5000);
    for (const values of [{ pricePerStar: 0 }, { cashbackPercent: 51 }, { minStars: 20000 }, { botToken: 1 }]) assert.equal((await save(values)).status, 400);
    const config = await call(8, '/api/config');
    assert.deepEqual([config.pricePerStar, config.cashbackPercent, config.minStars], [100, 2, 50]);
  },
  async 'the admin closes the shop, changes the card, blocks and writes to a customer, and gets a copy of the data'() {
    const card = '9860 1234 5678 9015', original = (await me(8)).card;
    for (const body of [{ action: 'card', card, name: '' }, { action: 'close', closed: true, text: '' }, { action: 'block', userId: 9, blocked: true }, { action: 'write', userId: 9, text: 'x' }, { action: 'backup' }]) assert.equal((await call(8, '/api/admin', body)).status, 403);
    await admin({ action: 'close', closed: true, text: 'Ertaga ochamiz' });
    const refused = await topup(8, 10000).then(() => call(8, '/api/orders', { kind: 'balance', amount: 10000 }));
    assert.deepEqual([refused.status, refused.error], [503, 'Ertaga ochamiz']);
    assert.equal((await call(8, '/api/config')).closed, 'Ertaga ochamiz');
    const own = await topup(ADMIN, 10000); assert.ok(own); await call(ADMIN, `/api/orders/${own.id}`, { action: 'cancel' }); // The owner may still try it out.
    await admin({ action: 'close', closed: false, text: '' });
    assert.equal((await call(8, '/api/config')).closed, null);
    for (const wrong of ['9860 1234 5678 9010', '1234', 'abcd']) assert.equal((await admin({ action: 'card', card: wrong, name: '' })).status, 400);
    assert.equal((await admin({ action: 'card', card, name: 'ALI VALIYEV' })).status, 200);
    assert.deepEqual((({ card, cardName }) => [card, cardName])(await me(8)), [card, 'ALI VALIYEV']); assert.notEqual(card, original);
    assert.ok(told(ADMIN, 'kartasi almashtirildi', '*9015')); assert.ok(!told(ADMIN, card));
    await me(9); await fund(9, 20000);
    assert.equal((await admin({ action: 'block', userId: 9, blocked: true })).status, 200);
    assert.equal((await stars(9, 'balance')).status, 403); assert.equal((await me(9)).balance, 20000);
    assert.equal((await admin({ action: 'block', userId: ADMIN, blocked: true })).status, 400);
    await admin({ action: 'block', userId: 9, blocked: false });
    const bought = await stars(9, 'balance'); assert.equal(bought.status, 201); await admin({ action: 'refund', id: bought.order.id });
    assert.equal((await admin({ action: 'write', userId: 9, text: 'Rahmat!' })).status, 200); assert.ok(told(9, 'Rahmat!'));
    await me(33);
    assert.deepEqual([(await admin({ action: 'write', userId: 33, text: 'x' })).status, (await admin({ action: 'write', userId: 987654, text: 'x' })).status], [409, 404]);
    const copies = () => sent.filter(m => m.method === 'sendDocument' && m.body.form), weekly = copies().length; // On Mondays the shop has already sent its own.
    assert.equal((await admin({ action: 'backup' })).status, 200);
    const files = copies().slice(weekly);
    assert.equal(files.length, 2); assert.match(files[0].body.form, /starnex-mijozlar-[^]*"user8"/); assert.match(files[1].body.form, /starnex-zaxira-[\d-]+\.json\.gz/);
    for (const file of files) assert.match(file.body.form, new RegExp(`name="chat_id"\\r\\n\\r\\n${ADMIN}\\r`));
  },
  async 'the recipient is checked before an order'() {
    const look = username => call(11, `/api/recipient?username=${username}`);
    assert.equal((await call(11, '/api/recipient?username=dilnoza', undefined, '')).status, 401);
    const response = await fetch(`${base}/api/recipient?username=dilnoza`, { headers: { 'x-telegram-init-data': initData(11) } });
    assert.deepEqual(await response.json(), { status: 'found', name: 'Dilnoza "D" \'90', photo: 'https://cdn.example/photo.jpg?a=1&b=2' });
    const searches = world.searches;
    await look('Dilnoza');
    assert.equal(world.searches, searches);
    const state = async username => (await fetch(`${base}/api/recipient?username=${username}`, { headers: { 'x-telegram-init-data': initData(11) } })).json();
    for (const username of ['nobody', 'somechannel', 'ab', '7abcd', 'x%26method%3DlogOut']) assert.equal((await state(username)).status, 'missing');
    await me(11); assert.equal((await fund(11, 100_000)).status, 200);
    const order = recipient => call(11, '/api/orders', { kind: 'stars', method: 'balance', recipient, quantity: 50 });
    const refused = await order('nobody');
    assert.equal(refused.status, 400); assert.match(refused.error, /To‘g‘ri username/);
    world.down = true;
    assert.equal((await state('offline_user')).status, 'unknown');
    assert.equal((await order('offline_user')).status, 201);
    world.down = false;
    assert.equal((await state('offline_user')).status, 'found');
    for (let i = 0; i < 25; i += 1) await look(`many${i}`);
    assert.equal((await look('onemore')).status, 429);
  },
  async 'automatic delivery stays off until the admin switches it on'() {
    await shop({ pricePerStar: 205, cashbackPercent: 1 });
    await me(20); await fund(20, 5_000_000);
    const order = await buy();
    assert.equal(order.delivery, null);
    assert.ok(await heard(ADMIN, 'Yetkazish kerak', order.id));
    assert.equal((await admin({ action: 'deliver', id: order.id })).status, 409);
    const { test } = await admin({ action: 'test_delivery' });
    assert.deepEqual([test.quantity, test.ton, test.balance, test.stars, test.address], [50, 1, 100, 4997, walletAddress]); // 0.05 TON stays for fees
    assert.equal(world.sends, 0);
    assert.equal((await call(20, '/api/admin', { action: 'test_delivery' })).status, 403);
    await shop({ autoDelivery: 1, dailyStars: 5000 });
  },
  async 'automatic delivery pays once and finishes the order'() {
    const before = (await me(20)).balance, order = await buy(100);
    await settled(order, 'done');
    assert.equal(paidFor(1), 100);
    assert.equal((await me(20)).balance, before - 20500 + 205);
    assert.ok(await heard(20, 'yuborildi'));
    assert.ok(!told(ADMIN, 'Yetkazish kerak', order.id));
  },
  async 'several orders are paid one after another, each once'() {
    const orders = await Promise.all([50, 51, 52].map(quantity => buy(quantity)));
    await Promise.all(orders.map(order => settled(order, 'done')));
    assert.deepEqual(world.payments.slice(-3).map(p => p.quantity).sort(), [50, 51, 52]);
    assert.equal(world.payments.length, 4);
  },
  async 'a lost answer or a dropped message never pays twice'() {
    world.network = 'lose-reply';
    await settled(await buy(60), 'done');
    assert.equal(paidFor(1), 60);
    world.network = 'accept'; world.drops = 3;
    await settled(await buy(61), 'done');
    assert.equal(paidFor(1), 61);
    assert.equal(world.payments.length, 6);
  },
  async 'an order returns to the admin only when no money left'() {
    world.network = 'drop'; world.lifetime = 3;
    const order = await buy(70);
    await settled(order, 'sending');
    assert.equal((await admin({ action: 'refund', id: order.id })).status, 409);
    assert.equal((await admin({ action: 'complete', id: order.id })).status, 409);
    assert.equal((await admin({ action: 'deliver', id: order.id })).status, 409);
    await settled(order, 'failed');
    assert.equal(world.payments.length, 6);
    assert.ok(await heard(ADMIN, 'qo‘lda yuboring', order.id));
    world.network = 'accept'; world.lifetime = 300;
    assert.equal((await admin({ action: 'deliver', id: order.id })).status, 200);
    await settled(order, 'done');
    assert.equal(world.payments.length, 7);
  },
  async 'problems are reported before any payment'() {
    const cases = [['kycuser', /KYC/], ['mismatch', /miqdoriga mos emas/]];
    const fails = async (order, reason) => {
      await settled(order, 'failed');
      assert.match((await call(ADMIN, '/api/admin')).problems.find(p => p.id === order.id).error, reason);
    };
    for (const [recipient, reason] of cases) await fails(await buy(50, recipient), reason);
    const balance = world.balance; world.balance = 1_000_000n;
    const poor = await buy(); await fails(poor, /yetmaydi/); world.balance = balance;
    // The buyer is told that the shop is out of Stars, and only then.
    assert.deepEqual((({ delivery, outOfStock }) => [delivery, outOfStock])((await me(20)).orders.find(o => o.id === poor.id)), ['failed', true]);
    assert.ok((await me(20)).orders.some(o => !o.outOfStock)); assert.ok(await heard(ADMIN, '10 daqiqa', poor.id));
    await shop({ tonRate: 11000 }); await fails(await buy(), /Zarar/); await shop({ tonRate: 0 });
    await shop({ dailyStars: 400 }); await fails(await buy(), /limit/); await shop({ dailyStars: 5000 });
    assert.equal(world.payments.length, 7);
    // Closing by hand still works, and pays the customer back once.
    const order = (await call(ADMIN, '/api/admin')).orders.find(o => o.status === 'paid' && o.delivery === 'failed');
    assert.equal((await admin({ action: 'refund', id: order.id })).status, 200);
  },
  async 'a lost Fragment login is reported once, and so is its return'() {
    const count = text => sent.filter(m => m.body.chat_id === ADMIN && m.body.text?.includes(text)).length;
    world.down = true; await new Promise(resolve => setTimeout(resolve, 900));
    assert.equal(count('Fragment ulanishi uzildi'), 0); // An outage is not a logout.
    world.down = false; world.loggedIn = false;
    assert.ok(await heard(ADMIN, 'Fragment ulanishi uzildi', 'chiqib ketilgan'));
    await new Promise(resolve => setTimeout(resolve, 900));
    assert.equal(count('Fragment ulanishi uzildi'), 1);
    world.loggedIn = true;
    assert.ok(await heard(ADMIN, 'Fragment yana ulandi'));
    await new Promise(resolve => setTimeout(resolve, 900));
    assert.equal(count('Fragment yana ulandi'), 1);
  },
  async 'a server crash in the middle of a payment does not repeat it'() {
    world.network = 'drop';
    const order = await buy(80);
    await settled(order, 'sending');
    stopApp();
    world.network = 'accept';
    startApp(); await untilReady();
    await settled(order, 'done');
    assert.equal(paidFor(1), 80);
    assert.equal(world.payments.length, 8);
  },
  async 'a doubtful payment stops everything and is never repeated'() {
    for (const trouble of [{ network: 'swallow', lifetime: 3 }, { confirms: false }]) {
      Object.assign(world, trouble);
      const count = world.payments.length, order = await buy(90);
      await settled(order, 'review');
      Object.assign(world, { network: 'accept', lifetime: 300, confirms: true });
      assert.ok(await heard(ADMIN, 'QAYTA YUBORMANG', order.id));
      assert.equal((await call(ADMIN, '/api/admin')).settings.autoDelivery, 0);
      await shop({ autoDelivery: 1 });
      assert.equal((await admin({ action: 'deliver', id: order.id })).status, 409);
      assert.ok(world.payments.length - count <= 1);
      assert.equal((await admin({ action: 'complete', id: order.id })).status, 200);
    }
    await shop({ autoDelivery: 0 });
  },
  async 'weekly prizes differ by place and are paid once'() {
    { const { ranking, weeklyPrizes } = await call(1, '/api/config'); assert.deepEqual([ranking, weeklyPrizes], [false, []]); } // Hidden until the admin switches it on.
    await shop({ rankingOn: 1 }); { const { ranking, weeklyPrizes } = await call(1, '/api/config'); assert.deepEqual([ranking, weeklyPrizes], [true, [10000, 5000, 3000]]); }
    const places = [71, 72, 73, 74];
    for (const [i, id] of places.entries()) {
      await me(id);
      await business((await topup(id, 100_000 - i * 10_000)).paymentAmount);
      const { order } = await stars(id, 'balance', 400 - i * 50);
      assert.equal((await admin({ action: 'complete', id: order.id })).status, 200);
    }
    // Money paid by card counts, not Stars: also what the admin confirmed by a receipt, but not what the admin added.
    await me(75); await fund(75, 900_000); const byHand = await topup(75, 75_000); await press(ADMIN, `paid:${byHand.id}`); assert.equal((await me(75)).balance, 975_000);
    const { leaders } = await call(72, '/api/leaderboard'); assert.deepEqual(leaders.filter(({ name }) => /^U7[1-5]$/.test(name)).map(({ name, amount, isMe }) => [name, amount, isMe]), [['U71', 100_000, false], ['U72', 90_000, true], ['U73', 80_000, false], ['U75', 75_000, false], ['U74', 70_000, false]]);
    const slow = await topup(37, 10000); // Its time runs out before the buyer sends the picture.
    // Only a direct change of the database can move these purchases to last week.
    stopApp(); await new Promise(resolve => setTimeout(resolve, 1000));
    await sql(`update starnex.orders set completed_at = completed_at - interval '7 days' where user_id in (${places})`);
    await sql("update starnex.orders set expires_at = now() - interval '1 minute' where user_id = 37");
    startApp(); await untilReady();
    assert.equal(await statusOf(37, slow), 'expired');
    await hook({ message: { message_id: 1, date: now(), chat: { id: 37, type: 'private' }, from: { id: 37 }, photo: [{ file_id: 'late', file_unique_id: 'late' }] } });
    assert.ok(told(37, 'Chek qabul qilindi'));
    await press(ADMIN, `paid:${slow.id}`); assert.equal((await me(37)).balance, 10000);
    const before = await Promise.all(places.map(async id => (await me(id)).balance));
    const answers = await Promise.all([1, 2].map(() => admin({ action: 'weekly_bonus' })));
    assert.deepEqual(answers.map(a => a.status).sort(), [200, 409]);
    const after = await Promise.all(places.map(async id => (await me(id)).balance));
    assert.deepEqual(after.map((balance, i) => balance - before[i]), [10000, 5000, 3000, 0]);
    assert.ok(await heard(72, '2-o‘rin'));
  },
  async 'gifts are sold at the admin price and delivered by hand'() {
    const order = (gift, unitPrice, method = 'balance') => call(12390, '/api/orders', { kind: 'gift', gift: giftIds[gift] ?? gift, method, recipient: 'receiver', unitPrice });
    await me(12390); await fund(12390, 10000);
    const prices = async () => (await fetch(`${base}/api/config`)).json().then(config => config.gifts);
    assert.deepEqual(await prices(), []);
    assert.equal((await order('heart', 3000)).status, 409); // Not on sale until the admin switches it on.
    await shop({ giftsOn: 1, gift15: 3500, autoDelivery: 1 });
    assert.deepEqual((await prices()).map(item => [item.name, item.price]), [['Farishta ayiqcha', 10000], ['Yurakcha', 3500], ['Atirgul', 5000], ['Kubok', 20000]]);
    for (const id of ['limited', 'premium']) assert.equal((await order(id, 10000)).status, 409);
    assert.equal((await order('heart', 3000)).status, 409);
    assert.equal((await order('bear', 3500)).status, 409); // Telegram no longer sells it.
    assert.equal((await order('dragon', 3500)).status, 409);
    assert.equal((await order('cup', 20000)).status, 409); // More than the balance.
    const paid = world.payments.length, stars = (await call(12390, '/api/leaderboard')).leaders;
    const { order: heart } = await order('heart', 3500);
    assert.equal(heart.status, 'paid'); assert.equal(heart.total, 3500);
    assert.ok(told(ADMIN, 'Sovg‘a yuborish kerak', '@receiver', '💝 Yurakcha (15 ⭐)', heart.id));
    await new Promise(resolve => setTimeout(resolve, 1000));
    assert.equal(world.payments.length, paid); // Never bought on Fragment.
    assert.equal((await admin({ action: 'deliver', id: heart.id })).status, 409);
    assert.equal((await admin({ action: 'complete', id: heart.id })).status, 200);
    assert.ok(told(12390, '💝 Yurakcha @receiver hisobiga yuborildi', 'Keshbek'));
    assert.equal((await me(12390)).balance, 6535);
    assert.deepEqual((await call(12390, '/api/leaderboard')).leaders, stars);
    const { order: rose } = await order('rose', 5000);
    assert.equal((await admin({ action: 'refund', id: rose.id })).status, 200);
    assert.equal((await me(12390)).balance, 6535);
    assert.equal((await order('heart', 3500, 'card')).status, 409); // Balance only.
    // Telegram takes the seasonal bear away, brings the ordinary one back and adds a gift nobody has seen before.
    const listed = async name => { for (let i = 0; i < 60; i += 1) { if ((await prices()).some(item => item.name === name)) return true; await new Promise(resolve => setTimeout(resolve, 100)); } return false; };
    assert.ok(!told(ADMIN, 'sotuvga chiqdi')); // The first list is no news.
    const before = catalog;
    catalog = [gift(giftIds.bear, '🧸', 15), gift('777', '🧸', 50), gift('778', '🐉', 500), ...before.slice(1)];
    assert.ok(await listed('Ayiqcha'));
    const now = await prices();
    assert.deepEqual(now.slice(0, 2).map(item => [item.name, item.price, item.picture]), [['Ayiqcha', 3500, `/api/gifts?id=${giftIds.bear}`], ['Yangi ayiqcha', 10000, '/api/gifts?id=777']]);
    assert.ok(!now.some(item => item.id === giftIds.angel || item.id === '778'));
    assert.equal((await order('angel', 10000)).status, 409);
    assert.ok(told(ADMIN, '🧸 Ayiqcha, 15 ⭐', '🧸 Yangi ayiqcha, 50 ⭐', 'narx yo‘q', 'sotuvdan oldi: 🧸 Farishta ayiqcha'));
    assert.equal((await fetch(`${base}/api/gifts?id=777`)).status, 200);
    assert.equal((await fetch(`${base}/api/gifts?id=nothing`)).status, 404);
    const { order: old } = await order('bear', 3500);
    assert.equal(old.giftLabel, '🧸 Ayiqcha');
    await admin({ action: 'refund', id: old.id });
    catalog = null; // Telegram does not answer: the last list stays.
    await new Promise(resolve => setTimeout(resolve, 1200));
    assert.equal((await prices()).length, now.length);
    catalog = before;
    assert.ok(await listed('Farishta ayiqcha'));
    assert.equal(sent.filter(m => m.body.chat_id === ADMIN && /sotuvga chiqdi/.test(m.body.text)).length, 2);
    await shop({ giftsOn: 0, autoDelivery: 0 });
  },
  async 'gifts leave the account by themselves, and Stars are bought when they run out'() {
    const { account } = world, id = 12395;
    await me(id); await fund(id, 1_000_000);
    const gift = async (name, unitPrice, recipient = 'receiver') => { const { order } = await call(id, '/api/orders', { kind: 'gift', gift: giftIds[name], method: 'balance', recipient, unitPrice }); assert.equal(order?.status, 'paid'); return order; };
    const reach = async (order, state) => { let found; for (const end = Date.now() + 60_000; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 100))) { found = (await me(id)).orders.find(o => o.id === order.id); if (found.delivery === state) return found; } assert.fail(`gift is ${found.delivery}, expected ${state}`); };
    const why = async order => (await call(ADMIN, '/api/admin')).problems.find(p => p.id === order.id).error;
    await shop({ giftsOn: 1, gift15: 3500, dailyStars: 100000 });
    assert.equal((await gift('heart', 3500)).delivery, null); // By hand until it is switched on.
    assert.equal((await call(id, '/api/admin', { action: 'test_gift' })).status, 403);
    assert.deepEqual((await admin({ action: 'test_gift' })).test, { name: 'STARNEX', username: 'giftshop', balance: 0 });
    await shop({ autoGift: 1 });
    // Enough Stars: straight from the balance, with the sender's name hidden.
    account.balance = 60;
    const bought = world.payments.length;
    // The account connects while the buyer types the username, but only for one who can pay.
    const hellos = account.hellos ?? 0, look = who => call(who, `/api/recipient?username=receiver&gift=${giftIds.angel}`);
    await me(12396); await look(12396); await new Promise(resolve => setTimeout(resolve, 700)); assert.equal(account.hellos ?? 0, hellos);
    await look(id); for (let i = 0; i < 50 && account.hellos === hellos; i += 1) await new Promise(resolve => setTimeout(resolve, 100)); assert.equal(account.hellos, hellos + 1);
    let order = await gift('angel', 10000);
    await reach(order, 'done');
    assert.deepEqual([account.balance, account.given.length, account.given[0].hidden, account.given[0].stars, world.payments.length], [10, 1, true, 50, bought]);
    assert.ok(await heard(id, 'Farishta ayiqcha', 'yuborildi')); assert.ok(!told(ADMIN, 'Sovg‘a yuborish kerak', order.id));
    // Not enough: at least 50 Stars are bought for the account first, and the rest serves the next gift.
    await reach(await gift('heart', 3500), 'done');
    assert.deepEqual([paidFor(1), world.payments.at(-1).recipient, world.payments.length, account.balance, account.given.length], [50, 'giftshop', bought + 1, 45, 2]);
    await Promise.all((await Promise.all([gift('heart', 3500), gift('heart', 3500), gift('cup', 20000)])).map(o => reach(o, 'done')));
    // Which goes first is up to the queue, but every Star is accounted for and nothing is given twice.
    const total = (list, key) => list.reduce((sum, item) => sum + item[key], 0);
    assert.equal(account.given.length, 5);
    assert.equal(60 + total(world.payments.slice(bought), 'quantity') - total(account.given, 'stars'), account.balance);
    // Paid, but the answer is lost: the same form is repeated and Telegram takes it once.
    account.balance = 500;
    for (const trouble of ['lose-reply', 'expired']) {
      const count = account.given.length; account.trouble = trouble;
      await reach(await gift('rose', 5000), 'done'); account.trouble = null;
      assert.equal(account.given.length, count + 1);
    }
    // A crash while Telegram does not answer.
    account.trouble = 'down'; const count = account.given.length;
    order = await gift('rose', 5000); await reach(order, 'sending');
    assert.equal((await admin({ action: 'refund', id: order.id })).status, 409);
    stopApp(); account.trouble = null; startApp(); await untilReady();
    await reach(order, 'done'); assert.equal(account.given.length, count + 1);
    // Refused before anything is paid: back to the admin, and nothing is bought.
    account.balance = 0; const spent = world.payments.length;
    for (const [refusal, reason] of [['USER_DISALLOWED_STARGIFTS', /yopib/], ['AUTH_KEY_UNREGISTERED', /uzilgan/]]) {
      account.refuse = refusal; order = await gift('rose', 5000); await reach(order, 'failed');
      assert.match(await why(order), reason); account.refuse = null;
    }
    assert.ok(await heard(ADMIN, 'Sovg‘a avtomatik ketmadi', order.id));
    // Telegram wants to be left alone: said in plain words, and a short wait is waited out.
    account.refuse = 'FLOOD_WAIT_1200'; order = await gift('rose', 5000); await reach(order, 'failed'); assert.match(await why(order), /20 daqiqadan keyin/); assert.match((await admin({ action: 'test_gift' })).error ?? '', /^$|daqiqadan/);
    account.refuse = 'FLOOD_WAIT_3'; account.balance = 25; order = await gift('rose', 5000); await new Promise(resolve => setTimeout(resolve, 1500)); account.refuse = null; await reach(order, 'done'); account.balance = 0;
    account.username = null; order = await gift('rose', 5000); await reach(order, 'failed'); assert.match(await why(order), /username/); account.username = 'giftshop';
    await shop({ tonRate: 11000 }); order = await gift('angel', 10000); await reach(order, 'failed'); assert.match(await why(order), /Zarar/); await shop({ tonRate: 0 });
    assert.equal(world.payments.length, spent);
    // Bought Stars that do not show up are not bought twice.
    account.arrives = false; order = await gift('rose', 5000); await reach(order, 'failed');
    assert.match(await why(order), /ko‘rinmayapti/); assert.equal(world.payments.length, spent + 1);
    account.arrives = true; account.balance = 50;
    assert.equal((await admin({ action: 'deliver', id: order.id })).status, 200); await reach(order, 'done');
    assert.equal(world.payments.length, spent + 1);
    // Nobody knows whether it was paid: everything about gifts stops, and Stars orders go on.
    account.balance = 100; account.trouble = 'vanish'; await shop({ autoDelivery: 1 });
    order = await gift('rose', 5000); await reach(order, 'review'); account.trouble = null;
    assert.ok(await heard(ADMIN, 'QAYTA YUBORMANG', order.id));
    const { settings } = await call(ADMIN, '/api/admin'); assert.deepEqual([settings.autoGift, settings.autoDelivery], [0, 1]);
    assert.equal((await admin({ action: 'deliver', id: order.id })).status, 409);
    assert.equal((await gift('rose', 5000)).delivery, null);
    await shop({ giftsOn: 0, autoDelivery: 0, dailyStars: 5000 });
  },
  async 'a gift can be planned for a whole hour, and leaves on the stroke of it'() {
    const { account } = world, id = 12397, hour = n => (Math.floor(Date.now() / 3600_000) + n) * 3600;
    await me(id); await fund(id, 100_000);
    await shop({ giftsOn: 1, gift15: 3500, dailyStars: 100000, autoGift: 0, tonRate: 0 });
    const ask = (sendAt, extra = {}) => call(id, '/api/orders', { kind: 'gift', gift: giftIds.rose, method: 'balance', recipient: 'receiver', unitPrice: 5000, sendAt, ...extra });
    assert.equal((await call(id, '/api/config')).giftTimes, false); assert.equal((await ask(hour(3))).status, 409);
    await shop({ autoGift: 1 }); assert.equal((await call(id, '/api/config')).giftTimes, true);
    // Only whole hours, neither past nor too far ahead. Stars cannot be planned.
    assert.equal((await ask(hour(3) + 60)).status, 400); assert.equal((await ask(hour(24 * 8))).status, 400); assert.equal((await ask(hour(0))).status, 409);
    assert.equal((await me(id)).balance, 100_000);
    const waiting = async () => (await call(ADMIN, '/api/admin')).stats.waiting, before = await waiting(), given = account.given.length;
    // The money leaves at once; taking it back returns it once.
    let { order } = await ask(hour(3));
    assert.deepEqual([order.status, order.delivery, Date.parse(order.sendAt) / 1000], ['paid', null, hour(3)]);
    assert.deepEqual([(await me(id)).balance, await waiting()], [95_000, before]); assert.ok(!told(ADMIN, order.id));
    assert.equal((await call(12396, `/api/orders/${order.id}`, { action: 'cancel' })).status, 404);
    assert.equal((await call(id, `/api/orders/${order.id}`, { action: 'cancel' })).status, 200); assert.equal((await call(id, `/api/orders/${order.id}`, { action: 'cancel' })).status, 409);
    assert.deepEqual([(await me(id)).balance, (await me(id)).orders.find(o => o.id === order.id).status], [100_000, 'refunded']);
    // The money comes by card: the hour goes with it.
    const poor = 12398; await me(poor);
    const { order: topup } = await call(poor, '/api/orders', { kind: 'balance', amount: 5000, buy: { kind: 'gift', gift: giftIds.rose, recipient: 'receiver', unitPrice: 5000, sendAt: hour(4) } });
    assert.equal(topup.thenBuy.sendAt, hour(4)); await admin({ action: 'confirm', id: topup.id });
    const later = (await me(poor)).orders.find(o => o.kind === 'gift'); assert.deepEqual([later.status, later.delivery, Date.parse(later.sendAt) / 1000], ['paid', null, hour(4)]);
    assert.ok(await heard(poor, 'da o‘zi ketadi'));
    // A minute before, Stars are bought when the account has too few. Then it waits for the hour.
    order = (await ask(hour(3))).order; const refused = (await ask(hour(5), { recipient: 'receiver' })).order;
    account.balance = 0; const bought = world.payments.length;
    stopApp(); await new Promise(resolve => setTimeout(resolve, 1000));
    await sql(`update starnex.orders set send_at = now() + interval '130 seconds' where id = '${order.id}'`); const at = Date.now() + 130_000;
    startApp(); await untilReady();
    const find = async wanted => (await me(id)).orders.find(o => o.id === wanted.id), until = async (wanted, test, ms) => { let found; for (const end = Date.now() + ms; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 200))) { found = await find(wanted); if (test(found)) return found; } assert.fail(`gift is ${found.status} ${found.delivery}`); };
    assert.equal((await find(order)).delivery, null);
    await until(order, o => o.delivery !== null, 110_000);
    assert.equal((await call(id, `/api/orders/${order.id}`, { action: 'cancel' })).status, 409);
    for (const end = at - 10_000; Date.now() < end && world.payments.length === bought; await new Promise(resolve => setTimeout(resolve, 200)));
    assert.equal(world.payments.length, bought + 1); assert.equal(account.given.length, given);
    await until(order, o => o.status === 'completed', 90_000);
    const late = account.given.at(-1).date - at / 1000; assert.ok(late > -2 && late < 6, `${late} s late`); assert.equal(account.given.length, given + 1);
    assert.equal(world.payments.length, bought + 1); assert.ok(await heard(id, 'Atirgul', 'yuborildi'));
    // The receiver takes no gifts: the money goes back by itself.
    account.refuse = 'USER_DISALLOWED_STARGIFTS'; const balance = (await me(id)).balance;
    stopApp(); await new Promise(resolve => setTimeout(resolve, 1000)); await sql(`update starnex.orders set send_at = now() + interval '20 seconds' where id = '${refused.id}'`); startApp(); await untilReady();
    await until(refused, o => o.status === 'refunded', 60_000); account.refuse = null;
    assert.equal((await me(id)).balance, balance + 5000); assert.ok(await heard(id, 'balansingizga qaytarildi', 'yopib')); assert.ok(await heard(ADMIN, 'pul qaytarildi', refused.id));
    await admin({ action: 'refund', id: later.id });
    await shop({ giftsOn: 0, autoGift: 0, dailyStars: 5000 });
  },
  async 'sales are posted to the channel, which customers have to join'() {
    const posts = () => sent.filter(m => m.method === 'sendMessage' && m.body.chat_id === channel.id);
    const sell = async id => { const { order } = await stars(id, 'balance'); assert.equal((await admin({ action: 'complete', id: order.id })).status, 200); };
    for (const id of [12381, 12382]) { await me(id); await fund(id, 50000); }
    await setChannel(OUTSIDER);
    assert.equal((await me(12381)).join, null);
    await sell(12381);
    assert.equal(posts().length, 0);

    await setChannel(ADMIN);
    assert.ok(told(ADMIN, 'kanali ulandi'));
    const shown = async count => { for (let i = 0; i < 60 && posts().length < count; i += 1) await new Promise(resolve => setTimeout(resolve, 50)); await new Promise(resolve => setTimeout(resolve, 200)); return posts().length; };
    assert.equal(await shown(10), 10); // The latest sales from before the channel, this one last.
    assert.match(posts()[9].body.text, /12\*\*\*81$/);
    assert.deepEqual((await me(12381)).join, { title: 'Sotuvlar', url: 'https://t.me/sotuvlar' });
    assert.equal((await me(ADMIN)).join, null);
    assert.equal((await stars(12381, 'balance')).status, 403);
    channel.down = true;
    assert.equal((await me(12381)).join, null); // A Telegram problem does not stop sales.
    channel.down = false;
    channel.members.add(12381);
    assert.equal((await me(12381)).join, null);
    await sell(12381);
    assert.equal(posts().length, 11);
    assert.match(posts()[10].body.text, /bugungi \d+-xarid[^]*50 Stars[^]*💰 10.250 so‘m[^]*soniyada yetkazildi[^]*12\*\*\*81$/);
    assert.ok(!/12381|user12381|receiver/.test(JSON.stringify(posts()[10].body)));
    assert.equal(posts()[10].body.reply_markup.inline_keyboard[0][0].url, 'https://t.me/shop_bot?start=kanal');

    // Gifts are posted too, without a word about who received them.
    await shop({ giftsOn: 1 });
    const rose = await call(12381, '/api/orders', { kind: 'gift', gift: '5168103777563050263', method: 'balance', recipient: 'receiver', unitPrice: 5000 }); assert.equal(rose.status, 201);
    await admin({ action: 'complete', id: rose.order.id }); await shop({ giftsOn: 0 });
    assert.equal(posts().length, 12);
    assert.match(posts()[11].body.text, /bugungi \d+-xarid\n\n🌹 Atirgul\n💰 5.000 so‘m\n⚡ \d+ soniyada yetkazildi\n\n🆔 12\*\*\*81$/); assert.ok(!/12381|receiver/.test(JSON.stringify(posts()[11].body)));

    await shop({ channelPosts: 0, channelRequired: 0 });
    assert.equal((await me(12382)).join, null);
    await sell(12382);
    assert.equal(posts().length, 12);
    await shop({ channelPosts: 1, channelRequired: 1 });
    assert.equal((await stars(12382, 'balance')).status, 403);
    // The bot asks on every visit, also after somebody has left the channel again.
    const last = () => sent.filter(m => m.body.chat_id === 12382).at(-1);
    const write = text => hook({ message: { message_id: 1, date: now(), chat: { id: 12382, type: 'private' }, from: { id: 12382, first_name: 'Ali' }, text } });
    for (const text of ['/start', '/balance']) { await write(text); assert.match(last().body.text, /obuna bo‘ling/); }
    assert.equal(last().body.reply_markup.inline_keyboard[0][0].url, 'https://t.me/sotuvlar');
    await write('/support'); assert.match(last().body.text, /Saidagzamov_7/);
    await Promise.all([1, 2].map(() => call(12382, '/api/join', {})));
    assert.equal(sent.filter(m => m.body.chat_id === 12382 && /obuna bo‘ling/.test(m.body.text)).length, 3); // Two from the chat, one from the shop.
    await press(12382, 'show:joined');
    assert.ok(sent.some(m => m.method === 'answerCallbackQuery' && m.body.show_alert));
    channel.members.add(12382);
    await press(12382, 'show:joined'); assert.equal(last().method, 'sendPhoto');
    channel.members.delete(12382);
    await new Promise(resolve => setTimeout(resolve, 15_500));
    await write('/start'); assert.match(last().body.text, /obuna bo‘ling/);
    // The day's total is posted once the day is over, also when the server slept through 23:59.
    const total = async () => { stopApp(); await new Promise(resolve => setTimeout(resolve, 1000)); await sql("update starnex.settings set value = value - 1 where name in ('reportedDay', 'morningDay')"); await sql("update starnex.orders set paid_at = paid_at - interval '1 hour' where status = 'paid'"); startApp(); await untilReady(); };
    const reports = () => posts().filter(m => /Kun yakuni/.test(m.body.text));
    await total();
    await new Promise(resolve => setTimeout(resolve, 1500));
    assert.equal(reports().length, 0); // Nothing was sold yesterday.
    stopApp(); await new Promise(resolve => setTimeout(resolve, 1000));
    await sql("update starnex.orders set completed_at = completed_at - interval '1 day' where user_id in (12381, 12382, 12390)");
    await total();
    for (let i = 0; i < 60 && !reports().length; i += 1) await new Promise(resolve => setTimeout(resolve, 100));
    assert.match(reports()[0].body.text, /Sotildi: 150 Stars\n🎁 Sovg‘alar: 2 ta\n👥 Xaridorlar: 3 kishi$/);
    await new Promise(resolve => setTimeout(resolve, 21_000)); // Its next look at the clock.
    assert.equal(reports().length, 1);
    // The channel's picture waits for the right to change it, and the owner hears about that once.
    const photos = () => sent.filter(m => m.method === 'setChatPhoto'), asked = () => sent.filter(m => m.body.chat_id === ADMIN && m.body.text?.includes('yangi logosi va tavsifi tayyor')).length;
    const before = photos().length;
    await setChannel(ADMIN); assert.equal(photos().length, before);
    for (let i = 0; i < 2; i += 1) await setChannel(ADMIN, 'administrator', { can_change_info: true });
    assert.deepEqual([photos().length - before, asked()], [2, 1]);
    channel.locked = false;
    for (let i = 0; i < 2; i += 1) await setChannel(ADMIN, 'administrator', { can_change_info: true });
    assert.deepEqual([photos().length - before, asked()], [3, 1]);
    assert.match(photos().at(-1).body.form, /name="chat_id"\r\n\r\n-1001234567890[^]*channel\.jpg/);
    const described = sent.filter(m => m.method === 'setChatDescription');
    assert.equal(described.length, 1);
    assert.equal(described[0].body.chat_id, channel.id);
    assert.match(described[0].body.description, /@shop_bot/);
    assert.ok(described[0].body.description.length <= 255);
    await setChannel(OUTSIDER, 'left');
    assert.equal((await me(12382)).join, null);
  },
  async 'the owner hears about waiting orders and gets a morning report'() {
    const about = text => sent.filter(m => m.body.chat_id === ADMIN && m.body.text?.includes(text));
    // Each order once, also after another restart. On a slow computer more orders become late during the run, and those are other messages.
    const late = about('sizni kutyapti\n').map(m => m.body.text); assert.ok(late.length >= 1); assert.equal(new Set(late).size, late.length, late.join('\n---\n'));
    assert.match(about('sizni kutyapti\n')[0].body.text, /⏰ \d+ ta buyurtma/);
    const mornings = about('Xayrli tong');
    assert.equal(mornings.length, 3); // The first start and two days that were turned back.
    assert.match(mornings.at(-1).body.text, /Savdo: [\d\s]+ so‘m[^]*Stars: 150, 🎁 sovg‘a: 2[^]*Sizni kutyapti: \d+ ta buyurtma[^]*Hamyonda [\d.]+ TON/);
  },
  async 'Telegram Premium stays hidden until it is switched on, and goes only to those who have none'() {
    const prices = { premium3: 200_000, premium6: 260_000, premium12: 450_000 };
    const order = (recipient, months = 3, unitPrice = prices[`premium${months}`], id = 81) => call(id, '/api/orders', { kind: 'premium', months, method: 'balance', recipient, unitPrice });
    const look = async (username, extra = '&premium=1') => (await (await fetch(`${base}/api/recipient?username=${username}${extra}`, { headers: { 'x-telegram-init-data': initData(82) } })).json()).status;
    const done = async (made, state) => { let found; for (let i = 0; i < 100; i += 1) { found = (await me(81)).orders.find(o => o.id === made.id); if (found.delivery === state) return found; await new Promise(resolve => setTimeout(resolve, 150)); } assert.fail(`Premium is ${found.delivery}, expected ${state}`); };
    await me(81); await fund(81, 5_000_000); await me(82); await fund(82, 1_000_000);
    await shop({ autoDelivery: 0, autoPremium: 0 }); world.rate = 8000; world.balance = 500_000_000_000n;
    assert.deepEqual((await call(81, '/api/config')).premium, []); assert.equal((await order('friend')).status, 409);
    assert.equal((await admin({ action: 'settings', values: { premiumOn: 1 } })).status, 400); // No price yet.
    assert.equal((await call(ADMIN, '/api/config')).premium.length, 0);
    await shop({ ...prices, premium6: 0 }); await shop({ premiumOn: 1 });
    assert.deepEqual((await call(81, '/api/config')).premium, [{ months: 3, price: 200_000 }, { months: 12, price: 450_000 }]);
    assert.equal((await order('friend', 6)).status, 409); await shop({ premium6: 260_000 });
    assert.deepEqual((await admin({ action: 'premium_costs' })).costs, { 3: 128_000, 6: 175_200, 12: 317_600 });
    assert.equal((await call(81, '/api/admin', { action: 'premium_costs' })).status, 403);

    // Whoever has Premium is told so, and pays nothing.
    assert.deepEqual([await look('crown'), await look('crown', ''), await look('friend'), await look('nobody')], ['premium', 'found', 'found', 'missing']);
    const refused = await order('crown'); assert.equal(refused.status, 409); assert.match(refused.error, /Premium bor. Muddati tugagach/);
    world.down = true; assert.equal((await order('unseen')).status, 503); world.down = false;
    assert.equal((await order('friend', 3, 1000)).status, 409); assert.equal((await order('friend', 5)).status, 400);
    assert.equal((await me(81)).balance, 5_000_000);

    // By hand, and never two for the same person at once.
    const both = await Promise.all([order('friend'), order('Friend', 12, 450_000, 82)]);
    assert.deepEqual(both.map(answer => answer.status).sort(), [201, 409]);
    const { order: first } = both.find(answer => answer.order), buyer = first.userId;
    assert.deepEqual([first.quantity, first.total, first.giftLabel], first.quantity === 3 ? [3, 200_000, '👑 Telegram Premium, 3 oy'] : [12, 450_000, '👑 Telegram Premium, 12 oy']);
    assert.ok(told(ADMIN, 'Telegram Premium yuborish kerak', first.id));
    assert.equal((await admin({ action: 'deliver', id: first.id })).status, 409); // Automatic delivery is off.
    assert.equal((await admin({ action: 'complete', id: first.id })).status, 200); assert.ok(await heard(buyer, 'Telegram Premium', 'yuborildi'));

    // From the wallet: paid once, checked against what Fragment really sells.
    await shop({ autoPremium: 1 });
    const paid = world.payments.length, stars = (await call(ADMIN, '/api/admin')).starsToday;
    const { order: year } = await order('sister', 12); await done(year, 'done');
    assert.deepEqual(world.payments.slice(paid).map(p => [p.recipient, p.premium]), [['sister', 12]]);
    assert.equal((await call(ADMIN, '/api/admin')).starsToday, stars); // Months are not Stars.
    const { order: wrong } = await order('mismatch'); await done(wrong, 'failed'); assert.ok(await heard(ADMIN, 'avtomatik ketmadi', 'mos emas', wrong.id));
    await look('brother'); world.premium.add('brother'); // Got Premium after the shop had looked.
    const { order: late } = await order('brother'); await done(late, 'failed'); assert.ok(await heard(ADMIN, 'allaqachon bor', late.id));
    const before = (await me(81)).balance; assert.equal((await admin({ action: 'refund', id: late.id })).status, 200); assert.equal((await me(81)).balance, before + 200_000);
    world.rate = 20_000; await new Promise(resolve => setTimeout(resolve, 0));
    await shop({ tonRate: 20_000 }); const { order: loss } = await order('cousin'); await done(loss, 'failed'); assert.ok(await heard(ADMIN, 'Zarar', 'Premium narxini', loss.id));
    await shop({ tonRate: 0, dailyPremium: 1 }); world.rate = 8000;
    await shop({ premium3: 900_000 }); const { order: over } = await order('uncle', 3, 900_000); await done(over, 'failed'); assert.ok(await heard(ADMIN, 'Kunlik limit', over.id));
    assert.equal(world.payments.length, paid + 1);
    for (const item of [wrong, loss, over]) assert.equal((await admin({ action: 'refund', id: item.id })).status, 200);
    await shop({ premiumOn: 0, autoPremium: 0, dailyPremium: 10, autoDelivery: 0 });
    assert.deepEqual((await call(81, '/api/config')).premium, []);
  },
  async 'the shop has one look, and seasons are gone from the settings'() {
    assert.equal('season' in await call(1, '/api/config'), false);
    assert.equal((await admin({ action: 'settings', values: { season: 1 } })).status, 400);
  },
  async 'promo codes, invitations and links bring customers, each reward once'() {
    const grow = (body, id = ADMIN) => call(id, '/api/admin/growth', body), redeem = (id, code) => call(id, '/api/promo', { code });
    const promoShown = async () => (await call(1, '/api/config')).promo; assert.equal(await promoShown(), false); await shop({ promoOn: 1 }); assert.equal(await promoShown(), true); await shop({ promoOn: 0 });
    const begin = (id, link) => hook({ message: { message_id: 1, date: now(), chat: { id, type: 'private' }, from: { id, first_name: `U${id}`, username: `user${id}` }, text: `/start${link ? ` ${link}` : ''}` } });
    const promo = { action: 'promo', code: 'YANGI', amount: 2000, uses: 2, days: 7, newOnly: true };
    assert.equal((await grow(promo, 1)).status, 403); assert.equal((await call(1, '/api/admin/growth')).status, 403);
    assert.deepEqual([(await grow(promo)).status, (await grow(promo)).status, (await grow({ ...promo, code: 'A B' })).status, (await grow({ ...promo, code: 'KATTA', amount: 200_000 })).status], [200, 409, 400, 400]);
    for (const id of [51, 52, 53, 54]) await me(id);
    const both = await Promise.all([1, 2, 3].map(() => redeem(51, 'yangi'))); // At once, and written in small letters.
    assert.deepEqual(both.map(r => r.status).sort(), [200, 409, 409]); assert.equal((await me(51)).balance, 2000);
    assert.deepEqual((await me(51)).credits.map(c => c.amount), [2000]);
    assert.match((await redeem(1, 'YANGI')).error, /yangi mijozlar/);
    assert.equal((await redeem(52, 'YANGI')).status, 200); assert.match((await redeem(53, 'YANGI')).error, /tugab/);
    await grow({ action: 'promo_switch', code: 'YANGI', active: false }); assert.equal((await redeem(53, 'YANGI')).status, 404);
    for (let i = 0; i < 9; i += 1) await redeem(54, `WRONG${i}`);
    assert.equal((await redeem(54, 'YANGI')).status, 429);

  },
  async 'a friend brings the inviter a bonus for the channel and for the first purchase'() {
    const grow = (body, id = ADMIN) => call(id, '/api/admin/growth', body);
    const begin = (id, link) => hook({ message: { message_id: 1, date: now(), chat: { id, type: 'private' }, from: { id, first_name: `U${id}`, username: `user${id}` }, text: `/start${link ? ` ${link}` : ''}` } });
    for (const id of [51, 52]) await me(id);
    await fund(51, 2000 - (await me(51)).balance);
    await shop({ referralJoin: 0, referralBuy: 0 }); assert.equal((await me(51)).referral, null);
    await shop({ referralJoin: 200, referralBuy: 300, referralFriends: 2 }); assert.deepEqual((({ join, buy, most }) => [join, buy, most])((await me(51)).referral), [200, 300, 2]);
    const balanceIs = async (id, sum) => { for (let i = 0; i < 40 && (await me(id)).balance !== sum; i += 1) await new Promise(resolve => setTimeout(resolve, 50)); assert.equal((await me(id)).balance, sum); };
    await setChannel(ADMIN); channel.members.delete(61);
    assert.equal((await me(51)).referral.link, 'https://t.me/shop_bot?start=r51');
    await begin(61, 'r51'); await begin(62, 'r62'); await begin(63, 'r999999999'); await begin(64, 'instagram'); await begin(52, 'r51'); await begin(61, 'instagram');
    const { sources } = await call(ADMIN, '/api/admin/growth'), from = code => sources.find(item => item.code === code).users;
    assert.deepEqual([from('dost'), from('instagram')], [1, 1]); // Nobody invites themselves or a known customer, and the first link stays.
    await me(61); await fund(61, 50_000); await me(61); await new Promise(resolve => setTimeout(resolve, 300)); assert.equal((await me(51)).balance, 2000); // Not in the channel yet, and nothing bought.
    channel.members.add(61); await Promise.all([1, 2, 3].map(() => me(61))); await balanceIs(51, 2200); assert.ok(await heard(51, 'obuna bo‘ldi'));
    const paid = await topup(61, 5000); assert.equal((await admin({ action: 'confirm', id: paid.id })).status, 200); await me(61); await new Promise(resolve => setTimeout(resolve, 300)); assert.equal((await me(51)).balance, 2200); // A top-up alone brings nothing.
    for (let i = 0; i < 2; i += 1) { const { order } = await stars(61, 'balance'); assert.equal((await admin({ action: 'complete', id: order.id })).status, 200); await balanceIs(51, 2500); } // Only the first one counts.
    assert.ok(await heard(51, 'birinchi xaridini')); channel.members.delete(61); await me(61); channel.members.add(61); await me(61);
    for (const id of [65, 66, 67]) { channel.members.add(id); await begin(id, 'r51'); }
    await Promise.all([65, 66, 67].map(me)); await balanceIs(51, 2700); await new Promise(resolve => setTimeout(resolve, 300)); // Two friends at most, also when they come at once.
    assert.deepEqual((({ invited, rewarded, earned }) => [invited, rewarded, earned])((await me(51)).referral), [4, 2, 700]);
    assert.deepEqual([(await grow({ action: 'source', code: 'aziza', name: 'Aziza blogi' })).status, (await grow({ action: 'source', code: 'aziza', name: 'Yana' })).status, (await grow({ action: 'source', code: 'r12', name: 'Soxta' })).status], [200, 409, 409]);
    await shop({ referralJoin: 0, referralBuy: 0 }); await setChannel(ADMIN, 'left');
  },
  async 'a message reaches everybody once, also through a restart'() {
    const send = async (fields, id = ADMIN) => { const form = new FormData(); for (const [name, value] of Object.entries(fields)) form.set(name, value); const response = await fetch(`${base}/api/admin/growth`, { method: 'POST', headers: { 'x-telegram-init-data': initData(id) }, body: form }); return { status: response.status, ...await response.json() }; };
    const got = text => sent.filter(m => m.body.text === text);
    assert.equal((await send({ text: 'x' }, 1)).status, 403); assert.equal((await send({ text: ' ' })).status, 400);
    assert.equal((await send({ text: 'x', photo: new Blob(['<html>'], { type: 'image/png' }) })).status, 400);
    const { id } = await send({ text: 'Bayram muborak', button: '1' });
    assert.deepEqual(got('Bayram muborak').map(m => m.body.chat_id), [ADMIN]);
    assert.equal(got('Bayram muborak')[0].body.reply_markup.inline_keyboard[0][0].web_app.url, 'https://wait.example.test');
    const { reach } = await call(ADMIN, '/api/admin/growth');
    assert.equal((await call(ADMIN, '/api/admin/growth', { action: 'send', id })).status, 200);
    assert.equal((await call(ADMIN, '/api/admin/growth', { action: 'send', id })).status, 409);
    for (let i = 0; i < 100 && got('Bayram muborak').length < 6; i += 1) await new Promise(resolve => setTimeout(resolve, 20));
    stopApp(); startApp(); await untilReady();
    for (let i = 0; i < 100 && (await call(ADMIN, '/api/admin/growth')).broadcasts.find(item => item.id === id).state !== 'done'; i += 1) await new Promise(resolve => setTimeout(resolve, 100));
    assert.ok(await heard(ADMIN, 'hammaga yuborildi'));
    const readers = got('Bayram muborak').slice(1).map(m => m.body.chat_id);
    assert.equal(new Set(readers).size, readers.length); assert.ok(readers.length >= reach - 1 && readers.length <= reach); // A restart may cost one message, never repeat one.
    const after = await call(ADMIN, '/api/admin/growth');
    assert.equal(after.broadcasts.find(item => item.id === id).state, 'done'); assert.equal(after.reach, reach - 1); // Customer 33 has blocked the bot.
    const picture = await send({ text: 'Rasmli', button: '0', photo: new Blob([Buffer.from('ffd8ffe000104a46494600010100', 'hex')], { type: 'image/jpeg' }) });
    assert.equal(picture.status, 200); assert.match(sent.filter(m => m.method === 'sendPhoto' && m.body.form).at(-1).body.form, /Rasmli/);
    // A video goes the same way: once as a file to the admin, then by its number to everybody.
    const mp4 = brand => new Blob([Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftyp${brand}`), Buffer.alloc(40)])], { type: 'video/mp4' });
    for (const video of [new Blob(['<html> not a film'], { type: 'video/mp4' }), mp4('qt  ')]) assert.equal((await send({ text: 'x', video })).status, 400);
    assert.equal((await send({ text: 'a'.repeat(1025), video: mp4('isom') })).status, 400);
    const film = await send({ text: 'Videoli', button: '1', video: mp4('isom'), width: '1080', height: '1920', seconds: '49', cover: new Blob([Buffer.from('ffd8ffe000104a46', 'hex')], { type: 'image/jpeg' }) });
    assert.equal(film.status, 200);
    const films = sent.filter(m => m.method === 'sendVideo'); assert.equal(films.length, 1);
    for (const part of [/Videoli/, /name="width"\r\n\r\n1080/, /name="height"\r\n\r\n1920/, /name="duration"\r\n\r\n49/, /name="thumbnail"; filename/, /name="reply_markup"/]) assert.match(films[0].body.form, part);
    assert.equal((await call(ADMIN, '/api/admin/growth', { action: 'send', id: film.id })).status, 200);
    for (let i = 0; i < 100 && (await call(ADMIN, '/api/admin/growth')).broadcasts.find(item => item.id === film.id).state !== 'done'; i += 1) await new Promise(resolve => setTimeout(resolve, 100));
    const viewers = sent.filter(m => m.method === 'sendVideo' && !m.body.form); assert.ok(viewers.length > 5); assert.equal(new Set(viewers.map(m => m.body.chat_id)).size, viewers.length);
    assert.ok(viewers.every(m => m.body.video === 'film' && m.body.caption === 'Videoli' && m.body.photo === undefined));
    assert.equal((await call(ADMIN, '/api/admin/growth')).broadcasts.find(item => item.id === film.id).video, true);
  },
  async 'monitoring adds up, for any day, and only for admins'() {
    const day = back => new Date(Date.now() + 5 * 3600_000 - back * 24 * 3600_000).toISOString().slice(0, 10);
    const stats = (from, to = from) => call(ADMIN, `/api/admin/stats?from=${from}&to=${to}`);
    for (const path of ['stats', 'health', 'audit']) assert.equal((await call(1, `/api/admin/${path}`)).status, 403);
    for (const [from, to] of [['2026-13-40'], ['x'], [day(0), day(1)], ['2026-01-01', '2026-12-31']]) assert.equal((await stats(from, to)).status, 400);
    const [today, yesterday, week] = await Promise.all([stats(day(0)), stats(day(1)), stats(day(6), day(0))]);
    assert.deepEqual([yesterday.now.stars, yesterday.now.gifts, yesterday.now.buyers], [150, 2, 3]);
    assert.equal(today.now.sales + yesterday.now.sales, week.now.sales);
    assert.equal(week.days.length, 7); assert.equal(week.days.reduce((sum, item) => sum + item.sales, 0), week.now.sales);
    assert.ok(Math.abs(week.days.reduce((sum, item) => sum + item.profit, 0) - week.now.profit) <= 4); // Each day is rounded to a whole so'm by itself.
    assert.equal(today.now.profit, today.now.sales - today.now.cost - today.now.cashback - today.now.bonuses);
    assert.ok(today.now.cost > 0 && today.now.guessed > 0 && today.starPrice > 0);
    assert.equal(today.happenings.filter(item => item.type === 'sold').length, today.now.orders);
    assert.ok(today.happenings.some(item => item.type === 'topup') && today.happenings.some(item => item.type === 'problem'));
    assert.equal(week.happenings.length, 0);
    assert.ok(today.funnel.visited > 5 && today.funnel.visited >= today.funnel.tried && today.funnel.bought > 0);
    assert.equal(today.now.visitors, today.funnel.visited);
    const { acts } = await call(ADMIN, '/api/admin/audit');
    assert.ok(acts.some(act => act.action === 'settings' && /autoDelivery: 0 → 1/.test(act.detail)));
    assert.ok(acts.some(act => act.action === 'complete' && act.admin === `@user${ADMIN}`));
    const { checks } = await call(ADMIN, '/api/admin/health?full=1'), state = name => checks.find(check => check.name === name).state;
    assert.deepEqual([state('Baza'), state('To‘lov kartasi'), state('TON hamyon'), state('Kutayotgan ishlar')], ['ok', 'ok', 'ok', 'warn']);
    assert.ok(['ok', 'warn'].includes(state('Sovg‘a akkaunti')));
  },
  async 'an invoice opened while the buyer decides is used once, and never without the money'() {
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
    const look = (id, quantity) => call(id, `/api/recipient?username=receiver&quantity=${quantity}`), opened = () => world.invoices.size;
    await me(20); await fund(20, 1_000_000); await me(91); await shop({ autoDelivery: 1, dailyStars: 100_000, minStars: 50 });
    await pause(1000);
    const before = opened(), paid = world.payments.length;
    for (const [id, quantity] of [[91, 55], [20, 10], [20, 0], [20, 'x'], [20, 1_000_001]]) await look(id, quantity);
    await pause(700); assert.equal(opened(), before); // Too poor, too few, no number, too many.
    await look(20, 55); await look(20, 55);
    for (let i = 0; i < 40 && opened() === before; i += 1) await pause(50);
    await pause(300); assert.equal(opened(), before + 1); assert.equal(world.payments.length, paid); // Opened once, nothing paid.
    const orders = [await buy(55), await buy(55)];
    for (const order of orders) await settled(order, 'done');
    assert.equal(opened(), before + 2); assert.equal(world.payments.length, paid + 2);
    assert.notEqual(world.payments.at(-1).id, world.payments.at(-2).id);
    // Somebody else's open invoice for another amount does not get mixed in.
    await look(20, 56); await pause(500); await settled(await buy(57), 'done'); assert.equal(paidFor(1), 57);
    for (const quantity of [58, 59, 60, 61, 62]) await look(20, quantity);
    await pause(700); assert.ok(opened() <= before + 6); // At most four a minute.
    // The second TON service is a help, not a condition.
    assert.ok(world.second > 0); world.secondDown = true;
    await settled(await buy(63), 'done'); assert.equal(paidFor(1), 63);
    world.secondDown = false; world.network = 'lose-reply';
    await settled(await buy(64), 'done'); assert.equal(world.payments.length, paid + 5); world.network = 'accept';
    await shop({ autoDelivery: 0 });
  },
  async 'buyers rate a delivered order once, and their words wait for the admin'() {
    const reviews = async () => (await call(1, '/api/config')).reviews, grow = (body, id = ADMIN) => call(id, '/api/admin/growth', body);
    const asked = id => sent.findLast(m => m.body.chat_id === id && m.body.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data?.startsWith('rate5:'));
    const deliver = async id => { await me(id); await fund(id, 50_000); const { order } = await stars(id, 'balance'); await admin({ action: 'complete', id: order.id }); await heard(id, 'yuborildi'); return order; };
    const write = (id, text) => hook({ message: { message_id: 1, date: now(), chat: { id, type: 'private' }, from: { id, username: `user${id}` }, text, reply_to_message: { from: { id: 1, is_bot: true }, text: '✍️ Istasangiz, shu xabarga' } } });
    assert.equal(await reviews(), null);
    const [first, second, third] = [await deliver(92), await deliver(93), await deliver(94)];
    assert.equal(asked(92).body.reply_markup.inline_keyboard[0].length, 5); assert.match(asked(92).body.text, /baholang/);
    const open = await call(92, '/api/orders', { kind: 'balance', amount: 10000 });
    await press(93, `rate5:${first.id}`); await press(92, `rate5:${open.order.id}`); await press(92, `rate6:${first.id}`); await press(92, `show:${first.id}`); // Another's order, a top-up, no such mark, not an admin.
    assert.equal((await grow()).reviews.length, 0);
    await press(92, `rate5:${first.id}`); await press(92, `rate1:${first.id}`); await press(93, `rate5:${second.id}`);
    assert.equal(await reviews(), null); // Two are too few.
    await press(94, `rate2:${third.id}`); assert.ok(await heard(ADMIN, 'Past baho', third.id));
    assert.deepEqual(await reviews(), { average: 4, count: 3, words: [] });
    await write(92, '  Juda   tez <b>keldi</b> '); assert.ok(await heard(ADMIN, 'Yangi fikr', 'Juda tez <b>keldi</b>'));
    assert.deepEqual((await reviews()).words, []); await write(92, 'Yana'); assert.ok(await heard(92, 'avval qabul qilingan'));
    await press(ADMIN, `show:${first.id}`);
    assert.deepEqual((await reviews()).words, [{ name: 'U92', stars: 5, text: 'Juda tez <b>keldi</b>' }]);
    assert.equal((await grow({ action: 'review', id: first.id, shown: false }, 92)).status, 403);
    assert.equal((await grow({ action: 'review', id: first.id, shown: false })).status, 200); assert.deepEqual((await reviews()).words, []);
    assert.equal((await grow({ action: 'review', id: second.id, shown: true })).status, 404); // Nothing was written.
    const count = () => sent.filter(m => m.body.chat_id === 92 && m.body.text?.includes('baholang')).length, asks = count();
    await deliver(92); await new Promise(resolve => setTimeout(resolve, 500)); assert.equal(count(), asks); // Not again within a week.
    await shop({ reviewsOn: 0 }); assert.equal(await reviews(), null); await deliver(95); await new Promise(resolve => setTimeout(resolve, 500)); assert.equal(asked(95), undefined);
    await shop({ reviewsOn: 1 });
  },
  async 'history keeps every kind of order and the money apart'() {
    await shop({ giftsOn: 1, gift15: 3000, channelRequired: 0, autoDelivery: 0, autoGift: 0, pricePerStar: 200 }); await me(197); await me(196);
    const paid = await topup(197, 40_000); await admin({ action: 'confirm', id: paid.id }); assert.equal(await statusOf(197, paid), 'completed'); await fund(197, 20_000); await fund(197, -1000);
    const got = await stars(197, 'balance', 60), back = await stars(197, 'balance', 50); assert.equal(got.status, 201);
    await admin({ action: 'complete', id: got.order.id }); await admin({ action: 'refund', id: back.order.id });
    const heart = await call(197, '/api/orders', { kind: 'gift', gift: giftIds.heart, method: 'balance', recipient: 'receiver', unitPrice: 3000 }); assert.equal(heart.status, 201); await admin({ action: 'complete', id: heart.order.id });
    for (let i = 0; i < 2; i += 1) await call(197, `/api/orders/${(await topup(197, 7000)).id}`, { action: 'cancel' });
    await topup(197, 9000);
    assert.equal((await call(1, '/api/admin/customers?top=all')).status, 403); // The ranking is the admin's own.
    for (const span of ['all', 'month', 'week', 'day']) {
      const { payers, total } = await call(ADMIN, `/api/admin/customers?top=${span}`), mine = payers.find(({ id }) => id === 197);
      assert.deepEqual([mine.paid, mine.times], [paid.paymentAmount, 1]); assert.deepEqual(payers.map(p => p.paid), payers.map(p => p.paid).sort((a, b) => b - a)); // Neither the money given by hand nor what was never paid.
      assert.deepEqual(total, { paid: payers.reduce((sum, payer) => sum + payer.paid, 0), people: payers.length });
    }
    const { orders, income, totals } = await me(197);
    assert.deepEqual(totals, { topup: 40_000, stars: 60, gifts: 1, rents: 0, premium: 0 }); // What was given back is not counted.
    assert.deepEqual(income.filter(({ type }) => type !== 'cashback').map(({ type, amount }) => [type, amount]), [['refund', 10_000], ['adjustment', -1000], ['adjustment', 20_000]]);
    assert.equal(orders.length, 7); assert.ok(orders.every(({ userId }) => userId === 197)); const other = await me(196); assert.deepEqual([other.orders, other.income], [[], []]);
    await press(197, 'show:orders'); const { text } = sent.filter(m => m.body.chat_id === 197).at(-1).body;
    assert.match(text, /Balans to‘ldirish[^]*To‘lov kutilmoqda[^]*⭐ Stars\n[^]*60 ⭐[^]*🎁 Sovg‘alar\n[^]*@receiver/); assert.doesNotMatch(text, /Bekor qilindi/);
  },
  async 'a top-up goes on to the purchase by itself, once, and never loses the money'() {
    const want = (id, amount, buy) => call(id, '/api/orders', { kind: 'balance', amount, buy }), bought = async id => (await me(id)).orders.filter(o => o.kind !== 'balance');
    const wish = { kind: 'stars', recipient: 'receiver', quantity: 50, unitPrice: 200 };
    await shop({ giftsOn: 1, gift15: 3000, channelRequired: 0, autoDelivery: 0, autoGift: 0, pricePerStar: 200 });
    for (const id of [170, 171, 172, 173, 174, 175]) await me(id);
    // At least 5 000, and as little as possible is taken off.
    assert.equal((await want(170, 4999)).status, 400);
    const { order: small } = await want(170, 5000), { order: next } = await want(171, 5000);
    assert.ok(small.paymentAmount >= 4990 && small.paymentAmount < 5000 && next.paymentAmount < 5000 && small.paymentAmount !== next.paymentAmount, `${small.paymentAmount} ${next.paymentAmount}`);
    assert.ok(Math.abs(small.paymentAmount - next.paymentAmount) > 1); // One digit wrong does not pay for the other.
    { const { order: over } = await want(170, 5001); assert.ok(over.paymentAmount < 5000 && ![small.paymentAmount, next.paymentAmount].includes(over.paymentAmount)); await call(170, `/api/orders/${over.id}`, { action: 'cancel' }); }
    assert.equal((await want(171, 5000, wish)).status, 400); // Not enough for it.
    assert.equal((await want(171, 10_000, { ...wish, unitPrice: 150 })).status, 409);
    // A gift for 3 000: 5 000 is paid, the rest stays. The notice comes three times.
    const heart = { kind: 'gift', gift: giftIds.heart, recipient: 'receiver', unitPrice: 3000 };
    assert.equal((await want(172, 5000, { ...heart, note: 'Kir: t.me/reklama' })).status, 400);
    const { order: first } = await want(172, 5000, { ...heart, note: 'Tug‘ilgan kuning bilan!' });
    assert.deepEqual(first.thenBuy, { label: '💝 Yurakcha', recipient: 'receiver', sendAt: null });
    assert.equal((await want(172, 5000, { ...heart, note: 'Tug‘ilgan kuning bilan!' })).order.id, first.id); // Pressed again: still one payment.
    await Promise.all([business(first.paymentAmount), business(first.paymentAmount), forward(ADMIN, first.paymentAmount)]);
    const made = await bought(172); assert.equal(made.length, 1); assert.deepEqual([made[0].status, made[0].note, (await me(172)).balance], ['paid', 'Tug‘ilgan kuning bilan!', 2000]);
    assert.equal((await me(172)).orders.find(o => o.id === first.id).thenOrder, made[0].id);
    assert.ok(await heard(172, 'yo‘lga chiqdi')); assert.ok(await heard(ADMIN, 'Sovg‘a yuborish kerak', 'Tug‘ilgan kuning', made[0].id));
    { const { order: exact } = await want(171, 10_250, wish); assert.equal(exact.total, 10_250); assert.ok(exact.paymentAmount >= 10_151 && exact.paymentAmount < 10_250); } // Not rounded up.
    // Confirmed by hand; cheaper by then is fine, dearer is not.
    await shop({ pricePerStar: 210 }); const { order: cheaper } = await want(173, 11_000, { ...wish, unitPrice: 210 }), { order: dearer } = await want(174, 11_000, { ...wish, unitPrice: 210 });
    await shop({ pricePerStar: 200 }); assert.equal((await admin({ action: 'confirm', id: cheaper.id })).status, 200); assert.deepEqual([(await bought(173))[0].total, (await me(173)).balance], [10_000, 1000]);
    await shop({ pricePerStar: 220 }); assert.equal((await admin({ action: 'confirm', id: dearer.id })).status, 200); assert.deepEqual([(await bought(174)).length, (await me(174)).balance], [0, 11_000]);
    assert.ok(await heard(174, 'Xarid o‘zi ketmadi', 'Narx yangilandi')); await shop({ pricePerStar: 200 });
    // Cancelled before the money came: only the balance grows.
    const { order: cancelled } = await want(175, 10_000, wish); await call(175, `/api/orders/${cancelled.id}`, { action: 'cancel' });
    assert.equal((await admin({ action: 'confirm', id: cancelled.id })).status, 200); assert.deepEqual([(await bought(175)).length, (await me(175)).balance], [0, 10_000]);
    // The words leave with the gift.
    await shop({ autoGift: 1 }); world.account.balance = 100; const given = world.account.given.length;
    const { order: last } = await want(175, 5000, { ...heart, note: 'Rahmat!' }); await business(last.paymentAmount);
    for (let i = 0; i < 100 && world.account.given.length === given; i += 1) await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(world.account.given.at(-1).note, 'Rahmat!');
    for (const id of [170, 171]) for (const open of (await me(id)).orders) await call(id, `/api/orders/${open.id}`, { action: 'cancel' });
    await admin({ action: 'refund', id: made[0].id }); await admin({ action: 'refund', id: (await bought(173))[0].id }); await shop({ giftsOn: 0, autoGift: 0, pricePerStar: 205 });
  },
  async 'a new gift is announced with a picture, once'() {
    await setChannel(ADMIN); await shop({ giftsOn: 1, giftNews: 1, channelRequired: 0 }); stopApp(); await sql('update starnex.gifts set announced_at = null'); startApp(); await untilReady(); await me(76);
    const before = catalog, news = id => sent.filter(m => m.body.chat_id === id && /Yangi sovg‘a sotuvda/.test(m.body.caption ?? '')), wait = async test => { for (let i = 0; i < 150 && !test(); i += 1) await new Promise(resolve => setTimeout(resolve, 100)); return test(); };
    await new Promise(resolve => setTimeout(resolve, 1500));
    catalog = [gift('5884084605446784134', '🧸', 50), ...before];
    assert.ok(await wait(() => news(76).length), 'no news'); assert.equal(news(76)[0].body.photo, 'big'); assert.match(news(76)[0].body.caption, /Yangi yil ayiqchasi![^]*10[^]000 so‘m/);
    assert.ok(sent.some(m => m.method === 'sendPhoto' && m.body.form?.includes('Yangi sovg‘a rasmi') && m.body.form.length > 20_000)); // A real picture was drawn.
    assert.ok(await wait(() => news(channel.id).length));
    // Another one on the same day waits for the admin, and the first is not told again.
    catalog = [gift('888', '🐰', 25), ...catalog]; await new Promise(resolve => setTimeout(resolve, 1500)); assert.equal(news(76).length, 1);
    assert.equal((await call(76, '/api/admin', { action: 'gift_news', gift: '888' })).status, 403);
    assert.equal((await admin({ action: 'gift_news', gift: '888' })).status, 200); assert.ok(await wait(() => news(76).length === 2)); assert.equal((await admin({ action: 'gift_news', gift: '888' })).status, 409);
    catalog = before; await new Promise(resolve => setTimeout(resolve, 1500)); await shop({ giftsOn: 0 }); await setChannel(ADMIN, 'left');
  },
  async 'a sale lowers the prices, is posted with a picture, keeps its word and ends by itself'() {
    const sale = (more, id = ADMIN) => call(id, '/api/admin', { action: 'sale', stars: 0, gifts: 0, premium: 0, days: 0, post: false, ...more }), config = async () => (await fetch(`${base}/api/config`)).json();
    const posts = id => sent.filter(m => m.body.chat_id === id && /chegirma!/.test(m.body.caption ?? '')), wait = async test => { for (let i = 0; i < 150 && !test(); i += 1) await new Promise(resolve => setTimeout(resolve, 100)); return test(); };
    const order = (unitPrice, more) => call(181, '/api/orders', { kind: 'stars', method: 'balance', recipient: 'receiver', quantity: 50, unitPrice, ...more });
    await me(181); await fund(181, 100_000); await setChannel(ADMIN); await shop({ pricePerStar: 200, giftsOn: 1, gift15: 3000, channelRequired: 0, autoDelivery: 0, autoGift: 0 });
    assert.equal((await sale({ stars: 10 }, 181)).status, 403); assert.equal((await sale({ stars: 51 })).status, 400);
    assert.equal((await sale({ stars: 10, gifts: 5, days: 3, post: true })).status, 200);
    const shown = await config(), heart = shown.gifts.find(item => item.id === giftIds.heart); assert.deepEqual([shown.pricePerStar, shown.starList, heart.price, heart.was, shown.sale.stars], [180, 200, 2850, 3000, 10]);
    assert.ok(await wait(() => posts(181).length && posts(channel.id).length)); assert.equal(posts(181)[0].body.photo, 'big'); assert.match(posts(181)[0].body.caption, /Stars −10%: 1 tasi 180 so‘m \(avval 200[^]*Sovg‘alar −5%: 2[^]850[^]*⏳ 3 kun davom etadi/);
    assert.equal((await order(200)).status, 409); const { order: cheap } = await order(180); assert.equal(cheap.total, 9000);
    // Dearer than the lowered price but not than the full one: the admin chose the sale, so the order still leaves.
    const { test } = await admin({ action: 'test_delivery' }), full = Math.ceil(test.cost / test.quantity * 1.05); await shop({ pricePerStar: full, autoDelivery: 1 });
    const low = (await config()).pricePerStar; assert.ok(low * 50 < test.cost); const { order: given } = await order(low);
    let state; for (let i = 0; i < 150 && state !== 'done'; i += 1) { state = (await me(181)).orders.find(o => o.id === given.id).delivery; await new Promise(resolve => setTimeout(resolve, 100)); } assert.equal(state, 'done');
    await shop({ pricePerStar: 200, autoDelivery: 0 });
    // The payment opened during the sale is worth what was promised, also after it.
    const { order: open } = await call(182, '/api/orders', { kind: 'balance', amount: 9000, buy: { kind: 'stars', recipient: 'receiver', quantity: 50, unitPrice: 180 } });
    await shop({ saleUntil: now() - 5 }); assert.deepEqual([(await config()).pricePerStar, (await config()).sale, (await config()).gifts.find(item => item.id === giftIds.heart).price], [200, null, 3000]);
    await business(open.paymentAmount); assert.deepEqual((await me(182)).orders.filter(o => o.kind === 'stars').map(o => o.total), [9000]);
    assert.equal((await sale({ stars: 10 })).status, 200); assert.equal((await config()).sale.until, 0); assert.equal((await sale({})).status, 200); assert.equal((await config()).sale, null);
    // One gift and one number of Stars only: everything else keeps its price.
    assert.equal((await sale({ items: { 'gifts:x y': 10 } })).status, 400); assert.equal((await sale({ items: { [`gifts:${giftIds.heart}`]: 20, 'stars:100': 10 }, days: 1, post: true })).status, 200);
    const single = await config(), priceOf = name => single.gifts.find(item => item.id === giftIds[name]); assert.deepEqual([single.pricePerStar, priceOf('heart').price, priceOf('heart').was, priceOf('rose').price, priceOf('rose').was], [200, 2400, 3000, 5000, undefined]);
    assert.equal((await order(180)).status, 409); assert.equal((await order(180, { quantity: 100 })).order.total, 18_000); assert.equal((await call(181, '/api/orders', { kind: 'gift', gift: giftIds.heart, method: 'balance', recipient: 'receiver', unitPrice: 2400 })).order.total, 2400);
    assert.ok(await wait(() => posts(181).length === 2)); assert.match(posts(181)[1].body.caption, /Yurakcha −20%: 2[^]400 so‘m \(avval 3[^]*100 Stars −10%: 18[^]000/);
    // One more thing in the running sale: its end stays, and a post tells only of the new thing, or is not made at all.
    const { until } = (await config()).sale, more = { [`gifts:${giftIds.heart}`]: 20, 'stars:100': 10, [`gifts:${giftIds.rose}`]: 10 }; assert.equal((await sale({ items: more, keep: true, post: true })).status, 200); assert.equal((await config()).sale.until, until);
    assert.ok(await wait(() => posts(181).length === 3)); assert.match(posts(181)[2].body.caption, /Atirgul −10%/); assert.doesNotMatch(posts(181)[2].body.caption, /Yurakcha|100 Stars/);
    assert.equal((await sale({ items: { ...more, 'stars:100': 5 }, keep: true, post: true })).status, 200); assert.equal((await sale({ items: more, keep: true })).status, 200); assert.equal((await sale({ items: more, days: 0 })).status, 200); assert.equal((await config()).sale.until, 0); // Without an end.
    await new Promise(resolve => setTimeout(resolve, 1000)); assert.equal(posts(181).length, 3); assert.equal((await sale({})).status, 200); assert.equal((await sale({ stars: 5, keep: true })).status, 409); assert.equal((await config()).sale, null);
    assert.equal(posts(181).length, 3);
    // For two people: everybody gets one thing, an open payment keeps its place, and the last one ends it for good.
    const second = () => new Promise(resolve => setTimeout(resolve, 1100)), buy = (id, unitPrice) => call(id, '/api/orders', { kind: 'stars', method: 'balance', recipient: 'receiver', quantity: 50, unitPrice });
    await second(); assert.equal((await sale({ stars: 10, limit: 2, post: true })).status, 200); assert.ok(await wait(() => posts(181).length === 4)); assert.match(posts(181)[3].body.caption, /Faqat birinchi 2 kishiga/);
    for (const id of [183, 184]) { await me(id); await fund(id, 50_000); }
    const places = async () => { const { sale } = await config(); return sale && [sale.limit, sale.left]; }; assert.deepEqual(await places(), [2, 2]);
    const { order: first } = await buy(181, 180); assert.equal(first.total, 9000); assert.deepEqual(await places(), [2, 1]); assert.equal((await sale({ stars: 10, limit: 2, keep: true })).status, 200); assert.deepEqual(await places(), [2, 1]); assert.equal((await me(181)).saleUsed, true);
    await hook({ message: { message_id: 1, date: now(), chat: { id: 184, type: 'private' }, from: { id: 184, first_name: 'U184', username: 'user184' }, text: '/start' } }); assert.ok(await wait(() => sent.some(m => m.body.chat_id === 184 && /Hozir chegirma bor: 1 ta qoldi/.test(m.body.caption ?? m.body.text ?? '')))); assert.equal((await buy(181, 180)).status, 409); assert.equal((await buy(181, 200)).order.total, 10_000);
    const { order: waiting } = await call(182, '/api/orders', { kind: 'balance', amount: 9000, buy: { kind: 'stars', recipient: 'receiver', quantity: 50, unitPrice: 180 } }); assert.equal(await places(), null); assert.equal((await buy(183, 180)).status, 409);
    await call(182, `/api/orders/${waiting.id}`, { action: 'cancel' }); assert.deepEqual(await places(), [2, 1]); assert.equal((await call(ADMIN, '/api/admin')).saleTaken, 1);
    const race = await Promise.all([183, 184].map(id => buy(id, 180))); assert.deepEqual(race.map(({ order }) => order?.total ?? 0).sort((a, b) => a - b), [0, 9000]);
    assert.deepEqual([await places(), (await config()).pricePerStar], [null, 200]); assert.ok(await wait(() => sent.some(m => m.body.chat_id === ADMIN && /2 kishi oldi, hammasi tugadi/.test(m.body.text ?? ''))));
    assert.equal((await admin({ action: 'refund', id: first.id })).ok, true); assert.equal(await places(), null);
    // Half a percent makes 200 of 205, in a payment that is open too, with its own sign in the picture.
    await shop({ pricePerStar: 205 }); for (const stars of [2.4, 0.1, 50.5, -0.5]) assert.equal((await sale({ stars })).status, 400);
    const before = posts(181).length; await second(); assert.equal((await sale({ stars: 2.5, items: { [`gifts:${giftIds.heart}`]: 7.5 }, limit: 5, post: true })).status, 200);
    const half = await config(); assert.deepEqual([half.pricePerStar, half.sale.stars, half.gifts.find(item => item.id === giftIds.heart).price], [200, 2.5, 2775]); assert.equal((await call(ADMIN, '/api/admin')).settings.saleStars, 2.5);
    assert.ok(await wait(() => posts(181).length === before + 1)); assert.match(posts(181).at(-1).body.caption, /Stars −2\.5%: 1 tasi 200 so‘m \(avval 205/); assert.equal(posts(181).at(-1).body.photo, 'big');
    const { order: halfOpen } = await call(182, '/api/orders', { kind: 'balance', amount: 10_000, buy: { kind: 'stars', recipient: 'receiver', quantity: 50, unitPrice: 200 } }); assert.ok(halfOpen); assert.deepEqual(await places(), [5, 4]);
    await business(halfOpen.paymentAmount); assert.equal((await me(182)).orders.find(o => o.kind === 'stars').total, 10_000); assert.equal((await sale({})).status, 200);
    await shop({ pricePerStar: 205, giftsOn: 0 }); await setChannel(ADMIN, 'left');
  },
  async 'a sale for one customer lowers only their prices, as often as the admin allowed'() {
    await shop({ pricePerStar: 200, giftsOn: 1, gift15: 3000, channelRequired: 0, autoDelivery: 0, autoGift: 0 }); for (const id of [201, 202]) { await me(id); await fund(id, 100_000); }
    const give = (more, id = ADMIN) => call(id, '/api/admin', { action: 'own_sale', userId: 201, stars: 0, gifts: 0, premium: 0, days: 3, uses: 1, tell: false, ...more }), own = async id => (await me(id)).own;
    const buy = (id, unitPrice) => call(id, '/api/orders', { kind: 'stars', method: 'balance', recipient: 'receiver', quantity: 50, unitPrice }), pay = (unitPrice = 180) => call(201, '/api/orders', { kind: 'balance', amount: 9000, buy: { kind: 'stars', recipient: 'receiver', quantity: 50, unitPrice } });
    assert.equal((await give({ stars: 10 }, 201)).status, 403); assert.equal((await give({ stars: 51 })).status, 400); assert.equal((await give({ stars: 10, userId: 4_000_000 })).status, 404);
    assert.equal((await give({ stars: 10, gifts: 20, tell: true })).told, true); assert.ok(await heard(201, 'Faqat siz uchun', 'Stars −10%', 'Sovg‘alar −20%', '1 ta xaridga', '3 kun davom etadi'));
    const mine = await own(201); assert.deepEqual([mine.stars, mine.gifts, mine.uses], [10, 20, 1]); assert.ok(Math.abs(mine.until - now() - 3 * 86400) < 30); assert.equal(await own(202), null);
    assert.equal((await (await fetch(`${base}/api/config`)).json()).sale, null); assert.equal((await buy(202, 180)).status, 409); assert.equal((await buy(201, 200)).status, 409);
    // One purchase, also when two are made at once; one that is given back returns its turn.
    const both = await Promise.all([buy(201, 180), buy(201, 180)]); assert.deepEqual(both.map(({ status }) => status).sort(), [201, 409]); const { order } = both.find(({ status }) => status === 201); assert.equal(order.total, 9000); assert.equal(await own(201), null);
    await admin({ action: 'refund', id: order.id }); assert.equal((await own(201)).uses, 1);
    // An open payment keeps the price after the sale is taken away, but not a second time.
    const { order: first } = await pay(), { order: second } = await call(201, '/api/orders', { kind: 'balance', amount: 9100, buy: { kind: 'stars', recipient: 'receiver', quantity: 50, unitPrice: 180 } }); assert.equal((await give({})).status, 200); assert.equal(await own(201), null); assert.equal((await buy(201, 180)).status, 409);
    await business(first.paymentAmount); await business(second.paymentAmount); const { orders } = await me(201), top = id => orders.find(o => o.id === id);
    assert.equal(orders.find(o => o.id === top(first.id).thenOrder).total, 9000); assert.equal(top(second.id).status, 'completed'); assert.equal(top(second.id).thenOrder, null); assert.match(top(second.id).thenNote, /Narx yangilandi/);
    // Beside a limited sale: the better price counts, and a personal one takes no place there.
    await give({ stars: 2.5 }); assert.equal((await own(201)).stars, 2.5);
    await give({ stars: 20, days: 0, uses: 0 }); assert.deepEqual([(await own(201)).until, (await own(201)).uses], [0, null]);
    await admin({ action: 'sale', stars: 10, gifts: 0, premium: 0, items: {}, days: 1, limit: 5, post: false }); assert.equal((await buy(201, 160)).order.total, 8000); assert.equal((await buy(201, 160)).status, 201);
    const { sale } = await (await fetch(`${base}/api/config`)).json(); assert.equal(sale.left, 5); assert.equal((await me(201)).saleUsed, false); assert.equal((await buy(202, 180)).order.total, 9000);
    await admin({ action: 'sale', stars: 0, gifts: 0, premium: 0, items: {}, days: 0, post: false }); assert.equal((await call(ADMIN, '/api/admin/customers?id=201')).own.stars, 20);
    await give({ gifts: 20, uses: 3 }); await shop({ pricePerStar: 205 });
  },
  async 'groups, notes, best sellers and the regular customers’ discount'() {
    await shop({ pricePerStar: 200, giftsOn: 1, gift15: 3000, channelRequired: 0, autoDelivery: 0, autoGift: 0 }); for (const id of [211, 212, 213]) await me(id);
    const buy = (id, unitPrice) => call(id, '/api/orders', { kind: 'stars', method: 'balance', recipient: 'receiver', quantity: 50, unitPrice }), own = async id => (await me(id)).own;
    const reach = async (audience, sale = 0) => { const { people, ...rest } = await call(ADMIN, `/api/admin/growth?audience=${audience}&sale=${sale}`); return { ...rest, ids: people?.map(person => person.id) }; };
    // A note is for the admin only.
    assert.equal((await call(211, '/api/admin', { action: 'note', userId: 211, text: 'x' })).status, 403); assert.equal((await admin({ action: 'note', userId: 211, text: 'Chek soxta edi' })).status, 200);
    assert.equal((await call(ADMIN, '/api/admin/customers?id=211')).customer.adminNote, 'Chek soxta edi'); assert.ok(!JSON.stringify(await me(211)).includes('soxta')); await admin({ action: 'note', userId: 211, text: '' }); assert.equal((await call(ADMIN, '/api/admin/customers?id=211')).customer.adminNote, null);
    // Regular customers: off until the admin switches it on, by card money only.
    await fund(213, 200_000); const { order } = await call(211, '/api/orders', { kind: 'balance', amount: 100_000 }); await business(order.paymentAmount); assert.equal((await me(211)).loyal, null); assert.equal((await buy(211, 196)).status, 409);
    await shop({ loyalOn: 1, loyalFrom1: 100_000, loyalOff1: 2, loyalFrom2: 500_000, loyalOff2: 4 }); assert.deepEqual((await me(213)).loyal, { percent: 0, next: { percent: 2, left: 100_000 } });
    const mine = (await me(211)).loyal; assert.equal(mine.percent, 2); assert.equal(mine.next.percent, 4); assert.ok((await call(ADMIN, '/api/admin/customers?loyal=1')).people[0] >= 1); assert.equal((await call(211, '/api/admin/customers?loyal=1')).status, 403);
    assert.equal((await buy(213, 196)).status, 409); const { order: cheap } = await buy(211, 196); assert.equal(cheap.total, 9800);
    // It is not added to a personal sale and takes no turn of it, also when the purchase is given back.
    await admin({ action: 'own_sale', userId: 211, stars: 2, gifts: 10, premium: 0, days: 3, uses: 1, tell: false }); const { order: second } = await buy(211, 196); assert.equal((await own(211)).uses, 1); await admin({ action: 'refund', id: second.id }); assert.equal((await own(211)).uses, 1);
    await admin({ action: 'own_sale', userId: 211, stars: 10, gifts: 0, premium: 0, days: 3, uses: 1, tell: false }); assert.equal((await buy(211, 180)).order.total, 9000); assert.equal(await own(211), null);
    // An open payment keeps the price when it is switched off meanwhile.
    const { order: open } = await call(211, '/api/orders', { kind: 'balance', amount: 9800, buy: { kind: 'stars', recipient: 'receiver', quantity: 50, unitPrice: 196 } }); await shop({ loyalOn: 0 }); await business(open.paymentAmount);
    const { orders } = await me(211); assert.equal(orders.find(o => o.id === orders.find(o => o.id === open.id).thenOrder).total, 9800); assert.equal((await buy(211, 196)).status, 409);
    // Groups.
    for (const wrong of ['asleep', 'asleep:0', 'nobody', 'all:1', "top:1'", 'constructor']) assert.equal((await reach(encodeURIComponent(wrong))).status, 400, wrong); assert.equal((await call(211, '/api/admin/growth?audience=all')).status, 403);
    await buy(213, 200);
    assert.ok((await reach('fresh')).ids.includes(212)); assert.ok(!(await reach('fresh')).ids.includes(211)); assert.ok((await reach('top:100000')).ids.includes(211)); assert.ok(!(await reach('top:100000')).ids.includes(213)); assert.ok((await reach('balance:150000')).ids.includes(213)); assert.ok(!(await reach('rent')).ids.includes(213));
    // A message with a sale: only the group hears it, whoever has a sale keeps their own, and the prices are there.
    await admin({ action: 'own_sale', userId: 213, stars: 15, gifts: 0, premium: 0, days: 0, uses: 0, tell: false });
    stopApp(); await sql(`update starnex.users set updated_at = now() - interval '500 days' where id in (211, 212, 213)`); startApp(); await untilReady();
    const asleep = await reach('asleep:300'); assert.equal(asleep.reach, 2); assert.deepEqual(asleep.ids.sort(), [211, 213]); // 212 has never bought anything.
    const send = async fields => { const form = new FormData(); for (const [name, value] of Object.entries(fields)) form.set(name, value); const response = await fetch(`${base}/api/admin/growth`, { method: 'POST', headers: { 'x-telegram-init-data': initData(ADMIN) }, body: form }); return { status: response.status, ...await response.json() }; }, sale = JSON.stringify({ stars: 5, gifts: 0, premium: 0, days: 3, uses: 1 });
    assert.equal((await send({ text: 'x', audience: 'nobody' })).status, 400); assert.equal((await send({ text: 'x', audience: 'all', sale: '{"stars":90}' })).status, 400); assert.equal((await send({ text: 'x', audience: 'all', sale: '{' })).status, 400);
    assert.equal((await reach('asleep:300', 1)).reach, 1); const { id } = await send({ text: 'Sizni sog‘indik', audience: 'asleep:300', sale }); assert.ok(await heard(ADMIN, 'Sizni sog‘indik', 'Stars −5%', '1 ta xaridga', '3 kun davom etadi')); assert.equal((await call(ADMIN, '/api/admin/customers?id=211')).own, null);
    assert.equal((await call(ADMIN, '/api/admin/growth', { action: 'send', id })).status, 200); assert.ok(await heard(211, 'Sizni sog‘indik', 'Stars −5%')); assert.ok(await heard(ADMIN, 'Kirmay qo‘yganlar, 300 kun', 'Yetdi: 1'));
    assert.deepEqual(sent.filter(m => m.body.text?.includes('Sizni sog‘indik')).map(m => m.body.chat_id), [ADMIN, 211]); assert.equal((await own(211)).stars, 5); assert.equal((await own(213)).stars, 15); assert.equal((await buy(211, 190)).order.total, 9500);
    const kept = (await call(ADMIN, '/api/admin/growth')).broadcasts.find(item => item.id === id); assert.deepEqual([kept.audience, kept.people, kept.sent], ['asleep:300', 1, 1]);
    // What sells.
    await admin({ action: 'complete', id: cheap.id }); const day = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10), { goods, now: sum } = await call(ADMIN, `/api/admin/stats?from=${day}&to=${day}`);
    assert.ok(goods.find(item => item.name === '⭐ 50 Stars').count >= 1); assert.equal(goods.reduce((all, item) => all + item.sales, 0), sum.sales); assert.equal(goods.reduce((all, item) => all + item.count, 0), sum.orders); assert.ok(goods.every(item => item.kind !== 'nft' || !/ kun$/.test(item.name)));
    await admin({ action: 'own_sale', userId: 213, stars: 0, gifts: 0, premium: 0, days: 0, uses: 0, tell: false }); await shop({ pricePerStar: 205 });
  },
  async 'whoever did not pay is asked once, and the admin hears when the profit shrinks'() {
    await me(ADMIN); await me(77); await me(78); const { order } = await call(77, '/api/orders', { kind: 'balance', amount: 5000 }); const { order: said } = await call(78, '/api/orders', { kind: 'balance', amount: 5000 });
    await shop({ autoDelivery: 1, premiumOn: 0, giftsOn: 0, cashbackPercent: 0 });
    const { test } = await admin({ action: 'test_delivery' }), star = test.cost / test.quantity, asked = id => sent.filter(m => m.body.chat_id === id && m.body.text?.includes('Yordam kerakmi')).length, alerts = text => sent.filter(m => m.body.chat_id === ADMIN && m.body.text?.includes(text)).length;
    await shop({ pricePerStar: Math.ceil(star * 1.01) }); stopApp();
    await sql(`update starnex.orders set expires_at = now() - interval '5 minutes' where id in ('${order.id}', '${said.id}')`); await sql(`update starnex.orders set claimed_at = now() where id = '${said.id}'`);
    startApp({ PROFIT_WATCH_MS: '1500' }); await untilReady();
    for (let i = 0; i < 60 && !asked(77); i += 1) await new Promise(resolve => setTimeout(resolve, 150)); for (let i = 0; i < 100 && !alerts('Foyda juda kamaydi'); i += 1) await new Promise(resolve => setTimeout(resolve, 150));
    await new Promise(resolve => setTimeout(resolve, 4000)); assert.deepEqual([asked(77), asked(78), alerts('Foyda juda kamaydi')], [1, 0, 1]);
    const { todo } = await call(ADMIN, '/api/admin'); assert.equal(todo.lowProfit, true); assert.ok(todo.checks >= 1);
    await shop({ pricePerStar: Math.ceil(star * 1.2) }); for (let i = 0; i < 60 && !alerts('Foyda yana joyida'); i += 1) await new Promise(resolve => setTimeout(resolve, 150)); assert.equal(alerts('Foyda yana joyida'), 1);
    // A sale lowers the profit as well, also on a single thing.
    const sale = (stars, items = {}) => admin({ action: 'sale', stars, gifts: 0, premium: 0, items, days: 1, post: false }), waited = async (text, times) => { for (let i = 0; i < 60 && alerts(text) < times; i += 1) await new Promise(resolve => setTimeout(resolve, 150)); assert.equal(alerts(text), times); };
    await sale(18); await waited('−18% chegirma bilan narxi', 1); await sale(0); await waited('Foyda yana joyida', 2); await sale(0, { 'stars:100': 18 }); await waited('100 talik to‘plamda', 1); await sale(0); await waited('Foyda yana joyida', 3);
    stopApp(); startApp(); await untilReady(); await shop({ pricePerStar: 205, autoDelivery: 0, cashbackPercent: 1 }); await admin({ action: 'reject', id: said.id });
    assert.equal(asked(77), 1); assert.equal((await call(77, '/api/config')).premiumAsk, true);
  },
  async 'a flood, a huge body, an old login or a foreign notice does no harm'() {
    const old = (id, hours) => { const params = new URLSearchParams({ auth_date: String(now() - hours * 3600), user: JSON.stringify({ id, first_name: 'Old' }) });
      params.set('hash', createHmac('sha256', createHmac('sha256', 'WebAppData').update(TOKEN).digest()).update([...params].map(([k, v]) => `${k}=${v}`).join('\n')).digest('hex')); return params.toString(); };
    assert.deepEqual([(await call(ADMIN, '/api/admin/audit', undefined, old(ADMIN, 7))).status, (await call(ADMIN, '/api/admin/audit', undefined, old(ADMIN, 9))).status], [200, 401]);
    assert.deepEqual([(await call(96, '/api/me', undefined, old(96, 9))).status, (await call(96, '/api/me', undefined, old(96, 25))).status], [200, 401]);
    // Nobody can take all the sums that a top-up may get.
    let made = 0, last;
    for (let i = 0; i < 14; i += 1) { last = await call(96, '/api/orders', { kind: 'balance', amount: 10000 }); if (last.status === 201) { made += 1; await call(96, `/api/orders/${last.order.id}`, { action: 'cancel' }); } }
    assert.equal(made, 12); assert.equal(last.status, 429); assert.ok((await topup(97, 10000)).id);
    // A body without an end, or one that claims to be small.
    const huge = await fetch(`${base}/api/telegram/auth`, { method: 'POST', duplex: 'half', body: new ReadableStream({ pull(stream) { if ((this.sent = (this.sent ?? 0) + 1) > 200) stream.close(); else stream.enqueue(new Uint8Array(65536).fill(32)); } }) }).then(r => r.status, () => 'cut');
    assert.ok([400, 'cut'].includes(huge)); assert.equal((await fetch(`${base}/health`)).status, 200);
    // The admin forwards what a buyer sent: a true notice, but about the buyer's own card.
    const order = await topup(98, 40000); await forward(ADMIN, order.paymentAmount);
    assert.equal((await me(98)).balance, 0); assert.ok(await heard(ADMIN, 'Shu summaga mos', 'o‘zingizning @HUMOcardbot'));
    await press(98, `paid:${order.id}`); assert.equal((await me(98)).balance, 0);
    await press(ADMIN, `paid:${order.id}`); await press(ADMIN, `paid:${order.id}`); assert.equal((await me(98)).balance, 40000);
    await business(order.paymentAmount); assert.equal((await me(98)).balance, 40000);
    // A flood is left without an answer, a bank notice in the middle of it is not.
    const answers = () => sent.filter(m => m.body.chat_id === 99).length, slow = await topup(99, 50000), before = answers();
    await Promise.all(Array.from({ length: 60 }, () => hook({ message: { message_id: 1, date: now(), chat: { id: 99, type: 'private' }, from: { id: 99 }, text: '/id' } })));
    assert.equal(answers() - before, 40); await business(slow.paymentAmount); assert.equal((await me(99)).balance, 50000);
    // Money given by hand and prices never change silently.
    await fund(97, 150_000); assert.ok(await heard(ADMIN, '150', 'qo‘shdi', 'ID 97'));
    const { settings } = await call(ADMIN, '/api/admin'); await shop({ pricePerStar: settings.pricePerStar + 1 }); assert.ok(await heard(ADMIN, '1 Star narxi')); await shop({ pricePerStar: settings.pricePerStar });
    const page = await fetch(`${base}/`); assert.equal(page.headers.get('x-content-type-options'), 'nosniff'); assert.equal(page.headers.get('x-powered-by'), null);
    if (databaseUrl) assert.match(page.headers.get('content-security-policy'), /frame-ancestors https:\/\/web\.telegram\.org/);
    let status = 200; for (let i = 0; i < 700 && status === 200; i += 20) status = Math.max(...await Promise.all(Array.from({ length: 20 }, () => call(100, '/api/leaderboard').then(r => r.status))));
    assert.equal(status, 429); assert.equal((await me(97)).status, 200);
  },
  async 'NFT rentals go only to the buyer’s own profile, are paid once, and give the money back when they fail'() {
    const pepe = 'EQBG-g6ahkAUGWpefWbx-D_9sQ8oWbvy6puuq78U2c4NUDFS', tama = 'EQA_kx2WOydXWzYUYO1DP80aHl4yhlLGYhxjPAtRPNjMgfYM', address = n => `0:${String(n).repeat(64)}`, fresh = `0:${'f'.repeat(64)}`, many = `0:${'e'.repeat(64)}`, day = 86400;
    const item = (n, collection, name, ton, more) => ({ nft_address: address(n), collection, nft_name: name, min_duration: day, max_duration: 90 * day, price_per_day: String(Math.round(ton * 1e9)), is_sellable_during_rent: false, ...more });
    const gone = new Set(); // Rented here before, so the market no longer offers them.
    const stock = () => { market.items = [item(1, pepe, 'Plush Pepe #1719', 2.5), item(2, pepe, 'Plush Pepe #7', 9), item(3, tama, 'Tama Gadget #1', 0.005, { is_sellable_during_rent: true }), item(4, tama, 'Tama Gadget #24612', 0.01, { max_duration: 25 * day }), item(5, tama, 'Tama Gadget #5', 0.02), item(6, tama, 'Tama Gadget #6', 0.03, { listed_at: Math.floor(Date.now() / 1000) - 25 * 3600 }), item(7, fresh, 'New Thing #3', 0.05, { attributes: [{ trait_type: 'Model', value: 'Gold' }, { trait_type: 'Backdrop', value: 'Black' }] }),
      item(9, tama, 'Tama Gadget #9', 0.001, { listed_at: Math.floor(Date.now() / 1000) - 23 * 3600 }), // Too new: it might not reach a profile today.
      ...Array.from({ length: 250 }, (_, i) => ({ ...item(8, many, `Lol Pop #${i + 1}`, 1 + i / 100), nft_address: `0:${String(i).padStart(64, 'a')}` }))].filter(({ nft_address }) => !gone.has(nft_address)); };
    const page = (id, query = '') => call(id, `/api/rent?${query}`), names = async query => (await page(ADMIN, query)).items.map(({ name }) => name), list = async id => (await page(id)).items, link = (id, action = 'link') => call(id, '/api/rent', { action });
    const order = (id, n, days, unitPrice, requestId) => call(id, '/api/orders', { kind: 'nft', nft: address(n), days, method: 'balance', unitPrice, requestId });
    const reach = async (id, made, state) => { let found; for (const end = Date.now() + 30_000; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 150))) { found = (await me(id)).orders.find(o => o.id === made.id); if (found.delivery === state) return found; } assert.fail(`rental is ${found.delivery}, expected ${state}`); };
    const relist = async () => { stock(); await new Promise(resolve => setTimeout(resolve, 1900)); await list(ADMIN); await new Promise(resolve => setTimeout(resolve, 400)); };
    Object.assign(world, { network: 'accept', drops: 0, rate: 8000, balance: 500_000_000_000n, secondDown: false, down: false }); stock();
    await setChannel(ADMIN); await shop({ channelRequired: 0, channelPosts: 1, autoDelivery: 0, tonRate: 0, cashbackPercent: 1 });
    // Hidden from customers at first. Every kind that the market has, also a new one; nothing that may be sold meanwhile.
    assert.deepEqual(await list(120), []);
    const { items, terms, total, kinds, open } = await page(ADMIN); assert.equal(open, true); assert.equal(items.length, 30); assert.equal(total, 106); assert.equal(kinds.length, 4);
    assert.deepEqual(items.slice(0, 5).map(({ name }) => name), ['Plush Pepe #1719', 'Tama Gadget #24612', 'New Thing #3', 'Lol Pop #1', 'Plush Pepe #7']);
    // From one day to as many as the owner, the shop's limit or the buyer's money allows; the cashback and a dearer TON are in the price.
    const cost = (n, days) => rentPrice(items[n].perDay, days, terms); assert.deepEqual([cost(1, 1), cost(1, 10), cost(0, 1), cost(0, 5)], [1200, 2900, 24_300, 117_200]);
    assert.equal(longestRent(items[1], terms), 25); assert.equal(longestRent(items[0], terms), 90); assert.equal(longestRent(items[0], terms, 500_000), 21); assert.equal(longestRent(items[0], terms, 24_000), 0);
    assert.ok(cost(0, 21) <= 500_000 && cost(0, 22) > 500_000);
    for (const perDay of [1e6, 1e7, 3e8, 2.5e9, 4e10]) for (const days of [1, 2, 7, 30, 90]) { const price = rentPrice(perDay, days, terms); assert.ok(price * 0.99 >= (perDay / 1e9 * days + 0.066) * 8000 + 100 * days, `${perDay} for ${days} days`); }
    assert.equal(rentPrice(1e7, 1, { ...terms, rate: 40_000, fee: 2640 }) > 3000, true);
    // The card names the rent alone: the network's fee is the same for any days and never leaves a free rental.
    assert.equal(rentFee(terms), 1000); assert.equal(cost(1, 1) - rentFee(terms), 200);
    for (const cashback of [0, 1, 5]) for (const fee of [550, 1000, 2640]) { const some = { ...terms, fee, cashback, daily: 0, percent: 0 }; assert.ok(rentPrice(1e5, 1, some) > rentFee(some)); }
    // Filters, sorting and the pages, further than the first hundred once somebody looks into a kind.
    assert.deepEqual((await names('sort=cheap')).slice(0, 3), ['Tama Gadget #24612', 'Tama Gadget #5', 'Tama Gadget #6']); assert.equal((await names('sort=dear'))[0], 'Plush Pepe #7');
    assert.deepEqual(await names('backdrop=Black'), ['New Thing #3']); assert.deepEqual(await names('q=%2324612'), ['Tama Gadget #24612']); assert.deepEqual(await names('band=a'), ['Tama Gadget #24612', 'New Thing #3', 'Tama Gadget #5', 'Tama Gadget #6']);
    assert.equal((await page(ADMIN, 'kind=Lol+Pop')).total, 250); assert.equal((await names('kind=Lol+Pop&page=8')).length, 10); assert.deepEqual((await page(ADMIN, 'kind=New+Thing')).models, ['Gold']); assert.deepEqual(await names('kind=New+Thing&model=Red'), []);
    assert.equal((await page(ADMIN, `id=${encodeURIComponent(address(5))}`)).one.name, 'Tama Gadget #5');
    { const { cheapest, kinds } = (await admin({ action: 'test_rent' })).test; assert.equal(cheapest.price, 1200); assert.equal(kinds, 4); }
    for (const id of [120, 121, ADMIN]) await me(id);
    await fund(120, 500_000); await fund(121, 500_000); await fund(ADMIN, 10_000);
    assert.equal((await order(120, 4, 10, 2900)).status, 409);
    // Only the buyer's own account counts.
    assert.match((await link(ADMIN)).link, /\/ulash\.html#%2Foauth%3Ftoken%3D900$/); assert.equal((await order(ADMIN, 4, 10, 2900)).status, 409);
    market.links.get(String(ADMIN)).telegram = { id: 777, username: 'friend' };
    const wrong = await link(ADMIN, 'look'); assert.equal(wrong.status, 403); assert.match(wrong.error, /o‘z profilingizga/); assert.equal(market.links.has(String(ADMIN)), false);
    // The link comes into the chat too, once.
    const letters = () => sent.filter(m => m.body.chat_id === ADMIN && m.body.text?.includes('NFT profilingizga')).length, had = letters();
    await link(ADMIN); await link(ADMIN); assert.ok(await heard(ADMIN, 'NFT profilingizga')); assert.ok(letters() <= had + 1);
    market.links.get(String(ADMIN)).telegram = { id: ADMIN, username: '' }; assert.equal((await link(ADMIN, 'look')).ready, true);
    const paid = world.payments.length, posts = () => sent.filter(m => m.body.chat_id === channel.id && m.body.text?.includes('Tama Gadget')).length;
    const trial = await order(ADMIN, 4, 10, 2900); assert.equal(trial.status, 201); await reach(ADMIN, trial.order, 'done');
    assert.equal(world.payments.at(-1).amount, 200_000_000n); assert.deepEqual(market.shown.at(-1), { nft: address(4), to: ADMIN });
    assert.ok(await heard(ADMIN, 'Tama Gadget #24612, 10 kun', 'profilingizga chiqdi', 'gacha turadi')); assert.equal(posts(), 0); // Not a sale yet.
    // On sale for everybody: a lost answer pays nothing twice, and nobody else gets the same gift.
    await shop({ rentOn: 2 }); gone.add(address(4)); await relist();
    assert.equal((await list(120)).length, 30); await link(120); await link(121); for (const id of [120, 121]) market.links.get(String(id)).telegram = { id };
    assert.equal((await order(120, 1, 5, 100_000)).status, 409); assert.equal((await order(120, 1, 91, 2_999_000)).status, 409); assert.equal((await order(120, 1, 22, 999_000)).status, 409);
    const requestId = crypto.randomUUID(), pepeOrder = await order(120, 1, 5, 117_200, requestId);
    assert.equal(pepeOrder.status, 201); assert.equal((await order(120, 1, 5, 117_200, requestId)).order.id, pepeOrder.order.id); assert.equal((await order(121, 1, 5, 117_200)).status, 409);
    const done = await reach(120, pepeOrder.order, 'done'); assert.ok(Math.abs(Date.parse(done.rentEndsAt) - Date.now() - 5 * day * 1000) < 60_000);
    assert.equal((await me(120)).balance, 500_000 - 117_200 + 1172); assert.equal(world.payments.length, paid + 2);
    assert.ok(await heard(channel.id, 'Plush Pepe #1719, 5 kun', '117')); assert.equal(sent.some(m => m.body.chat_id === channel.id && m.body.text?.includes('user120')), false);
    // More days: the admin tries it first, then customers may. Only the renter, only while it runs, and paid once.
    const more = (id, made) => call(id, `/api/rent?extend=${made.id}`), extend = (id, made, days, unitPrice, requestId) => call(id, '/api/orders', { kind: 'nft', nft: made.gift, days, method: 'balance', unitPrice, extend: made.id, requestId });
    const latest = async (id, made) => (await me(id)).orders.find(o => o.id === made.id), spent = world.payments.length, displays = market.shown.length;
    assert.equal((await me(120)).extending, false); assert.equal((await more(120, pepeOrder.order)).status, 503); assert.equal((await extend(120, pepeOrder.order, 1, 24_300)).status, 409);
    assert.equal((await me(ADMIN)).extending, true); const offer = await more(ADMIN, trial.order); assert.deepEqual([offer.item.from, offer.item.to, offer.item.name], [1, 20, 'Tama Gadget #24612']);
    assert.equal((await extend(ADMIN, trial.order, 21, 9000)).status, 409);
    const again3 = crypto.randomUUID(), longer = await extend(ADMIN, trial.order, 3, 1600, again3); assert.equal(longer.status, 201); assert.equal((await extend(ADMIN, trial.order, 3, 1600, again3)).order.id, longer.order.id);
    const grown = await reach(ADMIN, longer.order, 'done'); assert.ok(Math.abs(Date.parse(grown.rentEndsAt) - Date.parse(offer.endsAt) - 3 * day * 1000) < 5000);
    assert.equal(world.payments.length, spent + 1); assert.equal(market.shown.length, displays); assert.ok(await heard(ADMIN, 'yana 3 kun', 'qo‘shildi'));
    assert.equal((await latest(ADMIN, trial.order)).extendable, false); assert.equal(grown.extendable, true); assert.equal((await more(ADMIN, trial.order)).status, 409);
    assert.equal((await me(120)).extending, true); assert.equal((await more(121, pepeOrder.order)).status, 409); assert.equal((await extend(121, pepeOrder.order, 1, 24_300)).status, 409);
    // The market refuses after the payment was taken: the money comes back and the rental runs on.
    { const had = (await me(120)).balance; market.trouble = 'late'; market.until = market.pays + 1; const refused = await extend(120, pepeOrder.order, 1, 24_300); assert.equal(refused.status, 201);
      assert.equal((await reach(120, refused.order, 'failed')).status, 'refunded'); assert.equal((await me(120)).balance, had); assert.ok(await heard(120, 'ijara uzaytirilmadi')); market.trouble = null; }
    const second = await extend(120, pepeOrder.order, 2, 47_500); assert.equal(second.status, 201); await reach(120, second.order, 'done'); assert.equal(world.payments.length, spent + 2);
    // The gift is gone, the market asks too much or the wallet cannot pay: the buyer hears so before any money is taken.
    const before = (await me(121)).balance, made = (await me(121)).orders.length;
    for (const [spoil, words] of [[() => { market.trouble = 'gone'; }, 'olib qo‘yishdi'], [() => { market.trouble = 'greedy'; }, 'olib qo‘yishdi'], [() => { world.balance = 100_000_000n; }, 'zaxirasi']]) {
      gone.add(address(1)); await relist(); spoil(); const refused = await order(121, 5, 10, 3700); assert.equal(refused.status, 409); assert.ok(refused.error.includes(words), refused.error);
      assert.equal((await me(121)).orders.length, made); assert.equal((await me(121)).balance, before); market.trouble = null; world.balance = 500_000_000_000n;
    }
    // Somebody was faster by a second, after the payment: the money comes back by itself.
    await relist(); market.trouble = 'late'; market.until = market.pays + 1; const slow = await order(121, 5, 10, 3700); assert.equal(slow.status, 201);
    assert.equal((await reach(121, slow.order, 'failed')).status, 'refunded'); assert.equal((await me(121)).balance, before);
    assert.ok(told(121, 'balansingizga qaytarildi')); assert.equal(world.payments.length, paid + 4); market.trouble = null;
    // Rented, but the profile refuses it: shown later without paying again. Nobody else can ask for that.
    await relist(); market.refuse = [400, 'Telegram session expired. Connect Telegram again.'];
    const late = await order(121, 5, 10, 3700); const stuck = await reach(121, late.order, 'failed'); assert.equal(stuck.status, 'paid'); assert.ok(stuck.rentEndsAt); assert.ok(await heard(121, 'Profilga chiqarish'));
    market.refuse = null; const again = id => call(id, '/api/rent', { action: 'show', order: late.order.id });
    assert.equal((await again(120)).status, 404); assert.equal((await again(121)).status, 200); await reach(121, late.order, 'done'); assert.equal(world.payments.length, paid + 5); assert.equal(market.shown.at(-1).to, 121);
    // Paid, but the market knows nothing: the admin has to look, rentals stop, and a restart pays nothing more.
    gone.add(address(5)); await relist(); market.trouble = 'silent'; market.rented = [];
    const lost = await order(121, 6, 10, 4500); await reach(121, lost.order, 'review'); assert.ok(await heard(ADMIN, 'NFT ijara to‘xtatildi'));
    assert.equal(world.payments.length, paid + 6); assert.equal((await call(ADMIN, '/api/admin')).settings.rentOn, 0); assert.deepEqual(await list(120), []);
    // While the server is down, the last day of one rental begins: its renter hears so once, and those of longer ones do not.
    stopApp(); await new Promise(resolve => setTimeout(resolve, 1500)); await sql(`update starnex.rentals set ends_at = now() + interval '23 hours' where order_id = '${second.order.id}'`); await sql(`update starnex.rentals set ends_at = now() + interval '22 hours' where order_id = '${pepeOrder.order.id}'`);
    startApp(); await untilReady(); await new Promise(resolve => setTimeout(resolve, 2000));
    const reminders = id => sent.filter(m => m.body.chat_id === id && m.body.text?.includes('ijarasi') && m.body.text.includes('tugaydi')).length;
    assert.ok(await heard(120, 'Plush Pepe #1719 ijarasi', 'tugaydi')); assert.deepEqual([reminders(120), reminders(121), reminders(ADMIN)], [1, 0, 0]);
    assert.equal(world.payments.length, paid + 6); await admin({ action: 'refund', id: lost.order.id }); assert.equal((await me(121)).orders.find(o => o.id === lost.order.id).status, 'refunded');
    // Paid for more days, but the end has not moved by as many: the admin has to look, and nothing is paid again.
    await shop({ rentOn: 2 }); market.rented = [{ nft_address: address(1), nft_name: 'Plush Pepe #1719', price_per_day: '2500000000', extend_duration: 9 * day, end_time: Math.floor(Date.now() / 1000) + 2 * day }]; market.trouble = 'short';
    const less = await extend(120, second.order, 2, 47_500); assert.equal(less.status, 201); await reach(120, less.order, 'review'); assert.ok(await heard(ADMIN, 'kutilgandek uzaymadi')); assert.equal(world.payments.length, paid + 7);
    await admin({ action: 'refund', id: less.order.id });
    market.trouble = null; await shop({ channelRequired: 1 });
  },
  async 'the admin sees when a customer came in'() {
    const card = async () => call(ADMIN, '/api/admin/customers?id=77001'), began = Date.now();
    await me(77001); await me(77001);
    const first = await card(); assert.equal(first.entries.length, 1); assert.ok(Math.abs(new Date(first.entries[0]) - began) < 60_000); assert.deepEqual(first.days, []); assert.equal(first.customer.timed, true);
    assert.ok(!('entries' in await me(77001)));
    // After a break it is a new visit; money from the admin is none. Days from before the hours were kept stay in the list.
    stopApp(); await new Promise(resolve => setTimeout(resolve, 1500));
    await sql(`update starnex.entries set at = at - interval '2 hours', last_at = last_at - interval '40 minutes' where user_id = 77001`);
    await sql(`insert into starnex.visits(day, user_id) values ('2026-12-28', 77001)`); startApp(); await untilReady();
    const old = (await card()).customer.seenAt;
    await call(ADMIN, '/api/admin', { action: 'adjust', userId: 77001, amount: 1000, note: '', requestId: crypto.randomUUID() }); assert.equal((await card()).customer.seenAt, old);
    await me(77001); const later = await card(); assert.equal(later.entries.length, 2); assert.equal(later.customer.seenAt, later.entries[0]); assert.deepEqual(later.days, ['28.12.2026']);
    assert.equal((await call(ADMIN, '/api/admin/customers')).customers[0].id, 77001);
    // A restart in the middle of a visit does not make another one.
    stopApp(); await new Promise(resolve => setTimeout(resolve, 1500)); startApp(); await untilReady(); await me(77001); assert.equal((await card()).entries.length, 2);
  },
};

let failed = 0;
try {
  await untilReady();
  // ONLY=gifts runs just the tests with that word in their name; ONLY="gifts|rent" either.
  for (const [name, test] of Object.entries(tests).filter(([name]) => new RegExp(process.env.ONLY ?? '').test(name))) {
    try { await test(); console.log(`ok   ${name}`); } catch (error) { failed += 1; console.log(`FAIL ${name}\n${error.stack}`); }
  }
  if (process.env.KEEP_OPEN) { await setChannel(ADMIN); console.log(`Open at ${base}\ncustomer: ${initData(1)}\nadmin: ${initData(ADMIN)}`); await new Promise(() => {}); }
} catch (error) { failed += 1; console.log(error); } finally {
  if (failed) console.log(log.slice(-6000));
  stopApp(); closeWorld();
  telegram.close(); telegram.closeAllConnections();
  await new Promise(resolve => setTimeout(resolve, 500));
  try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* still locked on Windows */ }
}
process.exit(failed ? 1 : 0);
