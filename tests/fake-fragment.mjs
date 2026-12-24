// A pretend fragment.com and TON network, so that automatic delivery can be tested without money.
import { createServer } from 'node:http';
import { Address, beginCell, Cell, Dictionary, loadMessage, storeMessage, storeTransaction } from '@ton/core';
import { WalletContractV5R1 } from '@ton/ton';

// The public BIP39 example phrase, with the TON key that Tonkeeper's own tests expect for it.
const words = `${'abandon '.repeat(11)}about`;
export const walletAddress = WalletContractV5R1.create({ workchain: 0, publicKey: Buffer.from('7952e94118f34607c75e23258dd9220d66ccac5a3ee074125c25068e8107bfbf', 'hex') }).address.toString({ bounceable: false });
const FRAGMENT_WALLET = Address.parse('0:852443f8599fe6a5da34fe43049ac4e0beb3071bb2bfb56635ea9421287c283a');
/** `network`: accept, lose-reply (accepted, but answers an error), drop (never arrives), swallow (used up without a trace). */
export const world = { network: 'accept', drops: 0, balance: 100_000_000_000n, seqno: 0, lifetime: 300, confirms: true, down: false, searches: 0, rate: 8000, loggedIn: true, payments: [], sends: 0, transactions: [], invoices: new Map(), used: new Set() };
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
  const invoice = [...world.invoices.values()].at(-1);
  world.payments.push(invoice); world.balance -= invoice.amount;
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
  if (method === 'initBuyStarsRequest') {
    const id = `req${world.invoices.size}`, quantity = Number(form.get('quantity'));
    const text = `${recipient === 'mismatch' ? quantity + 1 : quantity} Telegram Stars \n\nRef#${id}`;
    world.invoices.set(id, { id, recipient, quantity, amount: tonFor(quantity), payload: beginCell().storeUint(0, 32).storeStringTail(text).endCell() });
    return { req_id: id };
  }
  if (method === 'getBuyStarsLink') {
    const invoice = world.invoices.get(form.get('id'));
    if (invoice.recipient === 'kycuser') return { need_verify: true };
    return { ok: true, confirm_method: 'confirmReq', confirm_params: { id: invoice.id }, transaction: { validUntil: Math.floor(Date.now() / 1000) + world.lifetime,
      messages: [{ address: FRAGMENT_WALLET.toString({ bounceable: false }), amount: String(invoice.amount), payload: invoice.payload.toBoc().toString('base64') }] } };
  }
  if (method === 'updateStarsBuyState') return world.confirms ? { ok: true, need_update: false, mode: 'done' } : { ok: true, need_update: true, mode: 'processing' };
  return { ok: true };
}

function ton(method, body) {
  if (method === 'getAddressInformation') return { balance: String(world.balance), state: 'active', sync_utime: Math.floor(Date.now() / 1000) };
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
      const result = ton(rest[0], raw && JSON.parse(raw));
      if (!result) { response.statusCode = 500; return response.end('{"ok":false}'); }
      response.end(JSON.stringify({ ok: true, result }));
    } catch (error) { if (!world.down) console.error('fake network:', error); response.statusCode = 500; response.end('{}'); }
  });
});
await new Promise(resolve => server.listen(0, resolve));
const base = `http://localhost:${server.address().port}`;
export const closeWorld = () => { server.close(); server.closeAllConnections(); };
export const worldEnv = { FRAGMENT_URL: `${base}/fragment`, TONCENTER_URL: `${base}/ton`, TON_RATE_URL: `${base}/rate`, DELIVERY_TICK_MS: '250', DELIVERY_WATCH_MS: '400',
  TON_WALLET_WORDS: words, TON_WALLET_VERSION: 'v5r1', FRAGMENT_STEL_TOKEN: 'test', FRAGMENT_STEL_TON_TOKEN: 'test' };
