'use client';

import { useCallback, useEffect, useState } from 'react';
import { knowledgeApi } from '@/lib/api.js';
import { fullDate, when } from '@/lib/format.js';
import Markdown from '@/lib/markdown.jsx';
import { Banner, Button, Card, ConfirmDialog, Field, IconButton, Modal, TextArea, useToast } from '@/components/ui';

// Brand knowledge: what the team already knows about the brand from past work (voice, rules, approved copy, client
// feedback), condensed from "Brand Knowledge Files". The chat AI reads it before every reply. The full files are kept
// as sources for reference.

const kb = (chars) => `${Math.max(1, Math.round(chars / 1024))} KB`;

function useKnowledge(brandId) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    try {
      setData(await knowledgeApi.get(brandId));
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, [brandId]);
  useEffect(() => {
    load();
  }, [load]);
  return { data, setData, error, load };
}

/** The brand page card (admins and anyone who can open the brand). */
export default function KnowledgeCard({ brand, admin }) {
  const showToast = useToast();
  const { data, setData, error } = useKnowledge(brand.id);
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState(null); // { kind: 'edit' } | { kind: 'source', id } | { kind: 'remove', source }
  const [busy, setBusy] = useState(false);

  const text = data?.knowledge || '';
  const long = text.length > 1800;

  return (
    <Card
      title="Brand knowledge"
      className="knowledge-card"
      actions={
        admin &&
        data && (
          <Button size="sm" onClick={() => setDialog({ kind: 'edit' })}>
            {text ? 'Edit' : 'Add'}
          </Button>
        )
      }
    >
      {error && <Banner tone="error">Couldn’t load the brand knowledge: {error}</Banner>}
      {!data && !error && <p className="muted">Loading…</p>}
      {data && !text && (
        <p className="muted">
          No brand knowledge yet. {admin ? 'Add what the team has learned about this brand: voice, rules, approved copy, client feedback.' : ''} The chat
          uses it in every reply.
        </p>
      )}
      {text && (
        <>
          <div className={`knowledge-body md ${long && !open ? 'is-collapsed' : ''}`}>
            <Markdown text={text} />
          </div>
          {long && (
            <Button size="sm" variant="ghost" className="knowledge-toggle" onClick={() => setOpen((o) => !o)}>
              {open ? 'Show less' : 'Show all'}
            </Button>
          )}
          <p className="muted small card-meta">
            The chat reads this before every reply
            {data.updatedAt && (
              <span title={fullDate(data.updatedAt)}> · updated {when(data.updatedAt)}</span>
            )}
          </p>
        </>
      )}

      {data?.sources.length > 0 && (
        <div className="knowledge-sources">
          <span className="field-label">Source files</span>
          <ul>
            {data.sources.map((s) => (
              <li key={s.id}>
                <button type="button" className="link-button" onClick={() => setDialog({ kind: 'source', id: s.id })}>
                  {s.title}
                </button>
                <span className="muted small">
                  {s.author ? `${s.author} · ` : ''}
                  {kb(s.chars)}
                </span>
                {s.sourceUrl && (
                  <a className="muted small" href={s.sourceUrl} target="_blank" rel="noreferrer noopener">
                    Original
                  </a>
                )}
                {admin && (
                  <IconButton size="sm" aria-label={`Delete ${s.title}`} title="Delete this file" onClick={() => setDialog({ kind: 'remove', source: s })}>
                    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden>
                      <path d="M5 7h14M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </IconButton>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {dialog?.kind === 'edit' && (
        <EditKnowledge
          brand={brand}
          initial={text}
          maxChars={data.maxChars}
          onClose={() => setDialog(null)}
          onSaved={(next) => {
            setData(next);
            setDialog(null);
            showToast('Brand knowledge saved');
          }}
        />
      )}
      {dialog?.kind === 'source' && <SourceReader brandId={brand.id} sourceId={dialog.id} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'remove' && (
        <ConfirmDialog
          title={`Delete “${dialog.source.title}”?`}
          confirmLabel="Delete file"
          busy={busy}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            setBusy(true);
            try {
              setData(await knowledgeApi.removeSource(brand.id, dialog.source.id));
              setDialog(null);
              showToast('File deleted');
            } catch (e) {
              showToast(e.message, 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          The brand knowledge above stays as it is. Only this copy of the file is deleted.
        </ConfirmDialog>
      )}
    </Card>
  );
}

function EditKnowledge({ brand, initial, maxChars, onClose, onSaved }) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const over = value.length > maxChars;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      onSaved(await knowledgeApi.update(brand.id, value));
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Brand knowledge: ${brand.name}`}
      sub="Markdown. Keep it to what a writer needs: voice, rules, key messages, facts, approved lines, client feedback."
      onClose={onClose}
      busy={busy}
      width={820}
      footer={
        <>
          <span className={`muted small grow ${over ? 'danger-text' : ''}`}>
            {value.length.toLocaleString('en-IN')} / {maxChars.toLocaleString('en-IN')} characters
          </span>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} loading={busy} disabled={busy || over}>
            Save
          </Button>
        </>
      }
    >
      <Field label="Knowledge" error={error}>
        <TextArea className="knowledge-editor" value={value} onChange={(e) => setValue(e.target.value)} invalid={over || !!error} spellCheck={false} />
      </Field>
    </Modal>
  );
}

function SourceReader({ brandId, sourceId, onClose }) {
  const [source, setSource] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    knowledgeApi.source(brandId, sourceId).then(
      (r) => setSource(r.source),
      (e) => setError(e.message),
    );
  }, [brandId, sourceId]);
  return (
    <Modal title={source?.title || 'Source file'} sub={source?.author ? `From ${source.author}` : null} onClose={onClose} width={860}>
      {error && <Banner tone="error">{error}</Banner>}
      {!source && !error && <p className="muted">Loading…</p>}
      {source && (
        <div className="knowledge-source-text md">
          <Markdown text={source.content} />
        </div>
      )}
    </Modal>
  );
}

/** Read-only knowledge for the member's "About this brand" dialog. */
export function KnowledgeInline({ brandId }) {
  const { data, error } = useKnowledge(brandId);
  if (error) return <p className="muted">Couldn’t load the brand knowledge.</p>;
  if (!data) return <p className="muted">Loading…</p>;
  if (!data.knowledge) return <p className="muted">No brand knowledge yet.</p>;
  return (
    <div className="knowledge-inline md">
      <Markdown text={data.knowledge} />
    </div>
  );
}
