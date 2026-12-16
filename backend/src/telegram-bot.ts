import { config } from './config';

export type TelegramUpdate = {
  update_id: number;
  message?: { text?: string; chat: { id: number } };
};

const api = (token: string, method: string) => `https://api.telegram.org/bot${token}/${method}`;

async function telegramCall<T>(token: string, method: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(api(token, method), {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  const result = await response.json() as { ok: boolean; result?: T; description?: string };
  if (!response.ok || !result.ok) throw new Error(result.description || `Telegram ${method} failed`);
  return result.result as T;
}

async function sendWelcome(token: string, chatId: number, appUrl: string) {
  await telegramCall(token, 'sendMessage', {
    chat_id: chatId,
    text: `${config.appName} botiga xush kelibsiz! Telegram Stars do‘konini ochish uchun quyidagi tugmani bosing.\n\nHozircha ilova demo rejimida: haqiqiy to‘lov va Stars yetkazib berish ulanmagan.`,
    reply_markup: {
      inline_keyboard: [[{ text: '⭐ Do‘konni ochish', web_app: { url: appUrl } }]],
    },
  });
}

export async function handleTelegramUpdate(token: string, appUrl: string, update: TelegramUpdate) {
  const text = update.message?.text?.trim() || '';
  if (!update.message || !/^\/(start|help|buy)(?:@\w+)?(?:\s|$)/i.test(text)) return;
  await sendWelcome(token, update.message.chat.id, appUrl);
}

/** Starts a lightweight long-polling bot when both the bot token and public Mini App URL are configured. */
export function startTelegramBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const appUrl = process.env.TELEGRAM_WEB_APP_URL?.trim();
  if (!token || !appUrl) {
    console.log('Telegram bot is disabled: set TELEGRAM_BOT_TOKEN and TELEGRAM_WEB_APP_URL to enable it.');
    return;
  }
  let parsedUrl: URL;
  try { parsedUrl = new URL(appUrl); } catch {
    console.error('Telegram bot is disabled: TELEGRAM_WEB_APP_URL must be a valid HTTPS URL.');
    return;
  }
  if (parsedUrl.protocol !== 'https:') {
    console.error('Telegram bot is disabled: Telegram Mini Apps require TELEGRAM_WEB_APP_URL to use HTTPS.');
    return;
  }

  let stopped = false;
  let offset = 0;
  process.once('SIGINT', () => { stopped = true; });
  process.once('SIGTERM', () => { stopped = true; });
  console.log('Telegram bot polling enabled.');

  void (async () => {
    while (!stopped) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 60_000);
        let updates: TelegramUpdate[];
        try {
          updates = await telegramCall<TelegramUpdate[]>(token, 'getUpdates', {
            offset,
            timeout: 50,
            allowed_updates: ['message'],
          }, controller.signal);
        } finally { clearTimeout(timeout); }

        for (const update of updates) {
          offset = update.update_id + 1;
          try { await handleTelegramUpdate(token, parsedUrl.toString(), update); }
          catch (error) { console.error('Telegram reply failed:', error instanceof Error ? error.message : error); }
        }
      } catch (error) {
        if (!stopped) {
          console.error('Telegram polling error:', error instanceof Error ? error.message : error);
          await new Promise(resolve => setTimeout(resolve, 3000));
        }
      }
    }
  })();
}
