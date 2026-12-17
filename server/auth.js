// Sign-in for Copy Desk, adapted from the CRO Audit tool's server/auth.js (Express → Next.js route handlers).
//  • Google only: the browser's "Sign in with Google" button returns a Google-signed ID token. We verify its signature
//    against Google's published keys, the audience (our client ID), issuer and expiry, then require a verified email on
//    the allowed domain and the matching Workspace (hd) claim.
//  • Allowlist: on top of the domain, the person must be an active user (server/allowlist.js, synced on start-up).
//    A @domain account that isn't listed gets a friendly "no access" answer and no session.
//  • Sessions: 32 random bytes in an HttpOnly, SameSite=Lax cookie; only a SHA-256 of it is stored, so a database leak
//    can't be replayed and signing out really ends the session. Lifetime: JWT_EXPIRES_IN (7d).
//  • CSRF: every state-changing /api request must carry the X-Requested-With header (see server/http.js).
//  • Roles: a user's role comes from the allowlist. An admin can switch on "view as member" for their session; the
//    server then treats them as a member everywhere (effectiveRole), so the member experience is tested for real.
import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { config } from './config.js';
import { users, sessions } from './db.js';

export const COOKIE = 'tsl_copy_session';
const google = config.googleClientId ? new OAuth2Client(config.googleClientId) : null;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const onAllowedDomain = (email) => String(email || '').toLowerCase().endsWith(`@${config.allowedDomain}`);
const domainError = () => `Only @${config.allowedDomain} accounts can use Copy Desk.`;
export const NO_ACCESS = 'You don’t have access to Copy Desk. Ask your copy supervisor.';

export function readCookie(req, name = COOKIE) {
  const header = req.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function sessionCookie(token, maxAgeSec) {
  const attrs = [`${COOKIE}=${token}`, `Path=${config.basePath || '/'}`, 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
  if (config.secureCookies) attrs.push('Secure');
  return attrs.join('; ');
}

const toUser = (s) => {
  if (!s) return null;
  const viewAsMember = s.role === 'admin' && !!s.view_as_member;
  return {
    id: s.id,
    email: s.email,
    name: s.name,
    designation: s.designation,
    role: s.role, // from the allowlist
    viewAsMember,
    effectiveRole: s.role === 'admin' && !viewAsMember ? 'admin' : 'member', // what the server enforces
    avatarUrl: s.avatar_url,
    tokenHash: s.token_hash,
  };
};

// The signed-in user for a session token (from a request cookie or next/headers cookies()), or null.
export async function userFromToken(token) {
  if (!token) return null;
  const s = await sessions.get(sha256(token));
  return s && onAllowedDomain(s.email) ? toUser(s) : null;
}
export const userFromRequest = (req) => userFromToken(readCookie(req));

// What the browser is told about the user (never the token hash).
export const publicUser = (u) =>
  u && { id: u.id, email: u.email, name: u.name, designation: u.designation, role: u.role, effectiveRole: u.effectiveRole, viewAsMember: u.viewAsMember, avatarUrl: u.avatarUrl ?? null };

export async function startSession(req, user) {
  const token = crypto.randomBytes(32).toString('base64url');
  await sessions.create({ tokenHash: sha256(token), userId: user.id, expiresAt: new Date(Date.now() + config.sessionMs), userAgent: req.headers.get('user-agent') });
  await users.touchLogin(user.id);
  return { token, cookie: sessionCookie(token, Math.floor(config.sessionMs / 1000)) };
}

export async function endSession(req) {
  const token = readCookie(req);
  if (token) await sessions.delete(sha256(token));
  return sessionCookie('', 0);
}

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
    this.userFacing = true;
  }
}

// Verifies a Google ID token and returns the allowlisted user it belongs to. Throws HttpError otherwise.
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
  const row = await users.byEmail(email);
  if (!row || !row.active) throw new HttpError(403, NO_ACCESS, { noAccess: true, email });
  const avatarUrl = typeof p.picture === 'string' && p.picture.startsWith('https://') ? p.picture.slice(0, 500) : null;
  return users.linkGoogle(row.id, { googleSub: p.sub, avatarUrl });
}

export const setViewAsMember = (user, on) => sessions.setViewAsMember(user.tokenHash, on);
