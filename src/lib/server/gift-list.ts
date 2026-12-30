import { giftLook, giftName, giftSizes, sortGifts, type Gift, type GiftSize } from '@/app/gifts';
import { failed } from './channel';
import { saleOf, salePrice } from '@/app/sale';
import { currentSale, type AppConfig } from './config';
import { getShopConfig, giftsOnSale, saveGiftList } from './store';
import { announceGifts, telegramCall } from './telegram';

/** Follows what Telegram sells: seasonal gifts, bears above all, come and go within days. */
type TelegramGift = { id: string; star_count: number; total_count?: number; is_premium?: boolean; sticker: { emoji?: string; file_id: string; thumbnail?: { file_id: string } } };
const pause = Number(process.env.GIFT_CHECK_MS) || 10 * 60_000;

const isSize = (stars: number): stars is GiftSize => (giftSizes as readonly number[]).includes(stars);
const priceOf = (stars: GiftSize, config: AppConfig) => config[`gift${stars}`];

let pictures = new Map<string, { still: string; moving: string }>();
let saved = '', checkedAt = 0, running: Promise<void> | undefined;
async function check() {
  const { gifts } = await telegramCall<{ gifts: TelegramGift[] }>('getAvailableGifts', {});
  if (!gifts?.length) throw new Error('Telegram sent no gifts');
  pictures = new Map(gifts.map(({ id, sticker }) => [id, { still: (sticker.thumbnail ?? sticker).file_id, moving: sticker.file_id }]));
  // Limited gifts sell out within minutes, and some are only for Premium accounts.
  const ordinary = gifts.filter(gift => !gift.total_count && !gift.is_premium).map(gift => ({ id: gift.id, emoji: gift.sticker.emoji || '🎁', stars: gift.star_count }));
  // An unchanged list leaves the database asleep.
  const list = JSON.stringify(ordinary);
  if (list === saved) { checkedAt = Date.now(); return; }
  const { first, added, fresh, removed } = await saveGiftList(ordinary);
  saved = list;
  checkedAt = Date.now();
  if (first || !(added.length + removed.length)) return;
  const config = await getShopConfig();
  const line = (gift: { id: string; emoji: string; stars: number }) => `${gift.emoji} ${giftName(gift.id, gift.emoji)}, ${gift.stars} ⭐`;
  await announceGifts([
    ...added.map(gift => `🆕 Telegram’da sotuvga chiqdi: ${line(gift)}\n${isSize(gift.stars) ? `Do‘konga ham qo‘shildi, narxi ${priceOf(gift.stars, config).toLocaleString('ru-RU')} so‘m.` : 'Do‘konda bunday kattalik uchun narx yo‘q, shuning uchun qo‘shilmadi.'}`),
    ...removed.map(gift => `❌ Telegram sotuvdan oldi: ${line(gift)}\nDo‘kondan ham olindi. To‘langan, lekin yuborilmagan buyurtma qolgan bo‘lsa, pulini balansga qaytaring.`),
    ...(config.giftsOn ? [] : ['Sovg‘alar bo‘limi hozir o‘chiq.']),
  ].join('\n\n'));
  const news = fresh.filter(gift => isSize(gift.stars)).map(({ id }) => id);
  if (news.length && config.giftsOn && config.giftNews && !config.closed) void import('./gift-news').then(({ announceNewGifts }) => announceNewGifts(news)).catch(failed('Could not announce a new gift'));
}

/** Makes sure the list is not older than this. When Telegram does not answer, the last list stays in force. */
export async function refreshGifts(maxAge: number) {
  if (Date.now() - checkedAt < Math.min(maxAge, pause)) return;
  running ??= check().catch(failed('Could not read the gift list')).then(() => { running = undefined; });
  await running;
}

export function watchGifts() {
  const look = async () => { await refreshGifts(pause / 2); setTimeout(look, pause); };
  void look();
}

/** What customers can order, with the shop's prices. */
export async function shopGifts(config: AppConfig): Promise<Gift[]> {
  const sale = currentSale(config);
  return sortGifts((await giftsOnSale()).flatMap(({ id, emoji, stars }) => isSize(stars) ? [{ id, emoji, stars, name: giftName(id, emoji), price: salePrice(priceOf(stars, config), saleOf(sale, 'gifts', id)), ...(saleOf(sale, 'gifts', id) ? { was: priceOf(stars, config) } : {}), ...giftLook(id) }] : []));
}

export async function giftFile(id: string, kind: 'still' | 'moving') {
  await refreshGifts(pause);
  const file = pictures.get(id)?.[kind];
  return file ? (await telegramCall<{ file_path: string }>('getFile', { file_id: file })).file_path : null;
}
