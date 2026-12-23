// The Express middleware chain of the CRO Audit tool, as one wrapper for Next.js route handlers:
//   database ready → CSRF header check → session → role check → handler → JSON errors, Cache-Control: no-store.
// Every API route uses it, so roles are enforced on the server for every endpoint (not just by hiding buttons).
import { NextResponse } from 'next/server';
import { ready } from '@/server/db/bootstrap.js';
import { userFromRequest } from '@/server/auth/session.js';
import { HttpError } from './errors.js';

export { HttpError };
export const CSRF_HEADER_VALUE = 'tsl-copy';

const noStore = (res) => {
  res.headers.set('Cache-Control', 'no-store');
  return res;
};
export const json = (body, init) => noStore(NextResponse.json(body, init));

/**
 * @param {(ctx: {req: Request, user: object|null, params: object}) => Promise<Response|object>} fn
 * @param {{auth?: 'none'|'user'|'admin'}} opts  'user' (default): any signed-in allowlisted user; 'admin': effective
 *   role admin (an admin in "view as member" mode is refused, exactly like a member).
 */
export function route(fn, { auth = 'user' } = {}) {
  return async (req, ctx) => {
    try {
      await ready();
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.get('x-requested-with') !== CSRF_HEADER_VALUE) {
        throw new HttpError(403, 'Request blocked (missing security header).');
      }
      const user = await userFromRequest(req);
      if (auth !== 'none' && !user) throw new HttpError(401, 'Please sign in to continue.', { auth: true });
      if (auth === 'admin' && user.effectiveRole !== 'admin') throw new HttpError(403, 'Only admins can do this.');
      const out = await fn({ req, user, params: ctx?.params ? await ctx.params : {} });
      return out instanceof Response ? noStore(out) : json(out ?? { ok: true });
    } catch (e) {
      if (!e.userFacing) console.error('[api]', req.method, new URL(req.url).pathname, e);
      return json({ error: e.userFacing ? e.message : `Server error: ${e.message}`, ...(e.extra || {}) }, { status: e.status || 500 });
    }
  };
}

// Reads a JSON body (empty or invalid → {}).
export async function body(req) {
  try {
    const b = await req.json();
    return b && typeof b === 'object' ? b : {};
  } catch {
    return {};
  }
}
