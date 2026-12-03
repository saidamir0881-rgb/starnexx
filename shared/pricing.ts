export const PRICE_PER_STAR = 200;
export const MIN_STARS = 1;
export const MAX_STARS = 10_000;
export function calculateStarsPrice(quantity: number): number {
  if (!Number.isSafeInteger(quantity) || quantity < MIN_STARS || quantity > MAX_STARS) throw new RangeError(`Stars quantity must be an integer from ${MIN_STARS} to ${MAX_STARS}`);
  return quantity * PRICE_PER_STAR;
}
