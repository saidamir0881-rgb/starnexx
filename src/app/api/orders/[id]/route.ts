import { z } from 'zod';
import { readJson } from '@/lib/server/guard';
import { requireUser, respond } from '@/lib/server/http';
import { cancelOrder, claimOrder, UserError } from '@/lib/server/store';
import { getBotName } from '@/lib/server/channel';
import { askForCheck } from '@/lib/server/telegram';
import { watchGiftTimes } from '@/lib/server/watch';

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const user = requireUser(request);
    const input = z.object({ id: z.string().uuid(), action: z.enum(['claim', 'cancel']) })
      .safeParse({ ...await readJson(request) as object, id: (await params).id });
    if (!input.success) throw new UserError('So‘rov noto‘g‘ri', 400);
    if (input.data.action === 'cancel') { await cancelOrder(user.id, input.data.id); watchGiftTimes(); }
    else {
      const claim = await claimOrder(user.id, input.data.id);
      if (claim?.first) await askForCheck(claim.order);
      // Where the buyer sends the picture; null when the money has already been counted, empty when Telegram did not tell the bot's name.
      return { ok: true, chat: claim && await getBotName().then(name => `https://t.me/${name}`, () => '') };
    }
    return { ok: true };
  });
}
