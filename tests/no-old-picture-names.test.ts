import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// The old picture addresses are kept only where they are read (the visitor helper maps the old fallback to the new one).
// No page, component or library names them anywhere else.
const ROOT = process.cwd();
const OLD = ['/mascots/both-figs-about.jpg', '/mascots/both-figs-celebrate.png', '/mascots/both-figs-hero.jpg', '/fallback-hero.png', '/assets/og-image.jpg'];
const ALLOWED = new Set(['src/lib/visitor-pictures.ts', 'tests/no-old-picture-names.test.ts', 'tests/visitor-pictures-figures.test.ts']);

function walk(d: string, out: string[] = []): string[] {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx?|mjs|js|css)$/.test(f)) out.push(p);
  }
  return out;
}

describe('no page names an old picture file', () => {
  it('the src folder names none of the old addresses outside the one place that reads them', () => {
    const hits: string[] = [];
    for (const f of walk(path.join(ROOT, 'src'))) {
      const rel = path.relative(ROOT, f).split(path.sep).join('/');
      if (ALLOWED.has(rel)) continue;
      const text = fs.readFileSync(f, 'utf8');
      for (const o of OLD) if (text.includes(o)) hits.push(`${rel}: ${o}`);
    }
    expect(hits).toEqual([]);
  });

  it('the old files stay where they are, so old shares and old stored addresses still open', () => {
    for (const f of ['public/fallback-hero.png', 'public/mascots/both-figs-about.jpg', 'public/mascots/both-figs-celebrate.png', 'public/assets/og-image.jpg']) {
      expect(fs.existsSync(path.join(ROOT, f)), f).toBe(true);
    }
  });
});
