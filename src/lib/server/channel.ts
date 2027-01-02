import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { itemLabel } from '@/app/gifts';
import { supportName } from '@/app/support';
import { getConfig } from './config';
import { claimPost, getChannelId, getChannelPhoto, getShopConfig, releasePost, saleNumber, saveChannelId, saveChannelPhoto, unpostedSales, type Order } from './store';
import { telegramCall, telegramUpload } from './telegram';

/** The shop's Telegram channel. It is connected by making the bot its admin; every sale is posted there. */
export type Channel = { id: number; title: string; url: string | null };
export type MemberUpdate = {
  chat: { id: number; type: string; title?: string };
  from: { id: number };
  new_chat_member: { status: string; can_post_messages?: boolean; can_change_info?: boolean };
};

export const failed = (what: string) => (error: unknown) => { console.error(`${what}:`, error instanceof Error ? error.message : error); return null; };

let known: { channel: Channel; at: number } | undefined;
export async function getChannel(): Promise<Channel | null> {
  const id = await getChannelId();
  if (!id) return null;
  if (known?.channel.id === id && Date.now() - known.at < 10 * 60_000) return known.channel;
  const chat = await telegramCall<{ title?: string; username?: string; invite_link?: string }>('getChat', { chat_id: id });
  known = { channel: { id, title: chat.title || 'Kanal', url: chat.username ? `https://t.me/${chat.username}` : chat.invite_link ?? null }, at: Date.now() };
  return known.channel;
}

export const picture = async (name: string) => new Blob([new Uint8Array(await readFile(join(process.cwd(), `public/bot/${name}.jpg`)))], { type: 'image/jpeg' });

/** Raise LOOK for any change, together with ABOUT for a changed description or PHOTO for a changed picture. Between versions the owner's own are left alone. */
const LOOK = 4, ABOUT = 3, PHOTO = 4;
/** Needs the bot's right to change the channel's info. Without it the owner is told once, and it is done when the right is given. */
export async function setChannelPhoto() {
  try {
    const id = await getChannelId(), done = await getChannelPhoto(); // Negative: refused, and the owner knows.
    if (!id || done === LOOK) return;
    try {
      if (done < PHOTO) {
        const form = new FormData();
        form.set('chat_id', String(id));
        form.set('photo', await picture('channel'), 'channel.jpg');
        await telegramUpload('setChatPhoto', form);
      }
      // Telegram allows 255 characters here, and calls an unchanged text an error.
      if (done < ABOUT) await telegramCall('setChatDescription', { chat_id: id, description: `⭐ Telegram Stars va sovg‘alar do‘koni\n\n🤖 Bot: @${await getBotName()}\n💳 Istalgan kartadan so‘mda to‘lov\n🎁 O‘zingizga yoki do‘stingizga\n\n💬 Yordam: @${supportName}` })
        .catch(error => { if (!/not modified/i.test(String(error))) throw error; });
      await saveChannelPhoto(LOOK);
    } catch (error) {
      failed('Could not set the channel picture and description')(error);
      if (done === -LOOK) return;
      await telegramCall('sendMessage', { chat_id: getConfig().adminIds[0], text: '🖼 Kanalning yangi logosi va tavsifi tayyor, lekin botda ularni qo‘yish huquqi yo‘q.\n\nKanal → Administratorlar → bot → “Kanal ma’lumotlarini o‘zgartirish”ni yoqing. Ular shu zahoti o‘zi qo‘yiladi.' });
      await saveChannelPhoto(-LOOK);
    }
  } catch (error) { failed('Could not check the channel picture')(error); }
}

/** Anyone can add the bot to a channel, so only a shop admin's channel counts. */
export async function handleChannelMember({ chat, from, new_chat_member: bot }: MemberUpdate) {
  if (chat.type !== 'channel') return;
  const { adminIds } = getConfig(), current = await getChannelId();
  const tell = (text: string) => Promise.all(adminIds.map(id => telegramCall('sendMessage', { chat_id: id, text }).catch(failed('Could not report the channel'))));
  known = undefined;
  members.clear();
  if (bot.status !== 'administrator') {
    if (chat.id !== current) return;
    await saveChannelId(0);
    await tell(`📢 Bot “${chat.title}” kanalidan chiqarildi. Sotuvlar chiqmaydi, majburiy obuna ham to‘xtadi.`);
  } else if (adminIds.includes(from.id)) {
    if (!bot.can_post_messages) return void await tell(`⚠️ “${chat.title}” kanalida botga xabar joylash huquqini bering.`);
    if (chat.id === current) return void (bot.can_change_info && await setChannelPhoto());
    await saveChannelId(chat.id);
    await tell(`✅ “${chat.title}” kanali ulandi.\n\nHar bir sotuv kanalga chiqadi, xarid uchun kanalga obuna majburiy. Ikkalasini admin panel → Sozlamalarda o‘chirish mumkin.`);
    void postMissedSales();
  }
}

// Only spares Telegram the same question every two seconds while an order is watched; every new visit is checked.
const members = new Map<number, number>();
async function isMember(channelId: number, userId: number) {
  if ((members.get(userId) ?? 0) > Date.now()) return true;
  const joined = await telegramCall<{ status: string; is_member?: boolean }>('getChatMember', { chat_id: channelId, user_id: userId }).then(
    member => ['creator', 'administrator', 'member'].includes(member.status) || member.is_member === true,
    error => { if (error instanceof Error && /participant|member not found|user not found/i.test(error.message)) return false; throw error; });
  if (joined) {
    if (members.size > 5000) members.clear();
    members.set(userId, Date.now() + 15_000);
  }
  return joined;
}

/** Whether this customer is in the channel. Not knowing counts as no. */
export const joinedChannel = async (userId: number) => {
  const id = await getChannelId();
  return id ? await isMember(id, userId).catch(failed('Could not check the channel membership')) === true : false;
};

/** The channel this customer still has to join, or null. A Telegram problem must never stop sales. */
export async function channelToJoin(userId: number): Promise<{ title: string; url: string } | null> {
  const check = async () => {
    if (!(await getShopConfig()).channelRequired || getConfig().adminIds.includes(userId)) return null;
    const channel = await getChannel();
    if (!channel?.url || await isMember(channel.id, userId)) return null;
    return { title: channel.title, url: channel.url };
  };
  const tooSlow = new Promise<null>(resolve => setTimeout(resolve, 4000, null));
  return Promise.race([check().catch(failed('Could not check the channel membership')), tooSlow]);
}

let botName = '';
export const getBotName = async () => botName ||= (await telegramCall<{ username: string }>('getMe', {})).username;
export async function buyButton() {
  return { inline_keyboard: [[{ text: '🛒 Sotib olish', url: `https://t.me/${await getBotName()}?start=kanal` }]] };
}

const waited = (seconds: number) => seconds <= 120 ? `⚡ ${seconds} soniyada yetkazildi` : seconds < 3600 ? `⚡ ${Math.round(seconds / 60)} daqiqada yetkazildi` : '✅ Yetkazildi';
/** One post per delivered order. The buyer stays unknown: only the ends of the ID are shown, and never who received a gift. */
export async function postSale(order: Order) {
  const post = async () => {
    const id = await getChannelId();
    if (!id) return;
    if (order.kind === 'nft' && (await getShopConfig()).rentOn < 2) return void await claimPost(order.id); // The admin is only trying it out.
    const reply_markup = await buyButton();
    if (!await claimPost(order.id) || !(await getShopConfig()).channelPosts) return;
    const { number, seconds, today } = await saleNumber(order.id);
    const buyer = String(order.userId);
    await telegramCall('sendMessage', {
      chat_id: id,
      text: [today ? `🛍 Yangi xarid · bugungi ${number}-xarid` : '🛍 Xarid', '', order.kind === 'stars' ? `⭐ ${order.quantity.toLocaleString('ru-RU')} Stars` : itemLabel(order), `💰 ${order.total.toLocaleString('ru-RU')} so‘m`,
        waited(seconds), '', `🆔 ${buyer.slice(0, 2)}***${buyer.slice(-2)}`].join('\n'),
      reply_markup,
    }).catch(async error => { await releasePost(order.id); throw error; });
  };
  await post().catch(failed('Could not post the sale to the channel'));
}

/** Shows the sales made before the channel was connected. */
export async function postMissedSales() {
  const sales = await getChannelId().then(id => id ? unpostedSales() : []).catch(failed('Could not read the missed sales'));
  for (const sale of sales ?? []) await postSale(sale);
}
