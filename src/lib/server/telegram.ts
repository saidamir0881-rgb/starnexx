import { balances, creditUserBalance, orders, saveOrders } from '@/lib/server/orders';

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

export async function handleTelegramUpdate(token: string, appUrl: string, update: TelegramUpdate) {
  if (update.business_message) {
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
  // HUMOCARD *6215 is the sender's card in the notification, not the receiving card.
  // Match only the unique amount and HumoBot sender; never use payer card digits as recipient proof.
  if (!amountMatch || !/HUMOCARD\b/i.test(text)) return null;

  const normalized = amountMatch[1].replace(/[\s.]/g, '');
  const [whole, fraction = '00'] = normalized.split(',');
  if (!/^\d+$/.test(whole) || !/^\d{2}$/.test(fraction) || Number(fraction) !== 0) return null;
  const amount = Number(whole);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

async function handleHumoBusinessMessage(token: string, message: BusinessMessage) {
  if (!message.business_connection_id || !message.from?.is_bot || message.from.username?.toLowerCase() !== 'humocardbot') return;
  const amount = parseHumoCredit(message.text || message.caption || '');
  if (amount === null) return;

  const order = [...orders.values()].find(item => item.paymentStatus === 'pending' && item.paymentAmount === amount && message.date * 1000 >= Date.parse(item.createdAt) - 60_000);
  if (!order) return;

  const previousBalance = order.kind === 'balance' ? balances.get(order.userId) || 0 : 0;
  order.paymentStatus = 'confirmed';
  if (order.kind === 'balance') creditUserBalance(order.userId, order.total);
  try { saveOrders(); }
  catch (error) {
    order.paymentStatus = 'pending';
    if (order.kind === 'balance') {
      balances.set(order.userId, previousBalance);
    }
    throw error;
  }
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
