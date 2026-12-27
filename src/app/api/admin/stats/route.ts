import { requireAdmin, respond } from '@/lib/server/http';
import { dayOf, getStats } from '@/lib/server/stats';
import { UserError } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return respond(async () => {
    requireAdmin(request);
    const params = new URL(request.url).searchParams, today = dayOf(Date.now());
    const [from, to] = ['from', 'to'].map(name => params.get(name) ?? today);
    if (![from, to].every(day => /^20\d\d-\d\d-\d\d$/.test(day))) throw new UserError('Sana noto‘g‘ri', 400);
    return getStats(from, to);
  });
}
