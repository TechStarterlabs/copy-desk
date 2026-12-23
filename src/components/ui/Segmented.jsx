import { cx } from '@/lib/cx.js';

/**
 * A row of mutually exclusive buttons (copy-desk.css .segmented).
 *   options  [{ value, label, title? }]
 *   mode     'radio' (a form choice, the default) | 'tabs' (switches what is shown, e.g. a filter)
 * Label it with aria-labelledby (radio, usually a Field's labelId) or aria-label.
 */
export default function Segmented({ options, value, onChange, mode = 'radio', className, ...aria }) {
  const tabs = mode === 'tabs';
  return (
    <div className={cx('segmented', className)} role={tabs ? 'tablist' : 'radiogroup'} {...aria}>
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          role={tabs ? 'tab' : 'radio'}
          {...(tabs ? { 'aria-selected': value === o.value } : { 'aria-checked': value === o.value })}
          className={value === o.value ? 'active' : ''}
          onClick={() => onChange(o.value)}
          title={o.title}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
