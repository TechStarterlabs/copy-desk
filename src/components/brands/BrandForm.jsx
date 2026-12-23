'use client';

import { useState } from 'react';
import { brandsApi, guidelinesApi } from '@/lib/api.js';
import { STATUS, STATUSES } from '@/lib/format.js';
import { Banner, Button, Field, LabelNote, Modal, PdfPicker, Segmented, TextArea, TextInput } from '@/components/ui';

// What the admin already has for a new brand. The AI fills in whatever is missing.
const SOURCES = [
  { key: 'none', title: 'I have nothing', sub: 'Paste their website. AI writes the brief and makes a guideline PDF.' },
  { key: 'both', title: 'I have both', sub: 'Upload their guideline PDF and write the brief yourself.' },
  { key: 'one', title: 'I have one of them', sub: 'A PDF or some notes. AI makes the other one.' },
];
const MIN_NOTES = 40;
const looksLikeUrl = (s) => {
  try {
    const u = new URL(/^https?:\/\//i.test(s.trim()) ? s.trim() : `https://${s.trim()}`);
    return /\.[a-z]{2,}$/i.test(u.hostname);
  } catch {
    return false;
  }
};

// Create / edit a brand (admin). Field errors from the server land under the right field.
// Creating also sets up the brand's guidelines: after the brand is saved, the PDF is uploaded and the AI job started,
// and the brand page shows the progress.
export default function BrandForm({ brand, onSaved, onClose }) {
  const editing = !!brand;
  const [form, setForm] = useState({ name: brand?.name || '', client: brand?.client || '', brief: brand?.brief || '', website: brand?.website || '', status: brand?.status || 'active' });
  const [source, setSource] = useState('both');
  const [one, setOne] = useState('pdf'); // with "I have one of them": 'pdf' | 'notes'
  const [url, setUrl] = useState('');
  const [pdf, setPdf] = useState(null);
  const [busy, setBusy] = useState(null); // null | label of what's happening
  const [error, setError] = useState(null); // { message, field }

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const wantsPdf = !editing && (source === 'both' || (source === 'one' && one === 'pdf'));
  const wantsBrief = editing || source === 'both' || (source === 'one' && one === 'notes');
  const notesOnly = !editing && source === 'one' && one === 'notes';
  const aiWillRun = !editing && (source === 'none' || source === 'one' || (source === 'both' && !!pdf && !form.brief.trim()));

  const submit = async (e) => {
    e?.preventDefault();
    if (!form.name.trim()) return setError({ message: 'Please give the brand a name.', field: 'name' });
    if (!editing) {
      if (source === 'none' && !looksLikeUrl(url)) return setError({ message: 'Enter the brand’s website, e.g. chupachups.com', field: 'url' });
      if (source === 'one' && one === 'pdf' && !pdf) return setError({ message: 'Choose the brand’s guideline PDF.', field: 'pdf' });
      if (notesOnly && form.brief.trim().length < MIN_NOTES) return setError({ message: 'Write a few lines about the brand (a sentence or two at least), so the AI has something to work from.', field: 'brief' });
    }
    setError(null);
    if (editing) {
      setBusy('Saving');
      try {
        const { brand: saved } = await brandsApi.update(brand.id, form);
        onSaved(saved);
      } catch (err) {
        setError({ message: err.message, field: err.data?.field });
        setBusy(null);
      }
      return;
    }

    setBusy('Creating the brand');
    let saved;
    try {
      ({ brand: saved } = await brandsApi.create({ ...form, website: source === 'none' ? url.trim() : form.website, brief: wantsBrief ? form.brief : '' }));
    } catch (err) {
      setError({ message: err.message, field: err.data?.field });
      setBusy(null);
      return;
    }
    // The brand exists from here on; a guideline problem is shown on its page (where it can be retried), not here.
    let guidelineError = null;
    try {
      if (wantsPdf && pdf) {
        setBusy('Uploading the PDF');
        await guidelinesApi.upload(saved.id, pdf);
      }
      const kind = source === 'none' ? 'website' : notesOnly ? 'brief' : pdf && !form.brief.trim() ? 'pdf' : null;
      if (kind) {
        setBusy('Starting the AI');
        await guidelinesApi.generate(saved.id, kind, kind === 'website' ? url.trim() : undefined);
      }
    } catch (err) {
      guidelineError = err.message;
    }
    onSaved(saved, { guidelineError });
  };
  // The server's message for a field, shown under it (and the field outlined) when it's about that field.
  const errorFor = (k) => (error?.field === k ? error.message : null);

  return (
    <Modal
      title={editing ? 'Edit brand' : 'New brand'}
      sub={editing ? null : 'Name it, then tell us what you already have. You can assign people afterwards.'}
      onClose={onClose}
      busy={!!busy}
      width={editing ? 560 : 640}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={!!busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} disabled={!!busy} loading={!!busy}>
            {busy ? `${busy}…` : editing ? 'Save changes' : aiWillRun ? 'Create brand & start AI' : 'Create brand'}
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={submit}>
        <div className="form-grid-2">
          <Field label="Brand name" error={errorFor('name')}>
            <TextInput invalid={!!errorFor('name')} value={form.name} onChange={set('name')} maxLength={80} placeholder="e.g. Chupa Chups" required />
          </Field>
          <Field label="Client" error={errorFor('client')}>
            <TextInput invalid={!!errorFor('client')} value={form.client} onChange={set('client')} maxLength={80} placeholder="Company or contact the work is for" />
          </Field>
        </div>

        {(editing || source !== 'none') && (
          <Field
            label={
              <>
                Website <LabelNote>optional · audits read it</LabelNote>
              </>
            }
            error={errorFor('website')}
          >
            <TextInput invalid={!!errorFor('website')} value={form.website} onChange={set('website')} maxLength={300} placeholder="e.g. chupachups.com" inputMode="url" autoComplete="off" />
          </Field>
        )}

        {!editing && (
          <Field as="div" label="Brand guidelines" labelId="source-label">
            <div className="source-cards" role="radiogroup" aria-labelledby="source-label">
              {SOURCES.map((s) => (
                <button
                  type="button"
                  key={s.key}
                  role="radio"
                  aria-checked={source === s.key}
                  className={`source-card ${source === s.key ? 'is-selected' : ''}`}
                  onClick={() => {
                    setSource(s.key);
                    setError(null);
                  }}
                >
                  <span className="source-radio" aria-hidden />
                  <strong>{s.title}</strong>
                  <span className="muted small">{s.sub}</span>
                </button>
              ))}
            </div>
          </Field>
        )}

        {!editing && source === 'none' && (
          <Field
            label="Website"
            hint="The AI reads a few pages of the site, works out what the brand does and how it sounds, writes the brief and designs a guideline PDF with its colours and fonts. It takes about a minute."
            error={errorFor('url')}
          >
            <TextInput invalid={!!errorFor('url')} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="e.g. chupachups.com" inputMode="url" autoComplete="off" />
          </Field>
        )}

        {!editing && source === 'one' && (
          <Field
            as="div"
            label="What do you have?"
            labelId="one-label"
            hint={one === 'pdf' ? 'The AI reads the PDF and writes the brief from it.' : 'The AI turns your notes into a guideline PDF you can view and download.'}
          >
            <Segmented
              aria-labelledby="one-label"
              options={[
                { value: 'pdf', label: 'A guideline PDF' },
                { value: 'notes', label: 'Some notes' },
              ]}
              value={one}
              onChange={(k) => {
                setOne(k);
                setError(null);
              }}
            />
          </Field>
        )}

        {wantsPdf && (
          <Field as="div" label={<>Guideline PDF {source === 'both' && <LabelNote>optional</LabelNote>}</>}>
            <PdfPicker
              file={pdf}
              onChange={(f) => {
                setPdf(f);
                if (error?.field === 'pdf') setError(null);
              }}
              error={error?.field === 'pdf' ? error.message : null}
              disabled={!!busy}
            />
          </Field>
        )}

        {wantsBrief && (
          <Field
            label={
              <>
                {notesOnly ? 'Notes about the brand' : 'Brief / notes'} {!notesOnly && <LabelNote>optional</LabelNote>}
              </>
            }
            hint={
              <>
                {form.brief.length} / 4000 · the chatbot reads this brief
                {!editing && source === 'both' && pdf && !form.brief.trim() ? ' · left empty, the AI writes it from the PDF' : ''}
              </>
            }
            error={errorFor('brief')}
          >
            <TextArea
              invalid={!!errorFor('brief')}
              value={form.brief}
              onChange={set('brief')}
              maxLength={4000}
              rows={notesOnly ? 7 : 6}
              placeholder={notesOnly ? 'What they sell, who it’s for, how they talk, colours and fonts if you know them, links…' : 'Tone, audience, key messages, deadlines, links…'}
            />
          </Field>
        )}

        <Field
          as="div"
          label="Status"
          labelId="status-label"
          hint={form.status !== 'active' && `Members no longer see ${STATUS[form.status].label.toLowerCase()} brands. Nothing is deleted.`}
        >
          <Segmented
            aria-labelledby="status-label"
            options={STATUSES.map((s) => ({ value: s, label: STATUS[s].label, title: STATUS[s].hint }))}
            value={form.status}
            onChange={(s) => setForm((f) => ({ ...f, status: s }))}
          />
        </Field>
        {error && !['name', 'client', 'brief', 'url', 'pdf', 'website'].includes(error.field) && <Banner tone="error">{error.message}</Banner>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
