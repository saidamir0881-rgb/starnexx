import { NextResponse } from 'next/server';
import { getDb, transaction } from '@/lib/server/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  // The waiting page (splash/) lives on another address and asks from there.
  const headers = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
  try {
    await transaction(q => q('select 1'));
    return NextResponse.json({ ok: true, storage: (await getDb()).backend }, { headers });
  } catch (error) {
    console.error('Health check failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false }, { status: 503, headers });
  }
}
