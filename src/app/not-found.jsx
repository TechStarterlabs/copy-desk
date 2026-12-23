import Link from 'next/link';
import { buttonClass, EmptyState } from '@/components/ui';

export default function NotFound() {
  return (
    <EmptyState title="This page doesn’t exist" action={<Link className={buttonClass({ variant: 'primary' })} href="/brands">Go to Brands</Link>}>
      The link may be old, or the page was removed.
    </EmptyState>
  );
}
