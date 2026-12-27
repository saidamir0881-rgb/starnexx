import { z } from 'zod';
import { getChannel } from '@/lib/server/channel';
import { missingSettings, settingLimits } from '@/lib/server/config';
import { DeliveryError } from '@/lib/server/delivery-error';
import { missingDeliverySettings, runDeliveries, testDelivery, testGiftAccount } from '@/lib/server/delivery';
import { missingGiftSettings } from '@/lib/server/gift-account';
import { shopGifts } from '@/lib/server/gift-list';
import { audit } from '@/lib/server/stats';
import { requireAdmin, respond } from '@/lib/server/http';
import { adjustBalance, completeOrder, confirmManually, getAdminOverview, getShopConfig, payWeeklyBonus, refundOrder, rejectOrder, requestDelivery, saveSettings, UserError } from '@/lib/server/store';
import { announceAdjustment, announceBonus, announceConfirmedPayment, announceDelivery, announceRefund, announceRejection, telegramCall } from '@/lib/server/telegram';

export const dynamic = 'force-dynamic';

const setting = z.number().int();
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
      gifts: await shopGifts(config),
      settings: Object.fromEntries(Object.keys(settingLimits).map(name => [name, config[name as keyof typeof settingLimits]])),
      missingDelivery: missingDeliverySettings(),
      missingGift: missingGiftSettings(),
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
      z.object({ action: z.literal('adjust'), userId: z.number().int().positive(), amount: z.number().int().min(-10_000_000).max(10_000_000).refine(n => n !== 0), note: z.string().trim().max(200), requestId: z.string().uuid() }),
      z.object({ action: z.literal('settings'), values: settingsInput }),
    ]).safeParse(await request.json().catch(() => null));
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
    } else if (command.action === 'deliver') {
      await requestDelivery(command.id);
      runDeliveries();
      void audit(admin.id, 'deliver', command.id.slice(0, 8));
    } else if (command.action === 'adjust') {
      const { changed, balance } = await adjustBalance(command, admin.id);
      if (changed) void audit(admin.id, 'adjust', `ID ${command.userId}: ${command.amount > 0 ? '+' : ''}${command.amount}${command.note && ` (${command.note})`}`);
      if (changed) await announceAdjustment(command.userId, command.amount, command.note);
      return { ok: true, balance };
    } else if (command.action === 'settings') {
      const missing = [...(command.values.autoDelivery ? missingDeliverySettings() : []), ...(command.values.autoGift ? missingGiftSettings() : [])];
      if (missing.length) throw new UserError(`Avval Render’ga kiriting: ${missing.join(', ')}`, 400);
      const changed = await saveSettings(command.values, admin.id);
      if (changed.length) void audit(admin.id, 'settings', changed.join(', '));
    } else if (command.action === 'confirm') {
      const order = await confirmManually(command.id, admin.id);
      void audit(admin.id, 'confirm', `${command.id.slice(0, 8)} · ${order.paymentAmount}`);
      await announceConfirmedPayment(order);
    } else if (command.action === 'reject') {
      const order = await rejectOrder(command.id, admin.id);
      void audit(admin.id, 'reject', `${command.id.slice(0, 8)} · ${order.paymentAmount}`);
      await announceRejection(order);
    } else if (command.action === 'complete') {
      const { order, cashback } = await completeOrder(command.id, admin.id);
      void audit(admin.id, 'complete', command.id.slice(0, 8));
      await announceDelivery(order, cashback);
    } else {
      const order = await refundOrder(command.id, admin.id);
      void audit(admin.id, 'refund', `${command.id.slice(0, 8)} · ${order.total}`);
      await announceRefund(order);
    }
    return { ok: true };
  });
}
