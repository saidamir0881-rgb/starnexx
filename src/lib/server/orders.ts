import { randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Order = {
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
type NewOrder = Omit<Order, 'paymentAmount'>;

const dataDir = process.env.STARNEX_DATA_DIR?.trim() || join(process.cwd(), '.local-data');
const ordersPath = join(dataDir, 'orders.json');
const onNetlify = process.env.NETLIFY === 'true'
  || Boolean(process.env.NETLIFY_SITE_ID)
  || Boolean(process.env.SITE_ID)
  || Boolean(process.env.URL?.includes('.netlify.app'));
const emptyState = (): State => ({ orders: [], balances: [] });

async function remote<T>(operation: string, args: Record<string, unknown> = {}): Promise<T> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const baseUrl = process.env.URL?.startsWith('http') ? process.env.URL : `https://${process.env.SITE_NAME || 'starnexx'}.netlify.app`;
  if (!token) throw new Error('Payment storage internal authentication is not configured.');
  const response = await fetch(`${baseUrl}/.netlify/functions/payment-state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-starnexx-internal': token },
    body: JSON.stringify({ operation, args }),
    cache: 'no-store',
    signal: AbortSignal.timeout(25_000),
  });
  const result = await response.json().catch(() => ({})) as { result?: T; error?: string };
  if (!response.ok) throw new Error(result.error || `Payment storage failed (${response.status}).`);
  return result.result as T;
}

export async function getStorageStatus() {
  if (onNetlify) {
    try {
      await remote<boolean>('health');
      return { backend: 'netlify-blobs', available: true as const };
    } catch (error) {
      return { backend: 'netlify-blobs', available: false as const, reason: error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown storage error' };
    }
  }
  try {
    readLocalState();
    return { backend: 'local', available: true as const };
  } catch {
    return { backend: 'local', available: false as const, reason: 'Local payment storage is unavailable.' };
  }
}

function readLocalState(): State {
  try {
    const saved = JSON.parse(readFileSync(ordersPath, 'utf8')) as Order[] | Partial<State>;
    return Array.isArray(saved)
      ? { orders: saved, balances: [] }
      : { orders: saved.orders || [], balances: saved.balances || [] };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyState();
    throw error;
  }
}

function writeLocalState(state: State) {
  mkdirSync(dataDir, { recursive: true });
  const tempPath = `${ordersPath}.tmp`;
  writeFileSync(tempPath, JSON.stringify(state), 'utf8');
  renameSync(tempPath, ordersPath);
}

async function readState(): Promise<State> {
  if (onNetlify) return remote<State>('read');
  return readLocalState();
}

async function updateState<T>(update: (state: State) => T): Promise<T> {
  if (onNetlify) throw new Error('Remote state updates must use an explicit storage operation.');
  const state = readLocalState();
  const result = update(state);
  writeLocalState(state);
  return result;
}

function createUniquePaymentAmount(total: number, state: State) {
  const pendingAmounts = new Set(state.orders.filter(order => order.paymentStatus === 'pending').map(order => order.paymentAmount));
  const firstDecrement = randomInt(1, 100);
  for (let offset = 0; offset < 99; offset += 1) {
    const decrement = ((firstDecrement - 1 + offset) % 99) + 1;
    const amount = total - decrement;
    if (amount > 0 && !pendingAmounts.has(amount)) return amount;
  }
  throw new Error('All unique payment amounts are currently in use for this total.');
}

export async function createPendingOrder(order: NewOrder): Promise<Order> {
  if (onNetlify) return remote<Order>('create-order', { order });
  return updateState(state => {
    const created = { ...order, paymentAmount: createUniquePaymentAmount(order.total, state) };
    state.orders.push(created);
    return created;
  });
}

export async function getOrder(id: string): Promise<Order | null> {
  if (onNetlify) return remote<Order | null>('get-order', { id });
  const state = await readState();
  return state.orders.find(order => order.id === id) || null;
}

export async function getBalance(userId: string): Promise<number> {
  if (onNetlify) return remote<number>('get-balance', { userId });
  const state = await readState();
  return new Map(state.balances).get(userId) || 0;
}

export async function confirmPaymentAmount(amount: number, minimumCreatedAt: number, userId?: string) {
  if (onNetlify) return remote<{ order: Order; balance?: number } | null>('confirm-payment', { amount, minimumCreatedAt, userId });
  return updateState(state => {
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
}
