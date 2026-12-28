import { buyButton, failed, getChannel } from './channel';
import { getConfig } from './config';
import { getShopConfig, returnReports, salesOfDay, takeReports } from './store';
import { telegramCall } from './telegram';
import { morning } from './watch';

const minute = 60_000, day = 24 * 60 * minute;
/** Tashkent's clock (UTC+5, no summer time), one minute ahead: a day is closed and reported at 23:59. */
const shopClock = (at: number) => at + 5 * 60 * minute + minute;
/** The last closed day, counted in days since 1970. */
export const lastClosedDay = (at: number) => Math.floor(shopClock(at) / day) - 1;
/** When a day was closed, which is also when the next one began. */
export const closedAt = (number: number) => new Date((number + 1) * day - 5 * 60 * minute - minute);

const months = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

let checked = 0;
/** Posts the day's sales to the channel. After a night's sleep it catches up; no day is ever posted twice. */
async function report() {
  const last = lastClosedDay(Date.now());
  if (last === checked) return;
  const from = await takeReports(last);
  for (let number = Math.max(from, last - 6); number <= last; number += 1) {
    try {
      const channel = (await getShopConfig()).channelReport ? await getChannel() : null;
      if (!channel) break;
      const { stars, gifts, premium, rentals, buyers } = await salesOfDay(closedAt(number - 1), closedAt(number));
      if (!stars && !gifts && !premium && !rentals) continue;
      const date = new Date(number * day);
      await telegramCall('sendMessage', {
        chat_id: channel.id,
        text: [`📊 Kun yakuni · ${date.getUTCDate()}-${months[date.getUTCMonth()]}`, '', ...(stars ? [`⭐ Sotildi: ${stars.toLocaleString('ru-RU')} Stars`] : []), ...(premium ? [`👑 Telegram Premium: ${premium} ta`] : []), ...(gifts ? [`🎁 Sovg‘alar: ${gifts.toLocaleString('ru-RU')} ta`] : []), ...(rentals ? [`🖼 NFT ijara: ${rentals} ta`] : []), `👥 Xaridorlar: ${buyers.toLocaleString('ru-RU')} kishi`].join('\n'),
        reply_markup: await buyButton(),
      });
    } catch (error) { await returnReports(number - 1); throw error; }
  }
  checked = last;
}

/**
 * The free server falls asleep after 15 minutes without a visitor, and the next customer then meets the hosting's own
 * loading page. From 06:00 to 02:00 it visits itself. It rests at night because a month has only 750 free hours, and it
 * asks for a picture because a visit to the database would use up the database's free hours.
 */
const resting = (at: number) => { const hour = new Date(shopClock(at)).getUTCHours(); return hour >= 2 && hour < 6; };
let visited = Date.now();
async function stayAwake() {
  const { appUrl } = getConfig();
  if (process.env.NODE_ENV !== 'production' || !appUrl || resting(Date.now()) || Date.now() - visited < 10 * minute) return;
  visited = Date.now();
  const answer = await fetch(new URL('/bot/avatar.jpg', appUrl), { signal: AbortSignal.timeout(20_000), cache: 'no-store' });
  await answer.arrayBuffer();
}

export function watchReports() {
  const look = async () => {
    await report().catch(failed('Could not post the daily report'));
    await morning().catch(failed('Could not send the morning report'));
    await stayAwake().catch(failed('Could not stay awake'));
    setTimeout(look, 20_000);
  };
  void look();
}
