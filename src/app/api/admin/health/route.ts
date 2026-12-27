import { requireAdmin, respond } from '@/lib/server/http';
import { checkEverything } from '@/lib/server/watch';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return respond(async () => { requireAdmin(request); return checkEverything(new URL(request.url).searchParams.has('full')); });
}
