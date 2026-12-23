import { redirect } from 'next/navigation';
import BrandDetail from '@/components/brands/BrandDetail.jsx';
import { pageUser } from '@/server/auth/pageUser.js';

// Admins only: members see a brand's brief and guidelines from the top bar (ⓘ next to the brand switcher).
export default async function BrandPage({ params }) {
  const user = await pageUser();
  if (!user) return null;
  if (user.effectiveRole !== 'admin') redirect('/chats');
  const { id } = await params;
  return <BrandDetail key={id} brandId={id} />;
}
