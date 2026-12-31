import { z } from 'zod';
import { channelToJoin } from '@/lib/server/channel';
import { missingSettings, type AppConfig } from '@/lib/server/config';
import { prepareDelivery } from '@/lib/server/delivery';
import { refreshGifts } from '@/lib/server/gift-list';
import { allow, readJson } from '@/lib/server/guard';
import { requireUser, respond } from '@/lib/server/http';
import { leastTopup, mostTopup } from '@/app/client';
import { noteAllowed, noteLength } from '@/app/gifts';
import { longestRent, rentPrice } from '@/app/rent';
import { DeliveryError } from '@/lib/server/delivery-error';
import { findRent, hideRent, linkTelegram, missingRentSettings, moreDays, rentPayment, rentTerms } from '@/lib/server/rent';
import { findRecipient, premiumCosts } from '@/lib/server/recipient';
import type { TelegramWebAppUser } from '@/lib/server/telegram-auth';
import { tonPrice, walletState } from '@/lib/server/ton';
import { createOrder, getRunningRental, getShopConfig, madeBefore, UserError, type Following } from '@/lib/server/store';
import { watchUnpaid } from '@/lib/server/watch';
import { announceLowWallet, announcePaidOrder, ensureTelegramWebhook, mayExtend } from '@/lib/server/telegram';

/** Kept with the order, so that the profit is known also when the admin delivers it by hand. */
const premiumCost = (months: number, tonRate: number) => Promise.all([premiumCosts(), tonPrice(tonRate)]).then(([ton, rate]) => Math.ceil(ton[months] * rate)).catch(() => null);

/** Checks what a buyer wants to rent, or with `extend` which running rental gets more days. The money is taken only after this, so the gift has to be there and the profile linked. */
async function rental(user: TelegramWebAppUser, { nft: wanted, days, unitPrice, extend }: { nft: string; days: number; unitPrice: number; extend?: string }, config: AppConfig) {
  if (config.rentOn < (config.adminIds.includes(user.id) ? 1 : 2) || missingRentSettings().length) throw new UserError('NFT ijara hozir sotuvda yo‘q');
  const busy = () => { throw new UserError('Hozir ijara olib bo‘lmayapti. Birozdan keyin urinib ko‘ring.', 503); };
  if (extend && !await mayExtend(user.id)) throw new UserError('Ijarani uzaytirish hozir ishlamayapti');
  const nft = extend ? await getRunningRental(user.id, extend) : wanted;
  const [found, terms] = await Promise.all([extend ? moreDays(nft) : findRent(nft).then(item => item && { item, endsAt: 0 }), rentTerms(config)]).catch(busy);
  const offer = found?.item;
  if (extend && !offer) throw new UserError('Bu ijara tugagan yoki hozir tugaydi');
  if (!found || !offer) throw new UserError('Bu NFT’ni hozirgina olib qo‘yishdi. Boshqasini tanlang.');
  if (days < offer.from || days > longestRent(offer, terms)) throw new UserError('Bu NFT’ni buncha kunga olib bo‘lmaydi. Kunini o‘zgartiring.');
  const now = rentPrice(offer.perDay, days, terms);
  // The rate of TON moves every minute: within 3% the buyer pays what they saw, or less when it has become cheaper.
  if (unitPrice < now * 0.97) throw new UserError('Narx yangilandi. Yangi narxni ko‘rib, qaytadan bosing.');
  if (!extend && !(await linkTelegram(user, true)).ready) throw new UserError('Avval Telegram’ni ulang');
  // Asked before the buyer's money is touched: whether the gift is still there, and whether the shop's wallet can pay for it.
  const payment = await rentPayment(nft, offer.perDay, days, Boolean(extend)).catch((error): never => {
    if (!(error instanceof DeliveryError)) throw error;
    console.warn('Rental refused before paying:', offer.name, days, 'days,', offer.perDay, 'a day:', error.message);
    if (error.retry) return busy();
    if (config.adminIds.includes(user.id)) throw new UserError(`${error.message} (buni faqat admin ko‘radi, pul yechilmadi)`);
    if (extend) throw new UserError('Bu muddatga uzaytirib bo‘lmadi, pul yechilmadi. Kunini o‘zgartirib ko‘ring.');
    hideRent(nft);
    throw new UserError('Bu NFT’ni hozirgina olib qo‘yishdi. Boshqasini tanlang.');
  });
  const wallet = await walletState().catch(() => null); // Without an answer the delivery finds out, and gives the money back if it has to.
  if (wallet && wallet.balance < payment.amount + 50_000_000n) {
    if (allow('rent-wallet', 1)) void announceLowWallet(Number(wallet.balance) / 1e9, wallet.address);
    throw new UserError('Do‘kon zaxirasi bu ijaraga hozir yetmaydi. Kamroq kun yoki arzonroq NFT tanlang.');
  }
  return { kind: 'nft' as const, nft, name: offer.name, days, price: Math.min(unitPrice, now), perDay: offer.perDay, method: 'balance' as const, recipient: user.username ?? '', more: extend ? { order: extend, endsAt: found.endsAt } : undefined };
}

export function POST(request: Request) {
  return respond(async () => {
    const user = requireUser(request);
    const config = await getShopConfig();
    if (missingSettings(config).length) throw new UserError('Do‘kon hozircha buyurtma qabul qilmayapti', 503);
    const requestId = z.object({ requestId: z.string().uuid().optional() }), recipient = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{3,31}$/), unitPrice = z.number().int().optional();
    const goods = {
      stars: z.object({ kind: z.literal('stars'), recipient, quantity: z.number().int().min(1).max(1_000_000), unitPrice }),
      gift: z.object({ kind: z.literal('gift'), gift: z.string().max(30), recipient, unitPrice, note: z.string().trim().max(noteLength).optional(), sendAt: z.number().int().positive().optional() }),
      premium: z.object({ kind: z.literal('premium'), months: z.union([z.literal(3), z.literal(6), z.literal(12)]), recipient, unitPrice }),
    };
    const paid = z.object({ method: z.enum(['card', 'balance']) }).extend(requestId.shape);
    const input = z.discriminatedUnion('kind', [
      goods.stars.extend(paid.shape), goods.gift.extend(paid.shape), goods.premium.extend(paid.shape),
      z.object({ kind: z.literal('nft'), nft: z.string().max(80), days: z.number().int().positive(), method: z.literal('balance'), unitPrice: z.number().int().positive(), extend: z.string().uuid().optional() }).extend(requestId.shape),
      z.object({ kind: z.literal('balance'), amount: z.number().int().min(leastTopup).max(mostTopup), /** Bought by itself as soon as the money is in. */ buy: z.discriminatedUnion('kind', [goods.stars, goods.gift, goods.premium]).optional() }).extend(requestId.shape),
    ]).safeParse(await readJson(request));
    if (!input.success) throw new UserError('Buyurtma ma’lumotlari noto‘g‘ri. Username va miqdorni tekshiring.', 400);
    // Stars and gifts are bought from the balance only; a card just fills the balance.
    if (input.data.kind !== 'balance' && input.data.method === 'card') throw new UserError('Avval balansingizni to‘ldiring, keyin balansdan xarid qiling');
    const wish = input.data.kind === 'balance' ? input.data.buy : input.data.kind === 'nft' ? undefined : input.data, premium = wish?.kind === 'premium';
    if (wish?.kind === 'gift' && wish.note && !noteAllowed(wish.note)) throw new UserError('Tabrikda havola yoki @username bo‘lmasin', 400);
    const [join, recipientFound] = await Promise.all([channelToJoin(user.id), wish ? findRecipient(wish.recipient, user.id, premium) : null, ensureTelegramWebhook(config)]);
    if (join) throw new UserError('Avval kanalimizga obuna bo‘ling', 403);
    if (premium && !config.premiumOn) throw new UserError('Telegram Premium hozir sotuvda yo‘q');
    if (wish && recipientFound) {
      const { status } = recipientFound;
      if (status === 'missing') throw new UserError('Bunday username topilmadi. To‘g‘ri username kiriting.', 400);
      if (status === 'premium') throw new UserError(`@${wish.recipient} da Telegram Premium bor. Muddati tugagach olish mumkin.`);
      // Without an answer nobody knows whether Premium could be delivered at all.
      if (premium && status === 'unknown') throw new UserError('Hozir tekshirib bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.', 503);
    }
    // Its gift has left the shelf by now, so it is looked for before the shelf is.
    const made = input.data.kind === 'nft' && input.data.requestId ? await madeBefore(user.id, input.data.requestId) : null;
    if (made) return { order: made };
    if (wish?.kind === 'gift') await refreshGifts(60_000);
    const cost = wish?.kind === 'premium' ? await premiumCost(wish.months, config.tonRate) : null;
    const buy: Following | undefined = !wish ? undefined : wish.kind === 'premium' ? { ...wish, method: 'balance', cost } : { ...wish, method: 'balance' };
    const { order, repeated } = await createOrder(user, input.data.kind === 'nft' ? await rental(user, input.data, config) : input.data.kind === 'balance' ? { kind: 'balance', amount: input.data.amount, buy } : buy!, input.data.requestId);
    if (order.kind === 'nft' && order.gift) hideRent(order.gift);
    if (repeated) return { order }; // The first request has already told everybody.
    if (order.status === 'paid') await announcePaidOrder(order);
    else { prepareDelivery(); watchUnpaid(); } // A purchase usually follows a top-up.
    return { order };
  }, 201);
}
