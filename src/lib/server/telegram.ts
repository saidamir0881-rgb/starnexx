import { itemLabel, orderLabel, sendTime } from '@/app/gifts';
import { saleTime, type OwnSale } from '@/app/sale';
import { supportName, supportUrl } from '@/app/support';
import type { Screen } from './bot';
import { channelToJoin, handleChannelMember, postSale, type MemberUpdate } from './channel';
import { getConfig, type AppConfig } from './config';
import { allow } from './guard';
import { noteStart } from './growth';
import { addWords, mayAsk, rate, showReview } from './reviews';
import { audit } from './stats';
import { watchGiftTimes, watchWaiting } from './watch';
import { attachCheck, completeOrder, confirmByReceipt, confirmManually, extendingWorks, findByReceipt, getOrder, getShopConfig, recordNotice, rejectOrder, UserError, type Finished, type Order } from './store';

type TelegramUser = { id: number; is_bot?: boolean; username?: string; first_name?: string };
type TelegramFile = { file_id: string; file_unique_id: string; mime_type?: string };
type TelegramMessage = {
  message_id: number;
  date: number;
  text?: string;
  caption?: string;
  photo?: TelegramFile[];
  document?: TelegramFile;
  video?: TelegramFile;
  chat: { id: number; type?: string };
  from?: TelegramUser;
  reply_to_message?: { text?: string; from?: TelegramUser };
  forward_origin?: { type: string; date: number; sender_user?: TelegramUser };
  business_connection_id?: string;
};
export type TelegramUpdate = {
  update_id: number;
  message?: TelegramMessage;
  business_message?: TelegramMessage;
  edited_business_message?: TelegramMessage;
  business_connection?: { id: string; user: TelegramUser; is_enabled: boolean };
  my_chat_member?: MemberUpdate;
  callback_query?: { id: string; from: TelegramUser; data?: string; message?: { message_id: number; chat: { id: number } } };
};

const som = (amount: number) => `${amount.toLocaleString('ru-RU')} so‘m`;
const isHumoBot = (user?: TelegramUser) => Boolean(user?.is_bot && user.username?.toLowerCase() === 'humocardbot');

export const telegramCall = <T = unknown>(method: string, body: unknown) => send<T>(method, { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
/** A video needs longer than a message. */
export const telegramUpload = (method: string, form: FormData, wait?: number) => send(method, { body: form }, wait);

async function send<T = unknown>(method: string, init: RequestInit, wait = 10_000): Promise<T> {
  const base = process.env.TELEGRAM_API_URL?.trim() || 'https://api.telegram.org';
  const attempt = () => fetch(`${base}/bot${getConfig().botToken}/${method}`, { ...init, method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(wait) });
  // A TypeError is a broken connection. A message that arrives twice is better than one that is lost.
  const again = (wait: number) => async (error: unknown) => {
    if (!(error instanceof TypeError)) throw error;
    console.warn(`Telegram ${method}: connection failed (${(error.cause as { code?: string } | undefined)?.code ?? 'unknown'}), trying again`);
    await new Promise(resolve => setTimeout(resolve, wait));
    return attempt();
  };
  const response = await attempt().catch(again(300)).catch(again(1500));
  const result = await response.json() as { ok: boolean; result: T; description?: string };
  if (!response.ok || !result.ok) throw new Error(result.description || `Telegram ${method} failed`);
  return result.result;
}

let registeredWebhook = '';
/** Registers the webhook once per server start and setting. */
export async function ensureTelegramWebhook(config: AppConfig) {
  const url = new URL('/api/telegram/webhook', config.appUrl).toString();
  const key = `${url} ${config.webhookSecret}`;
  if (registeredWebhook === key) return;
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(config.webhookSecret)) throw new Error('Telegram webhook secret must use 1–256 letters, numbers, underscores, or hyphens.');
  await telegramCall('setWebhook', { url, secret_token: config.webhookSecret, allowed_updates: ['message', 'business_connection', 'business_message', 'edited_business_message', 'callback_query', 'my_chat_member'] });
  registeredWebhook = key;
}

/** Messages are sent after the database is saved, so a failed message must not undo or repeat the work. */
async function notify(chatId: number, text: string, buttons?: unknown[][]) {
  try {
    await telegramCall('sendMessage', { chat_id: chatId, text, ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}) });
    return true;
  } catch (error) {
    console.error('Could not send a Telegram message:', error instanceof Error ? error.message : 'unknown error');
    return false;
  }
}
export const notifyAdmins = (text: string, buttons?: unknown[][]) => Promise.all(getConfig().adminIds.map(id => notify(id, text, buttons)));

/** New Stars order with the money already in: someone has to deliver it. */
export async function announcePaidOrder(order: Order) {
  watchWaiting();
  // It waits for the hour that the buyer chose.
  if (order.sendAt && !order.delivery && new Date(order.sendAt).getTime() > Date.now()) return watchGiftTimes();
  // The queue delivers it and speaks up only when it cannot.
  if (order.delivery === 'queued') return void import('./delivery').then(({ runDeliveries }) => runDeliveries());
  if (order.kind === 'gift') return void await notifyAdmins(`🎁 Sovg‘a yuborish kerak\n${promise}\n\nKimga: @${order.recipient}\nSovg‘a: ${itemLabel(order)} (${order.quantity} ⭐)${noteLine(order)}\nTo‘langan: ${som(order.paymentAmount)}\nBuyurtma: ${order.id}\n\n1. Profilni oching va “Sovg‘a yuborish”ni (Send a Gift) bosing.\n2. ${itemLabel(order)}ni tanlab, “Ismimni yashirish”ni (Hide My Name) yoqing${order.note ? ', tabrikni ham yozing' : ''}.\n3. Yuborgandan keyingina “Yetkazildi”ni bosing.`,
    [openProfile(order), delivered(order)]);
  if (order.kind === 'premium') return void await notifyAdmins(`👑 Telegram Premium yuborish kerak\n${promise}\n\n${premiumLines(order)}\nTo‘langan: ${som(order.paymentAmount)}\n\nFragment’da username va muddatni tanlab to‘lang, keyingina “Yetkazildi”ni bosing.\nFragment “already subscribed” desa, bu odamda Premium bor: admin panelda “Balansga qaytarish”ni bosing.`, premiumButtons(order));
  await notifyAdmins(`⭐ Yetkazish kerak\n${promise}\n\nKimga: @${order.recipient}\nMiqdor: ${order.quantity} Stars\nTo‘langan: ${som(order.paymentAmount)}\nBuyurtma: ${order.id}\n\nStars yuborilgandan keyingina “Yetkazildi”ni bosing.`,
    [[{ text: 'Fragment’ni ochish', url: 'https://fragment.com/stars/buy' }], [{ text: '✅ Yetkazildi', callback_data: `done:${order.id}` }]]);
}

const delivered = (order: Order) => [{ text: '✅ Yetkazildi', callback_data: `done:${order.id}` }];
const openProfile = (order: Order) => [{ text: `@${order.recipient} profilini ochish`, url: `https://t.me/${order.recipient}` }];
const noteLine = (order: Order) => order.note ? `\nTabrik: ${order.note}` : '';
const giftLines = (order: Order) => `Kimga: @${order.recipient}\nSovg‘a: ${itemLabel(order)} (${order.quantity} ⭐)${noteLine(order)}\nBuyurtma: ${order.id}`;
const premiumLines = (order: Order) => `Kimga: @${order.recipient}\nMuddati: ${order.quantity} oy\nBuyurtma: ${order.id}`;
const premiumButtons = (order: Order) => [[{ text: 'Fragment’ni ochish', url: 'https://fragment.com/premium/gift' }], delivered(order)];
/** What the shop tells the buyer of an order that is delivered by hand (`DeliveryTrack` in src/app/celebrate.tsx). */
const promise = '⏱ Mijozga “10 daqiqa ichida yuboriladi” deb ko‘rsatildi.';
const rentLines = (order: Order) => `NFT: ${itemLabel(order)}\nMijoz: ${order.recipient ? `@${order.recipient}, ` : ''}ID ${order.userId}\nBuyurtma: ${order.id}`;
/** Some phones open Telegram's confirmation only from a chat. */
export const sendRentLink = (userId: number, link: string) => notify(userId, '🖼 NFT profilingizga chiqishi uchun Telegram’ni ulang: tugma brauzerda sahifa ochadi, u yerda “Telegram’da tasdiqlash”ni bosing. Havola 2 daqiqa ishlaydi.\n\nTasdiqlagach, do‘konga qaytib davom eting. Buni siz so‘ramagan bo‘lsangiz, bosmang.', [[{ text: '✅ Telegram’ni ulash', url: link }]]);
/** The rent did not begin and no money left the wallet: the buyer already has the money back. */
export const announceRentReturned = (order: Order, reason: string) => Promise.all([
  notify(order.userId, order.extension ? `↩️ ${itemLabel(order)}: ijara uzaytirilmadi. ${som(order.total)} balansingizga qaytarildi. NFT avvalgi muddatigacha profilingizda turadi.`
    : `↩️ ${itemLabel(order)}: ijara olib bo‘lmadi. ${som(order.total)} balansingizga qaytarildi, boshqa NFT tanlashingiz mumkin.`),
  notifyAdmins(`⚠️ NFT ijara olinmadi, mijozga pul qaytarildi\n\nSabab: ${reason}\nHamyondan pul yechilmagan.\n\n${rentLines(order)}`),
]);
export const announceGiftReturned = (order: Order, reason: string) => Promise.all([
  notify(order.userId, `↩️ ${itemLabel(order)} → @${order.recipient}: sovg‘a yuborilmadi${/yopib|username/.test(reason) ? ` (${reason})` : ''}. ${som(order.total)} balansingizga qaytarildi.`, shopButton()),
  notifyAdmins(`⚠️ Vaqtga qo‘yilgan sovg‘a ketmadi, mijozga pul qaytarildi\n\nSabab: ${reason}\n\n${giftLines(order)}`),
]);
/** Whether this buyer may add days to a rental now. */
export async function mayExtend(userId: number) {
  const { rentOn, adminIds } = await getShopConfig(), admin = adminIds.includes(userId);
  return rentOn >= (admin ? 1 : 2) && (admin || await extendingWorks());
}
export async function remindRental(order: Order) {
  const ends = new Date(order.rentEndsAt!).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const more = await mayExtend(order.userId).catch(() => false);
  await notify(order.userId, `⏰ ${itemLabel(order).replace(/, (yana )?\d+ kun$/, '')} ijarasi ${ends} da tugaydi va NFT profilingizdan ketadi.${more ? '\n\nQolsin desangiz: Do‘kon → Tarix → shu buyurtma → “Ijarani uzaytirish”.' : ''}`,
    [[{ text: '🖼 Do‘konni ochish', web_app: { url: getConfig().openUrl } }]]);
}
export const announceDeliveryProblem = (order: Order, reason: string): Promise<unknown> => order.kind === 'nft'
  ? Promise.all([
    order.rentEndsAt && notify(order.userId, `🖼 ${itemLabel(order)}: ijara boshlandi, lekin profilingizga hali chiqmadi.\n\nDo‘kon → Tarix → shu buyurtmani ochib, “Profilga chiqarish”ni bosing.`),
    notifyAdmins(`⚠️ NFT ijara mijozga yetmadi\n\nSabab: ${reason}\n\n${rentLines(order)}\n\n${order.rentEndsAt ? 'Ijara puli to‘langan. Mijozga do‘kondan qayta ulash aytildi; bo‘lmasa, admin panelda “Balansga qaytarish”ni bosing.' : 'Admin panelda “Balansga qaytarish”ni bosing.'}`)])
  : order.kind === 'premium'
  ? notifyAdmins(`⚠️ Telegram Premium avtomatik ketmadi, qo‘lda yuboring\n\nSabab: ${reason}\nPul hamyondan yechilmagan.\n${promise}\n\n${premiumLines(order)}\n\nBu odamda Premium bor bo‘lsa, admin panelda “Balansga qaytarish”ni bosing.`, premiumButtons(order))
  : order.kind === 'gift'
  ? notifyAdmins(`⚠️ Sovg‘a avtomatik ketmadi, qo‘lda yuboring\n\nSabab: ${reason}\nSovg‘a uchun Stars yechilmagan.\n${promise}\n\n${giftLines(order)}`, [openProfile(order), delivered(order)])
  : notifyAdmins(`⚠️ Avtomatik yuborilmadi, qo‘lda yuboring\n\nSabab: ${reason}\nPul hamyondan yechilmagan.\n${promise}\n\nKimga: @${order.recipient}\nMiqdor: ${order.quantity} Stars\nBuyurtma: ${order.id}`,
    [[{ text: 'Fragment’ni ochish', url: 'https://fragment.com/stars/buy' }], delivered(order)]);
export const announceDeliveryDoubt = (order: Order, reason: string, stage: string | null) => order.kind === 'nft'
  ? notifyAdmins(`🛑 NFT ijara to‘xtatildi\n\n${reason}.\nMarketapp → “Мои аренды” va hamyon tarixini tekshiring.\n\n${rentLines(order)}\n\nIjara bo‘lmagan bo‘lsa, admin panelda “Balansga qaytarish”ni bosing. Keyin Sozlamalarda ijarani (va o‘chgan bo‘lsa, avtomatik yuborishni) qayta yoqing.`)
  : order.kind === 'premium'
  ? notifyAdmins(`🛑 Avtomatik yuborish to‘xtatildi\n\n${reason}.\nQAYTA YUBORMANG: pul yechilgan bo‘lishi mumkin. Avval Fragment tarixidan tekshiring.\n\n${premiumLines(order)}\n\nPremium borgan bo‘lsa “Yetkazildi”ni bosing. Keyin admin panelda avtomatik yuborishni qayta yoqing.`, [[{ text: 'Fragment tarixi', url: 'https://fragment.com/premium/history' }], delivered(order)])
  : order.kind === 'gift'
  ? notifyAdmins(stage === 'gift'
    ? `🛑 Sovg‘alarni avtomatik yuborish to‘xtatildi\n\n${reason}.\nQAYTA YUBORMANG: sovg‘a ketgan bo‘lishi mumkin. Avval sovg‘a akkauntida Sozlamalar → Stars tarixini tekshiring.\n\n${giftLines(order)}\n\nSovg‘a borgan bo‘lsa “Yetkazildi”ni bosing. Keyin admin panelda avtomatik yuborishni qayta yoqing.`
    : `🛑 Avtomatik yuborish to‘xtatildi\n\nSovg‘a uchun Stars olinayotganda: ${reason}.\nPul yechilgan bo‘lishi mumkin, Fragment tarixini tekshiring. Sovg‘aning o‘zi hali ketmagan.\n\n${giftLines(order)}\n\nSovg‘ani qo‘lda yuborib “Yetkazildi”ni bosing. Keyin admin panelda avtomatik yuborishni qayta yoqing.`, [openProfile(order), delivered(order)])
  : notifyAdmins(`🛑 Avtomatik yuborish to‘xtatildi\n\n${reason}.\nQAYTA YUBORMANG: pul yechilgan bo‘lishi mumkin. Avval Fragment tarixidan tekshiring.\n\nKimga: @${order.recipient}\nMiqdor: ${order.quantity} Stars\nBuyurtma: ${order.id}\n\nStars borgan bo‘lsa “Yetkazildi”ni bosing. Keyin admin panelda avtomatik yuborishni qayta yoqing.`,
    [[{ text: 'Fragment tarixi', url: 'https://fragment.com/stars/history' }], delivered(order)]);
export const announceGifts = (text: string) => notifyAdmins(text);
export const announceLowWallet = (ton: number, address: string) =>
  notifyAdmins(`🪫 Do‘kon hamyonida ${ton.toFixed(2)} TON qoldi. To‘ldiring:\n${address}`);

export const announceFragmentLogin = (problem: string | null) => notifyAdmins(problem
  ? `🔌 Fragment ulanishi uzildi\n\nSabab: ${problem}\n\nTuzatilguncha buyurtmalar avtomatik ketmaydi, ularni qo‘lda yuborasiz. Fragment’ga qayta kirib, hamyonni ulang va Render’dagi ikkita cookie qiymatini yangilang.`
  : '✅ Fragment yana ulandi. Yangi buyurtmalar avtomatik yuboriladi.');

export async function announceConfirmedPayment(order: Order) {
  if (order.thenOrder) {
    const next = await getOrder(order.thenOrder);
    return void await Promise.all([announcePaidOrder(next), notify(order.userId, `🎉 To‘lov tasdiqlandi!\n\n${itemLabel(next)} → @${next.recipient} ${next.sendAt && !next.delivery ? `${sendTime(next.sendAt)} da o‘zi ketadi` : 'yo‘lga chiqdi'}. Boshqa hech narsa qilish shart emas, yetib borgach shu yerga yozamiz.`)]);
  }
  if (order.kind === 'balance') return notify(order.userId, `🎉 To‘lov tasdiqlandi! Balansingizga ${som(order.total)} qo‘shildi.${order.thenNote ? `\n\nXarid o‘zi ketmadi: ${order.thenNote}\nPulingiz balansda, do‘konni ochib qaytadan olishingiz mumkin.` : ''}`, order.thenNote ? shopButton() : undefined);
  // The delivery does not wait for this message.
  await Promise.all([announcePaidOrder(order), notify(order.userId, `✅ To‘lov tasdiqlandi! @${order.recipient} uchun ${itemLabel(order)} tez orada yuboriladi.`)]);
}

const shopButton = () => [[{ text: '⭐ Do‘konni ochish', web_app: { url: getConfig().openUrl } }]];
/** One friendly question to somebody who opened a top-up and never paid. */
export const askUnpaid = (order: Order) => notify(order.userId, `👋 Yordam kerakmi?\n\n${order.thenBuy ? `${order.thenBuy.label} olmoqchi edingiz` : `${som(order.total)} to‘ldirmoqchi edingiz`}, lekin to‘lov kelmadi.\n\n• Hali o‘tkazmagan bo‘lsangiz: do‘konni ochib, qaytadan bosing, summa yangi bo‘ladi.\n• O‘tkazgan bo‘lsangiz: chekni shu yerga yuboring, qayta to‘lamang.\n• Savol bo‘lsa: yordamga yozing.`,
  [...shopButton(), [{ text: '💬 Yordamga yozish', url: supportUrl(order.id) }]]);

/** False when the bot may not write to them. */
/** What a personal sale gives, for a message about it. `until`: Unix seconds. */
export const ownSaleLines = (own: OwnSale) => [...(own.stars ? [`⭐ Stars −${own.stars}%`] : []), ...(own.gifts ? [`🎁 Sovg‘alar −${own.gifts}%`] : []), ...(own.premium ? [`👑 Premium −${own.premium}%`] : []), '',
  own.uses ? `🛍 ${own.uses} ta xaridga` : '🛍 Xohlagancha xaridga', ...(own.until ? [`⏳ ${saleTime(own.until)} davom etadi`] : []), '', 'Arzon narxlar do‘konda sizga ko‘rinib turibdi 👇'];
export const announceOwnSale = (userId: number, own: OwnSale) => notify(userId, ['🎁 Faqat siz uchun chegirma!', '', ...ownSaleLines(own)].join('\n'), shopButton());

const decide = (order: Order) => [{ text: '✅ Qabul qilish', callback_data: `paid:${order.id}` }, { text: '❌ Rad etish', callback_data: `reject:${order.id}` }];
const claimLines = (order: Order, username?: string) => `Summa: ${som(order.paymentAmount)}\n${order.kind === 'balance' ? `Balansga tushadi: ${som(order.total)}${order.thenBuy ? `\nKeyin o‘zi olinadi: ${order.thenBuy.label} → @${order.thenBuy.recipient}` : ''}` : orderLabel(order)}\nMijoz: ${username ? `@${username}, ` : ''}ID ${order.userId}`;

/** The buyer pressed "To‘ladim": the bot asks for a picture of the transfer. */
export async function askForCheck(order: Order) {
  const asked = await notify(order.userId, `🧾 ${som(order.paymentAmount)} to‘lov chekini shu yerga yuboring.\n\nSkrinshot yoki PDF bo‘lsin, unda summa va vaqt ko‘rinib tursin. Admin tekshirgach, natija shu yerga keladi.\n\nTo‘lov avtomatik tasdiqlansa, chek kerak bo‘lmaydi.`);
  // The bot cannot write to somebody who never opened its chat, so the admin has to look without a picture.
  if (!asked) await notifyAdmins(`💳 Mijoz to‘ladim deyapti, chek yo‘q\n\n${claimLines(order)}\n\nKirimlaringizda aynan shu summa borligini tekshiring.`, [decide(order)]);
}

export const announceRejection = (order: Order) =>
  notify(order.userId, `❌ ${som(order.paymentAmount)} to‘lov tasdiqlanmadi: bunday kirim topilmadi.\n\nPul haqiqatan ketgan bo‘lsa, chek bilan @${supportName} ga yozing.`);

/** A picture proves nothing by itself, so the admin compares it with the money that really came. */
async function handleCheck(message: TelegramMessage, user: TelegramUser, file: TelegramFile, method: 'sendPhoto' | 'sendDocument') {
  const result = await attachCheck(user.id, file.file_unique_id);
  if (result === 'none') return notify(user.id, `Hozir chek kutilayotgan to‘lov yo‘q.\n\nPul o‘tkazgan bo‘lsangiz, qayta to‘lamang: chekni @${supportName} ga yuboring.\nHali o‘tkazmagan bo‘lsangiz, do‘konda “To‘ldirish”ni bosing.`);
  if (result === 'enough') return notify(user.id, `Cheklaringiz adminda, tekshirilyapti. Savol bo‘lsa: @${supportName}`);
  const { order, repeated } = result;
  watchWaiting();
  const caption = `🧾 Mijoz chek yubordi\n\n${claimLines(order, user.username)}${repeated ? '\n\n⚠️ DIQQAT: aynan shu chek boshqa to‘lov uchun ham yuborilgan!' : ''}\n\nKartangizga aynan shu summa tushganini tekshiring: chekni soxtalashtirish mumkin.`;
  await Promise.all(getConfig().adminIds.map(id => telegramCall(method, { chat_id: id, [method === 'sendPhoto' ? 'photo' : 'document']: file.file_id, caption, reply_markup: { inline_keyboard: [decide(order)] } })
    .catch(() => notify(id, caption, [decide(order)]))));
  await notify(user.id, `✅ Chek qabul qilindi. Admin ${som(order.paymentAmount)} to‘lovni tekshiryapti, natija shu yerga keladi.`);
}

const askWords = '✍️ Istasangiz,';
/** Buttons for a rating under the good news, when this buyer may be asked. */
async function ratingButtons(order: Order) {
  const ask = await getShopConfig().then(({ reviewsOn }) => reviewsOn ? mayAsk(order.userId) : false).catch(() => false);
  return ask ? [[5, 4, 3, 2, 1].map(stars => ({ text: `${stars} ⭐`, callback_data: `rate${stars}:${order.id}` }))] : undefined;
}
async function announceDone(order: Order, cashback: number) {
  const buttons = await ratingButtons(order);
  const ends = order.kind === 'nft' && order.rentEndsAt ? ` ${new Date(order.rentEndsAt).toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' })} gacha turadi.` : '';
  return notify(order.userId, `🎉 ${itemLabel(order)} ${order.kind === 'nft' ? `${order.extension ? 'qo‘shildi!' : 'profilingizga chiqdi!'}${ends}` : `@${order.recipient} hisobiga yuborildi!`}${cashback ? `\nKeshbek: ${som(cashback)} balansingizga qo‘shildi.` : ''}${buttons ? '\n\nXizmatimizni baholang:' : ''}`, buttons);
}

async function handleRating(user: TelegramUser, stars: number, id: string) {
  if (!await rate(id, user.id, stars)) return 'Siz allaqachon baholagansiz. Rahmat!';
  void telegramCall('sendMessage', { chat_id: user.id, text: `Rahmat! ${'⭐'.repeat(stars)}\n\n${askWords} shu xabarga bir-ikki so‘z bilan javob yozing. Fikringiz do‘konda ismingiz bilan chiqishi mumkin.`, reply_markup: { force_reply: true, input_field_placeholder: 'Fikringiz' } }).catch(() => {});
  if (stars <= 3) void notifyAdmins(`😕 Past baho: ${'⭐'.repeat(stars)}\n\nMijoz: ${user.username ? `@${user.username}, ` : ''}ID ${user.id}\nBuyurtma: ${id}\n\nNima yoqmaganini so‘rab ko‘ring: Mijozlar → mijoz → “Mijozga yozish”.`);
  return 'Bahongiz uchun rahmat! ✅';
}

async function handleWords(user: TelegramUser, text: string) {
  const words = text.trim().replace(/\s+/g, ' ').slice(0, 300), review = await addWords(user.id, words);
  if (!review) return notify(user.id, 'Fikringiz avval qabul qilingan. Rahmat!');
  await notify(user.id, 'Fikringiz uchun rahmat! 🙏');
  await notifyAdmins(`💬 Yangi fikr ${'⭐'.repeat(review.stars)}\n\n${words}\n\nMijoz: ${user.username ? `@${user.username}, ` : ''}ID ${user.id}`, [[{ text: '✅ Do‘konda ko‘rsatish', callback_data: `show:${review.orderId}` }]]);
}

export const announceDelivery = ({ order, cashback, referral }: Finished) => Promise.all([referral && notify(referral.userId, `🎉 Taklif qilgan do‘stingiz bizdan xarid qildi!\nBalansingizga ${som(referral.amount)} qo‘shildi.`), postSale(order), announceDone(order, cashback)]);
export const announceRefund = (order: Order) =>
  notify(order.userId, `↩️ ${itemLabel(order)} buyurtmangiz bajarilmadi. ${som(order.total)} balansingizga qaytarildi.`);
export const announceBonus = (userId: number, place: number, amount: number) =>
  notify(userId, `${['🥇', '🥈', '🥉'][place - 1]} O‘tgan hafta reytingida ${place}-o‘rinni oldingiz! Balansingizga ${som(amount)} bonus qo‘shildi.`);

export const announceAdjustment = (userId: number, amount: number, note: string) =>
  notify(userId, `${amount > 0 ? `💰 Balansingizga ${som(amount)} qo‘shildi.` : `Balansingizdan ${som(-amount)} ayirildi.`}${note ? `\nIzoh: ${note}` : ''}`);

/** A word from the shop to one customer. False when the bot may not write to them. */
export const writeTo = (userId: number, text: string) => notify(userId, `💬 STARNEX’dan xabar\n\n${text}`, [[{ text: '✍️ Javob yozish', url: `https://t.me/${supportName}` }]]);

export function parseHumoCredit(text: string): number | null {
  if (!/to['’‘ʻ`]?ldirish/i.test(text) || !/HUMOCARD\b/i.test(text)) return null;
  const match = text.match(/[➕+]\s*(?:\\?\*{1,2}\s*)?([\d\s.,]+?)\s*UZS\b/iu);
  if (!match) return null;
  const [whole, fraction = '00', ...rest] = match[1].replace(/[\s.]/g, '').split(',');
  if (rest.length || !/^\d+$/.test(whole) || !/^0{2}$/.test(fraction)) return null;
  const amount = Number(whole);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

const connectionOwners = new Map<string, number>();
/** Anyone can connect a bot to their own Telegram Business account, so the account must be one of the admins'. */
async function isAdminConnection(connectionId: string) {
  let owner = connectionOwners.get(connectionId);
  if (owner === undefined) {
    owner = (await telegramCall<{ user: { id: number } }>('getBusinessConnection', { business_connection_id: connectionId })).user.id;
    connectionOwners.set(connectionId, owner);
  }
  return getConfig().adminIds.includes(owner);
}

async function handleBusinessMessage(message: TelegramMessage) {
  if (!message.business_connection_id || !isHumoBot(message.from)) return;
  if (!await isAdminConnection(message.business_connection_id)) return;
  const amount = parseHumoCredit(message.text || message.caption || '');
  const receivedAt = new Date(message.date * 1000);
  const order = amount === null ? null : await confirmByReceipt(amount, receivedAt);
  const result = order ? 'matched' : amount === null ? 'unreadable' : 'no_order';
  console.info('HUMO notice received through Telegram Business:', result);
  await recordNotice(receivedAt, result);
  if (!order) return;
  await announceConfirmedPayment(order);
  if (order.kind === 'balance') await notifyAdmins(`💰 ${som(order.paymentAmount)} avtomatik tasdiqlandi. Mijoz ${order.userId} balansi to‘ldirildi${order.thenOrder && order.thenBuy ? ` va xaridi yo‘lga chiqdi: ${order.thenBuy.label} → @${order.thenBuy.recipient}` : ''}.`);
}

async function handleConnection(connection: NonNullable<TelegramUpdate['business_connection']>) {
  connectionOwners.set(connection.id, connection.user.id);
  if (!getConfig().adminIds.includes(connection.user.id)) return;
  await notify(connection.user.id, connection.is_enabled
    ? '✅ Bot biznes akkauntingizga ulandi. @HUMOcardbot chati bot uchun ochiq bo‘lsa, to‘lovlar avtomatik tasdiqlanadi.'
    : '⚠️ Bot biznes akkauntingizdan uzildi. To‘lovlar endi avtomatik tasdiqlanmaydi.');
}

async function handleForward(message: TelegramMessage) {
  const from = message.from;
  const origin = message.forward_origin;
  if (!from || !origin || message.chat.id !== from.id) return;
  // A buyer's own notice only proves that some HUMO card was credited, not that ours was.
  if (!getConfig().adminIds.includes(from.id)) return notify(from.id, 'To‘lovni tasdiqlash uchun chekning skrinshotini yoki PDF’ini yuboring. Avval do‘konda “To‘ladim” tugmasini bosing.');
  if (origin.type !== 'user' || !isHumoBot(origin.sender_user)) return notify(from.id, 'Bu xabar @HUMOcardbot’dan forward qilinmagan.');
  const amount = parseHumoCredit(message.text || message.caption || '');
  if (amount === null) return notify(from.id, 'Xabardan kirim summasini o‘qib bo‘lmadi. Buyurtmani admin panelda tasdiqlashingiz mumkin.');
  // A forwarded notice looks the same whoever's card it tells about: a buyer may have sent the admin one about their own.
  const order = await findByReceipt(amount, new Date(origin.date * 1000));
  if (!order) return notify(from.id, `${som(amount)} uchun kutilayotgan buyurtma topilmadi yoki bu xabar oldin ishlatilgan.`);
  await notify(from.id, `💳 Shu summaga mos to‘lov topildi\n\n${claimLines(order)}\n\n⚠️ Bu xabar o‘zingizning @HUMOcardbot chatingizdan bo‘lsagina qabul qiling. Uni sizga mijoz yuborgan bo‘lsa, pul uning o‘z kartasiga tushgan bo‘lishi mumkin: avval kartangizni tekshiring.`, [decide(order)]);
}

/** A customer may have blocked the bot, which must not make Telegram send the update again. */
async function reply(screen: Screen, chatId: number, user: TelegramUser) {
  const { show, showJoin } = await import('./bot');
  // Help stays open to everyone: somebody may have a problem with an order they already paid for.
  const join = screen === 'support' ? null : await channelToJoin(user.id);
  await (join ? showJoin(chatId, join) : show(screen, chatId, user)).catch(error => console.error('Bot reply failed:', error instanceof Error ? error.message : error));
}

async function handleButton(query: NonNullable<TelegramUpdate['callback_query']>) {
  const answer = (text: string, show_alert = false) => telegramCall('answerCallbackQuery', { callback_query_id: query.id, text, show_alert }).catch(() => {});
  if (query.data === 'show:joined') {
    if (await channelToJoin(query.from.id)) return answer('Hali obuna bo‘lmadingiz. Kanalga qo‘shilib, qayta bosing.', true);
    await answer('Rahmat! ✅');
    if (query.message) await telegramCall('deleteMessage', { chat_id: query.message.chat.id, message_id: query.message.message_id }).catch(() => {});
    return reply('start', query.from.id, query.from);
  }
  const screen = query.data?.match(/^show:(start|balance|orders|help|support)$/)?.[1] as Screen | undefined;
  if (screen) {
    await telegramCall('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
    return reply(screen, query.from.id, query.from);
  }
  const [, stars, rated] = query.data?.match(/^rate([1-5]):([0-9a-f-]{36})$/) || [];
  const [, action, id] = query.data?.match(/^(paid|reject|done|show):([0-9a-f-]{36})$/) || [];
  if (!stars && (!action || !getConfig().adminIds.includes(query.from.id))) return answer('Ruxsat yo‘q');
  try {
    if (stars) await answer(await handleRating(query.from, Number(stars), rated));
    else if (action === 'show') {
      await showReview(id, true);
      void audit(query.from.id, 'review', `${id.slice(0, 8)} · ko‘rsatildi`);
      await answer('Do‘konda ko‘rinadi ✅');
    }
    else if (action === 'paid') await announceConfirmedPayment(await confirmManually(id, query.from.id, false));
    else if (action === 'reject') await announceRejection(await rejectOrder(id, query.from.id));
    else {
      await announceDelivery(await completeOrder(id, query.from.id));
    }
    if (!stars && action !== 'show') void audit(query.from.id, action === 'paid' ? 'confirm' : action === 'reject' ? 'reject' : 'complete', `${id.slice(0, 8)} · bot tugmasi`);
    if (!stars && action !== 'show') await answer(action === 'reject' ? 'Rad etildi ❌' : action === 'paid' ? 'Qabul qilindi ✅' : 'Saqlandi ✅');
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    await answer(error.message, true);
  }
  if (query.message) await telegramCall('editMessageReplyMarkup', { chat_id: query.message.chat.id, message_id: query.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
}

/** Somebody who floods the bot is not answered. Bank notices and admins are never held back. */
const floods = ({ message, callback_query: query }: TelegramUpdate) => { const id = message?.from?.id ?? query?.from.id; return Boolean(id && !getConfig().adminIds.includes(id) && !allow(`bot:${id}`, 40)); };

export async function handleTelegramUpdate(update: TelegramUpdate) {
  if (floods(update)) return;
  if (update.my_chat_member) return handleChannelMember(update.my_chat_member);
  if (update.callback_query) return handleButton(update.callback_query);
  if (update.business_connection) return handleConnection(update.business_connection);
  const businessMessage = update.business_message || update.edited_business_message;
  if (businessMessage) return handleBusinessMessage(businessMessage);
  const message = update.message;
  if (!message) return;
  // An admin forwards bank notices; anything else with a picture or a PDF is a buyer's proof of payment.
  const picture = message.photo?.at(-1), file = picture ?? (/^(image\/|application\/pdf$)/.test(message.document?.mime_type ?? '') ? message.document : undefined);
  if (file && message.from && message.chat.type === 'private' && !(message.forward_origin && getConfig().adminIds.includes(message.from.id))) return void await handleCheck(message, message.from, file, picture ? 'sendPhoto' : 'sendDocument');
  if ((message.document || message.video) && message.chat.type === 'private') return void await notify(message.chat.id, 'Chekni rasm (skrinshot) yoki PDF qilib yuboring, boshqa turdagi fayl qabul qilinmaydi.');
  if (message.forward_origin) return void await handleForward(message);
  if (message.chat.type !== 'private' || !message.from || !message.text) return;
  if (message.reply_to_message?.from?.is_bot && message.reply_to_message.text?.includes(askWords) && !message.text.startsWith('/')) return void await handleWords(message.from, message.text);
  const command = message.text.trim().match(/^\/(start|help|support|buy|balance|orders|id)(?:@\w+)?(?:\s|$)/i)?.[1].toLowerCase();
  if (command === 'id') return notify(message.chat.id, `Telegram ID: ${message.chat.id}`);
  await noteStart(message.from, message.text.match(/^\/start(?:@\w+)?\s+([\w-]{1,64})$/i)?.[1] ?? '').catch(error => console.error('Could not note a new customer:', error instanceof Error ? error.message : error));
  await reply(command === 'balance' || command === 'orders' || command === 'help' || command === 'support' ? command : 'start', message.chat.id, message.from);
}
