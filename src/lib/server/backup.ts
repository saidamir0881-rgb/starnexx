import { gzipSync } from 'node:zlib';
import { transaction } from './db';
import { dayOf } from './stats';
import { UserError } from './store';
import { telegramUpload } from './telegram';

/** Everything the shop could not do without. No secrets are in the database, and signed payments are left out. */
const tables: Record<string, string> = {
  users: '*', orders: '*', ledger: '*', receipts: '*', settings: '*', texts: '*', promos: '*', sources: '*', broadcasts: '*', gifts: '*', audit: '*', visits: '*', entries: '*', wallet_days: '*', reviews: '*', rentals: '*', personal_sales: '*',
  deliveries: 'order_id, state, attempts, cost, stage, bought, sent_at, landed_at, error, updated_at',
};

/** A cell that begins like a formula would be run by Excel. */
const cell = (value: unknown) => { const text = String(value ?? ''); return `"${(/^[=+\-@\t\r]/.test(text) && typeof value === 'string' ? `'${text}` : text).replace(/"/g, '""')}"`; };

/** Two files into the admin's own chat: all data for a repair, and the customers' balances for reading. */
export async function sendBackup(chats: number[]) {
  const day = dayOf(Date.now());
  const data = await transaction(async q => {
    await q('set transaction isolation level repeatable read');
    const all: Record<string, Record<string, unknown>[]> = {};
    for (const [name, columns] of Object.entries(tables)) all[name] = await q(`select ${columns} from starnex.${name}`);
    return all;
  });
  const stars = new Map<unknown, number>();
  for (const order of data.orders) if (order.kind === 'stars' && order.status === 'completed') stars.set(order.user_id, (stars.get(order.user_id) ?? 0) + Number(order.quantity));
  const rows = [['ID', 'Username', 'Ism', 'Balans', 'Olgan Stars'], ...data.users.map(user => [user.id, user.username, user.first_name, user.balance, stars.get(user.id) ?? 0])];
  const files = [
    { name: `starnex-mijozlar-${day}.csv`, type: 'text/csv', body: `\uFEFF${rows.map(row => row.map(cell).join(';')).join('\r\n')}`, caption: '👥 Mijozlar va balanslari. Excel’da ochiladi.' },
    { name: `starnex-zaxira-${day}.json.gz`, type: 'application/gzip', body: new Uint8Array(gzipSync(JSON.stringify({ day, ...data }, (_, value) => typeof value === 'bigint' ? Number(value) : value))),
      caption: `🗄 Zaxira nusxa: ${data.users.length} mijoz, ${data.orders.length} buyurtma.\n\nSaqlab qo‘ying va hech kimga bermang: ichida mijozlar ma’lumoti bor.` },
  ];
  const sent = await Promise.all(chats.map(async chat => {
    for (const { name, type, body, caption } of files) {
      const form = new FormData();
      form.set('chat_id', String(chat)); form.set('caption', caption); form.set('document', new Blob([body], { type }), name);
      await telegramUpload('sendDocument', form);
    }
    return true;
  }).map(sending => sending.catch(error => { console.error('Could not send a backup:', error instanceof Error ? error.message : error); return false; })));
  if (!sent.some(Boolean)) throw new UserError('Fayllarni yuborib bo‘lmadi. Botga /start yozib, qayta urinib ko‘ring.');
}
