'use client';

import { useState } from 'react';
import { initials } from '@/lib/format.js';

// Google photo when we have one, initials otherwise (same .avatar style as the user menu).
export default function Avatar({ user, size }) {
  const [ok, setOk] = useState(true);
  const style = size ? { width: size, height: size, fontSize: Math.round(size * 0.38) } : undefined;
  return user?.avatarUrl && ok ? (
    <img className="avatar" style={style} src={user.avatarUrl} alt="" referrerPolicy="no-referrer" onError={() => setOk(false)} />
  ) : (
    <span className="avatar" style={style} aria-hidden>
      {initials(user?.name, user?.email)}
    </span>
  );
}

// Overlapping avatars with a "+N".
export function AvatarStack({ users, max = 4 }) {
  const shown = users.slice(0, max);
  return (
    <span className="avatar-stack" title={users.map((u) => u.name).join(', ')}>
      {shown.map((u) => (
        <Avatar key={u.id} user={u} size={28} />
      ))}
      {users.length > max && <span className="avatar avatar-more">+{users.length - max}</span>}
    </span>
  );
}
