// The author page title carries the brand suffix once (built with buildMetadata, as the guide pages are).
import { describe, it, expect, vi } from 'vitest';

const state = vi.hoisted(() => ({
  row: { slug: 'ci-fixture', name: 'CI fixture author', role: 'Fixture', bio: 'CI fixture bio.', published: true } as Record<string, unknown> | null,
}));

vi.mock('@/lib/supabase', () => {
  // The author page reads through the read-only client (supabaseRead), as the news page does.
  const client = {
    from: () => ({
      select() { return this; },
      eq() { return this; },
      maybeSingle: async () => ({ data: state.row, error: null }),
    }),
  };
  return { supabaseRead: client, createServerClient: () => client };
});

// The copy store needs Next's runtime; these tests read the title only, so the store is passed through.
vi.mock('@/lib/no-storage-render', async (importOriginal) => ({ ...(await importOriginal<object>()), storedCache: (fn: unknown) => fn }));

import { generateMetadata } from '../src/app/author/[slug]/page';

const brand = (s: string) => s.split('Bricks of India').length - 1;

describe('author page title', () => {
  it('the title has the brand suffix once (the Open Graph title too)', async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ slug: 'ci-fixture' }) });
    expect(meta.title).toBe('CI fixture author, Fixture');
    expect(brand(String(meta.title))).toBe(0); // the layout template adds the brand, once
    expect(brand(String(meta.openGraph?.title))).toBe(1);
    expect(String(meta.openGraph?.title)).toBe('CI fixture author, Fixture | Bricks of India');
  });

  it('an unpublished or missing author gets the not-found title and is not indexed', async () => {
    state.row = { slug: 'x', name: 'Hidden', role: 'Founder', bio: null, published: false };
    const meta = await generateMetadata({ params: Promise.resolve({ slug: 'x' }) });
    expect(meta.title).toBe('Author Not Found');
    expect(meta.robots).toEqual({ index: false, follow: false });
  });
});
