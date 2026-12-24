import { requireUser, respond } from '@/lib/server/http';
import { findRecipient } from '@/lib/server/recipient';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return respond(async () => findRecipient(new URL(request.url).searchParams.get('username') || '', requireUser(request).id));
}
