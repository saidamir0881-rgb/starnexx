import { closedNote } from '@/app/support';
import { getConfig, missingSettings, premiumPlans, weeklyPrizes } from '@/lib/server/config';
import { shopGifts } from '@/lib/server/gift-list';
import { limitVisitor } from '@/lib/server/guard';
import { respond } from '@/lib/server/http';
import { shopReviews } from '@/lib/server/reviews';
import { getShopConfig } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return respond(async () => {
    limitVisitor(request);
    const { appUrl, openUrl } = getConfig();
    const config = await getShopConfig();
    return {
      pricePerStar: config.pricePerStar, minStars: config.minStars, maxStars: config.maxStars,
      cashbackPercent: config.cashbackPercent, weeklyPrizes: weeklyPrizes(config), gifts: config.giftsOn ? await shopGifts(config) : [],
      premium: config.premiumOn ? premiumPlans(config) : [],
      season: config.season,
      reviews: config.reviewsOn ? await shopReviews().catch(() => null) : null, // The shop sells without them too.
      waitingPage: openUrl && openUrl !== appUrl ? openUrl : null,
      closed: config.closed ? config.closedText || closedNote : null,
      paymentsReady: missingSettings(config).length === 0,
    };
  });
}
