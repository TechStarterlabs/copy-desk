import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import AdminBrands from '@/components/AdminBrands.jsx';
import Loading from '@/components/Loading.jsx';
import { pageUser } from '@/server/page.js';

// Brands are managed by admins. Members work inside one brand (top bar), starting in Chat.
export default async function BrandsPage() {
  const user = await pageUser();
  if (!user) return null;
  if (user.effectiveRole !== 'admin') redirect('/chats');
  return (
    <Suspense fallback={<Loading />}>
      <AdminBrands />
    </Suspense>
  );
}
