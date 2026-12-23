import { cx } from '@/lib/cx.js';

/**
 * A clay card (styles.css .card). With a title, it gets the standard header row: the title on the left and
 * `actions` (buttons, a badge, a summary…) on the right.
 */
export default function Card({ title, actions, as: Tag = 'section', className, children, ...props }) {
  return (
    <Tag className={cx('card', className)} {...props}>
      {(title || actions) && (
        <div className="card-title-row">
          {title && <h2 className="card-title">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </Tag>
  );
}
