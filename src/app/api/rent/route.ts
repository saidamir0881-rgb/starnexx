import { z } from 'zod';
import { runDeliveries } from '@/lib/server/delivery';
import { limitUser, readJson } from '@/lib/server/guard';
import { requireUser, respond } from '@/lib/server/http';
import { findRent, linkTelegram, missingRentSettings, moreDays, rentPage, rentTerms } from '@/lib/server/rent';
import { getRunningRental, getShopConfig, showRentalAgain, UserError } from '@/lib/server/store';
import { mayExtend, sendRentLink } from '@/lib/server/telegram';

export const dynamic = 'force-dynamic';

/** The last link each buyer got in the chat: pressing again does not send the same one twice. */
const sentLinks = new Map<number, string>();

/** Until the admin puts rentals on sale, only admins see them. */
async function openFor(userId: number) {
  const shop = await getShopConfig();
  return !missingRentSettings().length && shop.rentOn >= (shop.adminIds.includes(userId) ? 1 : 2) ? shop : null;
}

export function GET(request: Request) {
  return respond(async () => {
    const user = requireUser(request), shop = await openFor(user.id);
    const closed = { open: false, loading: false, items: [], total: 0, terms: null, kinds: [], models: [], backdrops: [] };
    const params = new URL(request.url).searchParams, extend = params.get('extend');
    if (extend) {
      limitUser(user.id, 30, 'rent-more');
      if (!shop || !z.string().uuid().safeParse(extend).success || !await mayExtend(user.id)) throw new UserError('Ijarani uzaytirish hozir ishlamayapti', 503);
      const nft = await getRunningRental(user.id, extend);
      const [more, terms] = await Promise.all([moreDays(nft), rentTerms(shop)]).catch(() => { throw new UserError('Hozir narxni bilib bo‘lmadi. Birozdan keyin qayta bosing.', 503); });
      if (!more) throw new UserError('Bu ijara tugagan yoki hozir tugaydi');
      if (!more.item.to) throw new UserError('Bu NFT’ni egasi boshqa uzaytirishga ruxsat bermagan. Muddati tugagach, boshqasini olishingiz mumkin.');
      return { item: more.item, terms, endsAt: new Date(more.endsAt * 1000).toISOString() };
    }
    if (!shop) return closed;
    limitUser(user.id, 120, 'rent-list');
    const word = (name: string) => (params.get(name) ?? '').slice(0, 60), page = Number(params.get('page'));
    // Without the market the rest of the shop goes on as usual.
    const answer = await rentPage(shop, { kind: word('kind'), model: word('model'), backdrop: word('backdrop'), band: word('band'), sort: word('sort'), search: word('q'), page: Number.isInteger(page) && page > 0 ? page : 0 })
      .catch(error => { console.error('Could not read the rentals:', error instanceof Error ? error.message : error); return closed; });
    const wanted = params.get('id')?.slice(0, 80); // The gift a buyer was looking at before going to Telegram.
    return wanted ? { ...answer, one: await findRent(wanted) } : answer;
  });
}

/** link: begins linking the buyer's Telegram; look: whether they have confirmed; show: puts a rented gift on the profile again. */
export function POST(request: Request) {
  return respond(async () => {
    const user = requireUser(request);
    const input = z.discriminatedUnion('action', [
      z.object({ action: z.enum(['link', 'look']) }),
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
    const { ready, link } = await linkTelegram(user, command.action !== 'look'), { appUrl } = await getShopConfig();
    if (!link) return { ready, link };
    const { pathname, search } = new URL(link), page = `${appUrl.replace(/\/$/, '')}/ulash.html#${encodeURIComponent(pathname + search)}`;
    // On computers it also opens from the chat, in case the shop could not open the browser.
    if (command.action === 'link' && sentLinks.get(user.id) !== link && await sendRentLink(user.id, page)) {
      if (sentLinks.size > 500) sentLinks.clear();
      sentLinks.set(user.id, link);
    }
    return { ready, link: page };
  });
}
