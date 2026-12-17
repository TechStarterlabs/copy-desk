import { config } from '@/server/config.js';
import { publicUser } from '@/server/auth.js';
import { route } from '@/server/http.js';

// Who is signed in, plus what the sign-in screen needs.
export const GET = route(async ({ user }) => ({
  user: publicUser(user),
  domain: config.allowedDomain,
  google: config.googleClientId ? { clientId: config.googleClientId } : null,
}), { auth: 'none' });
