import { NextResponse } from 'next/server';
import { orders } from '@/lib/server/orders';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const order = orders.get(id);
  return order ? NextResponse.json({ order, demo: true }) : NextResponse.json({ error: 'Order not found' }, { status: 404 });
}
