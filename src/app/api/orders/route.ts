import { z } from 'zod';
import { channelToJoin } from '@/lib/server/channel';
import { missingSettings } from '@/lib/server/config';
import { prepareDelivery } from '@/lib/server/delivery';
import { refreshGifts } from '@/lib/server/gift-list';
import { readJson } from '@/lib/server/guard';
import { requireUser, respond } from '@/lib/server/http';
import { findRecipient, premiumCosts } from '@/lib/server/recipient';
import { tonPrice } from '@/lib/server/ton';
import { createOrder, getShopConfig, UserError } from '@/lib/server/store';
import { announcePaidOrder, ensureTelegramWebhook } from '@/lib/server/telegram';

/** Kept with the order, so that the profit is known also when the admin delivers it by hand. */
const premiumCost = (months: number, tonRate: number) => Promise.all([premiumCosts(), tonPrice(tonRate)]).then(([ton, rate]) => Math.ceil(ton[months] * rate)).catch(() => null);

export function POST(request: Request) {
  return respond(async () => {
    const user = requireUser(request);
    const config = await getShopConfig();
    if (missingSettings(config).length) throw new UserError('Do‘kon hozircha buyurtma qabul qilmayapti', 503);
    const requestId = z.object({ requestId: z.string().uuid().optional() });
    const input = z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('stars'), method: z.enum(['card', 'balance']), recipient: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{3,31}$/), quantity: z.number().int().min(1).max(1_000_000), unitPrice: z.number().int().optional() }).extend(requestId.shape),
      z.object({ kind: z.literal('gift'), gift: z.string().max(30), method: z.enum(['card', 'balance']), recipient: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{3,31}$/), unitPrice: z.number().int().optional() }).extend(requestId.shape),
      z.object({ kind: z.literal('premium'), months: z.union([z.literal(3), z.literal(6), z.literal(12)]), method: z.enum(['card', 'balance']), recipient: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{3,31}$/), unitPrice: z.number().int().optional() }).extend(requestId.shape),
      z.object({ kind: z.literal('balance'), amount: z.number().int().min(10_000).max(10_000_000) }).extend(requestId.shape),
    ]).safeParse(await readJson(request));
    if (!input.success) throw new UserError('Buyurtma ma’lumotlari noto‘g‘ri. Username va miqdorni tekshiring.', 400);
    // Stars and gifts are bought from the balance only; a card just fills the balance.
    if (input.data.kind !== 'balance' && input.data.method === 'card') throw new UserError('Avval balansingizni to‘ldiring, keyin balansdan xarid qiling');
    const premium = input.data.kind === 'premium';
    const [join, recipient] = await Promise.all([channelToJoin(user.id), input.data.kind === 'balance' ? null : findRecipient(input.data.recipient, user.id, premium), ensureTelegramWebhook(config)]);
    if (join) throw new UserError('Avval kanalimizga obuna bo‘ling', 403);
    if (premium && !config.premiumOn) throw new UserError('Telegram Premium hozir sotuvda yo‘q');
    if (input.data.kind !== 'balance' && recipient) {
      const { status } = recipient;
      if (status === 'missing') throw new UserError('Bunday username topilmadi. To‘g‘ri username kiriting.', 400);
      if (status === 'premium') throw new UserError(`@${input.data.recipient} da Telegram Premium bor. Muddati tugagach olish mumkin.`);
      // Without an answer nobody knows whether Premium could be delivered at all.
      if (premium && status === 'unknown') throw new UserError('Hozir tekshirib bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.', 503);
    }
    if (input.data.kind === 'gift') await refreshGifts(60_000);
    const { order, repeated } = await createOrder(user, input.data.kind === 'premium' ? { ...input.data, cost: await premiumCost(input.data.months, config.tonRate) } : input.data, input.data.requestId);
    if (repeated) return { order }; // The first request has already told everybody.
    if (order.status === 'paid') await announcePaidOrder(order);
    else prepareDelivery(); // A purchase usually follows a top-up.
    return { order };
  }, 201);
}
