import { userFromGoogleCredential } from '@/server/auth/google.js';
import { publicUser, startSession, userFromToken } from '@/server/auth/session.js';
import { body, json, route } from '@/server/http/route.js';

// "Sign in with Google": the browser posts the ID token (credential) Google gave it.
export const POST = route(async ({ req }) => {
  const { credential } = await body(req);
  const row = await userFromGoogleCredential(credential); // throws 403 { noAccess } for @domain people not on the allowlist
  const { token, cookie } = await startSession(req, row);
  const res = json({ user: publicUser(await userFromToken(token)) });
  res.headers.append('Set-Cookie', cookie);
  return res;
}, { auth: 'none' });
