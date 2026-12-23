import { requireUser, respond } from '@/lib/server/http';
import { getLeaderboard } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return respond(async () => getLeaderboard(requireUser(request).id));
}
