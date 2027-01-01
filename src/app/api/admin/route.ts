import { z } from 'zod';
import { getChannel } from '@/lib/server/channel';
import { sendBackup } from '@/lib/server/backup';
import { cardIsValid, currentSale, getConfig, missingSettings, settingLimits } from '@/lib/server/config';
import { premiumCosts } from '@/lib/server/recipient';
import { tonPrice } from '@/lib/server/ton';
import { DeliveryError } from '@/lib/server/delivery-error';
import { missingDeliverySettings, runDeliveries, testDelivery, testGiftAccount } from '@/lib/server/delivery';
import { missingGiftSettings } from '@/lib/server/gift-account';
import { shopGifts } from '@/lib/server/gift-list';
import { announceNewGifts } from '@/lib/server/gift-news';
import { announceSale } from '@/lib/server/sale-news';
import { isPercent, saleNews } from '@/app/sale';
import { missingRentSettings, testRent } from '@/lib/server/rent';
import { audit } from '@/lib/server/stats';
import { readJson } from '@/lib/server/guard';
import { requireAdmin, respond } from '@/lib/server/http';
import { adjustBalance, blockCustomer, completeOrder, confirmManually, getAdminOverview, getCustomer, getShopConfig, payWeeklyBonus, refundOrder, rejectOrder, requestDelivery, saveSettings, saveTexts, setCustomerNote, setOwnSale, UserError } from '@/lib/server/store';
import { announceAdjustment, announceBonus, announceConfirmedPayment, announceDelivery, announceOwnSale, announceRefund, announceRejection, notifyAdmins, telegramCall, writeTo } from '@/lib/server/telegram';

export const dynamic = 'force-dynamic';

/** Catches a mistyped digit. */
const passesLuhn = (card: string) => [...card.replace(/\D/g, '')].reverse().reduce((sum, digit, i) => { const n = Number(digit) * (i % 2 ? 2 : 1); return sum + (n > 9 ? n - 9 : n); }, 0) % 10 === 0;

const setting = z.number().int(), percent = z.number().refine(isPercent);
const settingsInput = z.object(Object.fromEntries(Object.keys(settingLimits).map(name => [name, setting.optional()])) as Record<keyof typeof settingLimits, z.ZodOptional<typeof setting>>).strict();
type WebhookInfo = { url?: string; pending_update_count?: number; last_error_message?: string };

export function GET(request: Request) {
  return respond(async () => {
    requireAdmin(request);
    const params = new URL(request.url).searchParams;
    const config = await getShopConfig();
    const [overview, webhook, channel] = await Promise.all([
      getAdminOverview((params.get('search') || '').trim().replace(/^@/, '').slice(0, 100), params.get('status') || 'all'),
      telegramCall<WebhookInfo>('getWebhookInfo', {}).catch(() => null),
      getChannel().catch(() => null),
    ]);
    return {
      ...overview,
      channel,
      card: config.card, cardName: config.cardName, closedText: config.closedText,
      gifts: await shopGifts(config), saleItems: config.saleItems ? JSON.parse(config.saleItems) : {}, saleTaken: config.saleTaken,
      settings: Object.fromEntries(Object.keys(settingLimits).map(name => [name, config[name as keyof typeof settingLimits]])),
      missingDelivery: missingDeliverySettings(),
      missingGift: missingGiftSettings(),
      missingRent: missingRentSettings(),
      missing: missingSettings(config),
      webhook: webhook && { registered: Boolean(webhook.url), pending: webhook.pending_update_count ?? 0, lastError: webhook.last_error_message ?? null },
    };
  });
}

export function POST(request: Request) {
  return respond(async () => {
    const admin = requireAdmin(request);
    const input = z.discriminatedUnion('action', [
      z.object({ action: z.enum(['confirm', 'reject', 'complete', 'refund', 'deliver']), id: z.string().uuid() }),
      z.object({ action: z.literal('weekly_bonus') }),
      z.object({ action: z.literal('test_delivery') }),
      z.object({ action: z.literal('test_gift') }),
      z.object({ action: z.literal('premium_costs') }),
      z.object({ action: z.literal('test_rent') }),
      z.object({ action: z.literal('sale'), stars: percent, gifts: percent, premium: percent, items: z.record(z.string().regex(/^(stars|gifts|premium):\w{1,30}$/), percent.refine(off => off > 0)).refine(items => Object.keys(items).length <= 30).default({}), days: z.number().int().min(0).max(365), /** The running sale changes, but its end and its count of people go on. */ keep: z.boolean().default(false), limit: z.number().int().min(0).max(100_000).default(0), post: z.boolean() }),
      z.object({ action: z.literal('own_sale'), userId: z.number().int().positive(), stars: percent, gifts: percent, premium: percent, days: z.number().int().min(0).max(365), uses: z.number().int().min(0).max(1000), tell: z.boolean() }),
      z.object({ action: z.literal('gift_news'), gift: z.string().max(30) }),
      z.object({ action: z.literal('adjust'), userId: z.number().int().positive(), amount: z.number().int().min(-10_000_000).max(10_000_000).refine(n => n !== 0), note: z.string().trim().max(200), requestId: z.string().uuid() }),
      z.object({ action: z.literal('card'), card: z.string().trim().max(23), name: z.string().trim().max(60) }),
      z.object({ action: z.literal('close'), closed: z.boolean(), text: z.string().trim().max(300) }),
      z.object({ action: z.literal('block'), userId: z.number().int().positive(), blocked: z.boolean() }),
      z.object({ action: z.literal('write'), userId: z.number().int().positive(), text: z.string().trim().min(1).max(2000) }),
      z.object({ action: z.literal('note'), userId: z.number().int().positive(), text: z.string().trim().max(500) }),
      z.object({ action: z.literal('backup') }),
      z.object({ action: z.literal('settings'), values: settingsInput }),
    ]).safeParse(await readJson(request));
    if (!input.success) throw new UserError('So‘rov noto‘g‘ri', 400);
    const command = input.data;
    if (command.action === 'weekly_bonus') {
      const winners = await payWeeklyBonus();
      void audit(admin.id, 'weekly_bonus', winners.map(winner => `${winner.place}-o‘rin ${winner.userId}: ${winner.amount}`).join(', '));
      await Promise.all(winners.map(winner => announceBonus(winner.userId, winner.place, winner.amount)));
    } else if (command.action === 'test_delivery') {
      if (!admin.username) throw new UserError('Tekshirish uchun Telegram username’ingiz bo‘lishi kerak', 400);
      return { ok: true, test: await testDelivery(admin.username).catch(error => { throw error instanceof DeliveryError ? new UserError(error.message) : error; }) };
    } else if (command.action === 'test_gift') {
      return { ok: true, test: await testGiftAccount().catch(error => { throw error instanceof DeliveryError ? new UserError(error.message) : error; }) };
    } else if (command.action === 'test_rent') {
      if (missingRentSettings().length) throw new UserError(`Avval Render’ga kiriting: ${missingRentSettings().join(', ')}`, 400);
      return { ok: true, test: await testRent(await getShopConfig()) };
    } else if (command.action === 'sale') {
      const { stars, gifts, premium, days, items, limit } = command, was = await getShopConfig();
      // Without the places: they may all be held by open payments for a moment, and the sale still goes on.
      const before = currentSale({ ...was, saleLimit: 0 }), ran = before.stars + before.gifts + before.premium + Object.keys(before.items).length > 0, { keep } = command, on = stars + gifts + premium + Object.keys(items).length > 0;
      if (on && keep && !ran) throw new UserError('Chegirma hozirgina tugagan. Muddatini tanlab, qaytadan yoqing.');
      await saveTexts({ saleItems: JSON.stringify(items) }, admin.id);
      const changed = await saveSettings({ saleStars: stars, saleGifts: gifts, salePremium: premium, saleUntil: !on ? 0 : keep ? was.saleUntil : days ? Math.floor(Date.now() / 1000) + days * 86400 : 0, saleLimit: on ? limit : 0, saleSince: keep && limit === was.saleLimit ? was.saleSince : Math.floor(Date.now() / 1000) }, admin.id);
      void audit(admin.id, 'settings', [...changed.filter(change => !change.startsWith('saleSince')), ...Object.entries(items).map(([item, off]) => `${item} −${off}%`)].join(', '));
      const news = on && command.post ? saleNews({ stars, gifts, premium, items }, ran ? before : null) : [];
      if (news.length) await announceSale(await getShopConfig(), news);
    } else if (command.action === 'own_sale') {
      const { userId, stars, gifts, premium, days, uses, tell } = command;
      const own = await setOwnSale(userId, { stars, gifts, premium }, days, uses, admin.id);
      void audit(admin.id, 'settings', `Shaxsiy chegirma, ID ${userId}: ${own ? [stars && `Stars −${stars}%`, gifts && `Sovg‘alar −${gifts}%`, premium && `Premium −${premium}%`].filter(Boolean).join(', ') : 'olib tashlandi'}`);
      return { ok: true, told: own && tell ? await announceOwnSale(userId, own) : null };
    } else if (command.action === 'gift_news') {
      await announceNewGifts([command.gift], true);
      void audit(admin.id, 'broadcast', `Sovg‘a e’loni: ${command.gift}`);
    } else if (command.action === 'premium_costs') {
      const { tonRate } = await getShopConfig();
      const [ton, rate] = await Promise.all([premiumCosts(), tonPrice(tonRate)]).catch(() => { throw new UserError('Fragment’dan narxni olib bo‘lmadi. Birozdan keyin urinib ko‘ring.', 503); });
      return { ok: true, costs: Object.fromEntries(Object.entries(ton).map(([months, price]) => [months, Math.ceil(price * rate)])) };
    } else if (command.action === 'deliver') {
      await requestDelivery(command.id);
      runDeliveries();
      void audit(admin.id, 'deliver', command.id.slice(0, 8));
    } else if (command.action === 'adjust') {
      const { changed, balance } = await adjustBalance(command, admin.id);
      if (changed) void audit(admin.id, 'adjust', `ID ${command.userId}: ${command.amount > 0 ? '+' : ''}${command.amount}${command.note && ` (${command.note})`}`);
      // Money given by hand is where a stolen admin login would hurt, so every admin hears about it.
      if (changed && command.amount >= 100_000) void notifyAdmins(`👤 Admin @${admin.username ?? admin.id} mijoz ID ${command.userId} balansiga ${command.amount.toLocaleString('ru-RU')} so‘m qo‘shdi. Buni siz qilmagan bo‘lsangiz, darhol tekshiring.`);
      if (changed) await announceAdjustment(command.userId, command.amount, command.note);
      return { ok: true, balance };
    } else if (command.action === 'card') {
      if (!cardIsValid(command.card) || !passesLuhn(command.card)) throw new UserError('Karta raqami xato. Kartadagi 16 raqamni tekshirib yozing.', 400);
      const digits = command.card.replace(/\D/g, ''), card = digits.replace(/(\d{4})(?=\d)/g, '$1 ');
      const before = await saveTexts({ card, cardName: command.name }, admin.id);
      void audit(admin.id, 'card', `${before.card ? `*${before.card.slice(-4)}` : 'yo‘q'} → *${digits.slice(-4)}`);
      // Money goes to this card, so every admin hears about a change.
      await notifyAdmins(`💳 To‘lov kartasi almashtirildi: *${digits.slice(-4)}${command.name && `, ${command.name}`}\n\nMijozlar endi shu kartaga to‘laydi. Buni siz qilmagan bo‘lsangiz, darhol admin panelda to‘g‘rilang.`);
    } else if (command.action === 'close') {
      await saveTexts({ closedText: command.text }, admin.id);
      await saveSettings({ closed: command.closed ? 1 : 0 }, admin.id);
      void audit(admin.id, command.closed ? 'close' : 'open', command.closed ? command.text : '');
    } else if (command.action === 'block') {
      if (getConfig().adminIds.includes(command.userId)) throw new UserError('Adminni bloklab bo‘lmaydi', 400);
      await blockCustomer(command.userId, command.blocked);
      void audit(admin.id, command.blocked ? 'block' : 'unblock', `ID ${command.userId}`);
    } else if (command.action === 'write') {
      await getCustomer(command.userId);
      if (!await writeTo(command.userId, command.text)) throw new UserError('Yuborilmadi: mijoz botni bloklagan yoki hali ochmagan');
      void audit(admin.id, 'write', `ID ${command.userId}: ${command.text}`);
    } else if (command.action === 'note') {
      await setCustomerNote(command.userId, command.text);
      void audit(admin.id, 'note', `ID ${command.userId}`);
    } else if (command.action === 'backup') {
      await sendBackup([admin.id]);
      void audit(admin.id, 'backup');
    } else if (command.action === 'settings') {
      const missing = [...(command.values.autoDelivery || command.values.autoPremium ? missingDeliverySettings() : []), ...(command.values.autoGift ? missingGiftSettings() : []), ...(command.values.rentOn === 2 ? missingRentSettings() : [])];
      if (missing.length) throw new UserError(`Avval Render’ga kiriting: ${missing.join(', ')}`, 400);
      const changed = await saveSettings(command.values, admin.id);
      if (changed.length) void audit(admin.id, 'settings', changed.join(', '));
      const money = changed.filter(line => /^(pricePerStar|dailyStars|dailyPremium|premium\d+|gift\d+|rent\w+|loyal\w+):/.test(line));
      if (money.length) void notifyAdmins(`⚙️ Admin @${admin.username ?? admin.id} sozlamani o‘zgartirdi\n\n${money.join('\n').replace('pricePerStar', '1 Star narxi').replace('dailyStars', 'Kunlik Stars limiti').replace('dailyPremium', 'Kunlik Premium limiti').replace(/^premium(\d+)/gm, 'Premium $1 oy').replace(/^gift(\d+)/gm, '$1 ⭐ sovg‘a narxi').replace(/^rent(\w+)/gm, 'NFT ijara, $1').replace(/^loyalOn/gm, 'Doimiy mijoz chegirmasi').replace(/^loyalFrom(\d)/gm, '$1-daraja, so‘m').replace(/^loyalOff(\d)/gm, '$1-daraja, %')}\n\nBuni siz qilmagan bo‘lsangiz, darhol tekshiring.`);
    } else if (command.action === 'confirm') {
      const order = await confirmManually(command.id, admin.id);
      void audit(admin.id, 'confirm', `${command.id.slice(0, 8)} · ${order.paymentAmount}`);
      await announceConfirmedPayment(order);
    } else if (command.action === 'reject') {
      const order = await rejectOrder(command.id, admin.id);
      void audit(admin.id, 'reject', `${command.id.slice(0, 8)} · ${order.paymentAmount}`);
      if (order.claimedAt) await announceRejection(order); // Whoever never said they paid needs no answer.
    } else if (command.action === 'complete') {
      const finished = await completeOrder(command.id, admin.id);
      void audit(admin.id, 'complete', command.id.slice(0, 8));
      await announceDelivery(finished);
    } else {
      const order = await refundOrder(command.id, admin.id);
      void audit(admin.id, 'refund', `${command.id.slice(0, 8)} · ${order.total}`);
      await announceRefund(order);
    }
    return { ok: true };
  });
}
