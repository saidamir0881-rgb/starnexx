import { orderLabel } from '@/app/gifts';
import { sendBackup } from './backup';
import { getChannel } from './channel';
import { currentSale, getConfig, missingSettings, starPrice } from './config';
import { transaction } from './db';
import { isDelivering, missingDeliverySettings, testDelivery, testGiftAccount } from './delivery';
import { DeliveryError } from './delivery-error';
import { checkLogin } from './fragment';
import { missingGiftSettings } from './gift-account';
import { dayOf, getStats, shiftDay } from './stats';
import { countWaiting, getShopConfig, giftsOnSale, noteLowProfit, releaseGifts, returnMorning, saveWalletDay, takeEndingRentals, takeLateOrders, takeMorning, takeSaleEnd, takeUnpaid, usernameOf } from './store';
import { announcePaidOrder, askUnpaid, notifyAdmins, remindRental, telegramCall } from './telegram';
import { giftName, giftSizes } from '@/app/gifts';
import { saleOf, salePrice, type SaleKind } from '@/app/sale';
import { premiumMonths } from '@/app/premium';
import { premiumCosts } from './recipient';
import { tonPrice, walletState } from './ton';

/** Keeps an eye on the shop for its owner: orders that wait too long, the morning report and the state of every part. */
const minute = 60_000, som = (amount: number) => `${Math.round(amount).toLocaleString('ru-RU')} so‘m`;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

let timer: NodeJS.Timeout | undefined, due = 0;
/** Looks again when the next waiting order becomes late. Between orders the database is left asleep. */
export function watchWaiting(after = 1000) {
  const at = Date.now() + after;
  if (timer && due <= at) return;
  clearTimeout(timer);
  due = at;
  timer = setTimeout(async () => {
    timer = undefined;
    try {
      const buyers = await takeSaleEnd();
      if (buyers) await notifyAdmins(`🏁 Chegirma o‘zi to‘xtadi: ${buyers} kishi oldi, hammasi tugadi. Eski narxlar qaytdi.\n\nYana qo‘yish: Admin panel → Sozlamalar → Chegirma.`);
      const { late, next } = await takeLateOrders();
      if (late.length) await notifyAdmins(`⏰ ${late.length === 1 ? 'Buyurtma' : `${late.length} ta buyurtma`} sizni kutyapti\n\n${late.slice(0, 20).map(order => order.status === 'paid'
        ? `📦 ${orderLabel(order)}, hali yuborilmagan` : `🧾 ${som(order.paymentAmount)} to‘lov cheki tekshirilmagan`).join('\n')}\n\nAdmin panel → Buyurtmalar bo‘limini oching.`);
      if (next !== null) watchWaiting(Math.max(1000, next * 1000 + 500));
    } catch (error) { console.error('Could not check the waiting orders:', message(error)); watchWaiting(minute); }
  }, after);
  timer.unref();
}

let giftTimer: NodeJS.Timeout | undefined, awake: NodeJS.Timeout | undefined;
/** Gets planned gifts ready a minute before their hour. The database rests until then, but the server must not: a free one falls asleep when nobody visits. */
export function watchGiftTimes(after = 1000) {
  clearTimeout(giftTimer);
  giftTimer = setTimeout(async () => {
    try {
      const { gifts, next } = await releaseGifts();
      for (const order of gifts) await announcePaidOrder(order);
      clearInterval(awake); awake = undefined;
      if (next === null) return;
      const { RENDER_EXTERNAL_URL: site } = process.env;
      if (site) { awake = setInterval(() => void fetch(`${site}/ulash.html`, { signal: AbortSignal.timeout(20_000) }).catch(() => {}), 10 * minute); awake.unref(); }
      watchGiftTimes(Math.min(12 * 60 * minute, Math.max(300, next * 1000)));
    } catch (error) { console.error('Could not look for planned gifts:', message(error)); watchGiftTimes(5000); }
  }, after);
  giftTimer.unref();
}

let rentalTimer: NodeJS.Timeout | undefined;
/** Tells renters a day before their gift leaves the profile. Sleeps until the next one is due, so the database can rest. */
export function watchRentals(after = 1000) {
  clearTimeout(rentalTimer);
  rentalTimer = setTimeout(async () => {
    try {
      const { ending, next } = await takeEndingRentals();
      for (const order of ending) await remindRental(order);
      if (next !== null) watchRentals(Math.min(12 * 60 * minute, Math.max(1000, next * 1000 + 500)));
    } catch (error) { console.error('Could not check the rentals:', message(error)); watchRentals(5 * minute); }
  }, after);
  rentalTimer.unref();
}

let unpaidTimer: NodeJS.Timeout | undefined;
const tashkentHour = () => new Date(Date.now() + 5 * 60 * minute).getUTCHours();
/** Asks whoever opened a top-up and did not pay whether they need help. Not at night: then it waits for the morning. */
export function watchUnpaid(after = minute) {
  clearTimeout(unpaidTimer);
  unpaidTimer = setTimeout(async () => {
    try {
      const hour = tashkentHour();
      if ((hour < 8 || hour >= 23) && !process.env.UNPAID_ALWAYS) return watchUnpaid(((32 - hour) % 24) * 60 * minute);
      const { unpaid, next } = await takeUnpaid();
      for (const order of unpaid) await askUnpaid(order);
      if (next !== null) watchUnpaid(Math.min(12 * 60 * minute, Math.max(1000, next * 1000 + 500)));
    } catch (error) { console.error('Could not check the unpaid top-ups:', message(error)); watchUnpaid(5 * minute); }
  }, after);
  unpaidTimer.unref();
}

type Sold = { name: string; kind: SaleKind; item: string | number; /** Before any sale. */ list: number; cost: number };
/** Looks what Stars cost now and tells the admin once when something is sold for less than 3% above that, and once when it is well again. */
async function checkProfit() {
  const config = await getShopConfig();
  if (!config.profitAlert || !config.autoDelivery || missingDeliverySettings().length || isDelivering()) return;
  const username = await usernameOf(config.adminIds[0]);
  if (!username) return;
  const test = await testDelivery(username), star = test.cost / test.quantity, keeps = 1 - config.cashbackPercent / 100;
  const premium: Sold[] = config.premiumOn ? await Promise.all([premiumCosts(), tonPrice(config.tonRate)]).then(([ton, rate]) => premiumMonths.map(months => ({ name: `👑 Premium ${months} oy`, kind: 'premium' as const, item: months, list: config[`premium${months}`], cost: ton[months] * rate }))).catch(() => []) : [];
  // What customers pay now: a sale, on everything or on single goods, lowers the profit as well.
  const sale = currentSale(config), gifts = config.giftsOn && Object.keys(sale.items).some(key => key.startsWith('gifts:')) ? await giftsOnSale() : [];
  const single = Object.keys(sale.items).flatMap((key): Sold[] => {
    const [kind, item] = key.split(':') as [SaleKind, string], gift = gifts.find(({ id }) => id === item), size = giftSizes.find(size => size === gift?.stars);
    if (sale.items[key] <= sale[kind] || kind === 'premium') return [];
    return kind === 'stars' ? [{ name: `⭐ 1 Star, ${item} talik to‘plamda`, kind, item, list: config.pricePerStar, cost: star }] : gift && size ? [{ name: `${gift.emoji} ${giftName(gift.id, gift.emoji)}`, kind, item, list: config[`gift${size}`], cost: size * star }] : [];
  });
  const all: Sold[] = [{ name: '⭐ 1 Star', kind: 'stars', item: 0, list: config.pricePerStar, cost: star }, ...(config.giftsOn ? giftSizes.map(size => ({ name: `🎁 ${size} ⭐ sovg‘a`, kind: 'gifts' as const, item: '', list: config[`gift${size}`], cost: size * star })) : []), ...premium, ...single];
  const goods = all.map(({ kind, item, ...rest }) => { const off = saleOf(sale, kind, item); return { ...rest, off, price: salePrice(rest.list, off) }; }).filter(item => item.price > 0);
  const low = goods.filter(({ price, cost }) => price * keeps - cost < price * 0.03);
  // Between 3 and 4% nothing changes, so that a trembling rate does not write every few hours.
  if (!low.length && goods.some(({ price, cost }) => price * keeps - cost < price * 0.04)) return;
  if (!await noteLowProfit(low.length > 0)) return;
  // What leaves 5%, rounded up: single so'm for a Star, hundreds for the rest.
  const better = ({ price, cost }: { price: number; cost: number }) => { const step = price < 1000 ? 1 : 100; return Math.ceil(cost / (keeps - 0.05) / step) * step; };
  await notifyAdmins(low.length ? `🔺 Foyda juda kamaydi: TON kursi yoki Stars narxi o‘zgardi\n\n${low.map(item => `${item.name}: tannarxi ${som(item.cost)}, ${item.off ? `−${item.off}% chegirma bilan narxi` : 'narxingiz'} ${som(item.price)}\n   ${item.off && better(item) <= item.list ? `Tavsiya: chegirmani kamaytiring yoki olib tashlang` : `Tavsiya: ${som(better(item))}`}`).join('\n')}\n\nNarxni o‘zgartirish: Admin panel → Sozlamalar. ${low.some(item => item.off) ? 'Chegirma: Admin panel → Sozlamalar → Chegirma. Chegirmadagi buyurtmalar zarar bo‘lsa ham yuboriladi, farqini siz to‘laysiz.' : 'Zararga buyurtma ketmaydi: bunday buyurtmalar to‘xtab, sizni kutadi.'}`
    : '✅ Foyda yana joyida. Narxni o‘zgartirish shart emas.');
}
export function watchProfit() {
  const every = Number(process.env.PROFIT_WATCH_MS) || 3 * 60 * minute;
  setInterval(() => void checkProfit().catch(error => console.error('Could not check the profit:', message(error))), every).unref();
}

const change = (now: number, before: number) => before ? ` (${now >= before ? '+' : '−'}${Math.abs(Math.round((now - before) / before * 100))}%)` : '';

let told = '', retryAt = 0;
/** At 09:00, or as soon as the server wakes after that: yesterday in numbers and what needs a hand today. */
export async function morning() {
  const today = dayOf(Date.now()), hour = tashkentHour();
  if (told === today || Date.now() < retryAt || hour < Number(process.env.MORNING_HOUR ?? 9)) return;
  const config = await getShopConfig(), number = Date.parse(today) / (24 * 60 * minute);
  if (!config.morningReport || !config.adminIds.length || !await takeMorning(number)) { told = today; return; }
  try {
    const yesterday = shiftDay(today, -1), [{ now, before }, waiting] = await Promise.all([getStats(yesterday, yesterday), countWaiting()]);
    const lines = [
      `☀️ Xayrli tong! Kechagi hisob, ${yesterday.split('-').reverse().slice(0, 2).join('.')}`, '',
      `💰 Savdo: ${som(now.sales)}${change(now.sales, before.sales)}`,
      ...(now.profit === null ? [] : [`📈 Foyda: ${now.guessed ? '≈ ' : ''}${som(now.profit)}`]),
      `⭐ Stars: ${now.stars.toLocaleString('ru-RU')}${now.gifts ? `, 🎁 sovg‘a: ${now.gifts}` : ''}${now.premium ? `, 👑 Premium: ${now.premium}` : ''}${now.rentals ? `, 🖼 ijara: ${now.rentals}` : ''}`,
      `👥 Kirgan: ${now.visitors}, yangi: ${now.newUsers}, xaridor: ${now.buyers}`,
      ...(now.refunds ? [`↩️ Qaytarilgan: ${now.refunds} ta, ${som(now.refunded)}`] : []), '',
      waiting.orders + waiting.checks ? `⏳ Sizni kutyapti: ${[waiting.orders && `${waiting.orders} ta buyurtma`, waiting.checks && `${waiting.checks} ta to‘lov`].filter(Boolean).join(', ')}` : '✅ Kutayotgan ish yo‘q',
    ];
    if (!missingDeliverySettings().length && !isDelivering()) {
      const username = await usernameOf(config.adminIds[0]);
      const test = username ? await testDelivery(username).catch(error => message(error)) : null;
      if (typeof test === 'string') lines.push(`⚠️ Avtomatik yuborish tekshiruvi: ${test}`);
      else if (test) {
        await saveWalletDay(today, test.balance, test.stars);
        lines.push(`👛 Hamyonda ${test.balance.toFixed(2)} TON, taxminan ${test.stars.toLocaleString('ru-RU')} ⭐ ga yetadi`);
        const off = currentSale(config).stars, price = test.quantity * starPrice(config), left = price * (1 - config.cashbackPercent / 100) - test.cost;
        if (left < price * 0.03) lines.push(`🔺 ${left < 0 ? 'Zararga sotyapsiz' : 'Foyda juda kam'}: ${test.quantity} ⭐ tannarxi ${som(test.cost)}, narxi ${som(price)}${off ? ` (−${off}% chegirma bilan). Chegirmani kamaytiring` : '. Star narxini ko‘taring'}.`);
      }
    }
    if (!(await notifyAdmins(lines.join('\n'))).some(Boolean)) throw new Error('nobody could be told');
    told = today;
    // Monday's copy of the shop's data.
    if (config.weeklyBackup && new Date(`${today}T12:00:00Z`).getUTCDay() === 1) await sendBackup(config.adminIds).catch(error => console.error('Could not send the backup:', message(error)));
  } catch (error) { retryAt = Date.now() + 15 * minute; await returnMorning(number); throw error; }
}

export type Check = { name: string; state: 'ok' | 'warn' | 'bad' | 'off'; text: string; fix?: string };
type WebhookInfo = { url?: string; pending_update_count?: number; last_error_message?: string; last_error_date?: number };

/** Every part the shop needs, in the owner's words. `account`: also log in to the gift account, which takes a few seconds. */
export async function checkEverything(account: boolean): Promise<{ checks: Check[]; startedAt: string }> {
  const startedAt = new Date(Date.now() - process.uptime() * 1000).toISOString();
  const began = Date.now(), config = await getShopConfig().catch(() => null);
  if (!config) return { startedAt, checks: [{ name: 'Baza', state: 'bad', text: 'Javob bermayapti', fix: 'Bir necha daqiqa kuting. Tuzalmasa, neon.tech’da loyiha to‘xtab qolmaganini tekshiring.' }] };
  const speed = Date.now() - began;
  const slow = <T>(work: Promise<T>) => Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Javob juda kechikdi')), 25_000).unref())]);
  const part = async (name: string, fix: string, look: () => Promise<Omit<Check, 'name'>>): Promise<Check> => slow(look()).then(result => ({ name, ...result }), error => ({ name, state: 'bad', text: message(error), fix }));
  const checks = await Promise.all([
    part('Telegram bot', 'Bir necha daqiqadan keyin qayta tekshiring. Tuzalmasa, Render’da serverni qayta ishga tushiring (Manual Deploy → Restart service).', async () => {
      const info = await telegramCall<WebhookInfo>('getWebhookInfo', {});
      if (!info.url) return { state: 'bad', text: 'Bot serverga ulanmagan', fix: 'Render’da serverni qayta ishga tushiring: Manual Deploy → Restart service.' };
      const recent = info.last_error_date && Date.now() / 1000 - info.last_error_date < 600;
      return info.pending_update_count && recent ? { state: 'warn', text: `${info.pending_update_count} ta xabar navbatda: ${info.last_error_message}`, fix: 'Odatda bir necha daqiqada o‘zi tuzaladi.' } : { state: 'ok', text: 'Ishlayapti' };
    }),
    part('Baza', 'Bir necha daqiqa kuting.', async () => ({ state: 'ok', text: `Ishlayapti, ${(speed / 1000).toFixed(1)} soniya` })),
    part('To‘lov kartasi', '', async () => {
      const missing = missingSettings(config);
      return missing.length ? { state: 'bad', text: `Sozlanmagan: ${missing.join(', ')}`, fix: 'Do‘kon buyurtma olmayapti. Karta bo‘lsa Sozlamalarda, qolganini Render’da kiriting.' } : { state: 'ok', text: `Oxiri ${config.card!.replace(/\D/g, '').slice(-4)}` };
    }),
    part('To‘lovni avtomatik tasdiqlash', '', async () => {
      const [notice] = await transaction(q => q<{ at: Date; result: string }>('select received_at as at, result from starnex.last_notice'));
      const [open] = await transaction(q => q<{ paid: number }>(`select count(*)::int as paid from starnex.orders where method = 'card' and paid_at > now() - interval '7 days' and closed_by is not null`));
      const fix = 'Telegram → Sozlamalar → Telegram Business → Chatbots bo‘limida bot ulangani va @HUMOcardbot chati ochiqligini tekshiring. Ungacha to‘lovlarni Buyurtmalarda “Pul tushgan” bilan tasdiqlang.';
      if (!notice) return { state: 'warn', text: 'HUMO xabari hali kelmagan', fix };
      const text = `Oxirgi HUMO xabari: ${new Date(notice.at).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`;
      return open.paid && Date.now() - new Date(notice.at).getTime() > 3 * 24 * 60 * minute ? { state: 'warn', text: `${text}. Keyin to‘lovlar qo‘lda tasdiqlangan`, fix } : { state: 'ok', text };
    }),
    part('TON hamyon', 'Bir necha daqiqadan keyin qayta tekshiring.', async () => {
      if (missingDeliverySettings().length) return { state: 'off', text: 'Ulanmagan, Stars’ni qo‘lda yuborasiz' };
      const wallet = await walletState(), ton = Number(wallet.balance) / 1e9, text = `${ton.toFixed(2)} TON bor`;
      return ton < Math.max(1.2, config.lowTon) ? { state: ton < 1.2 ? 'bad' : 'warn', text, fix: `Shu manzilga TON yuboring:\n${wallet.address}` } : { state: 'ok', text };
    }),
    part('Fragment', '', async () => {
      if (missingDeliverySettings().length) return { state: 'off', text: 'Ulanmagan' };
      try { await checkLogin(); } catch (error) {
        const lost = error instanceof DeliveryError && !error.retry;
        return { state: lost ? 'bad' : 'warn', text: message(error), fix: lost ? 'Yo‘riqnomadagi “Fragment uzilib qoldi” bo‘limiga qarang. Ungacha buyurtmalarni qo‘lda yuborasiz.' : 'Fragment sayti javob bermayapti. Birozdan keyin qayta tekshiring.' };
      }
      return config.autoDelivery ? { state: 'ok', text: 'Ulangan, avtomatik yuborish yoqilgan' } : { state: 'warn', text: 'Ulangan, lekin avtomatik yuborish o‘chiq', fix: 'Sozlamalar → Avtomatik yuborish → Yoqish.' };
    }),
    part('Sovg‘a akkaunti', 'Akkaunt uzilgan bo‘lsa, kompyuterda npm run gift-login ni qayta bajarib, Render’dagi GIFT_ACCOUNT ni yangilang. Ungacha sovg‘alarni qo‘lda yuborasiz.', async () => {
      if (missingGiftSettings().length) return { state: 'off', text: 'Ulanmagan, sovg‘alarni qo‘lda yuborasiz' };
      if (!account) return { state: 'off', text: '“To‘liq tekshirish”ni bosing' };
      if (isDelivering()) return { state: 'ok', text: 'Hozir buyurtma yuborilyapti, keyinroq tekshiring' };
      const { name, balance } = await testGiftAccount();
      return config.autoGift ? { state: 'ok', text: `${name}, ${balance} ⭐` } : { state: 'warn', text: `${name}, ${balance} ⭐. Avtomatik yuborish o‘chiq`, fix: 'Sozlamalar → Sovg‘alar → Avtomatik yuborish → Yoqish.' };
    }),
    part('Telegram kanal', 'Bot kanalda admin ekanini tekshiring.', async () => {
      const channel = await getChannel();
      return channel ? { state: 'ok', text: channel.title } : { state: 'off', text: 'Ulanmagan' };
    }),
    part('Kutayotgan ishlar', '', async () => {
      const { orders, checks: open } = await countWaiting();
      return orders + open ? { state: 'warn', text: [orders && `${orders} ta buyurtma yuborilmagan`, open && `${open} ta to‘lov tekshirilmagan`].filter(Boolean).join(', '), fix: 'Buyurtmalar bo‘limini oching.' } : { state: 'ok', text: 'Yo‘q' };
    }),
  ]);
  return { checks, startedAt };
}
