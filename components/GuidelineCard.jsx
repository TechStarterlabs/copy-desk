'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { guidelinesApi } from '@/lib/api.js';
import { fullDate, when } from '@/lib/format.js';
import { ConfirmDialog } from './Modal.jsx';
import Modal from './Modal.jsx';
import PdfPicker, { PdfIcon, fileSize } from './PdfPicker.jsx';
import StopButton from './StopButton.jsx';
import { useToast } from './Toast.jsx';

const ORIGIN = {
  upload: 'Uploaded',
  website: 'Made by AI from the website',
  brief: 'Made by AI from the notes',
};
const KIND_LABEL = {
  website: 'Reading the website',
  pdf: 'Reading the PDF',
  brief: 'Turning the notes into a guideline',
};

function Elapsed({ since }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.round((Date.now() - new Date(since).getTime()) / 1000));
  return <span className="muted small">{s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`}</span>;
}

/**
 * The brand's guideline PDF: progress while the AI works, then View / Download. Admins can also upload, regenerate
 * (from the website or from the brief) and remove it. onBriefChanged() reloads the brand when a job may have written the brief.
 */
export default function GuidelineCard({ brand, admin, onBriefChanged, onWorkingChange }) {
  const showToast = useToast();
  const [g, setG] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [dialog, setDialog] = useState(null); // 'view' | 'website' | 'upload' | 'remove'
  const [busy, setBusy] = useState(false);
  const wasWorking = useRef(false);
  const stoppedRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const { guideline } = await guidelinesApi.get(brand.id);
      setG(guideline);
      setLoadError(null);
      return guideline;
    } catch (e) {
      setLoadError(e.message);
      return null;
    }
  }, [brand.id]);
  useEffect(() => {
    load();
  }, [load]);

  // Poll while the AI works; when it finishes, the brief may have been written, so reload the brand too.
  const working = g?.job?.status === 'working';
  useEffect(() => {
    onWorkingChange?.(working ? g.job.kind : null);
  }, [working, g?.job?.kind, onWorkingChange]);
  useEffect(() => {
    if (!working) {
      if (wasWorking.current) {
        wasWorking.current = false;
        onBriefChanged?.();
        if (g?.job?.status === 'idle' && !stoppedRef.current) showToast('Brand guidelines ready');
        stoppedRef.current = false;
      }
      return;
    }
    wasWorking.current = true;
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [working, load, onBriefChanged, showToast, g?.job?.status]);

  const run = async (fn, ok) => {
    setBusy(true);
    try {
      const { guideline } = await fn();
      setG(guideline);
      setDialog(null);
      if (ok) showToast(ok);
    } catch (e) {
      showToast(e.message, 'error', null, 9000);
    } finally {
      setBusy(false);
    }
  };
  const generate = (kind, url) => run(() => guidelinesApi.generate(brand.id, kind, url));

  const briefLongEnough = brand.brief.trim().length >= 40;
  const job = g?.job || {};

  return (
    <section className="card guideline-card">
      <div className="card-title-row">
        <h2 className="card-title">Brand guidelines</h2>
      </div>

      {!g && !loadError && <p className="muted">Loading…</p>}
      {loadError && <div className="banner error">Couldn’t load the guidelines: {loadError}</div>}

      {g && working && (
        <div className="guideline-progress" role="status">
          <span className="spinner" />
          <span className="guideline-progress-text">
            <strong>{job.stage && job.stage !== 'Starting' ? job.stage : KIND_LABEL[job.kind] || 'Working'}…</strong>
            <span className="muted small">
              {job.kind === 'website' ? 'The AI reads the site, writes the brief and designs the PDF. About a minute.' : job.kind === 'pdf' ? 'The AI is writing the brief from the PDF.' : 'The AI is designing a guideline PDF from the notes.'}
            </span>
          </span>
          {job.startedAt && <Elapsed since={job.startedAt} />}
          <StopButton
            title="Stop the AI. The brand keeps what it had before."
            onStop={() => {
              stoppedRef.current = true;
              return run(() => guidelinesApi.stop(brand.id), 'Stopped. Nothing was changed.');
            }}
          />
        </div>
      )}

      {g && !working && job.status === 'error' && (
        <div className="banner error guideline-error">
          <span>{job.error || 'The AI couldn’t finish.'}</span>
          {admin && (
            <button className="btn btn-sm" onClick={() => (job.kind === 'website' ? setDialog('website') : generate(job.kind))} disabled={busy}>
              Try again
            </button>
          )}
        </div>
      )}

      {g?.hasPdf && (
        <div className="pdf-file">
          <PdfIcon />
          <span className="pdf-file-text">
            <strong title={g.pdfName}>{g.pdfName}</strong>
            <span className="muted small" title={fullDate(g.updatedAt)}>
              {ORIGIN[g.pdfOrigin] || 'PDF'} · {fileSize(g.pdfSize || 0)} · {when(g.updatedAt)}
            </span>
          </span>
        </div>
      )}
      {g?.hasPdf && (
        <div className="guideline-actions">
          <button className="btn btn-sm btn-primary" onClick={() => setDialog('view')}>
            View
          </button>
          <a className="btn btn-sm" href={guidelinesApi.fileUrl(brand.id, true)} download>
            Download
          </a>
        </div>
      )}
      {g?.hasPdf && g.pdfOrigin === 'upload' && g.scanned && (
        <p className="field-hint guideline-note">This PDF has no readable text (it may be scanned images), so the chatbot can’t read it. Add the key points to the brief.</p>
      )}
      {g?.hasPdf && g.pdfOrigin !== 'upload' && <p className="field-hint guideline-note">Written by AI from the source only. Check it with the client before sharing.</p>}
      {g?.sourceUrl && g.pdfOrigin === 'website' && (
        <p className="field-hint guideline-note">
          Source:{' '}
          <a href={g.sourceUrl} target="_blank" rel="noreferrer noopener">
            {g.sourceUrl.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
          </a>
        </p>
      )}

      {g && !g.hasPdf && !working && <p className="muted">{admin ? 'No guidelines yet. Upload the brand’s PDF, or let the AI make one from their website or from the brief.' : 'No guidelines yet.'}</p>}

      {admin && g && !working && (
        <div className="guideline-admin">
          <span className="muted small">{g.hasPdf ? 'Replace or update' : 'Add guidelines'}</span>
          <div className="guideline-admin-btns">
            <button className="btn btn-sm" onClick={() => setDialog('upload')} disabled={busy}>
              Upload PDF
            </button>
            <button className="btn btn-sm" onClick={() => setDialog('website')} disabled={busy}>
              From website
            </button>
            <button className="btn btn-sm" onClick={() => generate('brief')} disabled={busy || !briefLongEnough} title={briefLongEnough ? 'Turn the brief into a guideline PDF' : 'Write a brief first'}>
              From brief
            </button>
            {g.hasPdf && g.pdfOrigin === 'upload' && !g.scanned && !g.hasData && (
              <button className="btn btn-sm" onClick={() => generate('pdf')} disabled={busy} title="Let the AI read the PDF (and write the brief if it’s empty)">
                Read with AI
              </button>
            )}
            {(g.hasPdf || job.status === 'error') && (
              <button className="btn btn-sm btn-ghost danger-text" onClick={() => setDialog('remove')} disabled={busy}>
                Remove
              </button>
            )}
          </div>
        </div>
      )}

      {dialog === 'view' && (
        <Modal
          title={`${brand.name} · Brand guidelines`}
          onClose={() => setDialog(null)}
          width={980}
          footer={
            <>
              <a className="btn btn-ghost" href={guidelinesApi.fileUrl(brand.id)} target="_blank" rel="noopener">
                Open in new tab
              </a>
              <a className="btn btn-primary" href={guidelinesApi.fileUrl(brand.id, true)} download>
                Download PDF
              </a>
            </>
          }
        >
          <iframe className="pdf-frame" src={`${guidelinesApi.fileUrl(brand.id)}#view=FitH&navpanes=0`} title={`${brand.name} brand guidelines`} />
        </Modal>
      )}
      {dialog === 'website' && <WebsiteDialog initial={g?.sourceUrl || ''} busy={busy} onClose={() => setDialog(null)} onStart={(url) => generate('website', url)} hasPdf={g?.hasPdf} />}
      {dialog === 'upload' && <UploadDialog brand={brand} busy={busy} onClose={() => setDialog(null)} onUpload={(file, readIt) => run(async () => {
        const r = await guidelinesApi.upload(brand.id, file);
        return readIt ? guidelinesApi.generate(brand.id, 'pdf') : r;
      }, readIt ? null : 'PDF uploaded')} />}
      {dialog === 'remove' && (
        <ConfirmDialog title="Remove the guidelines?" confirmLabel="Remove" busy={busy} onClose={() => setDialog(null)} onConfirm={() => run(() => guidelinesApi.remove(brand.id), 'Guidelines removed')}>
          <p>This deletes the guideline PDF of {brand.name}. The brief stays as it is.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

function WebsiteDialog({ initial, busy, onClose, onStart, hasPdf }) {
  const [url, setUrl] = useState(initial);
  return (
    <Modal
      title="Make guidelines from the website"
      sub="The AI reads a few pages, then writes a guideline PDF with the brand’s colours, fonts and voice."
      onClose={onClose}
      busy={busy}
      width={520}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => onStart(url)} disabled={busy || !url.trim()}>
            {busy && <span className="spinner" />}
            Start
          </button>
        </>
      }
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (url.trim()) onStart(url);
        }}
      >
        <label className="form-row">
          <span className="field-label">Website</span>
          <input className="field" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="e.g. chupachups.com" inputMode="url" autoComplete="off" />
          <span className="field-hint">
            {hasPdf ? 'This replaces the current PDF. ' : ''}The brief is only rewritten if it’s empty or was written by the AI.
          </span>
        </label>
      </form>
    </Modal>
  );
}

function UploadDialog({ brand, busy, onClose, onUpload }) {
  const [file, setFile] = useState(null);
  const [readIt, setReadIt] = useState(!brand.brief.trim());
  return (
    <Modal
      title="Upload guideline PDF"
      sub="It replaces the current PDF. The chatbot reads its text."
      onClose={onClose}
      busy={busy}
      width={520}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => onUpload(file, readIt)} disabled={busy || !file}>
            {busy && <span className="spinner" />}
            Upload
          </button>
        </>
      }
    >
      <div className="form">
        <PdfPicker file={file} onChange={setFile} disabled={busy} />
        <label className="checkbox-row">
          <span className="checkbox">
            <input type="checkbox" checked={readIt} onChange={(e) => setReadIt(e.target.checked)} />
            <span className="box" aria-hidden>
              <svg viewBox="0 0 24 24" width="14" height="14">
                <path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </span>
          <span>
            Let the AI read it {brand.brief.trim() && brand.briefSource !== 'ai' ? '(your brief stays as it is)' : 'and write the brief'}
          </span>
        </label>
      </div>
    </Modal>
  );
}
