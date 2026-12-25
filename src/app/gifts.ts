import type { Order } from './client';

/** Telegram's gifts, with pictures drawn from its own animations in public/gifts/. The shop has one price for each size. */
export const giftSizes = [15, 25, 50, 100] as const;
export type GiftSize = typeof giftSizes[number];
export type Gift = { id: string; emoji: string; name: string; stars: GiftSize; /** Telegram no longer lists it: kept only so that earlier orders have a name. */ retired?: true };
export const gifts: Gift[] = [
  { id: 'bear', emoji: '🧸', name: 'Ayiqcha', stars: 15, retired: true },
  { id: 'angel-bear', emoji: '🧸', name: 'Farishta ayiqcha', stars: 50 }, { id: 'heart', emoji: '💝', name: 'Yurakcha', stars: 15 },
  { id: 'box', emoji: '🎁', name: 'Sovg‘a qutisi', stars: 25 }, { id: 'rose', emoji: '🌹', name: 'Atirgul', stars: 25 },
  { id: 'cake', emoji: '🎂', name: 'Tort', stars: 50 }, { id: 'flowers', emoji: '💐', name: 'Guldasta', stars: 50 },
  { id: 'rocket', emoji: '🚀', name: 'Raketa', stars: 50 }, { id: 'champagne', emoji: '🍾', name: 'Shampan', stars: 50 },
  { id: 'cup', emoji: '🏆', name: 'Kubok', stars: 100 }, { id: 'ring', emoji: '💍', name: 'Uzuk', stars: 100 }, { id: 'diamond', emoji: '💎', name: 'Olmos', stars: 100 },
];
export const giftsOnSale = gifts.filter(gift => !gift.retired);
export const findGift = (id: string | null) => gifts.find(gift => gift.id === id);

/** What was ordered, without the receiver. */
export function itemLabel(order: Pick<Order, 'kind' | 'gift' | 'quantity'>) {
  if (order.kind === 'balance') return 'Balans to‘ldirish';
  const gift = findGift(order.gift);
  return gift ? `${gift.emoji} ${gift.name}` : order.kind === 'gift' ? '🎁 Sovg‘a' : `${order.quantity.toLocaleString('ru-RU')} ⭐`;
}
export const orderLabel = (order: Pick<Order, 'kind' | 'gift' | 'quantity' | 'recipient'>) => order.kind === 'balance' ? itemLabel(order) : `${itemLabel(order)} → @${order.recipient}`;
