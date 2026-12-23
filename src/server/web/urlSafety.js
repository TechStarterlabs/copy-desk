// Guards the website crawler against being pointed at internal/private network addresses (SSRF).
// Copied from the CRO Audit tool's server/urlSafety.js.
import dns from 'node:dns/promises';
import net from 'node:net';
import { config } from '@/server/config.js';
import { HttpError } from '@/server/http/errors.js';

export function normalizeUrl(input) {
  let raw = String(input || '').trim();
  if (!raw) throw new HttpError(400, 'Please enter the brand’s website.', { field: 'url' });
  if (raw.length > 2000) throw new HttpError(400, 'That address is too long.', { field: 'url' });
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, `“${input}” doesn’t look like a website address.`, { field: 'url' });
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new HttpError(400, 'Only http and https websites can be read.', { field: 'url' });
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') throw new HttpError(400, `“${url.hostname}” is not a complete domain (e.g. example.com).`, { field: 'url' });
  url.hash = '';
  return url;
}

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}

const lookupCache = new Map();
export async function isPublicHost(hostname) {
  if (config.allowPrivateUrls) return true;
  if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) return false;
  if (net.isIP(hostname)) return !isPrivateIp(hostname);
  if (lookupCache.has(hostname)) return lookupCache.get(hostname);
  let ok = false;
  try {
    const addrs = await dns.lookup(hostname, { all: true });
    ok = addrs.length > 0 && addrs.every((a) => !isPrivateIp(a.address));
  } catch {}
  if (lookupCache.size > 2000) lookupCache.clear();
  lookupCache.set(hostname, ok);
  return ok;
}

export async function assertPublicUrl(url) {
  try {
    await dns.lookup(url.hostname);
  } catch {
    if (!config.allowPrivateUrls) throw new HttpError(400, `Couldn’t find the website “${url.hostname}”. Check the spelling.`, { field: 'url' });
  }
  if (!(await isPublicHost(url.hostname))) throw new HttpError(400, 'That address points to a private or internal network, which Copy Desk does not read.', { field: 'url' });
}
