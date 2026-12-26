import { itemLabel, orderLabel } from '@/app/gifts';
import type { Screen } from './bot';
import { channelToJoin, handleChannelMember, postSale, type MemberUpdate } from './channel';
import { getConfig, type AppConfig } from './config';
import { completeOrder, confirmByReceipt, confirmManually, recordNotice, UserError, type Order } from './store';

type TelegramUser = { id: number; is_bot?: boolean; username?: string; first_name?: string };
type TelegramMessage = {
  message_id: number;
  date: number;
  text?: string;
  caption?: string;
  chat: { id: number; type?: string };
  from?: TelegramUser;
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
export const telegramUpload = (method: string, form: FormData) => send(method, { body: form });

async function send<T = unknown>(method: string, init: RequestInit): Promise<T> {
  const base = process.env.TELEGRAM_API_URL?.trim() || 'https://api.telegram.org';
  const attempt = () => fetch(`${base}/bot${getConfig().botToken}/${method}`, { ...init, method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(10_000) });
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
  } catch (error) {
    console.error('Could not send a Telegram message:', error instanceof Error ? error.message : 'unknown error');
  }
}
const notifyAdmins = (text: string, buttons?: unknown[][]) => Promise.all(getConfig().adminIds.map(id => notify(id, text, buttons)));

/** New Stars order with the money already in: someone has to deliver it. */
export async function announcePaidOrder(order: Order) {
  // The queue delivers it and speaks up only when it cannot.
  if (order.delivery === 'queued') return void import('./delivery').then(({ runDeliveries }) => runDeliveries());
  if (order.kind === 'gift') return void await notifyAdmins(`🎁 Sovg‘a yuborish kerak\n${promise}\n\nKimga: @${order.recipient}\nSovg‘a: ${itemLabel(order)} (${order.quantity} ⭐)\nTo‘langan: ${som(order.paymentAmount)}\nBuyurtma: ${order.id}\n\n1. Profilni oching va “Sovg‘a yuborish”ni (Send a Gift) bosing.\n2. ${itemLabel(order)}ni tanlab, “Ismimni yashirish”ni (Hide My Name) yoqing.\n3. Yuborgandan keyingina “Yetkazildi”ni bosing.`,
    [openProfile(order), delivered(order)]);
  await notifyAdmins(`⭐ Yetkazish kerak\n${promise}\n\nKimga: @${order.recipient}\nMiqdor: ${order.quantity} Stars\nTo‘langan: ${som(order.paymentAmount)}\nBuyurtma: ${order.id}\n\nStars yuborilgandan keyingina “Yetkazildi”ni bosing.`,
    [[{ text: 'Fragment’ni ochish', url: 'https://fragment.com/stars/buy' }], [{ text: '✅ Yetkazildi', callback_data: `done:${order.id}` }]]);
}

const delivered = (order: Order) => [{ text: '✅ Yetkazildi', callback_data: `done:${order.id}` }];
const openProfile = (order: Order) => [{ text: `@${order.recipient} profilini ochish`, url: `https://t.me/${order.recipient}` }];
const giftLines = (order: Order) => `Kimga: @${order.recipient}\nSovg‘a: ${itemLabel(order)} (${order.quantity} ⭐)\nBuyurtma: ${order.id}`;
/** What the shop tells the buyer of an order that is delivered by hand (`DeliveryTrack` in src/app/celebrate.tsx). */
const promise = '⏱ Mijozga “10 daqiqa ichida yuboriladi” deb ko‘rsatildi.';
export const announceDeliveryProblem = (order: Order, reason: string) => order.kind === 'gift'
  ? notifyAdmins(`⚠️ Sovg‘a avtomatik ketmadi, qo‘lda yuboring\n\nSabab: ${reason}\nSovg‘a uchun Stars yechilmagan.\n${promise}\n\n${giftLines(order)}`, [openProfile(order), delivered(order)])
  : notifyAdmins(`⚠️ Avtomatik yuborilmadi, qo‘lda yuboring\n\nSabab: ${reason}\nPul hamyondan yechilmagan.\n${promise}\n\nKimga: @${order.recipient}\nMiqdor: ${order.quantity} Stars\nBuyurtma: ${order.id}`,
    [[{ text: 'Fragment’ni ochish', url: 'https://fragment.com/stars/buy' }], delivered(order)]);
export const announceDeliveryDoubt = (order: Order, reason: string, stage: string | null) => order.kind === 'gift'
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
  if (order.kind === 'balance') return notify(order.userId, `🎉 To‘lov tasdiqlandi! Balansingizga ${som(order.total)} qo‘shildi.`);
  // The delivery does not wait for this message.
  await Promise.all([announcePaidOrder(order), notify(order.userId, `✅ To‘lov tasdiqlandi! @${order.recipient} uchun ${itemLabel(order)} tez orada yuboriladi.`)]);
}

export async function announceClaim(order: Order) {
  await notifyAdmins(`💳 Mijoz to‘ladim deyapti\n\nSumma: ${som(order.paymentAmount)}\n${orderLabel(order)}\nMijoz ID: ${order.userId}\n\nHUMO kirimlaringizda aynan shu summa borligini tekshiring.`,
    [[{ text: '✅ Pul tushgan', callback_data: `paid:${order.id}` }]]);
}

export const announceDelivery = (order: Order, cashback: number) => Promise.all([order.kind === 'stars' && postSale(order), notify(order.userId, `🎉 ${itemLabel(order)} @${order.recipient} hisobiga yuborildi!${cashback ? `\nKeshbek: ${som(cashback)} balansingizga qo‘shildi.` : ''}`)]);
export const announceRefund = (order: Order) =>
  notify(order.userId, `↩️ ${itemLabel(order)} buyurtmangiz bajarilmadi. ${som(order.total)} balansingizga qaytarildi.`);
export const announceBonus = (userId: number, place: number, amount: number) =>
  notify(userId, `${['🥇', '🥈', '🥉'][place - 1]} O‘tgan hafta reytingida ${place}-o‘rinni oldingiz! Balansingizga ${som(amount)} bonus qo‘shildi.`);

export const announceAdjustment = (userId: number, amount: number, note: string) =>
  notify(userId, `${amount > 0 ? `💰 Balansingizga ${som(amount)} qo‘shildi.` : `Balansingizdan ${som(-amount)} ayirildi.`}${note ? `\nIzoh: ${note}` : ''}`);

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
  if (order.kind === 'balance') await notifyAdmins(`💰 ${som(order.paymentAmount)} avtomatik tasdiqlandi. Mijoz ${order.userId} balansi to‘ldirildi.`);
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
  if (!getConfig().adminIds.includes(from.id)) return notify(from.id, 'To‘lovni tasdiqlash uchun xabar yuborish shart emas. Ilovada buyurtmani ochib “To‘lov qildim” tugmasini bosing.');
  if (origin.type !== 'user' || !isHumoBot(origin.sender_user)) return notify(from.id, 'Bu xabar @HUMOcardbot’dan forward qilinmagan.');
  const amount = parseHumoCredit(message.text || message.caption || '');
  if (amount === null) return notify(from.id, 'Xabardan kirim summasini o‘qib bo‘lmadi. Buyurtmani admin panelda tasdiqlashingiz mumkin.');
  const order = await confirmByReceipt(amount, new Date(origin.date * 1000));
  if (!order) return notify(from.id, `${som(amount)} uchun kutilayotgan buyurtma topilmadi yoki bu xabar oldin ishlatilgan.`);
  await announceConfirmedPayment(order);
  await notify(from.id, `✅ ${som(amount)} to‘lov tasdiqlandi.`);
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
  const [, action, id] = query.data?.match(/^(paid|done):([0-9a-f-]{36})$/) || [];
  if (!action || !getConfig().adminIds.includes(query.from.id)) return answer('Ruxsat yo‘q');
  try {
    if (action === 'paid') await announceConfirmedPayment(await confirmManually(id, query.from.id));
    else {
      const { order, cashback } = await completeOrder(id, query.from.id);
      await announceDelivery(order, cashback);
    }
    await answer('Saqlandi ✅');
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    await answer(error.message);
  }
  if (query.message) await telegramCall('editMessageReplyMarkup', { chat_id: query.message.chat.id, message_id: query.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
}

export async function handleTelegramUpdate(update: TelegramUpdate) {
  if (update.my_chat_member) return handleChannelMember(update.my_chat_member);
  if (update.callback_query) return handleButton(update.callback_query);
  if (update.business_connection) return handleConnection(update.business_connection);
  const businessMessage = update.business_message || update.edited_business_message;
  if (businessMessage) return handleBusinessMessage(businessMessage);
  const message = update.message;
  if (!message) return;
  if (message.forward_origin) return handleForward(message);
  if (message.chat.type !== 'private' || !message.from || !message.text) return;
  const command = message.text.trim().match(/^\/(start|help|support|buy|balance|orders|id)(?:@\w+)?(?:\s|$)/i)?.[1].toLowerCase();
  if (command === 'id') return notify(message.chat.id, `Telegram ID: ${message.chat.id}`);
  await reply(command === 'balance' || command === 'orders' || command === 'help' || command === 'support' ? command : 'start', message.chat.id, message.from);
}
