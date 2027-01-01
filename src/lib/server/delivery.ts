import { starPrice } from './config';
import { DeliveryError } from './delivery-error';
import { checkLogin, createInvoice, missingFragmentSettings, purchaseFinished, reportPayment, warmFragment, type Invoice, type Purchase } from './fragment';
import { explain, missingGiftSettings, openGiftAccount, warmGiftAccount, Refusal, type GiftAccount } from './gift-account';
import { shopGifts } from './gift-list';
import { MarketError, missingRentSettings, rentedUntil, rentPayment, showRented } from './rent';
import { canPay, claimDelivery, failDelivery, finishDelivery, getActiveDelivery, getRental, getShopConfig, holdGift, markRented, returnGift, returnRental, markFunded, markLanded, noteFragmentLogin, parkDelivery, recordGift, recordSending, retryDelivery, type Delivery } from './store';
import { announceDelivery, announceDeliveryDoubt, announceDeliveryProblem, announceFragmentLogin, announceGiftReturned, announceLowWallet, announceRentReturned } from './telegram';
import { watchRentals } from './watch';
import { broadcast, findPayment, missingWalletSettings, signPayment, tonPrice, walletAddress, walletState } from './ton';

/*
 * Sends paid Stars and Premium orders through Fragment and gifts from the shop's Telegram account, one at a time. The rule that keeps an order from being paid twice:
 * the signed payment is saved before it is sent, and after that only this same message may be sent again.
 * The chain accepts it once. An order returns to manual delivery only when it is certain that no money left.
 */
const tick = Number(process.env.DELIVERY_TICK_MS) || 5000;
/** Pauses between looks at the chain (ton.ts keeps to what toncenter allows) and at Fragment. */
const chainPause = Math.min(tick, 250), fragmentPause = Math.min(tick, 400);
const ticks = (count: number) => (count * tick) / 1000; // in seconds
const FEE = 50_000_000n; // 0.05 TON kept for network fees
const nano = (amount: bigint) => Number(amount) / 1e9;
const now = () => Math.floor(Date.now() / 1000);
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const missingDeliverySettings = () => [...missingWalletSettings(), ...missingFragmentSettings()];

/** Invoices opened while the buyer was still deciding. No money moves, and each is used for one order at most. */
const shared = globalThis as typeof globalThis & { starnexDelivery?: Promise<void>; starnexAgain?: boolean; starnexInvoices?: Map<string, { invoice: Promise<Invoice>; at: number }>; starnexOpeners?: Map<number, number[]> };
const waiting = shared.starnexInvoices ??= new Map(), openers: Map<number, number[]> = shared.starnexOpeners ??= new Map();
const invoiceKey = ({ username, quantity }: { username: string; quantity: number }) => `${username.toLowerCase()}:${quantity}`;

async function openInvoice(purchase: Purchase): Promise<Invoice> {
  const key = invoiceKey(purchase), ready = purchase.kind === 'stars' ? waiting.get(key) : undefined;
  waiting.delete(key);
  if (ready && Date.now() - ready.at < 90_000) {
    const invoice = await ready.invoice.catch(() => null); // Whatever went wrong is met again below, and reported.
    if (invoice && invoice.validUntil > now() + 60) return invoice;
  }
  return createInvoice(purchase, await walletAddress());
}

async function quote(purchase: Purchase) {
  const [wallet, rate, invoice] = await Promise.all([walletState(), getShopConfig().then(({ tonRate }) => tonPrice(tonRate)), openInvoice(purchase)]);
  return { wallet, rate, invoice, cost: Math.ceil(nano(invoice.amount + FEE / 5n) * rate) };
}

/** Everything except paying: login, wallet, identity check and price. */
export async function testDelivery(username: string) {
  const missing = missingDeliverySettings();
  if (missing.length) throw new DeliveryError(`Render’da sozlanmagan: ${missing.join(', ')}`);
  const { pricePerStar, minStars } = await getShopConfig();
  const quantity = Math.max(50, minStars);
  const { wallet, rate, invoice, cost } = await quote({ kind: 'stars', username, quantity });
  // What the wallet can still buy at Fragment's price of this moment.
  const spendable = wallet.balance > FEE ? wallet.balance - FEE : 0n;
  const stars = Number((spendable * BigInt(quantity)) / invoice.amount);
  return { address: wallet.address, balance: nano(wallet.balance), stars, rate: Math.round(rate), quantity, ton: nano(invoice.amount), cost, price: quantity * pricePerStar };
}

/** How long each step of the running delivery took, for the server's log. */
let steps: { at: number; text: string[] } = { at: 0, text: [] };
function step(name: string) {
  if (steps.at) steps.text.push(`${name} ${((Date.now() - steps.at) / 1000).toFixed(1)}s`);
  steps.at = Date.now();
}

let reported = '';
/** Tells Fragment about the payment, as its page does. Fragment also sees the chain by itself, so a failure is harmless. */
async function report(orderId: string, confirm: Invoice['confirm'], boc: string) {
  if (!confirm || reported === orderId) return;
  const answer = await reportPayment(confirm, boc).catch(() => null);
  if (answer && !answer.error) reported = orderId;
}

/** The next order in the queue does not wait for the messages about this one. */
const tell = (finished: Parameters<typeof announceDelivery>[0]) => void announceDelivery(finished).catch(error => console.error('Could not announce a delivery:', error instanceof Error ? error.message : error));

let lastBroadcast = 0;
function send(boc: string) {
  lastBroadcast = Date.now();
  return broadcast(boc).catch(() => { /* It may have arrived; settle() finds out and tries again. */ });
}

/** Pays Fragment for the order's Stars or Premium, or with `account` for Stars that the shop's own account needs for a gift. */
async function buy(delivery: Delivery, account?: { username: string; quantity: number }) {
  const { wallet, invoice, cost: whole } = await quote(account ? { kind: 'stars', ...account } : { kind: delivery.kind === 'premium' ? 'premium' : 'stars', username: delivery.recipient, quantity: delivery.quantity });
  // Fragment sells at least 50 Stars. What a small gift leaves over stays on the account for the next one.
  const cost = account ? Math.ceil(whole * Math.min(1, delivery.quantity / account.quantity)) : whole;
  if (cost > delivery.income) throw new DeliveryError(`Zarar bo‘ladi: tannarx ${cost} so‘m, tushum ${delivery.income} so‘m. ${delivery.kind === 'premium' ? 'Premium' : 'Star'} narxini ko‘taring.`);
  if (wallet.balance < invoice.amount + FEE) throw new DeliveryError(`Hamyonda pul yetmaydi: ${nano(wallet.balance).toFixed(2)} TON bor, ${nano(invoice.amount + FEE).toFixed(2)} TON kerak`);
  const validUntil = Math.min(invoice.validUntil, now() + 90);
  if (validUntil < now() + ticks(4)) throw new DeliveryError('Fragment to‘lovining muddati tugagan', true);
  const signed = await signPayment(invoice, wallet, validUntil);
  // From here on the payment may have been sent, whatever happens to this process.
  const saved = await recordSending(delivery, {
    ...signed, seqno: wallet.seqno, validUntil, payTo: invoice.to, payNano: Number(invoice.amount), cost, confirm: invoice.confirm,
  }, account?.quantity ?? null);
  if (!saved) return; // Delivered by hand, refunded or taken over in the meantime.
  step('prepared');
  await send(signed.boc);
  void report(delivery.orderId, invoice.confirm, signed.boc);
  void warnLowWallet(wallet, invoice.amount).catch(error => console.error('Low wallet check failed:', error instanceof Error ? error.message : error));
}

async function warnLowWallet(wallet: { address: string; balance: bigint }, spent: bigint) {
  const { lowTon } = await getShopConfig();
  const left = nano(wallet.balance - spent);
  if (left < lowTon && nano(wallet.balance) >= lowTon) await announceLowWallet(left, wallet.address);
}

const accountPause = Math.min(tick, 1500);
/** Gives a gift from the account's Stars. When they are not enough, they are bought first, at most once per order. */
async function giveGift(delivery: Delivery) {
  let account: GiftAccount | undefined;
  try {
    account = await openGiftAccount();
    // Everything that can be refused is asked before any money moves.
    const [peer, held] = await Promise.all([account.find(delivery.recipient), account.balance()]);
    // The same person may have been given the same gift before: only a payment that is not in this list is ours.
    const [form, before] = await Promise.all([account.form(peer, delivery.gift, delivery.note), account.payments(peer, delivery.gift)]);
    if (form.currency !== 'XTR' || form.stars !== delivery.quantity) throw new DeliveryError(`Sovg‘a narxi o‘zgargan: ${form.stars} ⭐`);
    let balance = held;
    for (let look = 0; delivery.bought && balance < delivery.quantity && look < 20; look += 1) { await wait(accountPause); balance = await account.balance(); }
    if (balance < delivery.quantity) {
      if (delivery.bought) throw new DeliveryError(`${delivery.bought} ⭐ sotib olindi, lekin sovg‘a akkaunti balansida ko‘rinmayapti`);
      const missing = missingDeliverySettings(), short = delivery.quantity - balance;
      if (missing.length) throw new DeliveryError(`Sovg‘a akkauntida ${short} ⭐ yetmaydi, Fragment esa ulanmagan`);
      const { username } = await account.who();
      if (!username) throw new DeliveryError('Stars olish uchun sovg‘a akkauntiga username qo‘ying');
      return await buy(delivery, { username, quantity: Math.max(50, short) });
    }
    step('gift prepared');
    const early = (delivery.sendAt ?? 0) * 1000 - Date.now();
    if (early > 8000) return await holdGift(delivery);
    if (early > 0) await wait(early); // On the stroke of the hour.
    // From here on the gift may have been paid, whatever happens to this process.
    if (await recordGift(delivery, form.id, before)) await payGift({ ...delivery, state: 'sending', stage: 'gift', formId: form.id, confirm: before, sentAt: now() }, account, peer, true);
  } catch (error) {
    throw explain(error);
  } finally { await account?.close(); }
}

/** Pays the saved form. Telegram takes a form only once, so repeating it after a lost answer is safe. */
async function payGift(delivery: Delivery, account: GiftAccount, peer: Awaited<ReturnType<GiftAccount['find']>>, first: boolean) {
  try { await account.pay(delivery.formId, peer, delivery.gift, delivery.note); }
  catch (error) {
    if (!(error instanceof Refusal) || error.code === 420 || error.code >= 500) return; // Unknown: the same form is tried again.
    if (error.text !== 'FORM_SUBMIT_DUPLICATE') {
      const gave = await account.payments(peer, delivery.gift).catch(() => null);
      if (!gave) return;
      const before = delivery.confirm as string[];
      if (!gave.some(id => !before.includes(id))) {
        if (!first) return doubt(delivery, `Sovg‘a ketgan-ketmagani aniqlanmadi (${error.text})`);
        return giveUp(delivery, explain(error).message);
      }
    }
  }
  const result = await finishDelivery(delivery);
  step('gift given');
  console.info('Delivery steps:', steps.text.join(', '));
  if (result) tell(result);
}

async function settleGift(delivery: Delivery) {
  let account: GiftAccount | undefined;
  try {
    account = await openGiftAccount();
    await payGift(delivery, account, await account.find(delivery.recipient), false);
  } catch (error) {
    console.error('Gift check failed:', error instanceof Error ? error.message : error);
    if (error instanceof DeliveryError || (error instanceof Refusal && error.code !== 420 && error.code < 500)) return doubt(delivery, `Sovg‘a ketgan-ketmagani aniqlanmadi. ${explain(error).message}`);
  } finally { await account?.close(); }
  // The queue must not wait for ever.
  if (now() > delivery.sentAt + ticks(180)) await doubt(delivery, 'Sovg‘a ketgan-ketmagani aniqlanmadi: Telegram javob bermayapti');
}

/** What the admin sees before switching gifts to automatic. */
export async function testGiftAccount() {
  const missing = missingGiftSettings();
  if (missing.length) throw new DeliveryError(`Render’da sozlanmagan: ${missing.join(', ')}`);
  let account: GiftAccount | undefined;
  try {
    account = await openGiftAccount();
    return { ...await account.who(), balance: await account.balance() };
  } catch (error) { throw explain(error); } finally { await account?.close(); }
}

/** Gives an order back after a failure that took no money: to the admin, or for a rental to the buyer's balance. */
async function giveUp(delivery: Delivery, reason: string) {
  if (delivery.kind === 'gift' && delivery.sendAt) {
    const order = await returnGift(delivery, reason);
    return void (order && await announceGiftReturned(order, reason));
  }
  const returned = delivery.kind === 'nft' ? await returnRental(delivery, reason) : null;
  if (returned) return void await announceRentReturned(returned, reason);
  const order = await failDelivery(delivery, reason);
  if (order) await announceDeliveryProblem(order, reason);
}

/** Rents the gift for the buyer. What the wallet pays goes to the gift's owner; the buyer only ever sees the gift on the profile. */
async function rentNft(delivery: Delivery) {
  const { nft, perDay, rentedAt, endsBefore } = await getRental(delivery.orderId);
  if (rentedAt) return showNft(delivery, endsBefore ? null : nft);
  const [payment, wallet, rate] = await Promise.all([rentPayment(nft, perDay, delivery.quantity, endsBefore !== null), walletState(), getShopConfig().then(({ tonRate }) => tonPrice(tonRate))]);
  // About 0.045 TON of what is sent comes back at once.
  const cost = Math.ceil(nano(payment.amount - 40_000_000n) * rate);
  if (cost > delivery.income) throw new DeliveryError(`Zarar bo‘ladi: tannarx ${cost} so‘m, tushum ${delivery.income} so‘m`);
  if (wallet.balance < payment.amount + FEE) throw new DeliveryError(`Hamyonda pul yetmaydi: ${nano(wallet.balance).toFixed(2)} TON bor, ${nano(payment.amount + FEE).toFixed(2)} TON kerak`);
  const validUntil = Math.min(payment.validUntil || Infinity, now() + 90);
  if (validUntil < now() + ticks(4)) throw new DeliveryError('Marketapp to‘lovining muddati tugagan', true);
  const signed = await signPayment(payment, wallet, validUntil);
  // From here on the payment may have been sent, whatever happens to this process.
  if (!await recordSending(delivery, { ...signed, seqno: wallet.seqno, validUntil, payTo: payment.to, payNano: Number(payment.amount), cost, confirm: null })) return;
  step('prepared');
  await send(signed.boc);
  void warnLowWallet(wallet, payment.amount).catch(error => console.error('Low wallet check failed:', error instanceof Error ? error.message : error));
}

/** Puts the rented gift on the buyer's profile, unless it is there already (null). The rent is paid, so a failure here never leads to a second payment. */
async function showNft(delivery: Delivery, nft: string | null) {
  for (let attempt = 1; nft; attempt += 1) {
    try { await showRented(nft, delivery.userId); break; }
    catch (error) {
      if (!(error instanceof MarketError)) throw error;
      if (error.passing && attempt < 3) { await wait(tick); continue; }
      return giveUp(delivery, `Ijara olindi, lekin profilga chiqmadi: ${error.message}`);
    }
  }
  const result = await finishDelivery(delivery);
  if (nft) step('NFT shown');
  console.info('Delivery steps:', steps.text.join(', '));
  watchRentals();
  if (result) tell(result);
}

async function confirmRent(delivery: Delivery) {
  const rental = await getRental(delivery.orderId);
  const seen = rental.rentedAt ? null : await rentedUntil(rental.nft).catch(() => null);
  // More days have arrived only when the end has moved by as many as were paid for.
  const least = rental.endsBefore ? new Date(rental.endsBefore).getTime() / 1000 + delivery.quantity * 86_400 - 3600 : 0, until = seen && seen >= least ? seen : null;
  if (until) { await markRented(delivery.orderId, until); step('rented'); }
  if (until || rental.rentedAt) return showNft(delivery, rental.endsBefore ? null : rental.nft);
  if (now() > delivery.landedAt + ticks(48)) return doubt(delivery, rental.endsBefore ? 'Pul yuborildi, lekin Marketapp’da ijara muddati kutilgandek uzaymadi' : 'Pul yuborildi, lekin ijara Marketapp’da ko‘rinmayapti');
  await wait(Math.min(tick, 2500));
}

async function start(delivery: Delivery) {
  steps = { at: Date.now(), text: [] };
  try {
    await (delivery.kind === 'gift' ? giveGift(delivery) : delivery.kind === 'nft' ? rentNft(delivery) : buy(delivery));
  } catch (error) {
    const known = error instanceof DeliveryError;
    console.error(`Delivery failed (${delivery.kind}, attempt ${delivery.attempts}):`, error instanceof Error ? error.message : error);
    if (known && error.retry && delivery.attempts < 3) return retryDelivery(delivery, Math.max(ticks(6), error.after && error.after + 2));
    await giveUp(delivery, known ? error.message : 'Kutilmagan xato');
  }
}

async function doubt(delivery: Delivery, reason: string) {
  const order = await parkDelivery(delivery, reason);
  if (order) await announceDeliveryDoubt(order, reason, delivery.stage);
}

/** Finds out what became of a payment that was sent. Safe to run any number of times, in any process. True when Fragment can be asked right away. */
async function settle(delivery: Delivery): Promise<boolean> {
  const payment = { to: delivery.payTo, amount: BigInt(delivery.payNano) };
  // One request is enough to see the payment arrive. The wallet itself is asked only when something has to be decided.
  let found = await findPayment(delivery.bodyHash, payment, 5);
  if (!found && Date.now() - lastBroadcast < tick) return false;
  const wallet = found ? null : await walletState();
  if (wallet && wallet.seqno > delivery.seqno) found = await findPayment(delivery.bodyHash, payment);
  if (found === 'sent') {
    const early = reported === delivery.orderId;
    if (await markLanded(delivery)) await report(delivery.orderId, delivery.confirm as Invoice['confirm'], delivery.boc);
    step('on chain');
    return early; // Fragment gets a moment to notice a payment it has only just been told about.
  }
  if (found === 'rejected') {
    await giveUp(delivery, 'Hamyon to‘lovni o‘tkazmadi, pul yechilmadi (balansni tekshiring)');
  } else if (!wallet) {
    return false;
  } else if (now() < delivery.validUntil) {
    if (wallet.seqno === delivery.seqno) await send(delivery.boc);
  } else if (now() > delivery.validUntil + ticks(12)) {
    // The wallet never used this message, and by now the chain refuses it for good.
    if (wallet.seqno === delivery.seqno && wallet.readAt > delivery.validUntil) {
      await giveUp(delivery, 'TON tarmog‘i to‘lovni qabul qilmadi, pul yechilmadi');
    } else if (wallet.seqno > delivery.seqno) await doubt(delivery, 'To‘lov o‘tgan-o‘tmagani aniqlanmadi');
  }
  return false;
}

let mode = 'new';
async function confirm(delivery: Delivery) {
  if (delivery.kind === 'nft') return confirmRent(delivery);
  const state = await purchaseFinished(mode, delivery.kind === 'premium' ? 'premium' : 'stars').catch(() => null);
  mode = state?.mode ?? 'new';
  if (state?.done) {
    mode = 'new';
    if (delivery.stage === 'topup') {
      step('Stars bought');
      const funded = await markFunded(delivery);
      return void (funded && await start(funded));
    }
    const result = await finishDelivery(delivery);
    step('Stars given');
    console.info('Delivery steps:', steps.text.join(', '));
    if (result) tell(result);
  } else if (now() > delivery.landedAt + ticks(48)) {
    mode = 'new';
    await doubt(delivery, 'Pul yuborildi, lekin Fragment tasdiqlamadi');
  }
}

async function work() {
  for (;;) {
    const active = await getActiveDelivery();
    if (active) {
      let askNow = false;
      try { if (active.stage === 'gift') await settleGift(active); else if (active.state === 'sending') askNow = await settle(active); else await confirm(active); }
      catch (error) { console.error('Delivery check failed:', error instanceof Error ? error.message : error); }
      if (!askNow) await wait(active.stage === 'gift' ? tick : active.state === 'sending' ? chainPause : fragmentPause);
      continue;
    }
    const next = await claimDelivery({ stars: missingDeliverySettings().length === 0, premium: missingDeliverySettings().length === 0, gift: missingGiftSettings().length === 0, nft: missingRentSettings().length === 0 });
    if (!next) return;
    if (next === 'later') { await wait(Math.min(tick, 1000)); continue; }
    if ('off' in next) await announceDeliveryProblem(next.off, 'Avtomatik yuborish o‘chirilgan');
    else await start(next);
  }
}

/** Starts the queue unless this process is already working on it. */
export function runDeliveries() {
  // The queue may be just about to stop: then it looks once more.
  if (shared.starnexDelivery) { shared.starnexAgain = true; return; }
  shared.starnexAgain = false;
  shared.starnexDelivery = work()
    .catch(error => console.error('Delivery queue failed:', error instanceof Error ? error.message : error))
    .finally(() => { shared.starnexDelivery = undefined; if (shared.starnexAgain) runDeliveries(); });
}

/** Gets ready while the buyer is still paying: no money moves. For a buyer whose balance is enough, Fragment's invoice is opened too. */
export function prepareDelivery(buyer?: { userId: number; username: string; quantity: number }) {
  if (shared.starnexDelivery || missingDeliverySettings().length) return;
  void (async () => {
    const shop = await getShopConfig();
    if (!shop.autoDelivery) return;
    const [address] = await Promise.all([walletAddress(), warmFragment(buyer?.username), tonPrice(shop.tonRate)]);
    if (!buyer || buyer.quantity < shop.minStars || buyer.quantity > shop.maxStars || !await canPay(buyer.userId, buyer.quantity * starPrice(shop, buyer.quantity))) return;
    for (const [key, { at }] of waiting) if (Date.now() - at > 90_000) waiting.delete(key);
    // Trying many amounts must not flood Fragment.
    const recent = (openers.get(buyer.userId) ?? []).filter(at => at > Date.now() - 60_000), key = invoiceKey(buyer);
    if (waiting.has(key) || waiting.size >= 30 || recent.length >= 4 || shared.starnexDelivery) return;
    if (openers.size > 1000) openers.clear();
    openers.set(buyer.userId, [...recent, Date.now()]);
    const invoice = createInvoice({ kind: 'stars', username: buyer.username, quantity: buyer.quantity }, address);
    waiting.set(key, { invoice, at: Date.now() });
    await invoice.catch(error => { waiting.delete(key); throw error; });
  })().catch(error => console.error('Could not prepare a delivery:', error instanceof Error ? error.message : error));
}

/** The same for a gift: the shop's account connects while the buyer is still looking. */
export async function prepareGift(userId: number, id: string) {
  const config = await getShopConfig(), gift = config.autoGift && config.giftsOn ? (await shopGifts(config)).find(gift => gift.id === id) : undefined;
  if (gift && await canPay(userId, gift.price) && !shared.starnexDelivery) warmGiftAccount();
}

/** While true, the gift account and the wallet are in use and should not be opened a second time. */
export const isDelivering = () => Boolean(shared.starnexDelivery);

async function checkFragment() {
  if (shared.starnexDelivery || missingDeliverySettings().length) return;
  const { autoDelivery, autoPremium } = await getShopConfig();
  if (!autoDelivery && !autoPremium) return;
  const problem = await checkLogin().then(() => null, error => {
    if (error instanceof DeliveryError && !error.retry) return error.message;
    throw error; // Only a bad connection: says nothing about the login.
  });
  if (await noteFragmentLogin(problem !== null)) await announceFragmentLogin(problem);
}

/** Tells the admin about a lost Fragment login before a customer runs into it. */
export function watchFragment() {
  const check = () => void checkFragment().catch(error => console.error('Fragment check failed:', error instanceof Error ? error.message : error));
  check();
  setInterval(check, Number(process.env.DELIVERY_WATCH_MS) || 6 * 3600_000).unref();
}
