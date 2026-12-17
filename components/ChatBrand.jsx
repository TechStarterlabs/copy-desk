'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';

// Admins only: the brand the chat screen is on (picked for a new chat, or the open chat's brand). The sidebar uses it
// to list everyone's conversations about that brand instead of just the admin's own. Cleared when leaving Chat.
const Ctx = createContext(null);

export function ChatBrandProvider({ pathname, children }) {
  const [brand, setBrand] = useState(null); // { id, name } | null
  const onChats = pathname === '/chats' || pathname.startsWith('/chats/');
  useEffect(() => {
    if (!onChats) setBrand(null);
  }, [onChats]);
  const value = useMemo(() => ({ brand: onChats ? brand : null, setBrand }), [brand, onChats]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useChatBrand = () => useContext(Ctx);
