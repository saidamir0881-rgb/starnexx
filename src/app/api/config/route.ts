import { NextResponse } from 'next/server';
import { MAX_STARS, MIN_STARS, PRICE_PER_STAR } from '../../../../shared/pricing';

export function GET() {
  return NextResponse.json({ pricePerStar: PRICE_PER_STAR, minStars: MIN_STARS, maxStars: MAX_STARS, paymentMode: 'mock', starsProvider: 'mock', demo: true });
}
