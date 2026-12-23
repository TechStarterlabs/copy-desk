import { cx } from '@/lib/cx.js';

/**
 * A full-width message box (styles.css .banner).
 *   tone  'error' (red) or nothing (neutral note)
 *   as    the element to render ('div' by default; 'p' for a paragraph of help text)
 * Errors get role="alert" so screen readers announce them.
 */
export default function Banner({ tone, as: Tag = 'div', className, children, ...props }) {
  return (
    <Tag className={cx('banner', tone, className)} role={tone === 'error' ? 'alert' : undefined} {...props}>
      {children}
    </Tag>
  );
}
