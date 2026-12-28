import { z } from 'zod';
import { runDeliveries } from '@/lib/server/delivery';
import { limitUser, readJson } from '@/lib/server/guard';
import { requireUser, respond } from '@/lib/server/http';
import { linkTelegram, missingRentSettings, rentOffers } from '@/lib/server/rent';
import { getShopConfig, showRentalAgain, UserError } from '@/lib/server/store';
import { sendRentLink } from '@/lib/server/telegram';

export const dynamic = 'force-dynamic';

/** Until the admin puts rentals on sale, only admins see them. */
async function openFor(userId: number) {
  const shop = await getShopConfig();
  return !missingRentSettings().length && shop.rentOn >= (shop.adminIds.includes(userId) ? 1 : 2) ? shop : null;
}

export function GET(request: Request) {
  return respond(async () => {
    const user = requireUser(request), shop = await openFor(user.id);
    if (!shop) return { items: [] };
    // Without the market the rest of the shop goes on as usual.
    const offers = await rentOffers(shop).catch(error => { console.error('Could not read the rentals:', error instanceof Error ? error.message : error); return []; });
    return { items: offers.map(({ id, name, picture, terms }) => ({ id, name, picture, terms })) };
  });
}

/** link: begins linking the buyer's Telegram; look: whether they have confirmed; send: the link into the bot's chat; show: puts a rented gift on the profile again. */
export function POST(request: Request) {
  return respond(async () => {
    const user = requireUser(request);
    const input = z.discriminatedUnion('action', [
      z.object({ action: z.enum(['link', 'look', 'send']) }),
      z.object({ action: z.literal('show'), order: z.string().uuid() }),
    ]).safeParse(await readJson(request));
    if (!input.success) throw new UserError('So‘rov noto‘g‘ri', 400);
    const command = input.data;
    limitUser(user.id, command.action === 'look' ? 60 : 10, `rent-${command.action}`);
    if (missingRentSettings().length) throw new UserError('NFT ijara hozir ishlamayapti', 503);
    if (command.action === 'show') {
      if (!(await linkTelegram(user, true)).ready) throw new UserError('Avval Telegram’ni ulang');
      await showRentalAgain(user.id, command.order);
      runDeliveries();
      return { ok: true };
    }
    const link = await linkTelegram(user, command.action !== 'look');
    if (command.action === 'send' && link.link && !await sendRentLink(user.id, link.link)) throw new UserError('Bot sizga yoza olmadi. Avval bot chatini oching.');
    return link;
  });
}
