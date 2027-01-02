type TelegramWebApp = {
  initData?: string;
  platform?: string;
  initDataUnsafe?: { user?: { id: number; username?: string; first_name?: string; photo_url?: string } };
  ready?: () => void; expand?: () => void; close?: () => void;
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string, options?: { try_browser?: string }) => void;
  HapticFeedback?: { selectionChanged?: () => void; notificationOccurred?: (type: 'success' | 'warning') => void };
  BackButton?: { show?: () => void; hide?: () => void; onClick?: (fn: () => void) => void; offClick?: (fn: () => void) => void };
};
declare global { interface Window { Telegram?: { WebApp?: TelegramWebApp } } }

export type DeliveryState = 'queued' | 'preparing' | 'sending' | 'landed' | 'done' | 'failed' | 'review' | 'cancelled';
export type OrderStatus = 'awaiting_payment' | 'paid' | 'completed' | 'expired' | 'cancelled' | 'refunded';
export type Order = {
  id: string; userId: number; kind: 'stars' | 'gift' | 'premium' | 'nft' | 'balance'; gift: string | null; giftLabel: string | null; method: 'card' | 'balance'; recipient: string; quantity: number;
  total: number; paymentAmount: number; status: OrderStatus; createdAt: string; expiresAt: string; claimedAt: string | null; checkAt: string | null; rejectedAt: string | null;
  paidAt: string | null; delivery: DeliveryState | null; outOfStock: boolean; rentEndsAt: string | null; /** Bought more days for a running rental. */ extension: boolean; /** The rental still runs and this order says when it ends. */ extendable: boolean;
  /** The buyer's words that go with a gift. */ note: string | null; /** The hour the buyer chose for a gift. */ sendAt: string | null;
  /** Of a top-up: what is bought by itself once the money is in, the order that came of it, or why there is none. */
  thenBuy: { label: string; recipient: string; sendAt: number | null } | null; thenOrder: string | null; thenNote: string | null;
};
/** The least and the most that can be put on the balance at once, in so'm. */
export const leastTopup = 5_000, mostTopup = 10_000_000;
/** What to transfer when this much is missing: exactly that, so nobody pays more than they need. Only below the least does a rest stay on the balance. */
export const topupFor = (short: number) => Math.min(mostTopup, Math.max(leastTopup, short));
/** A paid gift that waits for the hour its buyer chose. */
export const isPlanned = (order: { status: OrderStatus; delivery: DeliveryState | null; sendAt: string | Date | null }) => order.status === 'paid' && !order.delivery && order.sendAt !== null && new Date(order.sendAt).getTime() > Date.now() - 60_000;
/** A paid order that the shop is not delivering by itself: the admin sends it. */
export const isByHand = (order: Order) => order.status === 'paid' && !isPlanned(order) && !['queued', 'preparing', 'sending', 'landed', 'done'].includes(order.delivery ?? '');
export const minutesSincePaid = (order: Order) => (Date.now() - Math.max(Date.parse(order.paidAt ?? order.createdAt), order.sendAt ? Date.parse(order.sendAt) : 0)) / 60_000;
export const money = (n: number) => `${n.toLocaleString('ru-RU')} so‘m`;
export const formatDate = (value: string) => new Date(value).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
/** “Bugun 12:46”, in Tashkent's time. */
export function whenSeen(value: string) {
  const day = (at: Date) => at.toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric' });
  const at = new Date(value), date = day(at), time = at.toLocaleTimeString('ru-RU', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' });
  return `${date === day(new Date()) ? 'Bugun' : date === day(new Date(Date.now() - 24 * 60 * 60_000)) ? 'Kecha' : date} ${time}`;
}
export function statusLabel(order: Pick<Order, 'status' | 'kind' | 'delivery'> & { sendAt: string | Date | null; claimedAt: unknown; checkAt: unknown; rejectedAt: unknown }) {
  if (order.checkAt && (order.status === 'awaiting_payment' || order.status === 'expired')) return 'Chek tekshirilmoqda';
  if (order.status === 'awaiting_payment') return order.claimedAt ? 'Chek kutilmoqda' : 'To‘lov kutilmoqda';
  if (order.status === 'cancelled' && order.rejectedAt) return 'To‘lov rad etildi';
  if (order.status === 'completed') return order.kind === 'balance' ? 'Balansga tushdi' : 'Yetkazildi';
  if (isPlanned(order)) return 'Vaqtini kutyapti';
  return { paid: 'Yetkazilmoqda', expired: 'Muddati tugadi', cancelled: 'Bekor qilindi', refunded: 'Balansga qaytarildi' }[order.status];
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    keepalive: body !== undefined, // Finishes even when the window closes right away.
    headers: { 'x-telegram-init-data': window.Telegram?.WebApp?.initData || '', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => { throw new Error('Internet aloqasini tekshiring.'); });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'Server javob bermadi. Qayta urinib ko‘ring.');
  return data as T;
}
