'use client';

import { useMemo, useState } from 'react';
import Modal from './Modal.jsx';

const tick = (
  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
    <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * Pick several items from a list with clay checkboxes (used both ways: brands for a person, people for a brand).
 * options: [{ id, label, sub?, badge?: ReactNode, group?: string, leading?: ReactNode }]
 */
export default function AssignDialog({ title, sub, options, selected, onSave, onClose, emptyText = 'Nothing to choose from yet.', searchPlaceholder = 'Search' }) {
  const [picked, setPicked] = useState(() => new Set(selected));
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const q = query.trim().toLowerCase();
  const shown = useMemo(() => options.filter((o) => !q || `${o.label} ${o.sub || ''}`.toLowerCase().includes(q)), [options, q]);
  const groups = useMemo(() => {
    const m = new Map();
    for (const o of shown) {
      const g = o.group || '';
      if (!m.has(g)) m.set(g, []);
      m.get(g).push(o);
    }
    return [...m.entries()];
  }, [shown]);

  const toggle = (id) =>
    setPicked((p) => {
      const n = new Set(p);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const changed = picked.size !== selected.length || selected.some((id) => !picked.has(id));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave([...picked]);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <Modal
      title={title}
      sub={sub}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <span className="muted small grow">{picked.size} selected</span>
          <button className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save} disabled={busy || !changed}>
            {busy && <span className="spinner" />}
            Save
          </button>
        </>
      }
    >
      {options.length > 6 && (
        <label className="search assign-search">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
            <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="m16 16 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={searchPlaceholder} aria-label={searchPlaceholder} />
        </label>
      )}
      <div className="assign-list">
        {!options.length && <p className="muted">{emptyText}</p>}
        {options.length > 0 && !shown.length && <p className="muted">Nothing matches “{query.trim()}”.</p>}
        {groups.map(([g, items]) => (
          <div key={g || 'all'} className="assign-group">
            {g && <div className="assign-group-title">{g}</div>}
            {items.map((o) => (
              <label key={o.id} className={`assign-row ${picked.has(o.id) ? 'is-on' : ''}`}>
                <span className="checkbox">
                  <input type="checkbox" checked={picked.has(o.id)} onChange={() => toggle(o.id)} />
                  <span className="box" aria-hidden>
                    {tick}
                  </span>
                </span>
                {o.leading}
                <span className="assign-text">
                  <span className="assign-label">{o.label}</span>
                  {o.sub && <span className="assign-sub">{o.sub}</span>}
                </span>
                {o.badge}
              </label>
            ))}
          </div>
        ))}
      </div>
      {error && <div className="banner error">{error}</div>}
    </Modal>
  );
}
