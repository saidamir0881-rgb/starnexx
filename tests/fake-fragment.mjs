// A pretend fragment.com and TON network, so that automatic delivery can be tested without money.
import { createServer } from 'node:http';
import { Address, beginCell, Cell, Dictionary, loadMessage, loadMessageRelaxed, storeMessage, storeTransaction } from '@ton/core';
import { WalletContractV5R1 } from '@ton/ton';

// The public BIP39 example phrase, with the TON key that Tonkeeper's own tests expect for it.
const words = `${'abandon '.repeat(11)}about`;
export const walletAddress = WalletContractV5R1.create({ workchain: 0, publicKey: Buffer.from('7952e94118f34607c75e23258dd9220d66ccac5a3ee074125c25068e8107bfbf', 'hex') }).address.toString({ bounceable: false });
const FRAGMENT_WALLET = Address.parse('0:852443f8599fe6a5da34fe43049ac4e0beb3071bb2bfb56635ea9421287c283a');
/** `network`: accept, lose-reply (accepted, but answers an error), drop (never arrives), swallow (used up without a trace). */
export const world = { network: 'accept', drops: 0, balance: 100_000_000_000n, seqno: 0, second: 0, secondDown: false, lifetime: 300, confirms: true, down: false, searches: 0, rate: 8000, loggedIn: true, payments: [], sends: 0, /** Who has Telegram Premium. */ premium: new Set(['crown']), transactions: [], invoices: new Map(), used: new Set(),
  /** The account that gives gifts. `trouble`: lose-reply (paid, but answers an error), down (never arrives), expired (paid, answer lost, then the form is gone), vanish (lost without a trace). */
  account: { balance: 0, username: 'giftshop', given: [], forms: new Map(), trouble: null, refuse: null, arrives: true } };
/** The rental market. `trouble`: gone (somebody else has it), late (the same, after `until` answers), greedy (asks too much), silent (paid, but it never shows up), short (more days were paid for than came). `refuse`: what display answers, [status, text]. */
export const market = { items: [], links: new Map(), rented: [], shown: [], pays: 0, trouble: null, refuse: null, token: 'market-token' };
const giftPrices = { '5170145012310081615': 15, '5168103777563050263': 25, '5868290979907241513': 50, '5168043875654172773': 100 };
const tonFor = quantity => BigInt(quantity) * 20_000_000n; // 0.02 TON per Star

function accept(boc) {
  const message = loadMessage(Cell.fromBase64(boc).beginParse());
  const id = message.body.hash().toString('hex');
  const body = message.body.beginParse();
  body.skip(64); // signature kind and wallet id
  const validUntil = body.loadUint(32), seqno = body.loadUint(32);
  // The real wallet contract refuses these too.
  if (world.used.has(id) || seqno !== world.seqno || validUntil <= Date.now() / 1000) return;
  world.used.add(id); world.seqno += 1;
  if (world.network === 'swallow') return;
  // The invoice that this message really pays: another one may have been opened since.
  const bodies = cell => { let body; try { body = loadMessageRelaxed(cell.beginParse()).body.hash().toString('hex'); } catch { /* another kind of cell */ } return [body, ...cell.refs.flatMap(bodies)]; };
  const paid = bodies(message.body);
  const invoice = [...world.invoices.values()].find(({ payload }) => paid.includes(payload.hash().toString('hex')));
  world.payments.push(invoice); world.balance -= invoice.amount;
  if (invoice.nft && market.trouble !== 'silent') { const rented = market.rented.find(item => item.nft_address === invoice.nft && invoice.more); if (rented) { rented.end_time += market.trouble === 'short' ? 60 : invoice.duration; rented.extend_duration -= invoice.duration; } else market.rented.push({ nft_address: invoice.nft, nft_name: invoice.name, price_per_day: invoice.perDay, extend_duration: 20 * 86400, end_time: Math.floor(Date.now() / 1000) + invoice.duration }); market.items = market.items.filter(item => item.nft_address !== invoice.nft); }
  if (invoice.recipient === world.account.username && world.account.arrives) world.account.balance += invoice.quantity;
  const wallet = message.info.dest;
  const out = { info: { type: 'internal', ihrDisabled: true, bounce: false, bounced: false, src: wallet, dest: FRAGMENT_WALLET, value: { coins: invoice.amount }, ihrFee: 0n, forwardFee: 0n, createdLt: 2n, createdAt: 1 }, body: invoice.payload };
  const transaction = {
    address: BigInt(`0x${wallet.hash.toString('hex')}`), lt: BigInt(world.seqno), prevTransactionHash: 0n, prevTransactionLt: 0n, now: Math.floor(Date.now() / 1000), outMessagesCount: 1,
    oldStatus: 'active', endStatus: 'active', inMessage: message, totalFees: { coins: 0n }, stateUpdate: { oldHash: Buffer.alloc(32), newHash: Buffer.alloc(32) },
    description: { type: 'generic', creditFirst: false, computePhase: { type: 'skipped', reason: 'no-state' }, aborted: false, destroyed: false },
  };
  world.transactions.unshift({ transaction, out });
}

const serialize = ({ transaction, out }) => beginCell().store(storeTransaction({ ...transaction, outMessages: withMessages([out]) })).endCell().toBoc().toString('base64');
function withMessages(messages) {
  const map = Dictionary.empty(Dictionary.Keys.Uint(15), { serialize: (message, builder) => builder.storeRef(beginCell().store(storeMessage(message))), parse: slice => loadMessage(slice.loadRef().beginParse()) });
  messages.forEach((message, index) => map.set(index, message));
  return map;
}

// Like the real site: the page hands out a session cookie, and its API hash works only together with that cookie.
let visits = 0;
function fragment(url, form, request, response) {
  if (world.down) throw new Error('down');
  const session = request.headers.cookie?.match(/stel_ssid=([^;]+)/)?.[1];
  if (url === '/premium/gift') return [[12, '39<span class="mini-frac">.70</span>'], [6, '21<span class="mini-frac">.90</span>'], [3, '16']].map(([months, ton]) => `<input type="radio" class="radio" name="months" value="${months}"><div class="tm-value icon-before icon-ton">${ton}</div>`).join('');
  if (url === '/stars/buy') {
    const ssid = session || `a${++visits}`;
    if (!session) response.setHeader('set-cookie', `stel_ssid=${ssid}; path=/; secure; HttpOnly`);
    return `ajInit({"apiUrl":"\\/api?hash=${ssid}"});{"logged_in":${world.loggedIn}}`;
  }
  if (!session || new URL(request.url, 'http://x').searchParams.get('hash') !== session) return { error: 'Bad request' };
  const recipient = form.get('recipient') || form.get('query'), method = form.get('method');
  if (method === 'searchStarsRecipient') {
    world.searches += 1;
    if (recipient === 'nobody') return { error: 'No Telegram users found.' };
    if (recipient === 'somechannel') return { error: 'Please enter a username assigned to a user.' };
    return { ok: true, found: { recipient, name: recipient === 'dilnoza' ? 'Dilnoza &quot;D&quot; &#39;90' : recipient, photo: '<img src="https://cdn.example/photo.jpg?a=1&amp;b=2" />' } };
  }
  if (method === 'searchPremiumGiftRecipient') {
    if (recipient === 'nobody') return { error: 'No Telegram users found.' };
    if (world.premium.has(recipient)) return { error: 'This account is already subscribed to Telegram Premium.' };
    return { ok: true, found: { recipient, name: recipient } };
  }
  if (method === 'initGiftPremiumRequest') {
    const id = `req${world.invoices.size}`, months = Number(form.get('months')), wrong = recipient === 'mismatch' ? 6 : months;
    world.invoices.set(id, { id, recipient, premium: months, amount: { 3: 16n, 6: 22n, 12: 40n }[months] * 1_000_000_000n, payload: beginCell().storeUint(0, 32).storeStringTail(`Telegram Premium for ${wrong === 12 ? '1 year' : `${wrong} months`} \n\nRef#${id}`).endCell() });
    return { req_id: id };
  }
  if (method === 'initBuyStarsRequest') {
    const id = `req${world.invoices.size}`, quantity = Number(form.get('quantity'));
    const text = `${recipient === 'mismatch' ? quantity + 1 : quantity} Telegram Stars \n\nRef#${id}`;
    world.invoices.set(id, { id, recipient, quantity, amount: tonFor(quantity), payload: beginCell().storeUint(0, 32).storeStringTail(text).endCell() });
    return { req_id: id };
  }
  if (method === 'getBuyStarsLink' || method === 'getGiftPremiumLink') {
    const invoice = world.invoices.get(form.get('id'));
    if (invoice.recipient === 'kycuser') return { need_verify: true };
    return { ok: true, confirm_method: 'confirmReq', confirm_params: { id: invoice.id }, transaction: { validUntil: Math.floor(Date.now() / 1000) + world.lifetime,
      messages: [{ address: FRAGMENT_WALLET.toString({ bounceable: false }), amount: String(invoice.amount), payload: invoice.payload.toBoc().toString('base64') }] } };
  }
  if (method === 'updateStarsBuyState' || method === 'updatePremiumState') return world.confirms ? { ok: true, need_update: false, mode: 'done' } : { ok: true, need_update: true, mode: 'processing' };
  return { ok: true };
}

function rentals(request, path, query, body) {
  if (request.headers.authorization !== market.token) return [401, { detail: 'Authorization header is required' }];
  const id = body?.customer_id ?? query.get('customer_id'), link = market.links.get(id), nft = decodeURIComponent(path.split('/').at(-3) ?? '');
  if (path === 'v1/collections/gifts/') return [200, [...new Set(market.items.map(item => item.collection))].map(address => ({ name: 'x', address, extra_data: {} }))];
  if (path === 'v1/rent/gifts/') { // Pages of a hundred, the cheapest first.
    const all = market.items.filter(item => item.collection === query.get('collection_address')).sort((a, b) => a.price_per_day - b.price_per_day), from = Number(query.get('cursor') ?? 0), limit = Math.min(100, Number(query.get('limit') ?? 10));
    return [200, { items: all.slice(from, from + limit), cursor: from + limit < all.length ? String(from + limit) : null }];
  }
  if (path === 'v1/rent/my-rented/') return [200, { items: market.rented }];
  if (path === 'v1/rent/tg/connect/') { if (link?.telegram) return [200, { status: 'ready', telegram: link.telegram }]; market.links.set(id, { telegram: null }); return [200, { status: 'waiting', link: `https://t.me/oauth?token=${id}` }]; }
  if (path === 'v1/rent/tg/status/') return link ? [200, link.telegram ? { status: 'confirmed', telegram: link.telegram } : { status: 'waiting', link: `https://t.me/oauth?token=${id}` }] : [400, { detail: 'Confirmation timed out. Connect again.' }];
  if (path === 'v1/rent/tg/disconnect/') { market.links.delete(id); return [200, { status: 'ok' }]; }
  if (path.endsWith('/display/')) { if (market.refuse) return [market.refuse[0], { detail: market.refuse[1] }]; market.shown.push({ nft, to: link.telegram.id }); return [200, { slug: 'x', displayed: 'x', message: 'ok' }]; }
  if (path.endsWith('/pay/') || path.endsWith('/extend/')) {
    market.pays += 1;
    const more = path.endsWith('/extend/'), item = (more ? market.rented : market.items).find(item => item.nft_address === nft);
    if (more && (!item || body.duration > item.extend_duration || 'sale_during_rent' in body)) return [400, { reason: 'Wrong duration' }];
    if (!item || market.trouble === 'gone' || (market.trouble === 'late' && market.pays > market.until) || body.price_per_day !== item.price_per_day) return [400, { reason: 'NFT is not available for rent' }];
    const invoice = { id: `rent${world.invoices.size}`, nft, more, name: item.nft_name, perDay: item.price_per_day, duration: body.duration, amount: BigInt(item.price_per_day) * BigInt(body.duration / 86400) + (market.trouble === 'greedy' ? 5_000_000_000n : 100_000_000n) };
    invoice.payload = beginCell().storeUint(7, 32).storeStringTail(invoice.id).endCell(); world.invoices.set(invoice.id, invoice);
    return [200, { transaction: { validUntil: Math.floor(Date.now() / 1000) + 300, messages: [{ address: FRAGMENT_WALLET.toString(), amount: String(invoice.amount), payload: invoice.payload.toBoc().toString('base64'), stateInit: null }] } }];
  }
  return [404, { detail: 'no such path' }];
}

const refuse = (code, text) => { throw Object.assign(new Error(text), { refusal: { code, text } }); };
function telegramAccount(request) {
  const { account } = world, id = name => String(1000 + [...name].reduce((sum, letter) => sum + letter.charCodeAt(0), 0));
  if (account.refuse?.startsWith('AUTH')) refuse(401, account.refuse);
  if (request._ === 'users.getUsers') account.hellos = (account.hellos ?? 0) + 1;
  if (request._ === 'users.getUsers') return [{ firstName: 'STARNEX', username: account.username }];
  if (request._ === 'contacts.resolveUsername') return { peer: { _: 'peerUser', userId: id(request.username) }, users: [{ id: id(request.username), accessHash: '5' }] };
  if (request._ === 'payments.getStarsStatus') return { balance: { _: 'starsAmount', amount: String(account.balance), nanos: 0 } };
  if (request._ === 'payments.getStarsTransactions') return { history: account.given.map((gift, i) => ({ id: `tx${i}`, date: gift.date, stargift: { id: gift.gift }, peer: { _: 'starsTransactionPeer', peer: { _: 'peerUser', userId: gift.to } } })).reverse() };
  if (request._ === 'payments.getPaymentForm') {
    if (account.refuse) refuse(400, account.refuse);
    const formId = String(9_007_199_254_740_993n + BigInt(account.forms.size)); // Larger than a plain number can hold.
    account.forms.set(formId, { gift: request.invoice.giftId, to: request.invoice.peer.userId, hidden: request.invoice.hideName, note: request.invoice.message?.text, paid: false });
    return { formId, invoice: { currency: 'XTR', prices: [{ amount: String(giftPrices[request.invoice.giftId]) }] } };
  }
  if (request._ === 'payments.sendStarsForm') {
    if (account.trouble === 'down') throw new Error('down');
    const form = account.forms.get(request.formId), stars = giftPrices[form.gift];
    if (account.trouble === 'gone') refuse(400, 'FORM_EXPIRED');
    if (account.trouble === 'vanish') { account.trouble = 'gone'; throw new Error('down'); }
    if (form.paid) refuse(400, 'FORM_SUBMIT_DUPLICATE');
    if (account.balance < stars) refuse(400, 'BALANCE_TOO_LOW');
    account.balance -= stars; form.paid = true;
    account.given.push({ ...form, stars, date: Math.floor(Date.now() / 1000) });
    if (account.trouble === 'expired') { account.trouble = 'gone'; throw new Error('down'); }
    if (account.trouble === 'lose-reply') { account.trouble = null; throw new Error('down'); }
    return { _: 'payments.paymentResult' };
  }
  refuse(400, 'METHOD_INVALID');
}

const publicKey = Buffer.from('7952e94118f34607c75e23258dd9220d66ccac5a3ee074125c25068e8107bfbf', 'hex');
const walletData = () => beginCell().storeUint(1, 1).storeUint(world.seqno, 32).storeUint(0, 32).storeBuffer(publicKey).storeBit(0).endCell().toBoc().toString('base64');

function ton(method, body) {
  if (method === 'getAddressInformation') return { balance: String(world.balance), state: 'active', sync_utime: Math.floor(Date.now() / 1000), data: walletData() };
  if (method === 'runGetMethod') return { exit_code: 0, stack: [['num', `0x${world.seqno.toString(16)}`]] };
  if (method === 'getTransactions') return world.transactions.map(entry => ({ data: serialize(entry) }));
  if (method === 'sendBoc') {
    world.sends += 1;
    if (world.network === 'drop' || world.drops-- > 0) return {};
    accept(body.boc);
    return world.network === 'lose-reply' ? null : {};
  }
}

const server = createServer((request, response) => {
  let raw = '';
  request.on('data', chunk => { raw += chunk; });
  request.on('end', () => {
    try {
      const url = new URL(request.url, 'http://x'), [, area, ...rest] = url.pathname.split('/');
      if (area === 'rate') return response.end(JSON.stringify({ rates: { TON: { prices: { UZS: world.rate } } } }));
      if (area === 'fragment') { const answer = fragment(`/${rest.join('/')}`, new URLSearchParams(raw), request, response); return response.end(typeof answer === 'string' ? answer : JSON.stringify(answer)); }
      if (area === 'market') { const [status, answer] = rentals(request, rest.join('/'), url.searchParams, raw && JSON.parse(raw)); response.statusCode = status; return response.end(JSON.stringify(answer)); }
      if (area === 'account') return response.end(JSON.stringify({ result: telegramAccount(JSON.parse(raw)) }));
      if (area === 'tonapi') { // The second service: a list of raw transactions, and the same sending.
        world.second += 1;
        if (world.secondDown) { response.statusCode = 429; return response.end('{}'); }
        if (rest.at(-1) === 'message') { ton('sendBoc', JSON.parse(raw)); return response.end(); }
        return response.end(JSON.stringify({ transactions: world.transactions.map(entry => ({ raw: Buffer.from(serialize(entry), 'base64').toString('hex') })) }));
      }
      const result = ton(rest[0], raw && JSON.parse(raw));
      if (!result) { response.statusCode = 500; return response.end('{"ok":false}'); }
      response.end(JSON.stringify({ ok: true, result }));
    } catch (error) { if (error.refusal) return response.end(JSON.stringify({ error: error.refusal })); if (!world.down && error.message !== 'down') console.error('fake network:', error); response.statusCode = 500; response.end(); }
  });
});
// The app may stand still for seconds while it loads a large library: its open connections have to survive that.
server.keepAliveTimeout = 120_000;
await new Promise(resolve => server.listen(0, resolve));
const base = `http://localhost:${server.address().port}`;
export const closeWorld = () => { server.close(); server.closeAllConnections(); };
export const worldEnv = { FRAGMENT_URL: `${base}/fragment`, TONCENTER_URL: `${base}/ton`, TONAPI_URL: `${base}/tonapi`, TON_RATE_URL: `${base}/rate`, DELIVERY_TICK_MS: '250', DELIVERY_WATCH_MS: '400',
  TON_WALLET_WORDS: words, TON_WALLET_VERSION: 'v5r1', FRAGMENT_STEL_TOKEN: 'test', FRAGMENT_STEL_TON_TOKEN: 'test',
  MARKETAPP_URL: `${base}/market`, MARKETAPP_TOKEN: market.token, RENT_CHECK_MS: '300', GIFT_ACCOUNT_URL: `${base}/account`, GIFT_ACCOUNT: `1:${'a'.repeat(32)}:test` };
