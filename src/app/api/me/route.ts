import { channelToJoin } from '@/lib/server/channel';
import { requireUser, respond } from '@/lib/server/http';
import { getAccount, getShopConfig } from '@/lib/server/store';
import { getReferral } from '@/lib/server/growth';
import { noteVisit } from '@/lib/server/stats';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return respond(async () => {
    const user = requireUser(request);
    const [account, join, { card, cardName, adminIds, referralBonus }] = await Promise.all([getAccount(user), channelToJoin(user.id), getShopConfig()]);
    // After the account, which makes sure the customer is known.
    await noteVisit(user.id).catch(error => console.error('Could not count a visit:', error instanceof Error ? error.message : error));
    return { ...account, join, referral: referralBonus ? await getReferral(user.id, referralBonus).catch(() => null) : null, card, cardName, isAdmin: adminIds.includes(user.id) };
  });
}
