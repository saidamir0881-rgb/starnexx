import { NextResponse } from 'next/server';
import { getStorageStatus } from '@/lib/server/orders';

export const dynamic = 'force-dynamic';

export async function GET() {
  const storage = await getStorageStatus();
  return NextResponse.json({ ok: storage.available, app: process.env.NEXT_PUBLIC_APP_NAME || 'STARNEX', storage }, { status: storage.available ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
}
