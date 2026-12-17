// Relative time, as in the CRO Audit sidebar.
export const when = (iso) => {
  if (!iso) return 'never';
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} d ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};
export const fullDate = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');

export const STATUSES = ['active', 'fulfilled', 'rejected'];
export const STATUS = {
  active: { label: 'Active', tone: 'tone-green', hint: 'Being worked on' },
  fulfilled: { label: 'Fulfilled', tone: 'tone-ink', hint: 'Project delivered' },
  rejected: { label: 'Rejected', tone: 'tone-red', hint: 'Not going ahead' },
};

export const initials = (name, email) =>
  (name || email || '?')
    .split(/[\s@._-]+/)
    .map((s) => s.replace(/^[^\p{L}\p{N}]+/u, '')) // "(system)" → "system", so "Tech (system)" → "TS"
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('');
