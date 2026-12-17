'use client';

import AuditPanel from './AuditPanel.jsx';
import Avatar from './Avatar.jsx';
import ChatView from './ChatView.jsx';
import EmptyState from './EmptyState.jsx';
import Loading from './Loading.jsx';
import PageHead from './PageHead.jsx';
import { useMemberBrand } from './MemberBrand.jsx';
import { useUser } from './Root.jsx';

// The member's three sections. Each one works inside the brand picked in the top bar (components/MemberBrand.jsx)
// and is re-created when the brand changes, so nothing from one brand shows under another.
function WithBrand({ children }) {
  const ctx = useMemberBrand();
  if (!ctx) return null;
  if (ctx.error) return <div className="banner error">Couldn’t load your brands: {ctx.error}</div>;
  if (!ctx.brands) return <Loading />;
  if (!ctx.brand)
    return (
      <EmptyState title="No brands yet">
        When a copy supervisor assigns you a brand, pick it in the top bar: chat, the audit checklist and the team all work inside it.
      </EmptyState>
    );
  return children(ctx.brand);
}

export function MemberChat() {
  return <WithBrand>{(brand) => <ChatView key={`new-${brand.id}`} brand={brand} />}</WithBrand>;
}

export function MemberAudits() {
  return (
    <WithBrand>
      {(brand) => (
        <>
          <PageHead title="Audit checklist" sub={`Pick what the AI should audit for ${brand.name}. It reads the real website first, then writes one result per task.`} />
          <AuditPanel key={brand.id} brand={brand} />
        </>
      )}
    </WithBrand>
  );
}

export function MemberTeam() {
  const user = useUser();
  return (
    <WithBrand>
      {(brand) => (
        <>
          <PageHead title="Team" sub={`Everyone working on ${brand.name}.`} />
          <section className="card">
            <ul className="member-team">
              {brand.members.map((m) => (
                <li key={m.id} className="member-team-row">
                  <Avatar user={m} size={44} />
                  <span className="person-text">
                    <span className="people-name">
                      {m.name}
                      {m.id === user.id && <span className="muted"> (you)</span>}
                    </span>
                    <span className="muted small">{m.designation || (m.role === 'admin' ? 'Copy supervisor' : 'Copy team')}</span>
                  </span>
                  {m.role === 'admin' && <span className="pill pill-sm tone-ink">Admin</span>}
                  <a className="btn btn-sm btn-ghost member-mail" href={`mailto:${m.email}`} title={m.email}>
                    Email
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </WithBrand>
  );
}
