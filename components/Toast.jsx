'use client';

import { createContext, useCallback, useContext, useRef, useState } from 'react';

// The CRO Audit toast (bottom-centre clay pill), shared through context so any page can call showToast().
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const seq = useRef(0);
  const showToast = useCallback((message, tone = 'ok', link = null, ms = 3800) => {
    const id = ++seq.current;
    setToast({ message, tone, id, link });
    setTimeout(() => setToast((t) => (t?.id === id ? null : t)), ms);
  }, []);
  return (
    <ToastCtx.Provider value={showToast}>
      {children}
      {toast && (
        <div className={`toast ${toast.tone === 'error' ? 'toast-error' : ''}`} role="status">
          {toast.message}
          {toast.link && (
            <a className="toast-link" href={toast.link.href} target="_blank" rel="noopener noreferrer">
              {toast.link.label} ↗
            </a>
          )}
        </div>
      )}
    </ToastCtx.Provider>
  );
}
