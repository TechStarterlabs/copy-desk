import { asset } from '@/lib/base.js';
// All calls go to our own backend (same origin, session cookie). State-changing requests carry the
// X-Requested-With header the server requires (CSRF protection). A 401 means the session ended:
// listeners registered with onSignedOut() send the person back to the sign-in screen.
const signedOutListeners = new Set();
export const onSignedOut = (fn) => {
  signedOutListeners.add(fn);
  return () => signedOutListeners.delete(fn);
};

export async function parse(res) {
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    if (res.status === 401 && json?.auth) for (const fn of signedOutListeners) fn();
    const e = new Error(json?.error || `Request failed (${res.status})`);
    e.status = res.status;
    e.data = json;
    throw e;
  }
  return json;
}

export const CSRF = { 'X-Requested-With': 'tsl-copy' };
const get = (url) => fetch(asset(url), { credentials: 'same-origin', cache: 'no-store' }).then(parse);
export const send = (method, url, body) =>
  fetch(asset(url), {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...CSRF },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

export const api = {
  // auth
  me: () => get('/api/auth/me'),
  googleSignIn: (credential) => send('POST', '/api/auth/google', { credential }).then(parse),
  logout: () => send('POST', '/api/auth/logout').then(parse),
  viewAsMember: (member) => send('POST', '/api/auth/view-as', { member }).then(parse),
  health: () => get('/api/health'),
};

const id = encodeURIComponent;
export const brandsApi = {
  list: (status = 'active') => get(`/api/brands?status=${id(status)}`),
  get: (brandId) => get(`/api/brands/${id(brandId)}`),
  create: (data) => send('POST', '/api/brands', data).then(parse),
  update: (brandId, data) => send('PATCH', `/api/brands/${id(brandId)}`, data).then(parse),
  remove: (brandId) => send('DELETE', `/api/brands/${id(brandId)}`).then(parse),
  setMembers: (brandId, userIds) => send('PUT', `/api/brands/${id(brandId)}/members`, { userIds }).then(parse),
};
export const knowledgeApi = {
  get: (brandId) => get(`/api/brands/${id(brandId)}/knowledge`),
  update: (brandId, knowledge) => send('PUT', `/api/brands/${id(brandId)}/knowledge`, { knowledge }).then(parse),
  source: (brandId, sourceId) => get(`/api/brands/${id(brandId)}/knowledge/${id(sourceId)}`),
  removeSource: (brandId, sourceId) => send('DELETE', `/api/brands/${id(brandId)}/knowledge/${id(sourceId)}`).then(parse),
};
export const checklistApi = {
  get: (brandId) => get(`/api/brands/${id(brandId)}/checklist`),
  setDone: (brandId, key, done) => send('PATCH', `/api/brands/${id(brandId)}/checklist`, { key, done }).then(parse),
  add: (brandId, label) => send('POST', `/api/brands/${id(brandId)}/checklist`, { label }).then(parse),
  remove: (brandId, key) => send('DELETE', `/api/brands/${id(brandId)}/checklist`, { key }).then(parse),
};
export const teamApi = {
  list: () => get('/api/team'),
  add: (data) => send('POST', '/api/team', data).then(parse),
  update: (userId, data) => send('PATCH', `/api/team/${id(userId)}`, data).then(parse),
  remove: (userId) => send('DELETE', `/api/team/${id(userId)}`).then(parse),
  setBrands: (userId, brandIds) => send('PUT', `/api/team/${id(userId)}/brands`, { brandIds }).then(parse),
};

// Chats. Lists, opening and deleting are plain JSON; send() streams the reply (see app/api/chats/[id]/messages).
export const CHATS_CHANGED = 'copydesk:chats-changed';
export const chatsChanged = () => window.dispatchEvent(new Event(CHATS_CHANGED));
export const chatApi = {
  list: (brandId) => get(`/api/chats${brandId ? `?brand=${id(brandId)}` : ''}`),
  get: (chatId) => get(`/api/chats/${id(chatId)}`),
  create: (brandId) => send('POST', '/api/chats', { brandId }).then(parse),
  rename: (chatId, title) => send('PATCH', `/api/chats/${id(chatId)}`, { title }).then(parse),
  remove: (chatId) => send('DELETE', `/api/chats/${id(chatId)}`).then(parse),
  /** Admins: everyone's conversations about a brand, with who held them. */
  forBrand: (brandId) => get(`/api/brands/${id(brandId)}/chats`),
  /** Stops the reply being written in this chat (send() then resolves with 'done' or { type: 'stopped' }). */
  stop: (chatId) => send('POST', `/api/chats/${id(chatId)}/stop`).then(parse),
  /** Sends a message; onEvent receives each streamed event. Resolves with the final 'done' event (or
   *  { type: 'stopped' } when it was stopped before anything was written), or throws. */
  async send(chatId, content, onEvent) {
    const res = await send('POST', `/api/chats/${id(chatId)}/messages`, { content });
    if (!res.ok || !res.body) await parse(res); // throws with the server's message
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let done = null;
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const event = JSON.parse(line);
        if (event.type === 'error') throw Object.assign(new Error(event.error), { inStream: true });
        if (event.type === 'done' || event.type === 'stopped') done = event;
        onEvent?.(event);
      }
    }
    if (!done) throw new Error('The connection closed before the reply finished. Reload the chat to see if it was saved.');
    return done;
  },
};
export const guidelinesApi = {
  get: (brandId) => get(`/api/brands/${id(brandId)}/guideline`),
  upload: (brandId, file) => {
    const fd = new FormData();
    fd.append('pdf', file);
    return fetch(asset(`/api/brands/${id(brandId)}/guideline`), { method: 'POST', credentials: 'same-origin', headers: CSRF, body: fd }).then(parse);
  },
  remove: (brandId) => send('DELETE', `/api/brands/${id(brandId)}/guideline`).then(parse),
  generate: (brandId, kind, url) => send('POST', `/api/brands/${id(brandId)}/guideline/generate`, { kind, url }).then(parse),
  stop: (brandId) => send('POST', `/api/brands/${id(brandId)}/guideline/stop`).then(parse),
  fileUrl: (brandId, download = false) => asset(`/api/brands/${id(brandId)}/guideline/file${download ? '?download=1' : ''}`),
};
// Audits (text results). start() returns at once; poll get() while status is 'working'.
export const auditsApi = {
  list: (brandId) => get(`/api/brands/${id(brandId)}/audits`),
  start: (brandId, data) => send('POST', `/api/brands/${id(brandId)}/audits`, data).then(parse),
  get: (auditId) => get(`/api/audits/${id(auditId)}`),
  remove: (auditId) => send('DELETE', `/api/audits/${id(auditId)}`).then(parse),
  stop: (auditId) => send('POST', `/api/audits/${id(auditId)}/stop`).then(parse),
};
