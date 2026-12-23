import ChatView from '@/components/chat/ChatView.jsx';
import { MemberChat } from '@/components/member/MemberPages.jsx';
import { pageUser } from '@/server/auth/pageUser.js';

// A new chat. Admins pick the brand (?brand=<id> preselects it, from the brand page). Members chat in the brand
// picked in the top bar.
export default async function NewChatPage({ searchParams }) {
  const user = await pageUser();
  if (!user) return null;
  if (user.effectiveRole !== 'admin') return <MemberChat />;
  const brand = (await searchParams)?.brand;
  const brandId = /^\d+$/.test(String(brand || '')) ? brand : undefined;
  return <ChatView key={`new-${brandId || ''}`} initialBrandId={brandId} />;
}
