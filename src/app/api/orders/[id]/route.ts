import { z } from 'zod';
import { requireUser, respond } from '@/lib/server/http';
import { cancelOrder, claimOrder, UserError } from '@/lib/server/store';
import { announceClaim } from '@/lib/server/telegram';

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const user = requireUser(request);
    const input = z.object({ id: z.string().uuid(), action: z.enum(['claim', 'cancel']) })
      .safeParse({ ...await request.json().catch(() => null), id: (await params).id });
    if (!input.success) throw new UserError('So‘rov noto‘g‘ri', 400);
    if (input.data.action === 'cancel') await cancelOrder(user.id, input.data.id);
    else {
      const order = await claimOrder(user.id, input.data.id);
      if (order) await announceClaim(order);
    }
    return { ok: true };
  });
}
