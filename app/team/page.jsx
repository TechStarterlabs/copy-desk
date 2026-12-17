import { MemberTeam } from '@/components/MemberPages.jsx';
import TeamView from '@/components/TeamView.jsx';
import { pageUser } from '@/server/page.js';

// Admins: everyone and their brand assignments. Members: who's on the brand picked in the top bar.
export default async function TeamPage() {
  const user = await pageUser();
  if (!user) return null;
  return user.effectiveRole === 'admin' ? <TeamView /> : <MemberTeam />;
}
