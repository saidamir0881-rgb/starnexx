/** Telegram sells Premium as a present for these many months only. */
export const premiumMonths = [3, 6, 12] as const;
export type PremiumMonths = typeof premiumMonths[number];
export type PremiumPlan = { months: PremiumMonths; price: number; /** Before the sale. */ was?: number };
export const premiumLabel = (months: number) => `👑 Telegram Premium, ${months} oy`;
