import { channelToJoin } from '@/lib/server/channel';
import { requireUser, respond } from '@/lib/server/http';
import { getAccount, getShopConfig } from '@/lib/server/store';
import { getReferral } from '@/lib/server/growth';
import { noteEntry, noteVisit } from '@/lib/server/stats';
import { missingRentSettings } from '@/lib/server/rent';
import { mayExtend } from '@/lib/server/telegram';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return respond(async () => {
    const user = requireUser(request);
    const [account, join, { card, cardName, adminIds, referralBonus, referralMin, rentOn }] = await Promise.all([getAccount(user), channelToJoin(user.id), getShopConfig()]);
    // After the account, which makes sure the customer is known.
    await Promise.all([noteVisit(user.id), noteEntry(user.id)]).catch(error => console.error('Could not count a visit:', error instanceof Error ? error.message : error));
    const renting = !missingRentSettings().length && rentOn >= (adminIds.includes(user.id) ? 1 : 2);
    const extending = account.orders.some(({ extendable }) => extendable) && renting && await mayExtend(user.id);
    return { ...account, renting, extending, join, referral: referralBonus ? await getReferral(user.id, referralBonus, referralMin).catch(() => null) : null, card, cardName, isAdmin: adminIds.includes(user.id) };
  });
}
