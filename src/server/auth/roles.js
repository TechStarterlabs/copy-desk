// Role checks shared by the services. effectiveRole is what the server enforces: an admin in "view as member" mode
// is treated exactly like a member (src/server/auth/session.js).
import { HttpError } from '@/server/http/errors.js';

export const isAdmin = (user) => user?.effectiveRole === 'admin';

export function requireAdmin(user, message = 'Only admins can do this.') {
  if (!isAdmin(user)) throw new HttpError(403, message);
}
