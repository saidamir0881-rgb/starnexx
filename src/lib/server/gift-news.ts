import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { giftName, giftSizes, type GiftSize } from '@/app/gifts';
import { saleOf, salePrice } from '@/app/sale';
import { buyButton, failed, getChannel } from './channel';
import { currentSale, getConfig } from './config';
import { giftFile } from './gift-list';
import { broadcastAlone } from './growth';
import { claimGiftNews, getShopConfig, returnGiftNews, UserError, type ListedGift } from './store';
import { telegramCall, telegramUpload } from './telegram';

/** Tells customers about a gift that has just come out, with a picture the server draws by itself. */
const size = 700;
/** public/bot/gift-*.jpg: the black and gold background with the name on it. The server has no fonts to write one. */
const backgrounds: Record<string, string> = { '5884084605446784134': 'newyear' };

async function firstFrame(animation: Buffer) {
  const [{ DotLottie }, wasm] = await Promise.all([import('@lottiefiles/dotlottie-web'), readFile(join(process.cwd(), 'node_modules/@lottiefiles/dotlottie-web/dist/dotlottie-player.wasm'))]);
  DotLottie.setWasmUrl(`data:application/wasm;base64,${wasm.toString('base64')}`);
  const player = new DotLottie({ canvas: { width: size, height: size }, data: gunzipSync(animation).toString('utf8'), autoplay: false });
  try {
    await new Promise<void>((resolve, reject) => {
      player.addEventListener('load', () => resolve());
      player.addEventListener('loadError', ({ error }) => reject(error));
      setTimeout(() => reject(new Error('the animation did not load')), 15_000).unref();
    });
    player.setFrame(0);
    return Buffer.from(player.buffer as Uint8Array);
  } finally { player.destroy(); }
}

/** The gift by itself, on nothing. */
export async function giftArt(gift: ListedGift) {
  const path = await giftFile(gift.id, 'moving');
  if (!path) throw new Error('unknown gift');
  // The address holds the bot's key: it must not appear in an error.
  const file = await fetch(`${process.env.TELEGRAM_API_URL?.trim() || 'https://api.telegram.org'}/file/bot${getConfig().botToken}/${path}`, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!file?.ok) throw new Error('no animation');
  const { default: sharp } = await import('sharp');
  const frame = await firstFrame(Buffer.from(await file.arrayBuffer()));
  return sharp(frame, { raw: { width: size, height: size, channels: 4 } }).png().toBuffer();
}

async function drawGift(gift: ListedGift) {
  const [{ default: sharp }, art] = await Promise.all([import('sharp'), giftArt(gift)]);
  const background = join(process.cwd(), `public/bot/gift-${backgrounds[gift.id] ?? (gift.emoji === '🧸' ? 'bear' : 'new')}.jpg`);
  return new Blob([new Uint8Array(await sharp(background).composite([{ input: art, left: 190, top: 115 }]).jpeg({ quality: 88 }).toBuffer())], { type: 'image/jpeg' });
}

/** Sends a post to every customer and to the channel. The picture is uploaded once, into the admin's chat with this caption: Telegram then knows it by its number. */
export async function publish(text: string, picture: Blob | null, caption: string) {
  let photo: string | null = null;
  if (picture) for (const id of getConfig().adminIds) {
    const form = new FormData();
    form.set('chat_id', String(id)); form.set('photo', picture, 'starnex.jpg'); form.set('caption', caption);
    photo = await telegramUpload('sendPhoto', form).then(answer => (answer as { photo?: { file_id: string }[] }).photo?.at(-1)?.file_id ?? null, failed('Could not upload a picture'));
    if (photo) break;
  }
  await broadcastAlone(text, photo);
  const channel = await getChannel().catch(() => null);
  if (channel) await telegramCall(photo ? 'sendPhoto' : 'sendMessage', { chat_id: channel.id, ...(photo ? { photo, caption: text } : { text }), reply_markup: await buyButton() }).catch(failed('Could not post to the channel'));
}

/** Sends the news to every customer and to the channel. `asked`: the admin pressed the button. */
export async function announceNewGifts(ids: string[], asked = false) {
  const gifts = await claimGiftNews(ids, asked);
  if (!gifts.length) { if (asked) throw new UserError('Bu sovg‘a hozirgina e’lon qilingan yoki sotuvda yo‘q'); return; }
  try {
    const config = await getShopConfig(), one = gifts.length === 1;
    const price = (gift: ListedGift) => `${salePrice(config[`gift${gift.stars as GiftSize}`], saleOf(currentSale(config), 'gifts', gift.id)).toLocaleString('ru-RU')} so‘m`;
    if (gifts.some(gift => !(giftSizes as readonly number[]).includes(gift.stars))) throw new UserError('Bu sovg‘a do‘konda sotilmaydi');
    const text = [
      one ? `${gifts[0].emoji} Yangi sovg‘a sotuvda: ${giftName(gifts[0].id, gifts[0].emoji)}!` : '🎁 Telegram’da yangi sovg‘alar chiqdi!', '',
      ...(one ? [`💰 Narxi: ${price(gifts[0])}`] : gifts.map(gift => `${gift.emoji} ${giftName(gift.id, gift.emoji)}: ${price(gift)}`)),
      '👤 O‘zingizga yoki yaqiningizga: faqat username kerak', ...(config.autoGift ? ['⚡ To‘lovdan keyin o‘zi yetib boradi'] : []), '',
      'Bunday sovg‘alar sotuvda uzoq turmasligi mumkin, ulguring 👇',
    ].join('\n');
    await publish(text, await drawGift(gifts[0]).catch(failed('Could not draw a gift')), '🖼 Yangi sovg‘a rasmi. Shu rasm va matn hozir hamma mijozga va kanalga yuborilyapti.\n\nO‘chirish: Admin panel → Sozlamalar → Sovg‘alar.');
  } catch (error) { await returnGiftNews(gifts.map(({ id }) => id)); throw error; }
}
