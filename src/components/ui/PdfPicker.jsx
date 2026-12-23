'use client';

import { useId, useRef, useState } from 'react';
import Button from './Button.jsx';

export const MAX_PDF_MB = 20;
export const fileSize = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const checkPdf = (f) => {
  if (!f) return null;
  if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) return 'That file isn’t a PDF.';
  if (f.size > MAX_PDF_MB * 1024 * 1024) return `That PDF is too big (max ${MAX_PDF_MB} MB).`;
  return null;
};

export function PdfIcon({ size = 36 }) {
  return (
    <span className="pdf-icon" style={{ width: size, height: size }} aria-hidden>
      <svg viewBox="0 0 24 24" width={size * 0.55} height={size * 0.55}>
        <path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M14 3v5h5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
      <b>PDF</b>
    </span>
  );
}

// A drop zone for one PDF (our own look; the browser's file input stays hidden). Click, Enter/Space, or drop a file.
export default function PdfPicker({ file, onChange, error, disabled }) {
  const input = useRef(null);
  const id = useId();
  const [over, setOver] = useState(false);
  const [localError, setLocalError] = useState(null);
  const pick = (f) => {
    const err = checkPdf(f);
    setLocalError(err);
    if (!err) onChange(f);
  };
  const shown = localError || error;

  if (file)
    return (
      <div className="pdf-file">
        <PdfIcon />
        <span className="pdf-file-text">
          <strong>{file.name}</strong>
          <span className="muted small">{fileSize(file.size)}</span>
        </span>
        <Button size="sm" variant="ghost" type="button" onClick={() => onChange(null)} disabled={disabled}>
          Remove
        </Button>
      </div>
    );
  return (
    <>
      <label
        htmlFor={id}
        className={`dropzone ${over ? 'is-over' : ''} ${shown ? 'has-error' : ''}`}
        tabIndex={0}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), input.current?.click())}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!disabled) pick(e.dataTransfer.files?.[0]);
        }}
      >
        <PdfIcon size={40} />
        <span>
          <strong>Choose a PDF</strong> <span className="muted">or drop it here</span>
          <span className="muted small dropzone-sub">Brand guidelines, brand book or deck · up to {MAX_PDF_MB} MB</span>
        </span>
      </label>
      <input
        ref={input}
        id={id}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        disabled={disabled}
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {shown && <p className="field-error">{shown}</p>}
    </>
  );
}
