import type { NextRequest } from 'next/server';
import { handlers } from '@/server/auth';
import { withAuthErrorReason } from '@/server/auth-error';

export const GET = (request: NextRequest) => withAuthErrorReason(() => handlers.GET(request));
export const { POST } = handlers;
