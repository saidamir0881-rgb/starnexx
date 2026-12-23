import { getConfig, missingSettings } from '@/lib/server/config';
import { respond } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

export function GET() {
  return respond(async () => {
    const config = getConfig();
    return {
      pricePerStar: config.pricePerStar, minStars: config.minStars, maxStars: config.maxStars,
      cashbackPercent: config.cashbackPercent, weeklyBonus: config.weeklyBonus, paymentsReady: missingSettings(config).length === 0,
    };
  });
}
