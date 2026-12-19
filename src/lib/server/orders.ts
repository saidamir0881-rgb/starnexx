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

const dataDir = join(process.cwd(), '.local-data');
const ordersPath = join(dataDir, 'orders.json');

function loadState() {
  try {
    const saved = JSON.parse(readFileSync(ordersPath, 'utf8')) as Order[] | { orders?: Order[]; balances?: Array<[string, number]> };
    const savedOrders = Array.isArray(saved) ? saved : saved.orders || [];
    const savedBalances = Array.isArray(saved) ? [] : saved.balances || [];
    return {
      orders: new Map<string, Order>(savedOrders.map(order => [order.id, order] as const)),
      balances: new Map<string, number>(savedBalances),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { orders: new Map<string, Order>(), balances: new Map<string, number>() };
    throw error;
  }
}

const storedState = loadState();
export const orders = storedState.orders;
export const balances = storedState.balances;

export function saveOrders() {
  mkdirSync(dataDir, { recursive: true });
  const tempPath = `${ordersPath}.tmp`;
  writeFileSync(tempPath, JSON.stringify({ orders: [...orders.values()], balances: [...balances.entries()] }, null, 2), 'utf8');
  renameSync(tempPath, ordersPath);
}

export function createUniquePaymentAmount(total: number) {
  const pendingAmounts = new Set([...orders.values()].filter(order => order.paymentStatus === 'pending').map(order => order.paymentAmount));
  const firstDecrement = randomInt(1, 100);
  for (let offset = 0; offset < 99; offset += 1) {
    const decrement = ((firstDecrement - 1 + offset) % 99) + 1;
    const amount = total - decrement;
    if (amount <= 0) continue;
    if (!pendingAmounts.has(amount)) return amount;
  }
  throw new Error('All unique payment amounts are currently in use for this total.');
}

export function creditUserBalance(userId: string, amount: number) {
  const updated = (balances.get(userId) || 0) + amount;
  balances.set(userId, updated);
  return updated;
}
