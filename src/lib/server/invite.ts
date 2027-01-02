import { joinedChannel } from './channel';
import { transaction, type Query } from './db';
import { changeBalance, getShopConfig } from './store';
import { notify, som } from './telegram';

/** Who invited this customer, and which of the two rewards are still to be given for them. */
const openRewards = async (q: Query, userId: number) => (await q<{ inviter: number; join: boolean; buy: boolean; bought: boolean }>(`select i.id as inviter,
    not exists(select 1 from starnex.ledger where key = 'referral:join:' || u.id) as join,
    not exists(select 1 from starnex.ledger where key = 'referral:buy:' || u.id) as buy,
    exists(select 1 from starnex.orders where user_id = u.id and kind <> 'balance' and status = 'completed') as bought
  from starnex.users u join starnex.users i on i.id = u.invited_by
  where u.id = $1 and not i.blocked and not u.blocked and not exists(select 1 from starnex.ledger where key = 'referral:' || u.id)`, [userId]))[0]; // The last key is from the old, single bonus.

/** Thanks the one who invited this customer: once when the friend is in the channel, once when they have got their first purchase. Safe to call at any time. */
async function rewardInviter(userId: number) {
  const { referralJoin, referralBuy, referralFriends } = await getShopConfig();
  if (!referralJoin && !referralBuy) return;
  const open = await transaction(q => openRewards(q, userId));
  if (!open) return;
  const joined = open.join && referralJoin > 0 && await joinedChannel(userId), bought = open.buy && referralBuy > 0 && open.bought;
  if (!joined && !bought) return;
  const given = await transaction(async q => {
    // One at a time for each inviter, so that friends who come at once cannot pass the limit.
    await q('select 1 from starnex.users where id = $1 for update', [open.inviter]);
    const [{ others }] = await q<{ others: number }>(`select count(distinct regexp_replace(key, '^.*:', ''))::int as others from starnex.ledger
      where user_id = $1 and type = 'referral' and regexp_replace(key, '^.*:', '') <> $2::text`, [open.inviter, String(userId)]);
    if (others >= referralFriends) return [];
    const give = (step: string, amount: number) => changeBalance(q, { key: `referral:${step}:${userId}`, userId: open.inviter, orderId: null, type: 'referral', amount });
    return [joined && await give('join', referralJoin) && `🎉 Taklif qilgan do‘stingiz kanalimizga obuna bo‘ldi!\nBalansingizga ${som(referralJoin)} qo‘shildi.`,
      bought && await give('buy', referralBuy) && `🎉 Taklif qilgan do‘stingiz birinchi xaridini oldi!\nBalansingizga ${som(referralBuy)} qo‘shildi.`].filter(text => typeof text === 'string');
  });
  for (const text of given) await notify(open.inviter, text);
}

/** The same, where a failure must not stop what the customer is doing: the next visit tries again. */
export const thankInviter = (userId: number) => rewardInviter(userId).catch(error => console.error('Could not reward an invitation:', error instanceof Error ? error.message : error));
