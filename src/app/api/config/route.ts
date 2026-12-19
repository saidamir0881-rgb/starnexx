import { NextResponse } from 'next/server';
import { MAX_STARS, MIN_STARS, PRICE_PER_STAR } from '../../../../shared/pricing';

export function GET() {
  const card = process.env.NEXT_PUBLIC_HUMO_PAYMENT_CARD || '';
  const humoPaymentCard = /^[\d\s-]{16,23}$/.test(card) && card.replace(/\D/g, '').length >= 16 && card.replace(/\D/g, '').length <= 19 ? card : null;
  return NextResponse.json({ pricePerStar: PRICE_PER_STAR, minStars: MIN_STARS, maxStars: MAX_STARS, paymentMode: 'local', starsProvider: 'mock', humoPaymentCard });
}
