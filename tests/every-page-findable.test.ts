import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// E1: every public page is reached from the menu, the footer, the home page, the Lab list or the sitemap.
// A route not in that set fails the test unless it is listed below with its reason. The list is the queue for E3 and E5.
const PRIVATE = ['/admin/pending', '/admin/pending/newsletter', '/admin/visitors']; // staff only, never linked
const SWITCHED_OFF = ['/account']; // sign-in is off until the owner switches it on
const QUEUE: Record<string, string> = {
  '/blog': 'to link from the Lab or the stories page (E3)',
  '/bot': 'to link from the Lab list (E3)',
  '/brickmas-bash': 'seasonal page, to link from the home page strip (E3)',
  '/ig': 'to link from the Lab list (E3)',
  '/lab/cmf-tracker': 'to link from the Lab list (E3)',
  '/legal/age-rule': 'to link from the footer legal list (E3)',
  '/legal/data-deletion': 'to link from the footer legal list (E3)',
  '/opinion': 'to link from the stories page (E3)',
  '/precision': 'to link from the Lab list (E3)',
};

function walk(d: string, out: string[] = []): string[] {
  if (!fs.existsSync(d)) return out;
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

describe('every public page is findable (E1)', () => {
  const root = process.cwd();
  const routes = walk(path.join(root, 'src/app'))
    .filter((f) => path.basename(f) === 'page.tsx')
    .map((f) => '/' + path.relative(path.join(root, 'src/app'), path.dirname(f)).split(path.sep).join('/'))
    .map((r) => (r === '/.' ? '/' : r))
    .filter((r) => r !== '/' && !r.includes('[') && !r.startsWith('/api'))
    .sort();
  const linkSources = [
    ...walk(path.join(root, 'src/components/layout')),
    ...walk(path.join(root, 'src/components/home')),
    path.join(root, 'src/lib/lab-tools.ts'),
    path.join(root, 'src/app/sitemap.ts'),
    path.join(root, 'src/app/page.tsx'),
    path.join(root, 'src/lib/home-copy.ts'),
    path.join(root, 'src/lib/today-strip.ts'),
  ].filter((f) => fs.existsSync(f));
  const text = linkSources.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  const linked = (r: string) => ['"', "'", '`'].some((q) => text.includes(`${q}${r}${q}`) || text.includes(`${q}${r}/`) || text.includes(`${r}?`));

  it('finds public pages at all', () => {
    expect(routes.length).toBeGreaterThan(30);
  });

  it('every page is linked, or is private, switched off, or in the queue with a reason', () => {
    const missing = routes.filter((r) => !linked(r) && !PRIVATE.includes(r) && !SWITCHED_OFF.includes(r) && !(r in QUEUE));
    expect(missing).toEqual([]);
  });

  it('the queue names only pages that really are unlinked (so it shrinks as E3 is done)', () => {
    const stale = Object.keys(QUEUE).filter((r) => linked(r));
    expect(stale).toEqual([]);
  });
});
