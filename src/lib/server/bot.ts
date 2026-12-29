import { orderLabel } from '@/app/gifts';
import { statusLabel } from '@/app/client';
import { closedNote, supportName, supportUrl } from '@/app/support';
import { getChannel, picture, setChannelPhoto } from './channel';
import { getConfig, weeklyPrizes } from './config';
import { getAccount, getBotProfile, getShopConfig, saveBotProfile } from './store';
import { telegramCall, telegramUpload } from './telegram';

/** What the bot itself shows: its profile, the welcome picture and the few things that need no shop window. */
type User = { id: number; username?: string; first_name?: string };
export type Screen = 'start' | 'balance' | 'orders' | 'help' | 'support';

const som = (amount: number) => `${amount.toLocaleString('ru-RU')} so‘m`;
const writeButton = () => ({ text: '✍️ Yordamga yozish', url: supportUrl() });
const shopButton = () => ({ text: '⭐ Do‘konni ochish', web_app: { url: getConfig().openUrl } });
const menu = (channelUrl?: string | null) => ({ inline_keyboard: [
  [shopButton()],
  ...(channelUrl ? [[{ text: '📢 Sotuvlar kanali', url: channelUrl }]] : []),
  [{ text: '💰 Balansim', callback_data: 'show:balance' }, { text: '📦 Buyurtmalarim', callback_data: 'show:orders' }],
  [{ text: '❓ Qanday olinadi', callback_data: 'show:help' }, { text: '💬 Yordam', callback_data: 'show:support' }],
] });
const back = (screen: Screen) => ({ inline_keyboard: [[screen === 'support' ? writeButton() : shopButton()], [...(screen === 'orders' || screen === 'help' ? [{ text: '💬 Yordam', callback_data: 'show:support' }] : []), { text: '◀️ Bosh menyu', callback_data: 'show:start' }]] });

async function welcome(user: User) {
  const config = await getShopConfig(), prizes = config.rankingOn ? weeklyPrizes(config) : [];
  const { pricePerStar, minStars, cashbackPercent } = config;
  return [
    `Salom, ${(user.first_name || 'do‘stim').slice(0, 64)}! 👋`, '',
    'STARNEX — Telegram Stars do‘koni.', '',
    ...(config.closed ? [`⛔ ${config.closedText || closedNote}`, ''] : []),
    `⭐ 1 Star — ${som(pricePerStar)}, eng kami ${minStars} ta`,
    '💳 Balansni istalgan kartadan to‘ldirasiz',
    '👥 O‘zingizga yoki do‘stingizga, faqat username kerak',
    ...(cashbackPercent ? [`🎁 Har xariddan ${cashbackPercent}% keshbek`] : []),
    ...(prizes.some(Boolean) ? [`🏆 Haftalik reyting: ${prizes.map((prize, i) => prize && `${['🥇', '🥈', '🥉'][i]} ${som(prize)}`).filter(Boolean).join(', ')}`] : []),
    '', 'Boshlash uchun do‘konni oching 👇',
  ].join('\n');
}

async function text(screen: Exclude<Screen, 'start'>, user: User) {
  if (screen === 'help') return [
    '❓ Stars qanday olinadi', '',
    '1️⃣ “Do‘konni ochish” tugmasini bosing', '2️⃣ Balansni to‘ldiring: ko‘rsatilgan summani aynan o‘tkazing',
    '3️⃣ Pul avtomatik tushmasa, “To‘ladim”ni bosib, chekni shu botga yuboring', '4️⃣ Miqdorni tanlab, kimga yuborilishini yozing va balansdan to‘lang', '',
    'Stars yuborilgach, shu yerga xabar keladi.', '',
    '🔒 Parol, SMS kod yoki karta kodini hech qachon so‘ramaymiz.', `Savol bo‘lsa: @${supportName}`,
  ].join('\n');
  if (screen === 'support') return [
    '💬 Yordam xizmati', '',
    `Qanday muammo bo‘lsa ham yozing: @${supportName}`, '',
    'Tezroq hal bo‘lishi uchun yuboring:', '• nima bo‘lganini', '• buyurtma qaysi username uchun va qancha summaga ekanini', '• to‘lov chekining rasmini', '',
    '🔒 Parol, SMS kod yoki kartaning to‘liq raqamini hech kimga yubormang, bizga ham.',
  ].join('\n');
  const { balance, orders } = await getAccount(user);
  if (screen === 'balance') return `💰 Balansingiz: ${som(balance)}\n\nBalansni do‘kon ichida to‘ldirib, Stars’ni undan bir bosishda olasiz.`;
  if (!orders.length) return '📦 Sizda hali buyurtma yo‘q.\n\nBirinchi Stars’ingizni do‘kondan oling.';
  const icons = { awaiting_payment: '⏳', paid: '🚀', completed: '✅', expired: '⌛', cancelled: '✖️', refunded: '↩️' };
  return ['📦 Oxirgi buyurtmalaringiz', '', ...orders.slice(0, 5).map(order =>
    `${icons[order.status]} ${orderLabel(order)} · ${som(order.total)}\n     ${statusLabel(order)}`)].join('\n');
}

export const showJoin = (chatId: number, channel: { title: string; url: string }) => telegramCall('sendMessage', {
  chat_id: chatId, text: `📢 Botdan foydalanish uchun “${channel.title}” kanaliga obuna bo‘ling.\n\nHar bir sotuv o‘sha yerda chiqadi. Obuna bo‘lgach, “✅ Obuna bo‘ldim” tugmasini bosing.`,
  reply_markup: { inline_keyboard: [[{ text: '📢 Kanalga o‘tish', url: channel.url }], [{ text: '✅ Obuna bo‘ldim', callback_data: 'show:joined' }], [{ text: '💬 Yordam', callback_data: 'show:support' }]] },
});

export async function show(screen: Screen, chatId: number, user: User) {
  if (screen !== 'start') return telegramCall('sendMessage', { chat_id: chatId, text: await text(screen, user), reply_markup: back(screen) });
  const [caption, channel] = await Promise.all([welcome(user), getChannel().catch(() => null)]);
  const buttons = menu(channel?.url);
  // Telegram remembers a picture by its address: a new picture needs a new number. Without it the welcome still has to arrive.
  await telegramCall('sendPhoto', { chat_id: chatId, photo: new URL('/bot/welcome.jpg?v=5', getConfig().appUrl).toString(), caption, reply_markup: buttons })
    .catch(() => telegramCall('sendMessage', { chat_id: chatId, text: caption, reply_markup: buttons }));
}

/** Raise this to publish a changed profile. Between versions the owner's own edits in BotFather are left alone. */
const PROFILE = 8, TEXTS = 7, AVATAR = 8;
export async function setUpBot() {
  // The address may change with a setting, so the button is set on every start.
  await telegramCall('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Do‘kon', web_app: { url: getConfig().openUrl } } });
  void setChannelPhoto();
  const published = await getBotProfile();
  if (published >= PROFILE) return;
  if (published < TEXTS) await publishTexts();
  if (published < AVATAR) {
    const form = new FormData();
    form.set('photo', JSON.stringify({ type: 'static', photo: 'attach://avatar' }));
    form.set('avatar', await picture('avatar'), 'avatar.jpg');
    await telegramUpload('setMyProfilePhoto', form);
  }
  await saveBotProfile(PROFILE);
}

async function publishTexts() {
  // If Telegram does not answer, nothing is saved and the next start tries again.
  const channel = (await getChannel())?.url?.replace('https://t.me/', '@').replace('@+', 't.me/+');
  await telegramCall('setMyCommands', { commands: [
    { command: 'start', description: '⭐ Bosh menyu va do‘kon' }, { command: 'balance', description: '💰 Balansim' },
    { command: 'orders', description: '📦 Buyurtmalarim' }, { command: 'help', description: '❓ Qanday olinadi' },
    { command: 'support', description: '💬 Yordam xizmati' },
  ] });
  await telegramCall('setMyDescription', { description: `⭐ STARNEX — Telegram Stars do‘koni\n\n💳 To‘lov so‘mda, istalgan kartadan\n👥 O‘zingizga yoki do‘stingizga: faqat username kerak\n🎁 Xaridlardan keshbek va haftalik bonuslar\n🔒 Parol va SMS kod so‘ralmaydi${channel ? `\n📢 Kanalimiz: ${channel}` : ''}\n\nBoshlash uchun pastdagi tugmani bosing 👇` });
  // Telegram allows 120 characters here.
  await telegramCall('setMyShortDescription', { short_description: ['⭐ Telegram Stars va sovg‘alar', '💳 Istalgan kartadan so‘mda', channel ? `📢 Kanal: ${channel}` : '🎁 Keshbek va bonuslar', `💬 Yordam: @${supportName}`].join('\n') });
}
