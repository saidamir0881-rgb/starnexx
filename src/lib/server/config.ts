import { premiumMonths, type PremiumPlan } from '@/app/premium';
import { mostSale, saleOf, salePrice, type Sale } from '@/app/sale';

function int(name: string, fallback: number, min: number, max: number) {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${name} must be an integer from ${min} to ${max}`);
  return value;
}

export const cardIsValid = (card: string) => /^[\d\s-]{16,23}$/.test(card) && /^\d{16,19}$/.test(card.replace(/\D/g, ''));

/** Shop settings an admin may change in the panel; the env value is only the starting one. */
export const settingLimits = {
  pricePerStar: [1, 1_000_000], minStars: [1, 1_000_000], maxStars: [1, 1_000_000], cashbackPercent: [0, 50], 
  /** Weekly prizes in so'm for the first, second and third place. */
  weeklyBonus: [0, 10_000_000], weeklyBonus2: [0, 10_000_000], weeklyBonus3: [0, 10_000_000],
  /** Automatic Stars delivery: on or off, Stars per day, so'm per TON (0: market rate), TON left in the wallet that triggers a warning. */
  autoDelivery: [0, 1], dailyStars: [0, 1_000_000], tonRate: [0, 10_000_000], lowTon: [0, 10_000],
  /** Telegram channel: post every sale, post the day's total at 23:59, ask customers to join before they buy. */
  channelPosts: [0, 1], channelReport: [0, 1], channelRequired: [0, 1],
  /** The admin's own report at 09:00, and minutes after which a waiting order is pointed out (0: never). */
  morningReport: [0, 1], alertMinutes: [0, 1440],
  /** The shop takes no orders, and a copy of the data goes to the admin every Monday. */
  closed: [0, 1], weeklyBackup: [0, 1],
  /** So'm for whoever invited a customer: when the friend joins the channel, when they get their first purchase (0: off), and for how many friends. */
  referralJoin: [0, 100_000], referralBuy: [0, 100_000], referralFriends: [1, 10_000],
  /** Ask once whoever opened a top-up and did not pay; tell the admin when something is sold too close to its cost. */
  remindUnpaid: [0, 1], profitAlert: [0, 1],
  /** Tell all customers and the channel, with a picture, when Telegram brings out a new gift that the shop sells. */
  giftNews: [0, 1],
  /** Percent off Stars, gifts and Premium, and when that ends (Unix seconds, 0: when the admin ends it). The prices themselves stay as they are. */
  saleStars: [0, mostSale], saleGifts: [0, mostSale], salePremium: [0, mostSale], saleUntil: [0, 10_000_000_000],
  /** For how many people the sale is, each buying one thing (0: for everybody), and when it began: places are counted from there. */
  saleLimit: [0, 100_000], saleSince: [0, 10_000_000_000],
  /** Regular customers: whoever has paid in this many so'm by card gets this many percent off everything but rentals, in two steps (0: no such step). */
  loyalOn: [0, 1], loyalFrom1: [0, 100_000_000], loyalOff1: [0, 20], loyalFrom2: [0, 100_000_000], loyalOff2: [0, 20],
  /** While Premium has no price, the shop shows it with a button that writes to the admin. */
  premiumAsk: [0, 1],
  /** Gifts are given automatically from the shop's Telegram account. */
  autoGift: [0, 1],
  /** Gifts: on sale or not, and the price in so'm of a gift that costs 15, 25, 50 or 100 Stars. */
  giftsOn: [0, 1], gift15: [1, 10_000_000], gift25: [1, 10_000_000], gift50: [1, 10_000_000], gift100: [1, 10_000_000],
  /** Telegram Premium: on sale or not, delivered automatically or not, how many a day at most, and the prices in so'm for 3, 6 and 12 months (0: not sold). */
  premiumOn: [0, 1], autoPremium: [0, 1], dailyPremium: [0, 1000], premium3: [0, 10_000_000], premium6: [0, 10_000_000], premium12: [0, 10_000_000],
  /** NFT rental: 0 off, 1 only admins see it, 2 on sale. In so'm: the network's fee, the share for each day, the least share in percent,
   *  and the dearest rental that is offered. */
  rentOn: [0, 2], rentFee: [0, 100_000], rentDaily: [0, 100_000], rentPercent: [0, 500], rentMax: [1000, 100_000_000],
  /** The shop's look: 0 follows the calendar, 1–4 is winter, spring, summer or autumn. */
  /** Buyers are asked for a rating, and the shop shows what they said. */
  reviewsOn: [0, 1], promoOn: [0, 1], rankingOn: [0, 1],
} as const satisfies Record<string, readonly [number, number]>;
export type SettingName = keyof typeof settingLimits;

/** Read at request time so that changing an env value only needs a restart, not a rebuild. */
export function getConfig() {
  const env = process.env;
  const card = (env['HUMO_PAYMENT_CARD'] || env['NEXT_PUBLIC_HUMO_PAYMENT_CARD'] || '').trim();
  return {
    botToken: env.TELEGRAM_BOT_TOKEN?.trim() || '',
    webhookSecret: env.TELEGRAM_WEBHOOK_SECRET?.trim() || '',
    appUrl: (env.TELEGRAM_WEB_APP_URL || env.RENDER_EXTERNAL_URL || '').trim(),
    /** What the bot's button opens: the waiting page in splash/ when it is published, otherwise the shop itself. */
    openUrl: (env.TELEGRAM_OPEN_URL || env.TELEGRAM_WEB_APP_URL || env.RENDER_EXTERNAL_URL || '').trim(),
    /** Telegram IDs that may open the admin panel. Payment notices are trusted only from these accounts. */
    adminIds: (env.ADMIN_TELEGRAM_IDS || '').split(',').map(id => Number(id.trim())).filter(id => Number.isSafeInteger(id) && id > 0),
    card: cardIsValid(card) ? card : null,
    cardName: (env['HUMO_PAYMENT_CARD_NAME'] || env['NEXT_PUBLIC_HUMO_PAYMENT_CARD_NAME'] || '').trim(),
    pricePerStar: int('PRICE_PER_STAR', 205, ...settingLimits.pricePerStar),
    minStars: int('MIN_STARS', 50, ...settingLimits.minStars),
    maxStars: int('MAX_STARS', 10_000, ...settingLimits.maxStars),
    cashbackPercent: int('CASHBACK_PERCENT', 1, ...settingLimits.cashbackPercent),
    weeklyBonus: int('WEEKLY_BONUS', 10_000, ...settingLimits.weeklyBonus),
    weeklyBonus2: 5_000,
    weeklyBonus3: 3_000,
    autoDelivery: 0,
    dailyStars: 1000,
    tonRate: 0,
    lowTon: 5,
    channelPosts: 1,
    channelReport: 1,
    channelRequired: 1,
    morningReport: 1,
    closed: 0,
    /** What customers read while the shop is closed. */
    closedText: '',
    weeklyBackup: 1,
    referralJoin: 200,
    referralBuy: 300,
    referralFriends: 10,
    remindUnpaid: 1,
    profitAlert: 1,
    giftNews: 1,
    premiumAsk: 1,
    loyalOn: 0,
    loyalFrom1: 100_000,
    loyalOff1: 2,
    loyalFrom2: 500_000,
    loyalOff2: 4,
    saleStars: 0,
    saleGifts: 0,
    salePremium: 0,
    saleUntil: 0,
    saleLimit: 0,
    saleSince: 0,
    /** Counted from the orders: people who bought in a limited sale, and places nobody has taken or is paying for. */
    saleTaken: 0,
    saleLeft: 0,
    /** Percent off single goods, as JSON. */
    saleItems: '',
    alertMinutes: 10,
    autoGift: 0,
    giftsOn: 0,
    gift15: 3_000,
    gift25: 5_000,
    gift50: 10_000,
    gift100: 20_000,
    rentOn: 1,
    rentFee: 1_000,
    rentDaily: 100,
    rentPercent: 15,
    rentMax: 3_000_000,
    reviewsOn: 1,
    promoOn: 0,
    rankingOn: 0,
    premiumOn: 0,
    autoPremium: 0,
    dailyPremium: 10,
    premium3: 0,
    premium6: 0,
    premium12: 0,
    paymentMinutes: int('PAYMENT_WINDOW_MINUTES', 30, 5, 1440),
  };
}

export type AppConfig = ReturnType<typeof getConfig>;

/** The sale as it is this second: it ends by itself. */
export function currentSale(config: AppConfig): Sale {
  const over = (config.saleUntil > 0 && config.saleUntil * 1000 <= Date.now()) || (config.saleLimit > 0 && config.saleLeft <= 0);
  return { stars: over ? 0 : config.saleStars, gifts: over ? 0 : config.saleGifts, premium: over ? 0 : config.salePremium, until: config.saleUntil, limit: config.saleLimit, left: config.saleLeft, items: over || !config.saleItems ? {} : JSON.parse(config.saleItems) as Record<string, number> };
}
/** What a customer pays for a Star now, when buying this many. */
export const starPrice = (config: AppConfig, quantity = 0) => salePrice(config.pricePerStar, saleOf(currentSale(config), 'stars', quantity));

export const premiumPlans = (config: AppConfig): PremiumPlan[] => premiumMonths.map(months => { const was = config[`premium${months}`], price = salePrice(was, saleOf(currentSale(config), 'premium', months)); return { months, price, ...(price < was ? { was } : {}) }; }).filter(plan => plan.price > 0);

export const weeklyPrizes = (config: AppConfig) => [config.weeklyBonus, config.weeklyBonus2, config.weeklyBonus3];

/** What still has to be set before customers can pay by card. */
export function missingSettings(config: AppConfig) {
  const missing: string[] = [];
  if (!config.botToken) missing.push('TELEGRAM_BOT_TOKEN');
  if (!config.webhookSecret) missing.push('TELEGRAM_WEBHOOK_SECRET');
  if (!config.appUrl) missing.push('TELEGRAM_WEB_APP_URL');
  if (!config.adminIds.length) missing.push('ADMIN_TELEGRAM_IDS');
  if (!config.card) missing.push('HUMO_PAYMENT_CARD');
  return missing;
}
