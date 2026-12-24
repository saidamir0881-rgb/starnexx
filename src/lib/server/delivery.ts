import { DeliveryError } from './delivery-error';
import { checkLogin, createInvoice, missingFragmentSettings, purchaseFinished, reportPayment, type Invoice } from './fragment';
import { claimDelivery, failDelivery, finishDelivery, getActiveDelivery, getShopConfig, markLanded, noteFragmentLogin, parkDelivery, recordSending, retryDelivery, type Delivery } from './store';
import { announceDelivery, announceDeliveryDoubt, announceDeliveryProblem, announceFragmentLogin, announceLowWallet } from './telegram';
import { broadcast, findPayment, missingWalletSettings, signPayment, tonPrice, walletAddress, walletState } from './ton';

/*
 * Sends paid Stars orders through Fragment, one at a time. The rule that keeps an order from being paid twice:
 * the signed payment is saved before it is sent, and after that only this same message may be sent again.
 * The chain accepts it once. An order returns to manual delivery only when it is certain that no money left.
 */
const tick = Number(process.env.DELIVERY_TICK_MS) || 5000;
/** Pause between looks at a payment that is on its way. Short, but within toncenter's one request per second. */
const poll = Math.min(tick, 1500);
const ticks = (count: number) => (count * tick) / 1000; // in seconds
const FEE = 50_000_000n; // 0.05 TON kept for network fees
const nano = (amount: bigint) => Number(amount) / 1e9;
const now = () => Math.floor(Date.now() / 1000);
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const missingDeliverySettings = () => [...missingWalletSettings(), ...missingFragmentSettings()];

async function quote(username: string, quantity: number) {
  const { tonRate } = await getShopConfig();
  const [wallet, rate, invoice] = await Promise.all([walletState(), tonPrice(tonRate), walletAddress().then(address => createInvoice(username, quantity, address))]);
  return { wallet, rate, invoice, cost: Math.ceil(nano(invoice.amount + FEE / 5n) * rate) };
}

/** Everything except paying: login, wallet, identity check and price. */
export async function testDelivery(username: string) {
  const missing = missingDeliverySettings();
  if (missing.length) throw new DeliveryError(`Render’da sozlanmagan: ${missing.join(', ')}`);
  const { pricePerStar, minStars } = await getShopConfig();
  const quantity = Math.max(50, minStars);
  const { wallet, rate, invoice, cost } = await quote(username, quantity);
  return { address: wallet.address, balance: nano(wallet.balance), rate: Math.round(rate), quantity, ton: nano(invoice.amount), cost, price: quantity * pricePerStar };
}

let lastBroadcast = 0;
function send(boc: string) {
  lastBroadcast = Date.now();
  return broadcast(boc).catch(() => { /* It may have arrived; settle() finds out and tries again. */ });
}

async function start(delivery: Delivery) {
  try {
    const { wallet, invoice, cost } = await quote(delivery.recipient, delivery.quantity);
    if (cost > delivery.income) throw new DeliveryError(`Zarar bo‘ladi: tannarx ${cost} so‘m, tushum ${delivery.income} so‘m. Star narxini ko‘taring.`);
    if (wallet.balance < invoice.amount + FEE) throw new DeliveryError(`Hamyonda pul yetmaydi: ${nano(wallet.balance).toFixed(2)} TON bor, ${nano(invoice.amount + FEE).toFixed(2)} TON kerak`);
    const validUntil = Math.min(invoice.validUntil, now() + 90);
    if (validUntil < now() + ticks(4)) throw new DeliveryError('Fragment to‘lovining muddati tugagan', true);
    const signed = await signPayment(invoice, wallet, validUntil);
    // From here on the payment may have been sent, whatever happens to this process.
    const saved = await recordSending(delivery, {
      ...signed, seqno: wallet.seqno, validUntil, payTo: invoice.to, payNano: Number(invoice.amount), cost, confirm: invoice.confirm,
    });
    if (!saved) return; // Delivered by hand, refunded or taken over in the meantime.
    await send(signed.boc);
    const { lowTon } = await getShopConfig();
    const left = nano(wallet.balance - invoice.amount);
    if (left < lowTon && nano(wallet.balance) >= lowTon) await announceLowWallet(left, wallet.address);
  } catch (error) {
    const known = error instanceof DeliveryError;
    if (!known) console.error('Delivery failed:', error instanceof Error ? error.message : error);
    if (known && error.retry && delivery.attempts < 3) return retryDelivery(delivery, ticks(6));
    const order = await failDelivery(delivery, known ? error.message : 'Kutilmagan xato');
    if (order) await announceDeliveryProblem(order, known ? error.message : 'Kutilmagan xato');
  }
}

async function doubt(delivery: Delivery, reason: string) {
  const order = await parkDelivery(delivery, reason);
  if (order) await announceDeliveryDoubt(order, reason);
}

/** Finds out what became of a payment that was sent. Safe to run any number of times, in any process. */
async function settle(delivery: Delivery) {
  const payment = { to: delivery.payTo, amount: BigInt(delivery.payNano) };
  const wallet = await walletState();
  const found = wallet.seqno > delivery.seqno ? await findPayment(delivery.bodyHash, payment) : null;
  if (found === 'sent') {
    if (await markLanded(delivery) && delivery.confirm) await reportPayment(delivery.confirm as NonNullable<Invoice['confirm']>, delivery.boc).catch(() => { /* Fragment sees the chain too. */ });
  } else if (found === 'rejected') {
    const reason = 'Hamyon to‘lovni o‘tkazmadi, pul yechilmadi (balansni tekshiring)';
    const order = await failDelivery(delivery, reason);
    if (order) await announceDeliveryProblem(order, reason);
  } else if (now() < delivery.validUntil) {
    if (wallet.seqno === delivery.seqno && Date.now() - lastBroadcast >= tick) await send(delivery.boc);
  } else if (now() > delivery.validUntil + ticks(12)) {
    // The wallet never used this message, and by now the chain refuses it for good.
    if (wallet.seqno === delivery.seqno && wallet.readAt > delivery.validUntil) {
      const reason = 'TON tarmog‘i to‘lovni qabul qilmadi, pul yechilmadi';
      const order = await failDelivery(delivery, reason);
      if (order) await announceDeliveryProblem(order, reason);
    } else if (wallet.seqno > delivery.seqno) await doubt(delivery, 'To‘lov o‘tgan-o‘tmagani aniqlanmadi');
  }
}

let mode = 'new';
async function confirm(delivery: Delivery) {
  const state = await purchaseFinished(mode).catch(() => null);
  mode = state?.mode ?? 'new';
  if (state?.done) {
    mode = 'new';
    const result = await finishDelivery(delivery);
    if (result) await announceDelivery(result.order, result.cashback);
  } else if (now() > delivery.landedAt + ticks(48)) {
    mode = 'new';
    await doubt(delivery, 'Pul yuborildi, lekin Fragment tasdiqlamadi');
  }
}

async function work() {
  for (;;) {
    const active = await getActiveDelivery();
    if (active) {
      try { if (active.state === 'sending') await settle(active); else await confirm(active); }
      catch (error) { console.error('Delivery check failed:', error instanceof Error ? error.message : error); }
      await wait(poll);
      continue;
    }
    const next = await claimDelivery(missingDeliverySettings().length === 0);
    if (!next) return;
    if (next === 'later') { await wait(tick); continue; }
    if ('off' in next) await announceDeliveryProblem(next.off, 'Avtomatik yuborish o‘chirilgan');
    else await start(next);
  }
}

const shared = globalThis as typeof globalThis & { starnexDelivery?: Promise<void> };
/** Starts the queue unless this process is already working on it. */
export function runDeliveries() {
  shared.starnexDelivery ??= work()
    .catch(error => console.error('Delivery queue failed:', error instanceof Error ? error.message : error))
    .finally(() => { shared.starnexDelivery = undefined; });
}

async function checkFragment() {
  if (shared.starnexDelivery || missingDeliverySettings().length || !(await getShopConfig()).autoDelivery) return;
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
