// Session lookup for server components (pages and the layout), using next/headers cookies().
import { cookies } from 'next/headers';
import { ready } from '@/server/db/bootstrap.js';
import { COOKIE, publicUser, userFromToken } from './session.js';

export async function pageUser() {
  await ready();
  const token = (await cookies()).get(COOKIE)?.value;
  return userFromToken(token);
}
export const pagePublicUser = async () => publicUser(await pageUser());
