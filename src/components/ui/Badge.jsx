import { cx } from '@/lib/cx.js';

/**
 * A pill-shaped label (styles.css .pill).
 *   tone  'green' | 'red' | 'amber' | 'slate' | 'ink' (or nothing for neutral)
 *   size  'md' | 'sm'
 * Every other prop (title, role…) goes to the <span>.
 */
export default function Badge({ tone, size = 'md', className, children, ...props }) {
  return (
    <span className={cx('pill', size === 'sm' && 'pill-sm', tone && `tone-${tone}`, className)} {...props}>
      {children}
    </span>
  );
}
