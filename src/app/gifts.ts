import type { Order } from './client';

/** The shop has one price for each size of gift. */
export const giftSizes = [15, 25, 50, 100] as const;
export type GiftSize = typeof giftSizes[number];
/** A gift Telegram sells right now; `id` is Telegram's own. */
export type Gift = { id: string; emoji: string; name: string; stars: GiftSize; price: number; /** Before the sale. */ was?: number; picture: string; animation: string; /** The light behind it in the shop. */ tint: string };

/** Names for the gifts we know. Those with `art` have a picture drawn from Telegram's animation in public/gifts/. */
const known: { id: string; slug: string; emoji: string; name: string; tint: string; art?: false }[] = [
  { id: '5884084605446784134', slug: 'newyear-bear', emoji: '🧸', name: 'Yangi yil ayiqchasi', tint: '#ff5a4d' },
  { id: '5170233102089322756', slug: 'bear', emoji: '🧸', name: 'Ayiqcha', tint: '#d99a5b', art: false }, { id: '5868290979907241513', slug: 'angel-bear', emoji: '🧸', name: 'Farishta ayiqcha', tint: '#ffc94d' },
  { id: '5170145012310081615', slug: 'heart', emoji: '💝', name: 'Yurakcha', tint: '#ff4f9a' }, { id: '5170250947678437525', slug: 'box', emoji: '🎁', name: 'Sovg‘a qutisi', tint: '#ff6a3d' },
  { id: '5168103777563050263', slug: 'rose', emoji: '🌹', name: 'Atirgul', tint: '#ff3b52' }, { id: '5170144170496491616', slug: 'cake', emoji: '🎂', name: 'Tort', tint: '#ffb199' },
  { id: '5170314324215857265', slug: 'flowers', emoji: '💐', name: 'Guldasta', tint: '#c06bff' }, { id: '5170564780938756245', slug: 'rocket', emoji: '🚀', name: 'Raketa', tint: '#4c8dff' },
  { id: '6028601630662853006', slug: 'champagne', emoji: '🍾', name: 'Shampan', tint: '#5fd47a' }, { id: '5168043875654172773', slug: 'cup', emoji: '🏆', name: 'Kubok', tint: '#ffb020' },
  { id: '5170690322832818290', slug: 'ring', emoji: '💍', name: 'Uzuk', tint: '#8fd3ff' }, { id: '5170521118301225164', slug: 'diamond', emoji: '💎', name: 'Olmos', tint: '#38a5ff' },
];
export const giftName = (id: string, emoji: string) => known.find(gift => gift.id === id)?.name ?? (emoji === '🧸' ? 'Yangi ayiqcha' : 'Yangi sovg‘a');
export function giftLook(id: string) {
  const gift = known.find(gift => gift.id === id), tint = gift?.tint ?? '#ffb82e';
  return gift && gift.art !== false ? { picture: `/gifts/${gift.slug}.webp`, animation: `/gifts/${gift.slug}.tgs`, tint } : { picture: `/api/gifts?id=${id}`, animation: `/api/gifts?id=${id}&animated=1`, tint };
}
/** Bears first, then from cheap to dear, each size in the order above. */
export function sortGifts<T extends { id: string; emoji: string; stars: number }>(gifts: T[]) {
  const place = (gift: T) => (gift.emoji === '🧸' ? 0 : 1000) + gift.stars + (known.findIndex(item => item.id === gift.id) + 1) / 100;
  return [...gifts].sort((a, b) => place(a) - place(b));
}

/** Words that go with a gift. They leave from the shop's own Telegram account, so nobody may advertise with them. */
export const noteLength = 100;
export const noteAllowed = (note: string) => note.length <= noteLength && !/https?:|www\.|t\.me|@\w|\b[\w-]+\.(?:com|uz|ru|me|net|org|io|app|shop|xyz)\b/i.test(note);
export const noteIdeas = ['Tug‘ilgan kuning bilan!', 'Yangi yil muborak!', 'Rahmat senga!'];

/** What was ordered, without the receiver. */
export function itemLabel(order: Pick<Order, 'kind' | 'gift' | 'giftLabel' | 'quantity'>) {
  if (order.kind === 'balance') return 'Balans to‘ldirish';
  if (order.kind === 'stars') return `${order.quantity.toLocaleString('ru-RU')} ⭐`;
  // The first gift orders were saved with our own short name only.
  const gift = known.find(gift => gift.slug === order.gift);
  return order.giftLabel ?? (gift ? `${gift.emoji} ${gift.name}` : '🎁 Sovg‘a');
}
export const orderLabel = (order: Pick<Order, 'kind' | 'gift' | 'giftLabel' | 'quantity' | 'recipient'>) => order.kind === 'balance' || order.kind === 'nft' ? itemLabel(order) : `${itemLabel(order)} → @${order.recipient}`;

/** How far ahead a gift can be planned. The free server has to stay awake all that time. */
export const planDays = 7;
const monthNames = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
/** "1-yanvar, 09:00" by the clock of Tashkent, wherever the reader is. */
export function sendTime(at: string | number | Date) {
  const day = new Date(new Date(at).getTime() + 5 * 3600_000);
  return `${day.getUTCDate()}-${monthNames[day.getUTCMonth()]}, ${String(day.getUTCHours()).padStart(2, '0')}:${String(day.getUTCMinutes()).padStart(2, '0')}`;
}
