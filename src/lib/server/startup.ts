import { getConfig } from './config';
import { setUpBot } from './bot';
import { postMissedSales } from './channel';
import { ensureTelegramWebhook } from './telegram';

export async function registerWebhookOnStart() {
  // A development server must not take the webhook away from the live site.
  if (process.env.NODE_ENV !== 'production') return;
  const config = getConfig();
  if (!config.botToken || !config.webhookSecret || !config.appUrl) return;
  // Not fatal: the first order tries again.
  await ensureTelegramWebhook(config).catch(error => console.error('Could not register the Telegram webhook:', error instanceof Error ? error.message : error));
  void postMissedSales();
  void setUpBot().catch(error => console.error('Could not set up the bot profile:', error instanceof Error ? error.message : error));
}
