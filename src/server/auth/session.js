// Sessions and the signed-in user, adapted from the CRO Audit tool's server/auth.js.
//  • Sessions: 32 random bytes in an HttpOnly, SameSite=Lax cookie; only a SHA-256 of it is stored, so a database leak
//    can't be replayed and signing out really ends the session. Lifetime: JWT_EXPIRES_IN (7d).
//  • Only active (allowlisted) people on the allowed domain have a valid session.
//  • CSRF: every state-changing /api request must carry the X-Requested-With header (see src/server/http/route.js).
//  • Roles: a user's role comes from the allowlist. An admin can switch on "view as member" for their session; the
//    server then treats them as a member everywhere (effectiveRole), so the member experience is tested for real.
// Signing in with Google: src/server/auth/google.js.
import crypto from 'node:crypto';
import { config } from '@/server/config.js';
import { prisma } from '@/server/db/prisma.js';

export const COOKIE = 'tsl_copy_session';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const onAllowedDomain = (email) => String(email || '').toLowerCase().endsWith(`@${config.allowedDomain}`);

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
  const { user: u } = s;
  const viewAsMember = u.role === 'admin' && s.viewAsMember;
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    designation: u.designation,
    role: u.role, // from the allowlist
    viewAsMember,
    effectiveRole: u.role === 'admin' && !viewAsMember ? 'admin' : 'member', // what the server enforces
    avatarUrl: u.avatarUrl,
    tokenHash: s.tokenHash,
  };
};

// The signed-in user for a session token (from a request cookie or next/headers cookies()), or null.
export async function userFromToken(token) {
  if (!token) return null;
  const s = await prisma.session.findFirst({
    where: { tokenHash: sha256(token), expiresAt: { gt: new Date() }, user: { active: true } },
    select: {
      tokenHash: true,
      viewAsMember: true,
      user: { select: { id: true, email: true, name: true, designation: true, role: true, avatarUrl: true } },
    },
  });
  return s && onAllowedDomain(s.user.email) ? toUser(s) : null;
}
export const userFromRequest = (req) => userFromToken(readCookie(req));

// What the browser is told about the user (never the token hash).
export const publicUser = (u) =>
  u && { id: u.id, email: u.email, name: u.name, designation: u.designation, role: u.role, effectiveRole: u.effectiveRole, viewAsMember: u.viewAsMember, avatarUrl: u.avatarUrl ?? null };

export async function startSession(req, user) {
  const token = crypto.randomBytes(32).toString('base64url');
  await prisma.session.create({
    data: {
      tokenHash: sha256(token),
      userId: user.id,
      expiresAt: new Date(Date.now() + config.sessionMs),
      userAgent: (req.headers.get('user-agent') || '').slice(0, 300),
    },
  });
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  return { token, cookie: sessionCookie(token, Math.floor(config.sessionMs / 1000)) };
}

export async function endSession(req) {
  const token = readCookie(req);
  if (token) await prisma.session.deleteMany({ where: { tokenHash: sha256(token) } });
  return sessionCookie('', 0);
}

export const setViewAsMember = (user, on) => prisma.session.updateMany({ where: { tokenHash: user.tokenHash }, data: { viewAsMember: !!on } });
