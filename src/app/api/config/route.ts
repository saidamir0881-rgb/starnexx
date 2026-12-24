import { missingSettings } from '@/lib/server/config';
import { respond } from '@/lib/server/http';
import { getShopConfig } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export function GET() {
  return respond(async () => {
    const config = await getShopConfig();
    return {
      pricePerStar: config.pricePerStar, minStars: config.minStars, maxStars: config.maxStars,
      cashbackPercent: config.cashbackPercent, weeklyBonus: config.weeklyBonus, paymentsReady: missingSettings(config).length === 0,
    };
  });
}
