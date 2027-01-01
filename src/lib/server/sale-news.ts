import { join } from 'node:path';
import { giftName, giftSizes } from '@/app/gifts';
import { premiumMonths } from '@/app/premium';
import { saleTime, saleOf, salePrice, type SaleKind } from '@/app/sale';
import { failed } from './channel';
import { currentSale, type AppConfig } from './config';
import { giftArt, publish } from './gift-news';
import { giftsOnSale, type ListedGift } from './store';

/** public/bot/sale: the background and the digits as pictures, because the server has no fonts. */
async function drawSale(percent: number, upTo: boolean, goods: ('star' | ListedGift)[], limit: number) {
  const { default: sharp } = await import('sharp');
  const file = (name: string) => join(process.cwd(), 'public/bot/sale', name);
  const signs = await Promise.all(['minus', ...[...String(percent)].map(sign => sign === '.' ? 'dot' : sign), 'percent'].map(async name => { const path = file(`${name}.png`); return { input: path, width: (await sharp(path).metadata()).width ?? 0 }; }));
  // "FAQAT 10 TA" at the top, over the usual word: only that many are sold at this price.
  const top: { input: string | Buffer; left: number; top: number }[] = [];
  if (limit) {
    const words = await Promise.all([['only', 20], ...[...String(limit)].map(digit => [`s${digit}`, 3] as const), ['pieces', 0]].map(async ([name, after], i, all) => { const input = file(`${name}.png`); return { input, step: ((await sharp(input).metadata()).width ?? 0) + (i === all.length - 2 ? 20 : Number(after)) }; }));
    const wide = words.reduce((sum, { step }) => sum + step, 0) + 80;
    let at = Math.round((1080 - wide) / 2);
    top.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="92"><rect width="${wide}" height="92" rx="46" fill="#f3bd45"/></svg>`), left: at, top: 34 });
    at += 40;
    for (const { input, step } of words) { top.push({ input, left: at, top: 48 }); at += step; }
  }
  // The things themselves above the percent, which is then smaller. One that cannot be drawn is left out.
  const arts: Buffer[] = [];
  for (const item of goods.slice(0, 3)) await (item === 'star' ? sharp(file('star.png')).toBuffer() : giftArt(item)).then(art => arts.push(art), failed('Could not draw a gift for the sale'));
  if (arts.length) {
    const size = [470, 420, 330][arts.length - 1], space = 10, start = Math.round((1080 - arts.length * size - (arts.length - 1) * space) / 2);
    const row = await Promise.all(arts.map(async (art, i) => ({ input: await sharp(art).resize(size, size, { fit: 'contain', background: '#0000' }).png().toBuffer(), left: start + i * (size + space), top: 355 - Math.round(size / 2) })));
    let left = Math.round((1080 - signs.reduce((sum, sign) => sum + Math.round(sign.width * 0.6) + 10, -10)) / 2);
    const small = await Promise.all(signs.map(async ({ input, width }) => ({ input: await sharp(input).resize(Math.round(width * 0.6)).png().toBuffer(), width: Math.round(width * 0.6) })));
    const line = small.map(({ input, width }) => { const layer = { input, left, top: 575 }; left += width + 10; return layer; });
    return new Blob([new Uint8Array(await sharp(file(upTo ? 'sale-upto.jpg' : 'sale.jpg')).composite([...row, ...line, ...top]).jpeg({ quality: 88 }).toBuffer())], { type: 'image/jpeg' });
  }
  const gap = 16, fit = Math.min(1, 1000 / signs.reduce((sum, sign) => sum + sign.width + gap, -gap)); // Two digits and a half are wider than the picture.
  const fitted = await Promise.all(signs.map(async ({ input, width }) => ({ input: await sharp(input).resize(Math.round(width * fit)).png().toBuffer(), width: Math.round(width * fit) })));
  let left = Math.round((1080 - fitted.reduce((sum, sign) => sum + sign.width + gap, -gap)) / 2);
  const layers = fitted.map(({ input, width }) => { const layer = { input, left, top: 330 }; left += width + gap; return layer; });
  return new Blob([new Uint8Array(await sharp(file(upTo ? 'sale-upto.jpg' : 'sale.jpg')).composite([...layers, ...top]).jpeg({ quality: 88 }).toBuffer())], { type: 'image/jpeg' });
}

/** Tells every customer and the channel what has become cheaper. `news`: only these, kinds or saleKeys; the rest was told before. */
export async function announceSale(config: AppConfig, news: string[]) {
  const whole = currentSale(config), told = (kind: SaleKind) => news.includes(kind) ? whole[kind] : 0;
  const sale = { ...whole, stars: told('stars'), gifts: told('gifts'), premium: told('premium') };
  const som = (amount: number) => `${amount.toLocaleString('ru-RU')} so‘m`;
  const sizes = giftSizes.map(size => config[`gift${size}`]), cheapest = Math.min(...sizes), plans = premiumMonths.filter(months => config[`premium${months}`] > 0);
  const lines = [
    ...(sale.stars ? [`⭐ Stars −${sale.stars}%: 1 tasi ${som(salePrice(config.pricePerStar, sale.stars))} (avval ${som(config.pricePerStar)})`] : []),
    ...(sale.gifts && config.giftsOn ? [`🎁 Sovg‘alar −${sale.gifts}%: ${som(salePrice(cheapest, sale.gifts))}dan (avval ${som(cheapest)})`] : []),
    ...(sale.premium && config.premiumOn ? plans.map(months => `👑 Premium ${months} oy −${sale.premium}%: ${som(salePrice(config[`premium${months}`], sale.premium))} (avval ${som(config[`premium${months}`])})`) : []),
  ];
  const shown = [sale.stars, config.giftsOn ? sale.gifts : 0, config.premiumOn ? sale.premium : 0].filter(Boolean);
  const drawn: ('star' | ListedGift)[] = [];
  // Single goods, each with its own price; one that the general sale already covers is not repeated.
  const gifts = config.giftsOn ? await giftsOnSale() : [];
  for (const [key, percent] of Object.entries(sale.items)) {
    if (!news.includes(key)) continue;
    const [kind, item] = key.split(':'), gift = gifts.find(({ id }) => id === item), size = giftSizes.find(size => size === gift?.stars), months = premiumMonths.find(months => String(months) === item);
    const [name, price] = kind === 'stars' && Number(item) >= config.minStars && Number(item) <= config.maxStars ? [`⭐ ${Number(item).toLocaleString('ru-RU')} Stars`, config.pricePerStar] : kind === 'gifts' && gift && size ? [`${gift.emoji} ${giftName(gift.id, gift.emoji)}`, config[`gift${size}`]]
      : kind === 'premium' && config.premiumOn && months ? [`👑 Premium ${months} oy`, config[`premium${months}`]] : ['', 0];
    if (!price || percent <= whole[kind as SaleKind]) continue;
    const count = kind === 'stars' ? Number(item) : 1;
    lines.push(`${name} −${percent}%: ${som(salePrice(price, saleOf(whole, kind as SaleKind, item)) * count)} (avval ${som(price * count)})`);
    shown.push(percent);
    if (kind === 'stars' && !drawn.includes('star')) drawn.push('star');
    if (kind === 'gifts' && gift) drawn.push(gift);
  }
  if (!lines.length) return;
  const most = Math.max(...shown);
  if (sale.stars && !drawn.includes('star')) drawn.push('star');
  if (sale.gifts && config.giftsOn) drawn.push(...gifts.filter(gift => giftSizes.some(size => size === gift.stars) && !drawn.includes(gift)));
  const text = ['🔥 STARNEX’da chegirma!', '', ...lines, '', ...(sale.limit ? [`👥 Faqat birinchi ${sale.limit.toLocaleString('ru-RU')} kishiga, har kimga bittadan`] : []), ...(sale.until ? [`⏳ ${saleTime(sale.until)} davom etadi`] : []), 'Ulguring 👇'].join('\n');
  const picture = await drawSale(most, shown.some(percent => percent !== most), drawn, sale.limit).catch(failed('Could not draw the sale'));
  await publish(text, picture, '🔥 Chegirma e’loni. Shu rasm va matn hozir hamma mijozga va kanalga yuborilyapti.');
}
