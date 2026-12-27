import { requireAdmin, respond } from '@/lib/server/http';
import { getAudit } from '@/lib/server/stats';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return respond(async () => { requireAdmin(request); return { acts: await getAudit() }; });
}
