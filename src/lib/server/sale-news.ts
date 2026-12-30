import { join } from 'node:path';
import { giftName, giftSizes } from '@/app/gifts';
import { premiumMonths } from '@/app/premium';
import { saleEnd, saleOf, salePrice } from '@/app/sale';
import { failed } from './channel';
import { currentSale, type AppConfig } from './config';
import { publish } from './gift-news';
import { giftsOnSale } from './store';

/** public/bot/sale: the background and the digits as pictures, because the server has no fonts. */
async function drawSale(percent: number, upTo: boolean) {
  const { default: sharp } = await import('sharp');
  const file = (name: string) => join(process.cwd(), 'public/bot/sale', name);
  const signs = await Promise.all(['minus', ...String(percent), 'percent'].map(async name => { const path = file(`${name}.png`); return { input: path, width: (await sharp(path).metadata()).width ?? 0 }; }));
  const gap = 16;
  let left = Math.round((1080 - signs.reduce((sum, sign) => sum + sign.width + gap, -gap)) / 2);
  const layers = signs.map(({ input, width }) => { const layer = { input, left, top: 330 }; left += width + gap; return layer; });
  return new Blob([new Uint8Array(await sharp(file(upTo ? 'sale-upto.jpg' : 'sale.jpg')).composite(layers).jpeg({ quality: 88 }).toBuffer())], { type: 'image/jpeg' });
}

/** Tells every customer and the channel what has become cheaper. */
export async function announceSale(config: AppConfig) {
  const sale = currentSale(config), som = (amount: number) => `${amount.toLocaleString('ru-RU')} so‘m`;
  const sizes = giftSizes.map(size => config[`gift${size}`]), cheapest = Math.min(...sizes), plans = premiumMonths.filter(months => config[`premium${months}`] > 0);
  const lines = [
    ...(sale.stars ? [`⭐ Stars −${sale.stars}%: 1 tasi ${som(salePrice(config.pricePerStar, sale.stars))} (avval ${som(config.pricePerStar)})`] : []),
    ...(sale.gifts && config.giftsOn ? [`🎁 Sovg‘alar −${sale.gifts}%: ${som(salePrice(cheapest, sale.gifts))}dan (avval ${som(cheapest)})`] : []),
    ...(sale.premium && config.premiumOn ? plans.map(months => `👑 Premium ${months} oy −${sale.premium}%: ${som(salePrice(config[`premium${months}`], sale.premium))} (avval ${som(config[`premium${months}`])})`) : []),
  ];
  const shown = [sale.stars, config.giftsOn ? sale.gifts : 0, config.premiumOn ? sale.premium : 0].filter(Boolean);
  // Single goods, each with its own price; one that the general sale already covers is not repeated.
  const gifts = config.giftsOn ? await giftsOnSale() : [];
  for (const [key, percent] of Object.entries(sale.items)) {
    const [kind, item] = key.split(':'), gift = gifts.find(({ id }) => id === item), size = giftSizes.find(size => size === gift?.stars), months = premiumMonths.find(months => String(months) === item);
    const [name, price] = kind === 'stars' && Number(item) >= config.minStars && Number(item) <= config.maxStars ? [`⭐ ${Number(item).toLocaleString('ru-RU')} Stars`, config.pricePerStar] : kind === 'gifts' && gift && size ? [`${gift.emoji} ${giftName(gift.id, gift.emoji)}`, config[`gift${size}`]]
      : kind === 'premium' && config.premiumOn && months ? [`👑 Premium ${months} oy`, config[`premium${months}`]] : ['', 0];
    if (!price || percent <= sale[kind as 'stars' | 'gifts' | 'premium']) continue;
    const count = kind === 'stars' ? Number(item) : 1;
    lines.push(`${name} −${percent}%: ${som(salePrice(price, saleOf(sale, kind as 'stars' | 'gifts' | 'premium', item)) * count)} (avval ${som(price * count)})`);
    shown.push(percent);
  }
  if (!lines.length) return;
  const most = Math.max(...shown);
  const text = ['🔥 STARNEX’da chegirma!', '', ...lines, '', ...(sale.until ? [`⏳ ${saleEnd(sale.until)} gacha`] : []), 'Ulguring 👇'].join('\n');
  const picture = await drawSale(most, shown.some(percent => percent !== most)).catch(failed('Could not draw the sale'));
  await publish(text, picture, '🔥 Chegirma e’loni. Shu rasm va matn hozir hamma mijozga va kanalga yuborilyapti.');
}
