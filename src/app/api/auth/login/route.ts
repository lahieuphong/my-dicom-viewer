import { NextResponse } from 'next/server';

import { DEMO_ACCOUNT } from '@/features/auth/demoAccount';
import { PRIVATE_NO_STORE_HEADERS } from '@/server/http';

type Credentials = { username?: unknown; password?: unknown };

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Credentials | null;
  const accepted =
    body?.username === DEMO_ACCOUNT.username &&
    body?.password === DEMO_ACCOUNT.password;

  return NextResponse.json(
    accepted
      ? { username: DEMO_ACCOUNT.username }
      : { message: 'Sai tên đăng nhập hoặc mật khẩu' },
    { status: accepted ? 200 : 401, headers: PRIVATE_NO_STORE_HEADERS }
  );
}
