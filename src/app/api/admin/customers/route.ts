import { requireAdmin, respond } from '@/lib/server/http';
import { countLoyal, getCustomer, getCustomers, getTopPayers, UserError } from '@/lib/server/store';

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
    if (params.has('loyal')) return countLoyal();
    const top = params.get('top');
    if (top !== null) return getTopPayers(top === 'day' || top === 'week' || top === 'month' ? top : 'all');
    const sort = params.get('sort');
    return { customers: await getCustomers((params.get('search') || '').trim().replace(/^@/, '').slice(0, 100), sort === 'balance' || sort === 'stars' ? sort : 'recent') };
  });
}
