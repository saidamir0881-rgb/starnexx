import { randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getStore } from '@netlify/blobs';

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

const dataDir = join(process.cwd(), '.local-data');
const ordersPath = join(dataDir, 'orders.json');
const onNetlify = process.env.NETLIFY === 'true'
  || Boolean(process.env.NETLIFY_SITE_ID)
  || Boolean(process.env.SITE_ID)
  || Boolean(process.env.URL?.includes('.netlify.app'));
const emptyState = (): State => ({ orders: [], balances: [] });

function getBlobStore() {
  return onNetlify ? getStore('starnexx-payment-state', { consistency: 'strong' }) : null;
}

export async function getStorageStatus() {
  try {
    const blobStore = getBlobStore();
    if (!blobStore) return { backend: 'local', available: true as const };
    await blobStore.get('state', { type: 'json', consistency: 'strong' });
    return { backend: 'netlify-blobs', available: true as const };
  } catch (error) {
    return { backend: 'netlify-blobs', available: false as const, reason: error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown storage error' };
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
  const blobStore = getBlobStore();
  if (!blobStore) return readLocalState();
  const saved = await blobStore.get('state', { type: 'json', consistency: 'strong' }) as State | null;
  return saved || emptyState();
}

async function updateState<T>(update: (state: State) => T): Promise<T> {
  const blobStore = getBlobStore();
  if (!blobStore) {
    const state = readLocalState();
    const result = update(state);
    writeLocalState(state);
    return result;
  }

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const current = await blobStore.getWithMetadata('state', { type: 'json', consistency: 'strong' });
    const state = current?.data || emptyState();
    const result = update(state);
    const saved = current?.etag
      ? await blobStore.setJSON('state', state, { onlyIfMatch: current.etag })
      : await blobStore.setJSON('state', state, { onlyIfNew: true });
    if (saved.modified) return result;
    await new Promise(resolve => setTimeout(resolve, randomInt(5, 30) * (attempt + 1)));
  }
  throw new Error('Payment storage is busy. Please retry.');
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
  return updateState(state => {
    const created = { ...order, paymentAmount: createUniquePaymentAmount(order.total, state) };
    state.orders.push(created);
    return created;
  });
}

export async function getOrder(id: string): Promise<Order | null> {
  const state = await readState();
  return state.orders.find(order => order.id === id) || null;
}

export async function getBalance(userId: string): Promise<number> {
  const state = await readState();
  return new Map(state.balances).get(userId) || 0;
}

export async function confirmPaymentAmount(amount: number, minimumCreatedAt: number) {
  return updateState(state => {
    const order = state.orders.find(item => item.paymentStatus === 'pending' && item.paymentAmount === amount && Date.parse(item.createdAt) >= minimumCreatedAt);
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
