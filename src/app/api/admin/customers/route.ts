import { requireAdmin, respond } from '@/lib/server/http';
import { getCustomer, getCustomers, UserError } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return respond(async () => {
    requireAdmin(request);
    const params = new URL(request.url).searchParams;
    const id = params.get('id');
    if (id !== null) {
      if (!Number.isSafeInteger(Number(id))) throw new UserError('Mijoz topilmadi', 404);
      return getCustomer(Number(id));
    }
    const sort = params.get('sort');
    return { customers: await getCustomers((params.get('search') || '').trim().replace(/^@/, '').slice(0, 100), sort === 'balance' || sort === 'stars' ? sort : 'recent') };
  });
}
