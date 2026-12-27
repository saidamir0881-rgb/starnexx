import { Star } from 'lucide-react';

export type ShopReviews = { average: number; count: number; words: { name: string; stars: number; text: string }[] };

/** The average of every rating, and the words that buyers wrote themselves. */
export function Reviews({ reviews }: { reviews: ShopReviews }) {
  return <section className="reviews" aria-label="Mijozlar bahosi">
    <div className="reviews-head"><strong>Mijozlar bahosi</strong><span><Star size={16} fill="currentColor"/> <b>{reviews.average.toFixed(1)}</b> · {reviews.count.toLocaleString('ru-RU')} ta baho</span></div>
    {reviews.words.length > 0 && <div className="reviews-list">{reviews.words.map((review, i) => <figure key={i}><figcaption><b>{review.name}</b><span aria-label={`${review.stars} baho`}>{Array.from({ length: review.stars }, (_, star) => <Star key={star} size={12} fill="currentColor"/>)}</span></figcaption><blockquote>{review.text}</blockquote></figure>)}</div>}
  </section>;
}
