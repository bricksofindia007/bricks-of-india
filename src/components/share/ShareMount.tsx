'use client';

// Shows the share control on a registered page only. Unregistered pages (the Lab hub, /lab/cmf-tracker) get nothing.

import type { CSSProperties } from 'react';
import { usePathname } from 'next/navigation';
import { targetForPath } from '@/lib/share';
import { ShareControl } from '@/components/share/ShareControl';

// The share control sits in each tool's own column, with the same space below as the wishlist page.
const COLUMN_BY_PATH: Record<string, CSSProperties> = {
  '/lab/biryani-index': { width: 'min(768px, 100%)', padding: '0 16px', boxSizing: 'border-box', margin: '0 auto' },
  '/lab/which-set': { width: 'min(620px, calc(100% - 48px))', margin: '0 auto' },
};
const INSET: CSSProperties = { padding: '0 56px' };

export function ShareMount() {
  const pathname = usePathname();
  const target = targetForPath(pathname);
  if (!target) return null;
  const column = COLUMN_BY_PATH[pathname] ?? INSET;
  return (
    <div style={{ ...column, paddingBottom: 32 }}>
      <ShareControl target={target} />
    </div>
  );
}

