import { prepareDelivery } from '@/lib/server/delivery';
import { requireUser, respond } from '@/lib/server/http';
import { findRecipient } from '@/lib/server/recipient';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return respond(async () => {
    const user = requireUser(request);
    prepareDelivery(); // A buyer who pays from the balance does so within seconds.
    return findRecipient(new URL(request.url).searchParams.get('username') || '', user.id);
  });
}
