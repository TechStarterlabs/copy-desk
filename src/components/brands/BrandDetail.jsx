'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { brandsApi, teamApi } from '@/lib/api.js';
import { fullDate, when } from '@/lib/format.js';
import AssignDialog from '@/components/brands/AssignDialog.jsx';
import { Avatar, Badge, Banner, Button, buttonClass, Card, ConfirmDialog, EmptyState, Loading, useToast } from '@/components/ui';
import { StatusPill } from '@/components/brands/BrandCard.jsx';
import BrandForm from '@/components/brands/BrandForm.jsx';
import GuidelineCard from '@/components/brands/GuidelineCard.jsx';
import KnowledgeCard from '@/components/brands/KnowledgeCard.jsx';
import { useUser } from '@/components/layout/Root.jsx';

// One brand (admins): brief, people and guidelines. Admin controls only for effective admins;
// the server refuses them for everyone else anyway.
export default function BrandDetail({ brandId }) {
  const user = useUser();
  const admin = user.effectiveRole === 'admin';
  const router = useRouter();
  const showToast = useToast();
  const [brand, setBrand] = useState(null);
  const [state, setState] = useState('loading'); // loading | ready | missing | error
  const [error, setError] = useState(null);
  const [dialog, setDialog] = useState(null); // 'edit' | 'delete' | { assign: team }
  const [busy, setBusy] = useState(false);
  const [aiJob, setAiJob] = useState(null); // kind of guideline job running, if any

  const load = useCallback(async () => {
    try {
      const { brand: b } = await brandsApi.get(brandId);
      setBrand(b);
      setState('ready');
    } catch (e) {
      if (e.status === 404) setState('missing');
      else {
        setError(e.message);
        setState('error');
      }
    }
  }, [brandId]);
  useEffect(() => {
    load();
  }, [load, user.effectiveRole]);

  const openAssign = async () => {
    try {
      const { users } = await teamApi.list();
      setDialog({ assign: users });
    } catch (e) {
      showToast(e.message, 'error');
    }
  };

  if (state === 'loading') return <Loading />;
  if (state === 'missing')
    return (
      <EmptyState title="Brand not found" action={<Link className={buttonClass({ variant: 'primary' })} href="/brands">Back to Brands</Link>}>
        {admin ? 'It may have been deleted.' : 'It may have been deleted, finished, or you’re no longer assigned to it.'}
      </EmptyState>
    );
  if (state === 'error') return <Banner tone="error">Couldn’t load this brand: {error}</Banner>;

  return (
    <>
      <Link href="/brands" className="back-link">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
          <path d="m14.5 6-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Brands
      </Link>

      <div className="page-head">
        <div className="page-head-text brand-head">
          <span className="brand-initial lg" aria-hidden>
            {brand.name.charAt(0).toUpperCase()}
          </span>
          <div>
            <h1>
              {brand.name} <StatusPill status={brand.status} />
            </h1>
            <p className="muted">
              {brand.client ? `Client: ${brand.client}` : 'No client set'}
              {brand.website && (
                <>
                  {' · '}
                  <a href={brand.website} target="_blank" rel="noreferrer noopener">
                    {brand.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
                  </a>
                </>
              )}
            </p>
          </div>
        </div>
        <div className="page-head-actions">
          {admin && (
            <>
              <Button variant="ghost" className="danger-text" onClick={() => setDialog('delete')}>
                Delete
              </Button>
              <Button onClick={() => setDialog('edit')}>
                Edit
              </Button>
            </>
          )}
          <Link className={buttonClass({ variant: 'primary' })} href={`/chats?brand=${brand.id}`}>
            Chat about this brand
          </Link>
        </div>
      </div>

      <div className="brand-layout">
        <Card
          title="Brief"
          className="brief-card"
          actions={
            brand.briefSource === 'ai' && brand.brief && (
              <Badge size="sm" tone="amber" title="The AI wrote this from the website or the guideline PDF. Edit it to make it yours.">
                Written by AI · check it
              </Badge>
            )
          }
        >
          {brand.brief ? (
            <div className="brief-text">{brand.brief}</div>
          ) : aiJob === 'website' || aiJob === 'pdf' ? (
            <p className="muted">The AI is writing the brief. It appears here when the guidelines are ready.</p>
          ) : (
            <p className="muted">{admin ? 'No brief yet. Use Edit to add tone, audience, key messages and links.' : 'No brief yet.'}</p>
          )}
          <p className="muted small card-meta" title={fullDate(brand.updatedAt)}>
            Updated {when(brand.updatedAt)}
          </p>
        </Card>

        <div className="brand-side">
        <Card
          title="People"
          actions={
            admin && (
              <Button size="sm" onClick={openAssign}>
                Assign people
              </Button>
            )
          }
        >
          {brand.members.length ? (
            <ul className="people-list">
              {brand.members.map((m) => (
                <li key={m.id} className="person-row">
                  <Avatar user={m} size={36} />
                  <span className="person-text">
                    <span className="people-name">{m.name}</span>
                    <span className="muted small" title={m.email}>
                      {m.designation || m.email}
                    </span>
                  </span>
                  {m.role === 'admin' && <Badge size="sm" tone="ink">Admin</Badge>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{admin ? 'No one is assigned yet. Members only see brands they’re assigned to.' : 'No one is assigned yet.'}</p>
          )}
        </Card>

        <GuidelineCard brand={brand} admin={admin} onBriefChanged={load} onWorkingChange={setAiJob} />
        </div>

        <KnowledgeCard brand={brand} admin={admin} />
      </div>

      {dialog === 'edit' && (
        <BrandForm
          brand={brand}
          onClose={() => setDialog(null)}
          onSaved={(b) => {
            setDialog(null);
            setBrand(b);
            showToast(`Saved ${b.name}`);
          }}
        />
      )}
      {dialog === 'delete' && (
        <ConfirmDialog
          title={`Delete ${brand.name}?`}
          confirmLabel="Delete brand"
          busy={busy}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            setBusy(true);
            try {
              await brandsApi.remove(brand.id);
              showToast(`Deleted ${brand.name}`);
              router.push('/brands');
            } catch (e) {
              showToast(e.message, 'error', null, 9000);
              setBusy(false);
            }
          }}
        >
          <p>This permanently removes the brand, its brief and its assignments. It also removes its guidelines, the team’s audits and everyone’s chats about it.</p>
          <p className="muted small">To take it out of members’ view but keep everything, set its status to Fulfilled or Rejected instead.</p>
        </ConfirmDialog>
      )}
      {dialog?.assign && (
        <AssignDialog
          title={`Assign people to ${brand.name}`}
          sub="Assigned members can pick this brand, chat about it and run audits on it. Admins see every brand anyway."
          searchPlaceholder="Search people"
          options={dialog.assign.map((u) => ({
            id: u.id,
            label: u.name,
            sub: u.designation || u.email,
            leading: <Avatar user={u} size={30} />,
            group: u.role === 'admin' ? 'Admins' : 'Members',
          }))}
          selected={brand.members.map((m) => m.id)}
          onClose={() => setDialog(null)}
          onSave={async (ids) => {
            const { brand: b } = await brandsApi.setMembers(brand.id, ids);
            setBrand(b);
            setDialog(null);
            showToast('Assignments saved');
          }}
        />
      )}
    </>
  );
}
