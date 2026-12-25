import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// Every public page is reached from the menu, the footer, the home page, the Lab list or the sitemap.
// A page that is not reached must be private, switched off by its flag, leading elsewhere by a redirect, or on its own list with a reason.
import { FEATURE_FLAGS } from '../src/lib/feature-flags';

const PRIVATE = ['/admin/pending', '/admin/pending/newsletter', '/admin/visitors', '/admin/clear-page']; // staff only, never linked
const SWITCHED_OFF = ['/account']; // sign-in is off until the owner switches it on
// Pages whose own switch decides whether a visitor can reach them. The footer shows the link only when the switch is on.
const FLAGGED: Record<string, boolean> = {
  '/legal/age-rule': FEATURE_FLAGS.ageRulePage,
  '/legal/data-deletion': FEATURE_FLAGS.dataDeletionPage,
};
// Addresses that lead elsewhere: next.config.mjs sends a visitor on. The test reads the redirects from that file.
const LEADS_ELSEWHERE = ['/opinion', '/blog', '/lab/cmf-tracker'];
// Pages a visitor does not need to find from the menu, with the reason.
const OWN_LIST: Record<string, string> = {
  '/bot': "the bot's own identity page: reached from the bot, not a place to browse",
  '/ig': 'the destination of the Instagram bio link: not indexed, so no menu link',
  '/precision': "the clinic's standee landing page: it belongs to the clinic",
  '/brickmas-bash': 'seasonal, in the page list for Google; the sale ends 27 Dec 2026',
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

  it('every page is linked, private, switched off by its flag, leads elsewhere, or on its own list with a reason', () => {
    const exempt = (r: string) => PRIVATE.includes(r) || SWITCHED_OFF.includes(r) || (r in FLAGGED && !FLAGGED[r]) || LEADS_ELSEWHERE.includes(r) || r in OWN_LIST;
    const missing = routes.filter((r) => !linked(r) && !exempt(r));
    expect(missing).toEqual([]);
  });

  it('the switched-off pages are exactly the ones whose flag is off', () => {
    const off = routes.filter((r) => r in FLAGGED && !FLAGGED[r]);
    expect(off).toEqual(Object.keys(FLAGGED).filter((r) => !FLAGGED[r]));
  });

  it('a page with its own switch is linked from the footer only inside that switch', () => {
    const footer = fs.readFileSync(path.join(root, 'src/components/layout/Footer.tsx'), 'utf8');
    for (const [route, flag] of [['/legal/age-rule', 'ageRulePage'], ['/legal/data-deletion', 'dataDeletionPage']] as const) {
      expect(footer).toMatch(new RegExp(`FEATURE_FLAGS\\.${flag}\\s*\\?[^\\n]*${route.replace(/\//g, '\\/')}`));
    }
  });

  it('each address that leads elsewhere has a redirect in next.config.mjs (a removed redirect fails here)', () => {
    const config = fs.readFileSync(path.join(root, 'next.config.mjs'), 'utf8');
    for (const r of LEADS_ELSEWHERE) {
      expect(config, r).toMatch(new RegExp(`source:\\s*'${r.replace(/\//g, '\\/')}',`));
    }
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
