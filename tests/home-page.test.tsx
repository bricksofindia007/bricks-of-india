// The home page, header and footer: what must always be there, and what they may not do.
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync, statSync, readdirSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { THEMES } from '@/lib/brand';
import { LAB_TOOLS } from '@/lib/lab-tools';
import { FEATURE_FLAGS } from '@/lib/feature-flags';

let path = '/';
vi.mock('next/navigation', () => ({ usePathname: () => path, useRouter: () => ({ push: () => {} }) }));

const src = (f: string) => readFileSync(f, 'utf8');
const hrefs = (html: string) => new Set([...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]));
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');

describe('header', () => {
  let html = '';
  beforeAll(async () => { const { Navbar } = await import('@/components/layout/Navbar'); html = renderToStaticMarkup(<Navbar />); });
  it('has every section, the tagline and both channels in the page source, closed lists included', () => {
    const h = hrefs(html);
    for (const p of ['/', '/deals', '/sets', '/themes', '/upcoming-sets', '/minifig-hq', '/reviews', '/guides', '/news', '/news?category=Opinion', '/lab', '/about', '/wishlist', '/contact',
      'https://www.youtube.com/@BricksofIndia', 'https://www.instagram.com/bricksofindia/']) expect(h.has(p), p).toBe(true);
    if (FEATURE_FLAGS.brickStories) expect(h.has('/brick-stories')).toBe(true);
    for (const t of LAB_TOOLS) if (t.status === 'live' && t.href) expect(h.has(t.href), t.href).toBe(true);
    expect(text(html)).toContain('Every Brick Tells a Story');
  });
  it('shows no way to sign in while accounts are off', () => {
    if (!(FEATURE_FLAGS.accountsEnabled && FEATURE_FLAGS.signInByEmail)) expect(html).not.toContain('Sign in');
  });
  it('every other page has the search button; the home page has its own search box', async () => {
    const { Navbar } = await import('@/components/layout/Navbar');
    expect(hrefs(html).has('/search')).toBe(false);
    path = '/deals';
    expect(hrefs(renderToStaticMarkup(<Navbar />)).has('/search')).toBe(true);
    path = '/';
  });
  it('the number of saved sets makes no request and is not in the page source', () => {
    expect(src('src/components/layout/WishlistButton.tsx')).not.toMatch(/fetch\(|document\.cookie/);
    expect(text(html)).not.toMatch(/My Wishlist \d/);
  });
});

describe('footer', () => {
  it('has every group, the legal pages and the legal lines', async () => {
    const { Footer } = await import('@/components/layout/Footer');
    const html = renderToStaticMarkup(<Footer />);
    const h = hrefs(html);
    for (const p of ['/deals', '/sets', '/themes', '/upcoming-sets', '/compare', '/reviews', '/guides', '/news', '/news?category=Opinion', '/lab', '/minifig-hq', '/community', '/about', '/contact',
      '/corrections', '/review-policy', '/wishlist', '/legal/privacy', '/legal/terms', '/legal/affiliate-disclosure', '/legal/disclaimer']) expect(h.has(p), p).toBe(true);
    for (const l of ['Every Brick Tells a Story', "India's first LEGO® price comparison", 'Where Everything Is Awesome, Except Financial Advice',
      '© 2026 Bricks of India. Built with LEGO® passion in Mumbai.', 'LEGO® is a trademark of the LEGO Group. This site is not affiliated with or endorsed by the LEGO Group.']) expect(text(html)).toContain(l);
  });
});

describe('home page', () => {
  const page = src('src/app/page.tsx');
  const all = [page, ...readdirSync('src/components/home').map((f) => src(`src/components/home/${f}`)), src('src/components/ui/NewsletterSignup.tsx')].join('\n').replace(/&apos;/g, "'").replace(/\s+/g, ' ');
  it('keeps one H1 with the same words, and every line of its own', () => {
    expect(page.match(/<h1/g)).toHaveLength(1);
    for (const l of ["India's first LEGO® price comparison", 'Every set. Every store.', 'Find the cheapest price in India', "Type a set name or number. We'll find it across multiple websites. We never sleep. Unlike your wallet.",
      'Prices may vary. Always verify on store website before purchase.', 'Search by name or set number... go on then.', 'Today in LEGO India', 'Latest deals', 'Browse by theme', "whatever destroys your wallet, we've got it.",
      'Latest reviews', 'Honest. Opinionated. Wallet-aware.', 'Latest news', 'Latest guides', 'Buying guides, how-tos, and LEGO wisdom.', 'Watch before you buy',
      'Set reviews, unboxings, and honest opinions on LEGO in India. No fluff. Just bricks.', 'set photos, building updates, and unhinged LEGO opinions at 2am.', "Where we overthink LEGO so you don't have to.",
      "Get India's best LEGO deals", 'Delivered before your wallet finds out. No spam. Unsubscribe anytime.', "We don't sell data. We barely have time for our own wallets."]) expect(all, l).toContain(l);
    expect(page).toContain('<ToycraDiscountBanner variant="full" />');
  });
  it('links to every theme', () => {
    expect(page).toContain('THEMES.map(');
    expect(page).toContain('href={`/themes/${t.slug}`}');
    expect(THEMES.length).toBeGreaterThanOrEqual(29);
  });
  it('the day\'s deal is never a fixed set and goes when its price is no longer fresh', () => {
    expect(page).toContain('<FreshOnly scrapedAt={dealSummaries.get(todayPick.set_id)?.best_scraped_at}>');
    expect(page).not.toMatch(/\/sets\/\d/);
  });
  it('a review card shows the verdict of the review itself, and nothing where there is none', async () => {
    const { HomeReads } = await import('@/components/home/HomeReads');
    const review = (verdict: string | null, rating: number | null) => ({ slug: 'a', title: 'A review', verdict, rating, published_at: '2026-12-17T00:00:00Z' });
    const show = (verdict: string | null, rating: number | null) => text(renderToStaticMarkup(<HomeReads copy={{ reviews: [review(verdict, rating)], news: [], guides: [], newsCount: 0 } as never} />));
    expect(show('BUY NOW', 4)).toContain('4 out of 5 · Recommended · ');
    for (const v of ['AVOID', 'SKIP']) expect(show(v, 2)).toContain('2 out of 5 · Skip It · ');
    expect(show('IMPORT ONLY', null)).toContain('Import Only · ');
    expect(show('IMPORT ONLY', null)).not.toContain('out of 5');
    for (const v of ['WAIT', null]) expect(show(v, 3)).not.toMatch(/Recommended|Buy it|Skip It/i);
  });
  it('the four Lab tools exist', () => {
    for (const [, id] of page.matchAll(/id: '([a-z-]+)', color/g)) expect(LAB_TOOLS.some((t) => t.id === id && t.href), id).toBe(true);
  });
  it('its pictures are light', () => {
    for (const f of readdirSync('public/home')) {
      const kb = statSync(`public/home/${f}`).size / 1024;
      expect(kb, f).toBeLessThan(/banner-(1200|1536)/.test(f) ? 200 : /banner/.test(f) ? 90 : 40);
    }
  });
});
