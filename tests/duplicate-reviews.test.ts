import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

// The two duplicate reviews are unpublished, redirected to the kept pages,
// and the kept Downton page's title changes. Read from the files; no database.
const sql = fs.readFileSync(new URL('../supabase/data-fixes/1040-duplicate-reviews.sql', import.meta.url), 'utf8');
const cfg = fs.readFileSync(new URL('../next.config.mjs', import.meta.url), 'utf8');
const sw = JSON.parse(fs.readFileSync(new URL('../config/review-redirect-switch.json', import.meta.url), 'utf8'));

describe('duplicate review fix', () => {
  it('unpublishes exactly the two duplicates, keeping the rows', () => {
    expect(sql).toMatch(/SET\s+published_at = NULL/);
    expect(sql).toMatch(/'lego-sagrada-famlia-21065-worth-76400-2', 'lego-ideas-21373-downton-abbey-worth-33600'/);
    expect(sql).not.toMatch(/DELETE/i);
  });

  it('changes the kept Downton title and seo_title only, guarded by the old text', () => {
    expect(sql).toContain("title = 'LEGO Ideas 21373 Downton Abbey: Worth It?'");
    expect(sql).toContain("AND title = 'LEGO Ideas 21373 Downton Abbey: Worth the Wait?'");
  });

  it('has the expect-before and expect-after checks and the backup table', () => {
    expect(sql).toMatch(/boi:expect-before select count\(\*\).*= 3$/m);
    expect(sql).toMatch(/boi:expect-after select count\(\*\).*= 3$/m);
    expect(sql).toMatch(/boi:backup-tables public\.reviews/);
  });
});

describe('duplicate review redirects', () => {
  it('the switch is on', () => {
    expect(sw.review_duplicate_redirects).toBe(true);
  });

  it('the Sagrada duplicate goes to its kept page', () => {
    expect(cfg).toContain("source: '/reviews/lego-sagrada-famlia-21065-worth-76400-2',\n        destination: '/reviews/lego-sagrada-famlia-21065-worth-76400',");
  });

  it('the Downton duplicate (-33600) goes to the kept page (-the-wait), not the other way round', () => {
    expect(cfg).toContain("source: '/reviews/lego-ideas-21373-downton-abbey-worth-33600',\n        destination: '/reviews/lego-ideas-21373-downton-abbey-worth-the-wait',");
    expect(cfg).not.toContain("source: '/reviews/lego-ideas-21373-downton-abbey-worth-the-wait'");
  });
});

describe('unpublished reviews are left out of listings', () => {
  it('the list, the home page and the review page filter on published_at', () => {
    for (const f of ['src/app/reviews/page.tsx', 'src/lib/home-copy.ts', 'src/app/reviews/[slug]/page.tsx']) {
      expect(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'), f).toContain(".not('published_at', 'is', null)");
    }
  });
});
