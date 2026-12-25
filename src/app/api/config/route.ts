import { missingSettings, weeklyPrizes } from '@/lib/server/config';
import { shopGifts } from '@/lib/server/gift-list';
import { respond } from '@/lib/server/http';
import { getShopConfig } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export function GET() {
  return respond(async () => {
    const config = await getShopConfig();
    return {
      pricePerStar: config.pricePerStar, minStars: config.minStars, maxStars: config.maxStars,
      cashbackPercent: config.cashbackPercent, weeklyPrizes: weeklyPrizes(config), gifts: config.giftsOn ? await shopGifts(config) : [],
      paymentsReady: missingSettings(config).length === 0,
    };
  });
}
