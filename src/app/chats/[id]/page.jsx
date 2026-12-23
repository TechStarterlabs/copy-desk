import ChatView from '@/components/chat/ChatView.jsx';
import { pageUser } from '@/server/auth/pageUser.js';

// One of your chats (the API returns 404 if it isn't yours or you can no longer see its brand).
export default async function ChatPage({ params }) {
  if (!(await pageUser())) return null;
  const { id } = await params;
  return <ChatView key={id} chatId={id} />;
}
