// "Sign in with Google". The browser's button returns a Google-signed ID token. We verify its signature against
// Google's published keys, the audience (our client ID), issuer and expiry, then require a verified email on the
// allowed domain and the matching Workspace (hd) claim. On top of the domain, the person must be an active user
// (src/server/auth/allowlist.js, synced on start-up); a @domain account that isn't listed gets a friendly
// "no access" answer and no session.
import { OAuth2Client } from 'google-auth-library';
import { config } from '@/server/config.js';
import { prisma } from '@/server/db/prisma.js';
import { HttpError } from '@/server/http/errors.js';
import { onAllowedDomain } from './session.js';

export const NO_ACCESS = 'You don’t have access to Copy Desk. Ask your copy supervisor.';
const google = config.googleClientId ? new OAuth2Client(config.googleClientId) : null;
const domainError = () => `Only @${config.allowedDomain} accounts can use Copy Desk.`;

/** Verifies a Google ID token and returns the allowlisted user it belongs to. Throws HttpError otherwise. */
export async function userFromGoogleCredential(credential) {
  if (!google) throw new HttpError(503, 'Google sign-in is not set up on this server (GOOGLE_CLIENT_ID is missing).');
  const idToken = String(credential || '');
  if (!idToken || idToken.length > 8000) throw new HttpError(400, 'Google sign-in failed. Please try again.');
  let p;
  try {
    // Checks the signature (Google's public keys), audience = our client ID, issuer and expiry.
    p = (await google.verifyIdToken({ idToken, audience: config.googleClientId })).getPayload();
  } catch {
    throw new HttpError(401, 'Google sign-in could not be verified. Please try again.');
  }
  const email = String(p?.email || '').toLowerCase();
  // email_verified + hd prove this is a real Google Workspace account of the allowed domain,
  // not a personal Google account that merely uses that address.
  if (!p?.sub || !email || p.email_verified !== true || !onAllowedDomain(email) || String(p.hd || '').toLowerCase() !== config.allowedDomain) {
    throw new HttpError(403, `${domainError()} You signed in as ${email || 'an unknown account'}.`);
  }
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.active) throw new HttpError(403, NO_ACCESS, { noAccess: true, email });
  return linkGoogle(user.id, { googleSub: p.sub, avatarUrl: typeof p.picture === 'string' && p.picture.startsWith('https://') ? p.picture.slice(0, 500) : null });
}

// Refresh the Google account link and photo on every sign-in. The name stays the one from the allowlist.
function linkGoogle(id, { googleSub, avatarUrl }) {
  return prisma.$transaction([
    prisma.user.updateMany({ where: { googleSub, id: { not: id } }, data: { googleSub: null } }), // account moved to a new address
    prisma.user.update({ where: { id }, data: { googleSub, avatarUrl } }),
  ]).then(([, user]) => user);
}
