'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { auditsApi } from '@/lib/api.js';
import { fullDate, when } from '@/lib/format.js';
import Avatar from './Avatar.jsx';
import { ConfirmDialog } from './Modal.jsx';
import { useUser } from './Root.jsx';
import StopButton from './StopButton.jsx';
import { useToast } from './Toast.jsx';

const SEVERITY = { high: 'tone-red', medium: 'tone-amber', low: 'tone-slate' };
const PRIORITY = { now: ['Do now', 'tone-red'], next: ['Next', 'tone-amber'], later: ['Later', 'tone-slate'] };
const tick = (
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
    <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const host = (u) => {
  try {
    const x = new URL(u);
    return `${x.hostname.replace(/^www\./, '')}${x.pathname === '/' ? '' : x.pathname}`;
  } catch {
    return u;
  }
};

/** Plain-text version of an audit, for copying into a doc or an email (output is text only). */
function auditText(a, brandName) {
  const L = [`${brandName} — audit of ${a.url} (${fullDate(a.createdAt)})`, ''];
  if (a.summary) {
    L.push(a.summary.headline, '', a.summary.overview, '');
    if (a.summary.priorities?.length) L.push('Priorities:', ...a.summary.priorities.map((p, i) => `${i + 1}. ${p.action} (${p.task}): ${p.why}`), '');
  }
  for (const r of a.results || []) {
    L.push(`== ${r.label} ==`);
    if (r.status !== 'done') {
      L.push(`Not run: ${r.reason}`, '');
      continue;
    }
    L.push(r.title, '', r.overview, '');
    if (r.metrics?.length) L.push('Measured:', ...r.metrics.map((m) => `- ${m.label}: ${m.value}`), '');
    if (r.findings?.length) L.push('Findings:', ...r.findings.map((f) => `- ${f.point} (${f.evidence})${f.source ? ` [${f.source}]` : ''}`), '');
    if (r.analysis) L.push('Analysis:', r.analysis, '');
    if (r.issues?.length) L.push('Issues:', ...r.issues.map((i) => `- [${i.severity}] ${i.issue}${i.source ? ` [${i.source}]` : ''}`), '');
    if (r.recommendations?.length) L.push('Recommendations:', ...r.recommendations.map((x) => `- [${x.priority}] ${x.action}: ${x.why}`), '');
    if (r.improvements?.length) L.push('Suggested improvements:', ...r.improvements.map((x) => `- ${x.area}: ${x.current} → ${x.suggested}`), '');
    if (r.sources?.length) L.push('Sources:', ...r.sources.map((s) => `- ${s.url}${s.note ? ` (${s.note})` : ''}`), '');
    L.push(`Summary: ${r.summary}`, '');
  }
  return L.join('\n');
}

function Block({ title, children }) {
  return (
    <div className="ar-block">
      <h4 className="ar-label">{title}</h4>
      {children}
    </div>
  );
}

const Source = ({ url }) =>
  url ? (
    <a className="ar-src" href={url} target="_blank" rel="noreferrer noopener" title={url}>
      {host(url)}
    </a>
  ) : null;

function TaskResult({ r, open, onToggle }) {
  if (r.status !== 'done')
    return (
      <article className={`ar-card is-${r.status}`}>
        <div className="ar-head static">
          <span className="ar-task">{r.label}</span>
          <span className={`pill pill-sm ${r.status === 'error' ? 'tone-red' : 'tone-amber'}`}>{r.status === 'error' ? 'Failed' : 'Couldn’t measure'}</span>
        </div>
        <p className="ar-reason">{r.reason}</p>
      </article>
    );
  return (
    <article className={`ar-card ${open ? 'is-open' : ''}`}>
      <button className="ar-head" onClick={onToggle} aria-expanded={open}>
        <span className="ar-head-text">
          <span className="ar-task">{r.label}</span>
          <span className="ar-title">{r.title}</span>
          {!open && <span className="ar-sum muted">{r.summary}</span>}
        </span>
        <span className="ar-counts">
          {r.issues?.some((i) => i.severity === 'high') && <span className="pill pill-sm tone-red">{r.issues.filter((i) => i.severity === 'high').length} high</span>}
          <svg className="ar-chev" viewBox="0 0 24 24" width="18" height="18" aria-hidden>
            <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>
      {open && (
        <div className="ar-body">
          <p className="ar-overview">{r.overview}</p>
          {r.metrics?.length > 0 && (
            <Block title="Measured">
              <dl className="ar-metrics">
                {r.metrics.map((m) => (
                  <div key={m.label}>
                    <dt>{m.label}</dt>
                    <dd>{m.value}</dd>
                  </div>
                ))}
              </dl>
            </Block>
          )}
          {r.findings?.length > 0 && (
            <Block title="Findings">
              <ul className="ar-list">
                {r.findings.map((f, i) => (
                  <li key={i}>
                    <strong>{f.point}</strong>
                    <span className="muted"> {f.evidence}</span> <Source url={f.source} />
                  </li>
                ))}
              </ul>
            </Block>
          )}
          {r.analysis && (
            <Block title="Detailed analysis">
              {r.analysis.split(/\n\s*\n/).map((p, i) => (
                <p key={i} className="ar-para">
                  {p}
                </p>
              ))}
            </Block>
          )}
          {r.issues?.length > 0 && (
            <Block title="Issues">
              <ul className="ar-list">
                {r.issues.map((x, i) => (
                  <li key={i} className="ar-issue">
                    <span className={`pill pill-sm ${SEVERITY[x.severity]}`}>{x.severity}</span>
                    <span>
                      {x.issue} <Source url={x.source} />
                    </span>
                  </li>
                ))}
              </ul>
            </Block>
          )}
          {r.recommendations?.length > 0 && (
            <Block title="Recommendations">
              <ol className="ar-list ar-recs">
                {r.recommendations.map((x, i) => (
                  <li key={i}>
                    <span className={`pill pill-sm ${PRIORITY[x.priority][1]}`}>{PRIORITY[x.priority][0]}</span>
                    <span>
                      <strong>{x.action}</strong>
                      <span className="muted"> {x.why}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </Block>
          )}
          {r.improvements?.length > 0 && (
            <Block title="Suggested improvements">
              <div className="ar-improve">
                {r.improvements.map((x, i) => (
                  <div key={i} className="ar-improve-row">
                    <div className="ar-improve-area">{x.area}</div>
                    <div className="ar-now">
                      <span className="ar-mini">Now</span>
                      {x.current}
                    </div>
                    <div className="ar-next">
                      <span className="ar-mini">Suggested</span>
                      {x.suggested}
                    </div>
                  </div>
                ))}
              </div>
            </Block>
          )}
          {r.sources?.length > 0 && (
            <Block title="Sources">
              <ul className="ar-sources">
                {r.sources.map((s) => (
                  <li key={s.url}>
                    <a href={s.url} target="_blank" rel="noreferrer noopener">
                      {s.url}
                    </a>
                    {s.note && <span className="muted small"> · {s.note}</span>}
                  </li>
                ))}
              </ul>
            </Block>
          )}
          <div className="ar-output">
            <span className="ar-mini">Output summary</span>
            {r.summary}
          </div>
        </div>
      )}
    </article>
  );
}

function AuditView({ audit: a, brandName, total, onStop }) {
  const [open, setOpen] = useState(() => new Set());
  const showToast = useToast();
  const results = a.results || [];
  const toggle = (k) =>
    setOpen((s) => {
      const n = new Set(s);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });
  return (
    <div className="audit-view">
      <div className="audit-view-head">
        <div>
          <div className="ai-chip">
            <span aria-hidden>✦</span> AI audit · {host(a.url)}
          </div>
          <p className="muted small">
            {fullDate(a.createdAt)}
            {a.by ? ` · run by ${a.by.name}` : ''}
            {a.competitors?.length ? ` · compared with ${a.competitors.map(host).join(', ')}` : ''}
          </p>
        </div>
        {(a.status === 'done' || (a.status === 'stopped' && results.some((r) => r.status === 'done'))) && (
          <button
            className="btn btn-sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(auditText(a, brandName));
                showToast('Copied the audit as text');
              } catch {
                showToast('Couldn’t copy. Select the text instead.', 'error');
              }
            }}
          >
            Copy as text
          </button>
        )}
      </div>

      {a.status === 'working' && (
        <div className="audit-progress" role="status">
          <span className="spinner" aria-hidden />
          <div>
            <strong>{a.stage || 'Working'}…</strong>
            <p className="muted small">
              Reading the real website{a.competitors?.length ? ' and competitors' : ''}, then the AI writes each result. Usually 1–3 minutes. You can keep chatting meanwhile.
            </p>
            {total > 0 && (
              <div className="audit-bar" aria-hidden>
                <span style={{ width: `${Math.round((results.length / total) * 100)}%` }} />
              </div>
            )}
          </div>
          {onStop && <StopButton onStop={onStop} title="Stop this audit. Results finished so far are kept; no more AI calls are made." />}
        </div>
      )}
      {a.status === 'error' && <div className="banner error">This audit failed: {a.error}</div>}
      {a.status === 'stopped' && (
        <div className="banner audit-stopped" role="status">
          You stopped this audit{results.some((r) => r.status === 'done') ? '. The results finished before that are below.' : ' before any results were finished.'}
        </div>
      )}

      {a.summary && (
        <section className="audit-summary">
          <h3>{a.summary.headline}</h3>
          <p>{a.summary.overview}</p>
          {a.summary.priorities?.length > 0 && (
            <ol className="ar-list ar-recs">
              {a.summary.priorities.map((p, i) => (
                <li key={i}>
                  <span className="chip">{p.task}</span>
                  <span>
                    <strong>{p.action}</strong>
                    <span className="muted"> {p.why}</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      <div className="ar-cards">
        {results.map((r) => (
          <TaskResult key={r.key} r={r} open={open.has(r.key) || (results.length === 1 && !open.has(`!${r.key}`))} onToggle={() => toggle(results.length === 1 ? `!${r.key}` : r.key)} />
        ))}
      </div>
    </div>
  );
}

/**
 * The audit checklist for one brand: pick tasks, Generate, watch progress, read the text results; earlier audits below.
 * Team members only (the server refuses admins and checks the brand is theirs).
 */
export default function AuditPanel({ brand }) {
  const user = useUser();
  const showToast = useToast();
  const [data, setData] = useState(null); // { audits, catalogue }
  const [error, setError] = useState(null);
  const [picked, setPicked] = useState(() => new Set());
  const [url, setUrl] = useState(brand.website || '');
  const [competitors, setCompetitors] = useState('');
  const [formError, setFormError] = useState(null);
  const [starting, setStarting] = useState(false);
  const [current, setCurrent] = useState(null); // full audit being viewed
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const pollRef = useRef(null);

  const load = useCallback(async () => {
    const d = await auditsApi.list(brand.id);
    setData(d);
    return d;
  }, [brand.id]);

  const open = useCallback(async (id) => {
    try {
      const { audit } = await auditsApi.get(id);
      setCurrent(audit);
    } catch (e) {
      showToast(e.message, 'error');
    }
  }, [showToast]);

  useEffect(() => {
    let live = true;
    setData(null);
    setCurrent(null);
    setPicked(new Set());
    setUrl(brand.website || '');
    setCompetitors('');
    setFormError(null);
    auditsApi
      .list(brand.id)
      .then((d) => {
        if (!live) return;
        setData(d);
        const latest = d.audits[0];
        if (latest) auditsApi.get(latest.id).then(({ audit }) => live && setCurrent(audit)).catch(() => {});
      })
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [brand.id, brand.website]);

  // Poll while the audit being viewed is running.
  useEffect(() => {
    clearTimeout(pollRef.current);
    if (current?.status !== 'working') return;
    pollRef.current = setTimeout(async () => {
      try {
        const { audit } = await auditsApi.get(current.id);
        setCurrent(audit);
        if (audit.status !== 'working') load().catch(() => {});
      } catch {
        setCurrent((c) => ({ ...c })); // try again
      }
    }, 2500);
    return () => clearTimeout(pollRef.current);
  }, [current, load]);

  const stop = async (id) => {
    try {
      const { audit } = await auditsApi.stop(id);
      setCurrent(audit);
      load().catch(() => {});
      showToast('Audit stopped');
    } catch (e) {
      showToast(e.message, 'error');
    }
  };

  const tasks = data?.catalogue.tasks || [];
  const running = current?.status === 'working' || data?.audits.some((a) => a.status === 'working' && a.by?.id === user.id);
  const toggle = (k) =>
    setPicked((s) => {
      const n = new Set(s);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });

  const generate = async () => {
    setFormError(null);
    if (!picked.size) return setFormError({ message: 'Pick at least one task.' });
    setStarting(true);
    try {
      const { audit } = await auditsApi.start(brand.id, {
        tasks: [...picked],
        url: url.trim(),
        competitors: competitors.split(/[\s,]+/).filter(Boolean),
      });
      setCurrent(audit);
      setPicked(new Set());
      load().catch(() => {});
    } catch (e) {
      setFormError({ message: e.message, field: e.data?.field });
    } finally {
      setStarting(false);
    }
  };

  const total = current ? current.tasks.length : 0;

  return (
    <section className="card audit-card" aria-label={`Audit checklist for ${brand.name}`}>
      {error && <div className="banner error">Couldn’t load audits: {error}</div>}
      {!data && !error && <p className="muted">Loading…</p>}

      {data && (
        <>
          <div className="task-groups">
            {data.catalogue.categories.map((c) => (
              <div key={c.key} className="task-group">
                <h3 className="ar-label">{c.label}</h3>
                <div className="task-chips">
                  {tasks
                    .filter((t) => t.category === c.key)
                    .map((t) => {
                      const on = picked.has(t.key);
                      return (
                        <button key={t.key} type="button" className={`task-chip ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => toggle(t.key)} title={t.description} disabled={running || starting}>
                          <span className="task-box" aria-hidden>
                            {on && tick}
                          </span>
                          <span className="task-text">
                            <span className="task-name">{t.label}</span>
                            <span className="task-desc">{t.description}</span>
                          </span>
                        </button>
                      );
                    })}
                </div>
              </div>
            ))}
          </div>

          <div className="audit-inputs">
            <label className="audit-input">
              <span className="field-label">Website</span>
              <input className={`field ${formError?.field === 'url' ? 'has-error' : ''}`} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://brand.com" disabled={running || starting} />
            </label>
            {picked.has('competitor-analysis') && (
              <label className="audit-input">
                <span className="field-label">Competitor websites (up to 3, separated by commas)</span>
                <input className={`field ${formError?.field === 'competitors' ? 'has-error' : ''}`} value={competitors} onChange={(e) => setCompetitors(e.target.value)} placeholder="competitor-one.com, competitor-two.com" disabled={running || starting} />
              </label>
            )}
          </div>
          {picked.has('page-speed') && !data.catalogue.pagespeed && (
            <p className="banner small-banner">The server has no PageSpeed key yet, so Page speed may come back as “couldn’t measure” (Google’s shared allowance is usually used up). The Performance audit still uses our own measured timings.</p>
          )}

          <div className="audit-actions">
            <button className="btn btn-primary" onClick={generate} disabled={!picked.size || running || starting}>
              {starting ? <span className="spinner" aria-hidden /> : <span aria-hidden>✦</span>}
              {starting ? 'Starting…' : picked.size ? `Generate ${picked.size} ${picked.size === 1 ? 'result' : 'results'}` : 'Generate'}
            </button>
            {picked.size > 0 && !running && (
              <button className="btn btn-ghost btn-sm" onClick={() => setPicked(new Set())}>
                Clear
              </button>
            )}
            {running && <span className="muted small">An audit is running. You can pick new tasks when it finishes.</span>}
            {formError && (
              <span className="danger-text small" role="alert">
                {formError.message}
              </span>
            )}
          </div>

          {current && <AuditView audit={current} brandName={brand.name} total={total} onStop={current.status === 'working' && current.by?.id === user.id ? () => stop(current.id) : null} />}

          {data.audits.length > 0 && (
            <div className="audit-history">
              <h3 className="ar-label">Earlier audits</h3>
              <ul>
                {data.audits.map((a) => (
                  <li key={a.id} className={current?.id === a.id ? 'is-current' : ''}>
                    <button className="audit-hist-btn" onClick={() => open(a.id)}>
                      <Avatar user={a.by || { name: '?' }} size={26} />
                      <span className="audit-hist-text">
                        <span className="audit-hist-title">{a.headline || `${a.tasks.length} ${a.tasks.length === 1 ? 'task' : 'tasks'} · ${host(a.url)}`}</span>
                        <span className="muted small" title={fullDate(a.createdAt)}>
                          {when(a.createdAt)}
                          {a.by ? ` · ${a.by.name}` : ''} · {a.tasks.length} {a.tasks.length === 1 ? 'task' : 'tasks'}
                        </span>
                      </span>
                      {a.status === 'working' && <span className="pill pill-sm tone-amber">Running</span>}
                      {a.status === 'error' && <span className="pill pill-sm tone-red">Failed</span>}
                      {a.status === 'stopped' && <span className="pill pill-sm">Stopped</span>}
                    </button>
                    {a.by?.id === user.id && a.status !== 'working' && (
                      <button className="icon-btn sm" aria-label="Delete this audit" title="Delete" onClick={() => setConfirm(a)}>
                        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
                          <path d="M5 7h14M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {confirm && (
        <ConfirmDialog
          title="Delete this audit?"
          confirmLabel="Delete audit"
          busy={busy}
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            setBusy(true);
            try {
              await auditsApi.remove(confirm.id);
              if (current?.id === confirm.id) setCurrent(null);
              await load();
              setConfirm(null);
              showToast('Audit deleted');
            } catch (e) {
              showToast(e.message, 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          <p>The results of this audit will be removed for everyone on {brand.name}.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
