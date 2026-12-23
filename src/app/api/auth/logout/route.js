import { endSession } from '@/server/auth/session.js';
import { json, route } from '@/server/http/route.js';

export const POST = route(async ({ req }) => {
  const res = json({ ok: true });
  res.headers.append('Set-Cookie', await endSession(req));
  return res;
}, { auth: 'none' });
