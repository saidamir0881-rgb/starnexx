import { confirmPaymentAmount } from '@/lib/server/orders';

type TelegramMessage = {
  text?: string;
  chat: { id: number };
  from?: { is_bot?: boolean; username?: string; first_name?: string };
};

type BusinessMessage = TelegramMessage & {
  message_id: number;
  date: number;
  business_connection_id?: string;
  caption?: string;
};

export type TelegramUpdate = {
  update_id: number;
  message?: TelegramMessage;
  business_connection?: { id: string; is_enabled: boolean };
  business_message?: BusinessMessage;
};

async function telegramCall(token: string, method: string, body: unknown) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json() as { ok: boolean; description?: string };
  if (!response.ok || !result.ok) throw new Error(result.description || `Telegram ${method} failed`);
}

export async function ensureTelegramWebhook(token: string, appUrl: string, secret: string) {
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) throw new Error('Telegram webhook secret must use 1–256 letters, numbers, underscores, or hyphens.');
  const webhookUrl = new URL('/api/telegram/webhook', appUrl).toString();
  await telegramCall(token, 'setWebhook', {
    url: webhookUrl,
    secret_token: secret,
    allowed_updates: ['message', 'business_message'],
    drop_pending_updates: false,
  });
}

export async function handleTelegramUpdate(token: string, appUrl: string, update: TelegramUpdate) {
  if (update.business_message) {
    console.info('Telegram business message received:', { updateId: update.update_id, messageId: update.business_message.message_id });
    await handleHumoBusinessMessage(token, update.business_message);
    return;
  }
  const text = update.message?.text?.trim() || '';
  if (!update.message || !/^\/(start|help|buy)(?:@\w+)?(?:\s|$)/i.test(text)) return;
  const sender = update.message.from;
  const name = sender?.username ? `@${sender.username}` : sender?.first_name || 'do‘stim';
  await telegramCall(token, 'sendMessage', {
    chat_id: update.message.chat.id,
    text: `Salom, ${name}! STARNEX botiga xush kelibsiz. Do‘konni ochish uchun tugmani bosing.\n\nEslatma: haqiqiy to‘lov va Stars yetkazib berish hozircha ulanmagan.`,
    reply_markup: { inline_keyboard: [[{ text: '⭐ Botni ochish', web_app: { url: appUrl } }]] },
  });
}

function parseHumoCredit(text: string) {
  if (!/to['’ʻ]?ldirish/i.test(text)) return null;
  const amountMatch = text.match(/[➕+]\s*(?:\\?\*{1,2}\s*)?([\d\s.,]+?)\s*UZS\b/i);
  // The notification's HUMOCARD suffix is not used as receiver validation; match its transfer type and unique amount.
  if (!amountMatch || !/HUMOCARD\b/i.test(text) || !/CLICK\s+EWALLET\s+HUMO>T/i.test(text)) return null;

  const normalized = amountMatch[1].replace(/[\s.]/g, '');
  const [whole, fraction = '00'] = normalized.split(',');
  if (!/^\d+$/.test(whole) || !/^\d{2}$/.test(fraction) || Number(fraction) !== 0) return null;
  const amount = Number(whole);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

async function handleHumoBusinessMessage(token: string, message: BusinessMessage) {
  if (!message.business_connection_id) {
    console.info('HUMO payment message ignored: business connection is missing.');
    return;
  }
  if (!message.from?.is_bot || message.from.username?.toLowerCase() !== 'humocardbot') {
    console.info('Business message ignored: sender is not @HUMOcardbot.', { senderIsBot: Boolean(message.from?.is_bot), senderUsername: message.from?.username || null });
    return;
  }
  const amount = parseHumoCredit(message.text || message.caption || '');
  if (amount === null) {
    console.info('HUMO payment message ignored: notification format did not match.');
    return;
  }

  const confirmation = await confirmPaymentAmount(amount, message.date * 1000 - 60_000);
  if (!confirmation) {
    console.info('HUMO payment message received, but no pending order matched its amount and time.');
    return;
  }
  const { order } = confirmation;
  console.info('HUMO payment matched and confirmed:', { orderId: order.id, kind: order.kind });
  try {
    const buyerChatId = Number(order.userId);
    if (Number.isSafeInteger(buyerChatId)) {
      await telegramCall(token, 'sendMessage', { chat_id: buyerChatId, text: '🎉' });
      await telegramCall(token, 'sendMessage', {
        chat_id: buyerChatId,
        text: order.kind === 'balance'
          ? `🎉 To‘lov tasdiqlandi! Balansingizga ${order.total.toLocaleString('uz-UZ')} so‘m qo‘shildi.`
          : `✅ To‘lov tasdiqlandi! ${amount.toLocaleString('uz-UZ')} so‘m tushdi. ${order.quantity} ⭐ buyurtmangiz qabul qilindi.`,
      });
    }
  } catch (error) {
    console.error('Could not notify the buyer about the HUMO payment:', error instanceof Error ? error.message : 'unknown error');
  }
  try {
    await telegramCall(token, 'sendMessage', {
      business_connection_id: message.business_connection_id,
      chat_id: message.chat.id,
      text: '🎉',
    });
    await telegramCall(token, 'sendMessage', {
      business_connection_id: message.business_connection_id,
      chat_id: message.chat.id,
      text: order.kind === 'balance'
        ? `🎉 To‘lov tasdiqlandi! Balansga ${order.total.toLocaleString('uz-UZ')} so‘m qo‘shildi.`
        : `✅ To‘lov tasdiqlandi! ${amount.toLocaleString('uz-UZ')} so‘m, ${order.quantity} ⭐ buyurtma.`,
    });
  } catch (error) {
    console.error('Could not send HUMO payment confirmation:', error instanceof Error ? error.message : 'unknown error');
  }
}
