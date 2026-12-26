'use client';

// Shows the share control on a registered page only. Unregistered pages (the Lab hub, /lab/cmf-tracker) get nothing.

import type { CSSProperties } from 'react';
import { usePathname } from 'next/navigation';
import { targetForPath } from '@/lib/share';
import { ShareControl } from '@/components/share/ShareControl';

// The share control takes the page's own content column, with the same space below as the wishlist page (32 px).
// Measured at 1280 px: the biryani tool's column is 768 px, centred; the Which-set column is 620 px, centred; the other
// tools and Minifig HQ run in a 56 px inset from each window edge (the header and card rows).
// Each column is the tool's own width, narrowed on a phone to the tool's own side space (16 px or 24 px).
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

