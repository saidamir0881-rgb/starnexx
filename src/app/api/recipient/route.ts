import { prepareDelivery, prepareGift } from '@/lib/server/delivery';
import { requireUser, respond } from '@/lib/server/http';
import { findRecipient } from '@/lib/server/recipient';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return respond(async () => {
    const user = requireUser(request);
    prepareDelivery(); // A buyer who pays from the balance does so within seconds.
    const params = new URL(request.url).searchParams;
    const username = params.get('username') || '', quantity = Number(params.get('quantity'));
    const gift = params.get('gift');
    if (gift) void prepareGift(user.id, gift).catch(error => console.error('Could not prepare a gift:', error instanceof Error ? error.message : error));
    const recipient = await findRecipient(username, user.id, params.has('premium'));
    if (recipient.status === 'found' && Number.isSafeInteger(quantity) && quantity > 0) prepareDelivery({ userId: user.id, username, quantity });
    return recipient;
  });
}
