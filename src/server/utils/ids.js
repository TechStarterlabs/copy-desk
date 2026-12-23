// Ids that come from URLs and request bodies.
import { HttpError } from '@/server/http/errors.js';

/** A positive integer id, or a 404 with `notFound` (a bad id is just a thing that doesn't exist). */
export function parseId(value, notFound) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0 || n > 2147483647) throw new HttpError(404, notFound);
  return n;
}

/** A list of distinct positive integer ids (at most 500), or a 400 naming what was expected. */
export function parseIdList(value, what) {
  if (!Array.isArray(value) || value.length > 500) throw new HttpError(400, `Send a list of ${what}.`);
  const ids = [...new Set(value.map(Number))];
  if (ids.some((n) => !Number.isInteger(n) || n <= 0 || n > 2147483647)) throw new HttpError(400, `Send a list of ${what}.`);
  return ids;
}

/** Case-insensitive comparison by a text key, for sorting lists the way the old SQL did (ORDER BY lower(...)). */
export const byText = (key) => (a, b) => {
  const x = String(key(a)).toLowerCase();
  const y = String(key(b)).toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
};
