import { NextResponse } from 'next/server';

export function POST() {
  return NextResponse.json({ error: 'No payment webhook contract configured; no payment can be confirmed.' }, { status: 501 });
}
