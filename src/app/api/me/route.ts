import { channelToJoin } from '@/lib/server/channel';
import { getConfig } from '@/lib/server/config';
import { requireUser, respond } from '@/lib/server/http';
import { getAccount } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return respond(async () => {
    const user = requireUser(request);
    const { card, cardName, adminIds } = getConfig();
    const [account, join] = await Promise.all([getAccount(user), channelToJoin(user.id)]);
    return { ...account, join, card, cardName, isAdmin: adminIds.includes(user.id) };
  });
}
