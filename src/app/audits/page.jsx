import { redirect } from 'next/navigation';
import { MemberAudits } from '@/components/member/MemberPages.jsx';
import { pageUser } from '@/server/auth/pageUser.js';

// The audit checklist is the team members' tool; admins don't have it (the API refuses them too).
export default async function AuditsPage() {
  const user = await pageUser();
  if (!user) return null;
  if (user.effectiveRole === 'admin') redirect('/brands');
  return <MemberAudits />;
}
