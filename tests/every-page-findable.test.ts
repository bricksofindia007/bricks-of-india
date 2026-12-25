import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// Every public page is reached from the menu, the footer, the home page, the Lab list or the sitemap.
// A route not in that set fails the test unless it is listed below with its reason. The list is what is still to be linked.
const PRIVATE = ['/admin/pending', '/admin/pending/newsletter', '/admin/visitors']; // staff only, never linked
const SWITCHED_OFF = ['/account']; // sign-in is off until the owner switches it on
// Pages a visitor does not need to find from the menu, with the reason (moved here from the queue, 25 Dec 2026).
const OWN_LIST: Record<string, string> = {
  '/bot': "the bot's own identity page: reached from the bot, not a place to browse",
  '/blog': 'a legacy listing with a loading heading: owner decides to retire it or link it',
  '/ig': 'the destination of the Instagram bio link: not indexed, so no menu link',
  '/precision': "the clinic's standee landing page: it belongs to the clinic",
};
// Still to link (the words exist in the page; the link is not built yet).
const QUEUE: Record<string, string> = {
  '/brickmas-bash': 'seasonal page, to link from the home page strip (E3); the sale ends 27 Dec 2026',
  '/opinion': 'the menu and footer say "Opinion" but link to the news filter; owner chooses which one (E3)',
  '/lab/cmf-tracker': 'in the Lab list it would be a share target, and the share test says it is not; owner chooses (E3)',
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

describe('every public page is findable', () => {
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
    const missing = routes.filter((r) => !linked(r) && !PRIVATE.includes(r) && !SWITCHED_OFF.includes(r) && !(r in QUEUE) && !(r in OWN_LIST));
    expect(missing).toEqual([]);
  });

  it('the queue names only pages that really are unlinked (so it shrinks as links are added)', () => {
    const stale = Object.keys(QUEUE).filter((r) => linked(r));
    expect(stale).toEqual([]);
  });
});

describe('one main area per page', () => {
  it('no page sets its own main: the root layout gives each page its one main', () => {
    const root = process.cwd();
    const pages = walk(path.join(root, 'src/app')).filter((f) => path.basename(f) === 'page.tsx');
    const withMain = pages.filter((f) => /<main\b/.test(fs.readFileSync(f, 'utf8')));
    expect(withMain.map((f) => path.relative(root, f))).toEqual([]);
    expect((fs.readFileSync(path.join(root, 'src/app/layout.tsx'), 'utf8').match(/<main\b/g) || []).length).toBe(1);
  });
});
