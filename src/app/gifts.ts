import type { Order } from './client';

/** The shop has one price for each size of gift. */
export const giftSizes = [15, 25, 50, 100] as const;
export type GiftSize = typeof giftSizes[number];
/** A gift Telegram sells right now; `id` is Telegram's own. */
export type Gift = { id: string; emoji: string; name: string; stars: GiftSize; price: number; picture: string };

/** Names for the gifts we know. Those with `art` have a picture drawn from Telegram's animation in public/gifts/. */
const known: { id: string; slug: string; emoji: string; name: string; art?: false }[] = [
  { id: '5170233102089322756', slug: 'bear', emoji: '🧸', name: 'Ayiqcha', art: false }, { id: '5868290979907241513', slug: 'angel-bear', emoji: '🧸', name: 'Farishta ayiqcha' },
  { id: '5170145012310081615', slug: 'heart', emoji: '💝', name: 'Yurakcha' }, { id: '5170250947678437525', slug: 'box', emoji: '🎁', name: 'Sovg‘a qutisi' },
  { id: '5168103777563050263', slug: 'rose', emoji: '🌹', name: 'Atirgul' }, { id: '5170144170496491616', slug: 'cake', emoji: '🎂', name: 'Tort' },
  { id: '5170314324215857265', slug: 'flowers', emoji: '💐', name: 'Guldasta' }, { id: '5170564780938756245', slug: 'rocket', emoji: '🚀', name: 'Raketa' },
  { id: '6028601630662853006', slug: 'champagne', emoji: '🍾', name: 'Shampan' }, { id: '5168043875654172773', slug: 'cup', emoji: '🏆', name: 'Kubok' },
  { id: '5170690322832818290', slug: 'ring', emoji: '💍', name: 'Uzuk' }, { id: '5170521118301225164', slug: 'diamond', emoji: '💎', name: 'Olmos' },
];
export const giftName = (id: string, emoji: string) => known.find(gift => gift.id === id)?.name ?? (emoji === '🧸' ? 'Yangi ayiqcha' : 'Yangi sovg‘a');
export function giftPicture(id: string) {
  const gift = known.find(gift => gift.id === id);
  return gift && gift.art !== false ? `/gifts/${gift.slug}.webp` : `/api/gifts?id=${id}`;
}
/** Bears first, then from cheap to dear, each size in the order above. */
export function sortGifts<T extends { id: string; emoji: string; stars: number }>(gifts: T[]) {
  const place = (gift: T) => (gift.emoji === '🧸' ? 0 : 1000) + gift.stars + (known.findIndex(item => item.id === gift.id) + 1) / 100;
  return [...gifts].sort((a, b) => place(a) - place(b));
}

/** What was ordered, without the receiver. */
export function itemLabel(order: Pick<Order, 'kind' | 'gift' | 'giftLabel' | 'quantity'>) {
  if (order.kind === 'balance') return 'Balans to‘ldirish';
  if (order.kind === 'stars') return `${order.quantity.toLocaleString('ru-RU')} ⭐`;
  // The first gift orders were saved with our own short name only.
  const gift = known.find(gift => gift.slug === order.gift);
  return order.giftLabel ?? (gift ? `${gift.emoji} ${gift.name}` : '🎁 Sovg‘a');
}
export const orderLabel = (order: Pick<Order, 'kind' | 'gift' | 'giftLabel' | 'quantity' | 'recipient'>) => order.kind === 'balance' ? itemLabel(order) : `${itemLabel(order)} → @${order.recipient}`;
