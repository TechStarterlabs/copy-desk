import { publicUser, setViewAsMember, userFromRequest } from '@/server/auth/session.js';
import { body, HttpError, route } from '@/server/http/route.js';

// Admins only (by allowlist role, so an admin already viewing as member can switch back).
export const POST = route(async ({ req, user }) => {
  if (user.role !== 'admin') throw new HttpError(403, 'Only admins can switch views.');
  const { member } = await body(req);
  await setViewAsMember(user, !!member);
  return { user: publicUser(await userFromRequest(req)) };
});
