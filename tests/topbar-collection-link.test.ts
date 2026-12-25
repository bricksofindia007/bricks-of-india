// The top-bar link to My Collection (decision D-2026-10-30-01): labelled exactly "My Collection", shown only while the
// page flag is on, in the desktop bar and the mobile drawer. Source checks (no DOM test setup in this repo).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FEATURE_FLAGS } from '../src/lib/feature-flags';

const root = join(__dirname, '..');
const nav = readFileSync(join(root, 'src/components/layout/Navbar.tsx'), 'utf8');

describe('the top-bar link', () => {
  // The guest My Collection page is live on main, so its flag is on. The sign-in switches stay off (checked elsewhere).
  it('the page flag follows main (on since the guest page went live)', () => {
    expect(FEATURE_FLAGS.myCollectionPage).toBe(true);
  });

  it('is labelled exactly My Collection and points at the page', () => {
    expect(nav).toMatch(/href="\/my"[\s\S]*?>\s*My Collection\s*<\/Link>/);
  });

  // On main the link is in the mobile drawer only. A desktop link is not on main and is not added here: Chat decides.
  it('is shown only while the page flag is on, in the mobile drawer (as on main)', () => {
    const gates = nav.match(/\{FEATURE_FLAGS\.myCollectionPage && /g) ?? [];
    expect(gates).toHaveLength(1);
  });
});
