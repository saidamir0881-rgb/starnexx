import { NextResponse } from 'next/server';
import { getDb, transaction } from '@/lib/server/db';

export const dynamic = 'force-dynamic';

/** The answer of a moment ago does for everybody who asks at once: the address is public and wakes the database. */
let last: { at: number; storage: string } | undefined;
export async function GET() {
  // The waiting page (splash/) lives on another address and asks from there.
  const headers = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
  if (last && Date.now() - last.at < 3000) return NextResponse.json({ ok: true, storage: last.storage }, { headers });
  try {
    await transaction(q => q('select 1'));
    last = { at: Date.now(), storage: (await getDb()).backend };
    return NextResponse.json({ ok: true, storage: last.storage }, { headers });
  } catch (error) {
    console.error('Health check failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false }, { status: 503, headers });
  }
}
