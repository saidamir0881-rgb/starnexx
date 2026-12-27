import { z } from 'zod';
import { channelToJoin } from '@/lib/server/channel';
import { redeemPromo } from '@/lib/server/growth';
import { readJson } from '@/lib/server/guard';
import { requireUser, respond } from '@/lib/server/http';
import { getAccount, UserError } from '@/lib/server/store';

export function POST(request: Request) {
  return respond(async () => {
    const user = requireUser(request);
    const input = z.object({ code: z.string().trim().min(1).max(30) }).safeParse(await readJson(request));
    if (!input.success) throw new UserError('Promokodni kiriting', 400);
    if (await channelToJoin(user.id)) throw new UserError('Avval kanalimizga obuna bo‘ling', 403);
    await getAccount(user);
    return { amount: await redeemPromo(user.id, input.data.code) };
  });
}
