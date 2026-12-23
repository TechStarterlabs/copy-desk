'use client';

import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { brandsApi, guidelinesApi } from '@/lib/api.js';
import { Avatar, buttonClass, IconButton, Modal, Select } from '@/components/ui';
import { KnowledgeInline } from '@/components/brands/KnowledgeCard.jsx';

// The member experience runs inside one selected brand. This holds the member's brands (the server decides which: the
// Active ones they're assigned to) and which one is selected. Chat, the chat history, the audit checklist and the team
// all read it, so switching brand switches everything. The choice is remembered per person on this device.
const Ctx = createContext(null);
/** { brands, brand, setBrandId, error } inside the member experience; null for admins. */
export const useMemberBrand = () => useContext(Ctx);

const storeKey = (userId) => `tsl.brand.${userId}`;

export function MemberBrandProvider({ user, children }) {
  const [brands, setBrands] = useState(null);
  const [error, setError] = useState(null);
  const [brandId, setId] = useState(null);

  useEffect(() => {
    let live = true;
    setBrands(null);
    brandsApi
      .list()
      .then(({ brands: list }) => {
        if (!live) return;
        setBrands(list);
        let saved = null;
        try {
          saved = Number(localStorage.getItem(storeKey(user.id)));
        } catch {}
        setId(list.some((b) => b.id === saved) ? saved : list[0]?.id ?? null);
      })
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [user.id, user.effectiveRole]);

  const setBrandId = useCallback(
    (id) => {
      const n = Number(id);
      setId(n);
      try {
        localStorage.setItem(storeKey(user.id), String(n));
      } catch {}
    },
    [user.id],
  );

  const value = useMemo(() => ({ brands, brand: brands?.find((b) => b.id === brandId) || null, setBrandId, error }), [brands, brandId, setBrandId, error]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const info = (
  <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden>
    <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.9" />
    <path d="M12 11v5.5M12 7.6v.1" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);
const Initial = ({ name, size = 'sm' }) => (
  <span className={`brand-initial ${size}`} aria-hidden>
    {name.charAt(0).toUpperCase()}
  </span>
);
const siteLabel = (u) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

/** "About this brand": brief, client, website and the guideline PDF, read-only. */
function BrandInfo({ brand, onClose }) {
  return (
    <Modal title={brand.name} sub={brand.client ? `Client: ${brand.client}` : null} onClose={onClose} width={620}>
      <div className="brand-info">
        {brand.website && (
          <p>
            <span className="field-label">Website</span>
            <a href={brand.website} target="_blank" rel="noreferrer noopener">
              {siteLabel(brand.website)}
            </a>
          </p>
        )}
        <div>
          <span className="field-label">Brief</span>
          {brand.brief ? <div className="brand-info-brief">{brand.brief}</div> : <p className="muted">No brief yet. Ask your copy supervisor.</p>}
        </div>
        <div>
          <span className="field-label">Brand knowledge</span>
          <KnowledgeInline brandId={brand.id} />
        </div>
        <div>
          <span className="field-label">Brand guidelines</span>
          {brand.guideline?.hasPdf ? (
            <p className="brand-info-actions">
              <a className={buttonClass({ size: 'sm' })} href={guidelinesApi.fileUrl(brand.id)} target="_blank" rel="noreferrer">
                View PDF
              </a>
              <a className={buttonClass({ size: 'sm', variant: 'ghost' })} href={guidelinesApi.fileUrl(brand.id, true)}>
                Download
              </a>
            </p>
          ) : (
            <p className="muted">No guidelines yet.</p>
          )}
        </div>
        {brand.members.length > 0 && (
          <div>
            <span className="field-label">Team</span>
            <span className="brand-info-team">
              {brand.members.map((m) => (
                <span key={m.id} className="member-chip static">
                  <Avatar user={m} size={22} />
                  {m.name.split(' ')[0]}
                </span>
              ))}
            </span>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** The brand switcher in the top bar (members only). Leaving a chat of the old brand goes to a new chat. */
export function BrandSwitcher() {
  const ctx = useMemberBrand();
  const router = useRouter();
  const pathname = usePathname();
  const [showInfo, setShowInfo] = useState(false);
  const triggerRef = useRef(null);
  // ⌘K / Ctrl+K opens the switcher from anywhere (handy with many brands).
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && triggerRef.current) {
        e.preventDefault();
        triggerRef.current.focus();
        triggerRef.current.click();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (!ctx) return null;
  const { brands, brand, setBrandId } = ctx;
  if (!brands) return <div className="brand-switch is-loading" aria-hidden />;
  if (!brands.length) return null;

  return (
    <div className="brand-switch">
      <span className="brand-switch-label hide-narrow">Brand</span>
      <Select
        className="brand-switch-select"
        triggerRef={triggerRef}
        value={brand ? String(brand.id) : ''}
        searchable={brands.length > 4}
        searchPlaceholder="Search brands or clients"
        noun={['brand', 'brands']}
        ariaLabel="Brand you’re working on (Ctrl+K)"
        onChange={(v) => {
          if (Number(v) === brand?.id) return;
          setBrandId(v);
          if (pathname.startsWith('/chats/')) router.push('/chats'); // that chat belongs to the other brand
        }}
        options={brands.map((b) => ({ value: String(b.id), label: b.name, sub: b.client || undefined, leading: <Initial name={b.name} /> }))}
      />
      {brand && (
        <IconButton className="brand-switch-info" onClick={() => setShowInfo(true)} aria-label={`About ${brand.name}: brief and guidelines`} title="Brief and guidelines">
          {info}
        </IconButton>
      )}
      {showInfo && brand && <BrandInfo brand={brand} onClose={() => setShowInfo(false)} />}
    </div>
  );
}
