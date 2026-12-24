import { z } from 'zod';
import { missingSettings, settingLimits } from '@/lib/server/config';
import { requireAdmin, respond } from '@/lib/server/http';
import { adjustBalance, completeOrder, confirmManually, getAdminOverview, getShopConfig, payWeeklyBonus, refundOrder, saveSettings, UserError } from '@/lib/server/store';
import { announceAdjustment, announceBonus, announceConfirmedPayment, announceDelivery, announceRefund, telegramCall } from '@/lib/server/telegram';

export const dynamic = 'force-dynamic';

const setting = z.number().int();
const settingsInput = z.object(Object.fromEntries(Object.keys(settingLimits).map(name => [name, setting.optional()])) as Record<keyof typeof settingLimits, z.ZodOptional<typeof setting>>).strict();
type WebhookInfo = { url?: string; pending_update_count?: number; last_error_message?: string };

export function GET(request: Request) {
  return respond(async () => {
    requireAdmin(request);
    const params = new URL(request.url).searchParams;
    const config = await getShopConfig();
    const [overview, webhook] = await Promise.all([
      getAdminOverview((params.get('search') || '').trim().replace(/^@/, '').slice(0, 100), params.get('status') || 'all'),
      telegramCall<WebhookInfo>('getWebhookInfo', {}).catch(() => null),
    ]);
    return {
      ...overview,
      settings: { pricePerStar: config.pricePerStar, minStars: config.minStars, maxStars: config.maxStars, cashbackPercent: config.cashbackPercent, weeklyBonus: config.weeklyBonus },
      missing: missingSettings(config),
      webhook: webhook && { registered: Boolean(webhook.url), pending: webhook.pending_update_count ?? 0, lastError: webhook.last_error_message ?? null },
    };
  });
}

export function POST(request: Request) {
  return respond(async () => {
    const admin = requireAdmin(request);
    const input = z.discriminatedUnion('action', [
      z.object({ action: z.enum(['confirm', 'complete', 'refund']), id: z.string().uuid() }),
      z.object({ action: z.literal('weekly_bonus') }),
      z.object({ action: z.literal('adjust'), userId: z.number().int().positive(), amount: z.number().int().min(-10_000_000).max(10_000_000).refine(n => n !== 0), note: z.string().trim().max(200), requestId: z.string().uuid() }),
      z.object({ action: z.literal('settings'), values: settingsInput }),
    ]).safeParse(await request.json().catch(() => null));
    if (!input.success) throw new UserError('So‘rov noto‘g‘ri', 400);
    const command = input.data;
    if (command.action === 'weekly_bonus') {
      const { amount, winners } = await payWeeklyBonus();
      await Promise.all(winners.map(winner => announceBonus(winner.userId, amount)));
    } else if (command.action === 'adjust') {
      const { changed, balance } = await adjustBalance(command, admin.id);
      if (changed) await announceAdjustment(command.userId, command.amount, command.note);
      return { ok: true, balance };
    } else if (command.action === 'settings') {
      await saveSettings(command.values, admin.id);
    } else if (command.action === 'confirm') {
      await announceConfirmedPayment(await confirmManually(command.id, admin.id));
    } else if (command.action === 'complete') {
      const { order, cashback } = await completeOrder(command.id, admin.id);
      await announceDelivery(order, cashback);
    } else {
      await announceRefund(await refundOrder(command.id, admin.id));
    }
    return { ok: true };
  });
}
