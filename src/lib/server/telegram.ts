export type TelegramUpdate = {
  update_id: number;
  message?: { text?: string; chat: { id: number } };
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
  const text = update.message?.text?.trim() || '';
  if (!update.message || !/^\/(start|help|buy)(?:@\w+)?(?:\s|$)/i.test(text)) return;
  await telegramCall(token, 'sendMessage', {
    chat_id: update.message.chat.id,
    text: 'STARNEX botiga xush kelibsiz! Telegram Stars do‘konini ochish uchun tugmani bosing.\n\nHozircha ilova demo rejimida: haqiqiy to‘lov va Stars yetkazib berish ulanmagan.',
    reply_markup: { inline_keyboard: [[{ text: '⭐ Do‘konni ochish', web_app: { url: appUrl } }]] },
  });
}
