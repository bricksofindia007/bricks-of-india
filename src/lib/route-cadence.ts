// Intended revalidate for EVERY app route (P10 item 1). scripts/ci/revalidate-audit.ts
// compares each route's EFFECTIVE revalidate -- the lowest of its segment config
// and every data read in a render -- with the value here and fails CI on any
// difference. Found 29 Sep: a 1 h store-registry read (getStores) had silently
// made every /sets/ page regenerate hourly instead of every 6 h.
//
//   number     ISR seconds (must equal a cadence constant)
//   STATIC     built once per deploy, never revalidated (pages with no data reads)
//   DYNAMIC    rendered per request (searchParams, auth, route handlers)
//   {priced, unpriced}  /sets/[slug]: 6 h with offers, 72 h without (FP1.6 §2)
import { READ_REVALIDATE_SECONDS, SET_PAGE_REVALIDATE_SECONDS, UNPRICED_SET_REVALIDATE_SECONDS } from './price-freshness';

export const STATIC = 'static' as const;
export const DYNAMIC = 'dynamic' as const;
export const SITEMAP_REVALIDATE_SECONDS = 86400;
/** Pages that show a shared list (home, reviews, opinion, author news): the list's own hourly clock, so the page is never older than its list (order 89 amendment 2, 2(d)). */
export const LIST_PAGE_REVALIDATE_SECONDS = 3600;
/** Publish class (5 minutes): the Brick-Mas Bash prices refresh quickly (D-2026-12-20-05). Matches its page segment. */
export const PUBLISH_REVALIDATE_SECONDS = 300;
/** Theme pages list sets with prices and deal badges: the price cadence (6 h). */
export const THEME_PAGE_REVALIDATE_SECONDS = SET_PAGE_REVALIDATE_SECONDS;

export type Cadence = number | typeof STATIC | typeof DYNAMIC | { priced: number; unpriced: number };

export const ROUTE_CADENCE: Record<string, Cadence> = {
  '/': LIST_PAGE_REVALIDATE_SECONDS,
  '/_not-found': STATIC,
  '/about': STATIC,
  '/bot': STATIC,
  '/brick-stories': STATIC,
  '/brick-stories/[slug]': STATIC,
  // The upcoming sets page refreshes by itself every hour (its export is a literal 3600).
  '/upcoming-sets': 3600,
  '/contact': STATIC,
  '/lab': STATIC,
  '/lab/biryani-index': STATIC,
  '/legal': STATIC,
  '/legal/affiliate-disclosure': STATIC,
  '/legal/disclaimer': STATIC,
  '/legal/privacy': STATIC,
  '/legal/age-rule': STATIC,
  '/legal/data-deletion': STATIC,
  '/review-policy': STATIC,
  '/legal/terms': STATIC,
  '/precision': STATIC,
  '/shareables': STATIC,
  '/themes': STATIC,
  '/sitemap.xml': SITEMAP_REVALIDATE_SECONDS,

  // listings and tools that read the database: hourly
  '/deals': READ_REVALIDATE_SECONDS,
  '/brickmas-bash': PUBLISH_REVALIDATE_SECONDS,
  '/corrections': READ_REVALIDATE_SECONDS,
  '/lab/cmf-tracker': READ_REVALIDATE_SECONDS,
  '/lab/retiring-soon': READ_REVALIDATE_SECONDS,
  '/lab/which-set': READ_REVALIDATE_SECONDS,
  '/minifig-hq': READ_REVALIDATE_SECONDS,
  '/reviews': LIST_PAGE_REVALIDATE_SECONDS,
  '/opinion': LIST_PAGE_REVALIDATE_SECONDS,
  '/community': READ_REVALIDATE_SECONDS,

  // detail pages
  '/sets/[slug]': { priced: SET_PAGE_REVALIDATE_SECONDS, unpriced: UNPRICED_SET_REVALIDATE_SECONDS },
  // Theme pages: page one and /page/[n] are static on the price cadence; sorted views are per request (noindex).
  '/themes/[theme]': THEME_PAGE_REVALIDATE_SECONDS,
  '/themes/[theme]/page/[page]': THEME_PAGE_REVALIDATE_SECONDS,
  '/themes/[theme]/sort/[sort]': DYNAMIC,
  '/themes/[theme]/sort/[sort]/page/[page]': DYNAMIC,
  '/news/[slug]': READ_REVALIDATE_SECONDS,
  '/reviews/[slug]': READ_REVALIDATE_SECONDS,
  '/guides/[slug]': READ_REVALIDATE_SECONDS,
  '/author/[slug]': LIST_PAGE_REVALIDATE_SECONDS,
  // retired: next.config.mjs 301s every /blog/:slug before the page is reached
  '/blog/[slug]': DYNAMIC,
  '/community/[slug]': READ_REVALIDATE_SECONDS,

  // per-request by design (searchParams filters / pagination, auth, handlers)
  '/admin/pending': DYNAMIC,
  '/admin/pending/growth/[[...path]]': DYNAMIC,
  '/admin/pending/newsletter': DYNAMIC,
  '/admin/visitors': DYNAMIC,
  '/admin/clear-page': DYNAMIC,
  // Short links: a 302, never cached.
  '/v/[n]': DYNAMIC,
  '/q/[n]': DYNAMIC,
  '/api/img': DYNAMIC,
  '/api/saved-sets': DYNAMIC,
  '/api/newsletter/unsubscribe': DYNAMIC,
  '/api/last-seen-prices': DYNAMIC,
  '/my': STATIC,
  '/api/sets/search': DYNAMIC,
  // Guest wishlist (order 1800). /wishlist/[sets] exports revalidate 3600 (src/app/wishlist/[sets]/page.tsx:18).
  // /wishlist has no revalidate export and reads no data, so it is built once per deploy.
  // /api/guest-wishlist reads searchParams per request (src/app/api/guest-wishlist/route.ts:13); its s-maxage
  // (route.ts:19) is a response header for the edge, not ISR, so the registry value is DYNAMIC.
  '/wishlist': STATIC,
  '/wishlist/[sets]': 3600,
  '/api/guest-wishlist': DYNAMIC,
  // /api/cmf-figures reads the ids in its query string per request (a visitor's saved list; never kept in a copy).
  '/api/cmf-figures': DYNAMIC,
  '/blog': DYNAMIC,
  '/brick-rush': DYNAMIC, // sale-hub short URL: a route handler that redirects to the article
  '/compare': DYNAMIC,
  '/guides': DYNAMIC,
  '/ig': READ_REVALIDATE_SECONDS,
  '/lab/budget-calculator': DYNAMIC,
  '/lab/price-drops': DYNAMIC,
  '/news': DYNAMIC,
  '/opinion/[slug]': DYNAMIC,
  '/sets': DYNAMIC,
  '/sets/page/[page]': DYNAMIC,
  // Sign-in and account routes (25 Oct 2026). The two pages are client-only UI (no cookie or search-param reads), so static. The rest are route handlers, rendered per request.
  '/account': STATIC,
  '/account/delete/confirm': DYNAMIC,
  '/account/delete/request': DYNAMIC,
  '/auth': STATIC,
  '/auth/code': DYNAMIC,
  '/auth/google/callback': DYNAMIC,
  '/auth/google/start': DYNAMIC,
  '/auth/verify': DYNAMIC,
};
