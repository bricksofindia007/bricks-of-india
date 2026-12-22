import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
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

  it('the page source contains the approved intro sentence exactly (D-2026-12-19-16)', () => {
    const source = readFileSync(path.join(ROOT, 'src', 'app', 'legal', 'page.tsx'), 'utf8');
    expect(source).toContain("Yes, even a LEGO site has fine print. Here's all of it, in one place.");
  });
});
