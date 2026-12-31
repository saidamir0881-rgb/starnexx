import { closedNote } from '@/app/support';
import { currentSale, starPrice, getConfig, missingSettings, premiumPlans, weeklyPrizes } from '@/lib/server/config';
import { missingGiftSettings } from '@/lib/server/gift-account';
import { shopGifts } from '@/lib/server/gift-list';
import { limitVisitor } from '@/lib/server/guard';
import { respond } from '@/lib/server/http';
import { missingRentSettings } from '@/lib/server/rent';
import { shopReviews } from '@/lib/server/reviews';
import { getShopConfig } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return respond(async () => {
    limitVisitor(request);
    const { appUrl, openUrl } = getConfig();
    const config = await getShopConfig();
    const sale = currentSale(config);
    return {
      pricePerStar: starPrice(config), starList: config.pricePerStar, sale: Math.max(sale.stars, sale.gifts, sale.premium, ...Object.values(sale.items)) ? sale : null, minStars: config.minStars, maxStars: config.maxStars,
      cashbackPercent: config.cashbackPercent, ranking: config.rankingOn === 1, weeklyPrizes: config.rankingOn ? weeklyPrizes(config) : [], gifts: config.giftsOn ? await shopGifts(config) : [],
      giftTimes: config.giftsOn === 1 && config.autoGift === 1 && !missingGiftSettings().length,
      premium: config.premiumOn ? premiumPlans(config) : [], premiumAsk: !config.premiumOn && config.premiumAsk === 1,
      renting: config.rentOn === 2 && !missingRentSettings().length,
      promo: config.promoOn === 1,
      reviews: config.reviewsOn ? await shopReviews().catch(() => null) : null, // The shop sells without them too.
      waitingPage: openUrl && openUrl !== appUrl ? openUrl : null,
      closed: config.closed ? config.closedText || closedNote : null,
      paymentsReady: missingSettings(config).length === 0,
    };
  });
}
