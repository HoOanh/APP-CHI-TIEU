import { NextResponse } from 'next/server';
import { getServerVersionPayload } from '@/features/app-update/app-version';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(getServerVersionPayload(), {
    headers: {
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      Pragma: 'no-cache',
      Expires: '0',
    },
  });
}
