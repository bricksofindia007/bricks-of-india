// The guide page takes the search title and description when the guide has them (draft three, point 6 of the order).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(`${process.cwd()}/${p}`, 'utf8');

describe('guide page search fields', () => {
  const src = read('src/app/guides/[slug]/page.tsx');
  it('the meta loader reads the search fields and has a new stored-copy name', () => {
    expect(src).toContain("select('title, excerpt, featured_image_url, seo_title, seo_description')");
    expect(src).toContain("['guide_meta_search']");
  });
  it('the page title and description take the search fields when filled, else title and excerpt', () => {
    expect(src).toContain('const pageTitle = guide.seo_title || guide.title;');
    expect(src).toContain('description: guide.seo_description || guide.excerpt ||');
  });
  it('copy-clear names the new stored copy', () => {
    expect(read('src/lib/copy-clear.ts')).toContain("guides: [['guide_meta_search'], ['guide_page']]");
  });
});
