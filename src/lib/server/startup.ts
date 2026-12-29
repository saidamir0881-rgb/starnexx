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
  void setUpBotPatiently();
}

/** Telegram often does not answer a server that has only just started, so one failure must not leave the old profile until the next start. */
async function setUpBotPatiently() {
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    try { return await setUpBot(); }
    catch (error) { console.error(`Could not set up the bot profile (try ${attempt}):`, error instanceof Error ? error.message : error); }
    await new Promise(resolve => setTimeout(resolve, attempt * 10_000));
  }
}
