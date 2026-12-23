import { z } from 'zod';
import { getConfig, missingSettings } from '@/lib/server/config';
import { requireAdmin, respond } from '@/lib/server/http';
import { completeOrder, confirmManually, getAdminOverview, payWeeklyBonus, refundOrder, UserError } from '@/lib/server/store';
import { announceBonus, announceConfirmedPayment, announceDelivery, announceRefund, telegramCall } from '@/lib/server/telegram';

export const dynamic = 'force-dynamic';

type WebhookInfo = { url?: string; pending_update_count?: number; last_error_message?: string };

export function GET(request: Request) {
  return respond(async () => {
    requireAdmin(request);
    const params = new URL(request.url).searchParams;
    const config = getConfig();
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
    ]).safeParse(await request.json().catch(() => null));
    if (!input.success) throw new UserError('So‘rov noto‘g‘ri', 400);
    const command = input.data;
    if (command.action === 'weekly_bonus') {
      const { amount, winners } = await payWeeklyBonus();
      await Promise.all(winners.map(winner => announceBonus(winner.userId, amount)));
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
