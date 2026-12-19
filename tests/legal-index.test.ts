import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { LEGAL_LINKS } from '@/lib/legal-links';

const ROOT = process.cwd();

// Each link on the /legal index must point at a page that exists in the app folder.
function pageFileFor(href: string): string {
  return path.join(ROOT, 'src', 'app', ...href.split('/').filter(Boolean), 'page.tsx');
}

describe('/legal index', () => {
  it('links the seven existing legal pages', () => {
    expect(LEGAL_LINKS.map((l) => l.href).sort()).toEqual([
      '/legal/affiliate-disclosure',
      '/legal/age-rule',
      '/legal/data-deletion',
      '/legal/disclaimer',
      '/legal/privacy',
      '/legal/terms',
      '/review-policy',
    ]);
  });

  it('every link has a page file behind it', () => {
    for (const link of LEGAL_LINKS) {
      expect(existsSync(pageFileFor(link.href)), link.href).toBe(true);
    }
  });
});
