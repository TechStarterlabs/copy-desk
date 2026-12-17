import { publicUser, startSession, userFromGoogleCredential, userFromToken } from '@/server/auth.js';
import { body, json, route } from '@/server/http.js';

// "Sign in with Google": the browser posts the ID token (credential) Google gave it.
export const POST = route(async ({ req }) => {
  const { credential } = await body(req);
  const row = await userFromGoogleCredential(credential); // throws 403 { noAccess } for @domain people not on the allowlist
  const { token, cookie } = await startSession(req, row);
  const res = json({ user: publicUser(await userFromToken(token)) });
  res.headers.append('Set-Cookie', cookie);
  return res;
}, { auth: 'none' });
