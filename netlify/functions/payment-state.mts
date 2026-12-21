import { randomInt, timingSafeEqual } from 'node:crypto';
import { getStore } from '@netlify/blobs';

type Order = {
  id: string;
  userId: string;
  kind: 'stars' | 'balance';
  username: string;
  quantity: number;
  unitPrice: number;
  total: number;
  paymentAmount: number;
  paymentStatus: 'pending' | 'confirmed' | 'failed';
  deliveryStatus: string;
  createdAt: string;
};
type State = { orders: Order[]; balances: Array<[string, number]> };
type Input = { operation?: string; args?: Record<string, unknown> };
const emptyState = (): State => ({ orders: [], balances: [] });

function authorized(request: Request) {
  const expected = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const provided = request.headers.get('x-starnexx-internal') || '';
  if (!expected || expected.length !== provided.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(provided));
}

function uniquePaymentAmount(total: number, state: State) {
  const pending = new Set(state.orders.filter(order => order.paymentStatus === 'pending').map(order => order.paymentAmount));
  const start = randomInt(1, 100);
  for (let offset = 0; offset < 99; offset += 1) {
    const amount = total - ((start - 1 + offset) % 99 + 1);
    if (amount > 0 && !pending.has(amount)) return amount;
  }
  throw new Error('All unique payment amounts are currently in use for this total.');
}

async function readState(store: ReturnType<typeof getStore>): Promise<State> {
  return (await store.get('state', { type: 'json', consistency: 'strong' }) as State | null) || emptyState();
}

async function updateState<T>(store: ReturnType<typeof getStore>, update: (state: State) => T): Promise<T> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const current = await store.getWithMetadata('state', { type: 'json', consistency: 'strong' });
    const state = current?.data || emptyState();
    const result = update(state);
    const saved = current?.etag
      ? await store.setJSON('state', state, { onlyIfMatch: current.etag })
      : await store.setJSON('state', state, { onlyIfNew: true });
    if (saved.modified) return result;
    await new Promise(resolve => setTimeout(resolve, randomInt(5, 30) * (attempt + 1)));
  }
  throw new Error('Payment storage is busy. Please retry.');
}

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405 });
  if (!authorized(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const input = await request.json() as Input;
    const args = input.args || {};
    // Netlify injects Blobs credentials into v2 Functions request context.
    const store = getStore({ name: 'starnexx-payment-state', consistency: 'strong' });
    let result: unknown;
    switch (input.operation) {
      case 'health':
        await store.get('state', { type: 'json', consistency: 'strong' });
        result = true;
        break;
      case 'read':
        result = await readState(store);
        break;
      case 'create-order': {
        const order = args.order as Omit<Order, 'paymentAmount'> | undefined;
        if (!order?.id || !Number.isSafeInteger(order.total) || order.total <= 0) throw new Error('Invalid order.');
        result = await updateState(store, state => {
          const created: Order = { ...order, paymentAmount: uniquePaymentAmount(order.total, state) };
          state.orders.push(created);
          return created;
        });
        break;
      }
      case 'get-order': {
        const state = await readState(store);
        result = state.orders.find(order => order.id === args.id) || null;
        break;
      }
      case 'get-balance': {
        const state = await readState(store);
        result = new Map(state.balances).get(String(args.userId)) || 0;
        break;
      }
      case 'confirm-payment': {
        const amount = Number(args.amount);
        const minimumCreatedAt = Number(args.minimumCreatedAt);
        const userId = typeof args.userId === 'string' ? args.userId : undefined;
        if (!Number.isSafeInteger(amount) || !Number.isFinite(minimumCreatedAt)) throw new Error('Invalid payment confirmation.');
        result = await updateState(store, state => {
          const order = state.orders.find(item => item.paymentStatus === 'pending' && item.paymentAmount === amount && Date.parse(item.createdAt) >= minimumCreatedAt && (!userId || item.userId === userId));
          if (!order) return null;
          order.paymentStatus = 'confirmed';
          let balance: number | undefined;
          if (order.kind === 'balance') {
            const balances = new Map(state.balances);
            balance = (balances.get(order.userId) || 0) + order.total;
            balances.set(order.userId, balance);
            state.balances = [...balances.entries()];
          }
          return { order: { ...order }, balance };
        });
        break;
      }
      default:
        return Response.json({ error: 'Unknown storage operation.' }, { status: 400 });
    }
    return Response.json({ result }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown storage error.';
    console.error('Payment state function failed:', message);
    return Response.json({ error: message }, { status: 503, headers: { 'cache-control': 'no-store' } });
  }
}
