import { showJoin } from '@/lib/server/bot';
import { channelToJoin } from '@/lib/server/channel';
import { requireUser, respond } from '@/lib/server/http';

const lastSent = new Map<number, number>();
/** Puts the channel's button into the bot's chat too, in case Telegram does not open it from the shop. */
export function POST(request: Request) {
  return respond(async () => {
    const { id } = requireUser(request);
    const join = await channelToJoin(id);
    if (join && Date.now() - (lastSent.get(id) ?? 0) > 60_000) {
      if (lastSent.size > 5000) lastSent.clear();
      lastSent.set(id, Date.now());
      await showJoin(id, join).catch(() => { /* The customer may not have started the bot. */ });
    }
    return { ok: true };
  });
}
