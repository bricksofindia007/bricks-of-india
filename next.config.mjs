import fs from 'node:fs';

/** @type {import('next').NextConfig} */
// Switch for the two duplicate-review redirects (order 0870). Off until the owner signs them off (G16). Read here because
// this file cannot import the TypeScript flags.
const REVIEW_DUPLICATE_REDIRECTS =
  JSON.parse(fs.readFileSync(new URL('./config/review-redirect-switch.json', import.meta.url), 'utf8')).review_duplicate_redirects === true;
// 2026-08-23: no-op comment, diagnostic commit testing whether Netlify's
// native git integration deploys independently of deploy.yml's netlify-cli
// step.
const nextConfig = {
  // No X-Powered-By header (3 Oct 2026): it only advertises the framework.
  poweredByHeader: false,
  // J-N1 (20 Dec 2026): on the no-storage build every route renders per request (layout.tsx calls unstable_noStore). Next then
  // streams the page's <title> and meta tags into the body after </head> for any browser-like user agent. Matching every user
  // agent here makes Next send the metadata inside the head, as it does on the static build. Page text is not changed.
  htmlLimitedBots: '.*',
  async redirects() {
    return [
      // The release calendar is now the upcoming sets page. Permanent: 308.
      { source: '/calendar', destination: '/upcoming-sets', permanent: true },
      // One Deals page (25 Dec 2026): the Lab deals address leads to /deals for good. The query stays.
      { source: '/lab/deals', destination: '/deals', permanent: true },
      // Old query-string theme addresses (?page=, ?sort=) redirect in src/middleware.ts, which drops the query.
      // #213 (Wave 1 PR-H, 2026-09-26): the heat map is hidden pending a
      // rebuild -- its figures were hardcoded, not live Trends data.
      // Temporary (307), not permanent: the URL comes back after the rebuild.
      // Page source kept, unrouted, at src/unrouted/lab-heat-map/.
      {
        source: '/lab/heat-map',
        destination: '/lab',
        permanent: false,
      },
      // Decision (c), order 1846 (later than decision 7): /shareables and every path under it redirect permanently to /lab
      // (308). The page file stays at src/app/shareables/page.tsx and is unreachable while this redirect is in place.
      {
        source: '/shareables',
        destination: '/lab',
        permanent: true,
      },
      {
        source: '/shareables/:path*',
        destination: '/lab',
        permanent: true,
      },
      {
        source: '/search',
        destination: '/compare',
        permanent: true,
      },
      // #422 (G16 merge of a true duplicate, signed off by Abhinav): the 22 Sep
      // 40900 reveal and the 28 Sep one are the same news; the 28 Sep page
      // survives (corrected) and the 22 Sep URL 308s to it. This must be live
      // BEFORE supabase/data-fixes/422-40900-merge.sql removes the old row.
      {
        source: '/news/lego-40900-scary-haunted-tree-gwp-revealed-halloween-2026',
        destination: '/news/lego-creator-40900-scary-haunted-tree-revealed-as-new-gift-w',
        permanent: true,
      },
      // 24 Oct 2026: a duplicate review of the same set. The page with the stronger content is the one kept (owner's
      // provisional choice). Shipped only after the impressions check (owner).
      ...(REVIEW_DUPLICATE_REDIRECTS ? [
      {
        source: '/reviews/lego-sagrada-famlia-21065-worth-76400-2',
        destination: '/reviews/lego-sagrada-famlia-21065-worth-76400',
        permanent: true,
      },
      {
        source: '/reviews/lego-ideas-21373-downton-abbey-worth-33600',
        destination: '/reviews/lego-ideas-21373-downton-abbey-worth-the-wait',
        permanent: true,
      },
      ] : []),
      // The duplicate John Deere 42157 review of 14 Oct is unpublished; its address goes to the kept review.
      {
        source: '/reviews/lego-john-deere-948l-ii-skidder-42157-worth-19999-2',
        destination: '/reviews/lego-john-deere-948l-ii-skidder-42157-worth-19999',
        permanent: true,
      },
      // Five duplicate review pairs. Each copy below is unpublished and forwards to the kept review.
      {
        source: '/reviews/lego-tower-bridge-21067-worth-10300',
        destination: '/reviews/lego-architecture-tower-bridge-21067-worth-29999',
        permanent: true,
      },
      {
        source: '/reviews/lego-don-donkey-kong-arcade-72051-worth-25700',
        destination: '/reviews/lego-donkey-kong-arcade-72051-worth-17999',
        permanent: true,
      },
      {
        source: '/reviews/lego-bmw-m3-e30-77263-worth-2900',
        destination: '/reviews/lego-bmw-m3-e30-77263-worth-2999',
        permanent: true,
      },
      {
        source: '/reviews/lego-77264-jaguar-f-type-project-7-land-rover-defender-class',
        destination: '/reviews/lego-77264-jaguar-project-7-land-rover-defender-worth-5999',
        permanent: true,
      },
      {
        source: '/reviews/lego-heartlake-city-grand-hotel-42704-worth-15999-2',
        destination: '/reviews/lego-heartlake-city-grand-hotel-42704-worth-15999',
        permanent: true,
      },
      // 24 Oct 2026: /themes/series-16-minifigures is a collectible minifig series, so it goes to Minifig HQ.
      {
        source: '/themes/series-16-minifigures',
        destination: '/minifig-hq',
        permanent: true,
      },
      // 3 Oct 2026: two removed articles about set 5986 that Google still lists
      // as 404. No article replaces them, so they go to the set's own page.
      {
        source: '/news/lego-amazon-ancient-ruins-5986-nostalgia-trip-or-wallet-drai',
        destination: '/sets/5986',
        permanent: true,
      },
      {
        source: '/news/lego-adventurers-amazon-ancient-ruins-5986-1-nostalgia-or-ov',
        destination: '/sets/5986',
        permanent: true,
      },
      // Nav & Content Overhaul, 2026-08-09 -- Blog/Opinion retired as
      // standalone sections; blog_posts rows migrated into guides (non-
      // Opinion categories) and news_articles (Opinion, category='Opinion').
      // Old page components deliberately left in place, unrouted, as a
      // rollback path (see CLAUDE.md-documented past-migration convention)
      // -- these redirects are what actually makes them unreachable.
      //
      // BUG FOUND + FIXED 2026-08-25 (BOI Fix Brief issue #75): the blanket
      // /blog/:slug -> /guides/:slug rule below never accounted for the
      // Opinion carve-out this same comment describes -- it sent all 12
      // real Opinion-category /blog/ URLs to a /guides/:slug destination
      // that was never created for them (they migrated to news_articles,
      // not guides). Confirmed live: /blog/lego-investment-india-2026 was
      // serving 308 -> /guides/lego-investment-india-2026 -> 404, a
      // redirect chain to a dead page, for all 12 since the 2026-08-09
      // migration. Next.js matches redirects in array order and stops at
      // the first match, so these 12 explicit overrides must stay ordered
      // before the generic /blog/:slug rule immediately below.
      {
        source: '/blog/afols-with-kids-sharing-bricks-sharing-pain',
        destination: '/news/afols-with-kids-sharing-bricks-sharing-pain',
        permanent: true,
      },
      {
        source: '/blog/certified-store-india-charges-too-much',
        destination: '/news/certified-store-india-charges-too-much',
        permanent: true,
      },
      {
        source: '/blog/is-lego-worth-price-india-2026',
        destination: '/news/is-lego-worth-price-india-2026',
        permanent: true,
      },
      {
        source: '/blog/lego-collections-sharing-with-kids-or-keeping-it-separate',
        destination: '/news/lego-collections-sharing-with-kids-or-keeping-it-separate',
        permanent: true,
      },
      {
        source: '/blog/lego-investment-india-2026',
        destination: '/news/lego-investment-india-2026',
        permanent: true,
      },
      {
        source: '/blog/lego-sets-destroy-wallet-2026',
        destination: '/news/lego-sets-destroy-wallet-2026',
        permanent: true,
      },
      {
        source: '/blog/lego-should-manufacture-in-india',
        destination: '/news/lego-should-manufacture-in-india',
        permanent: true,
      },
      {
        source: '/blog/lego-technic-vs-city-india',
        destination: '/news/lego-technic-vs-city-india',
        permanent: true,
      },
      {
        source: '/blog/star-wars-lego-will-bankrupt-you',
        destination: '/news/star-wars-lego-will-bankrupt-you',
        permanent: true,
      },
      {
        source: '/blog/this-cyberpunk-ronin-robot-cool-build-but-whats-its-story',
        destination: '/news/this-cyberpunk-ronin-robot-cool-build-but-whats-its-story',
        permanent: true,
      },
      {
        source: '/blog/why-indian-lego-prices-high-honest-truth',
        destination: '/news/why-indian-lego-prices-high-honest-truth',
        permanent: true,
      },
      {
        source: '/blog/:slug',
        destination: '/guides/:slug',
        permanent: true,
      },
      {
        source: '/blog',
        destination: '/guides',
        permanent: true,
      },
      {
        source: '/opinion/:slug',
        destination: '/news/:slug',
        permanent: true,
      },
      {
        source: '/opinion',
        destination: '/news',
        permanent: true,
      },
      // BOI Fix Brief issue #77 (2026-08-26) -- duplicate-review cleanup.
      // Two set/set pairs each had two live reviews; the weaker one of
      // each pair was removed from the `reviews` table (see fix log) and
      // needs a real redirect, not a dangling 404, since both had been
      // live and indexed for days-to-weeks before removal.
      {
        source: '/reviews/lego-collectible-minifigures-71053-shrek-series-smash-mouth-',
        destination: '/reviews/lego-shrek-collectable-minifigures-71053-a-fairy-tale-worth-',
        permanent: true,
      },
      {
        source: '/reviews/lego-sea-serpent-40912-worth',
        destination: '/reviews/lego-40912-sea-serpent-gwp-2026-worth-the-23300-price-tag',
        permanent: true,
      },
      {
        source: '/sets/page/1',
        destination: '/sets',
        permanent: true,
      },
      // Minifig HQ rebuild, 2026-08-11 -- CMF Tracker promoted from a
      // /lab tool to its own top-nav page. Old page component
      // deliberately left in place at src/app/lab/cmf-tracker/, unrouted
      // (this redirect takes priority over the route match) -- same
      // rollback-path convention as the Blog/Opinion retirement above.
      {
        source: '/lab/cmf-tracker',
        destination: '/minifig-hq',
        permanent: true,
      },
      // Duplicate-article cleanup, 2026-07-08 (VERDICT-RULE-01 / duplicate_title
      // backlog) -- these 5 news_articles rows were deleted as duplicates.
      // Selection rule: real image beats fallback image regardless of slug
      // naming; if tied, earliest published_at wins.
      {
        source: '/news/lego-darth-vader-bust-75439-worth-5499',
        destination: '/news/lego-darth-vader-bust-75439-worth-5499-2',
        permanent: true,
      },
      {
        source: '/news/lego-dinosaur-fossils-triceratops-77985-worth-10999-2',
        destination: '/news/lego-dinosaur-fossils-triceratops-77985-worth-10999',
        permanent: true,
      },
      {
        source: '/news/build-your-own-mtron-mobile-moon-base-with-free-instructions',
        destination: '/news/build-your-own-mtron-mobile-moon-base-for-free-no-set-number',
        permanent: true,
      },
      {
        source: '/news/build-your-own-mtron-moon-base-with-free-instructions',
        destination: '/news/build-your-own-mtron-mobile-moon-base-for-free-no-set-number',
        permanent: true,
      },
      {
        source: '/news/free-mtron-mobile-moon-base-moc-build-your-own-retro-rover-n',
        destination: '/news/build-your-own-mtron-mobile-moon-base-for-free-no-set-number',
        permanent: true,
      },
      {
        source: '/news/weapon-wednesday-lego-miniweapons-turn-instagram-into-a-ritu',
        destination: '/news/weapon-wednesday-tiny-lego-weapons-knolling-rituals-what-ind',
        permanent: true,
      },
      {
        source: '/news/weapon-wednesday-and-lego-rituals-what-indian-fans-need-to-k',
        destination: '/news/weapon-wednesday-tiny-lego-weapons-knolling-rituals-what-ind',
        permanent: true,
      },
      {
        source: '/news/weapon-wednesday-tiny-lego-weapons-find-a-home',
        destination: '/news/weapon-wednesday-tiny-lego-weapons-knolling-rituals-what-ind',
        permanent: true,
      },
      {
        source: '/news/lego-sega-genesis-mini-console-3500-or-a-painful-surprise',
        destination: '/news/lego-sega-genesis-mini-console-3500-or-a-wallet-meltdown',
        permanent: true,
      },
      // §2b duplicate-article cleanup, 2026-07-09 -- 6 more groups found via
      // publish-date + content comparison (not just shared image), same
      // selection rule as above. Plus one missing redirect for a duplicate
      // resolved in an earlier session but never given a redirect (Ideas
      // 21365 -- confirmed 404ing until this entry).
      {
        source: '/news/lego-ideas-21365-love-birds-seeing-the-birds-for-the-tree-wo',
        destination: '/news/lego-ideas-21365-love-birds-cute-but-does-it-make-sense-for-',
        permanent: true,
      },
      {
        source: '/news/lego-technic-42228-mclaren-f1-team-mcl39-review-too-many-car',
        destination: '/news/lego-technic-42228-mclaren-f1-team-mcl39-worth-24999',
        permanent: true,
      },
      {
        source: '/news/lego-megatron-brickheadz-your-wallet-is-safe-for-now',
        destination: '/news/lego-megatron-brickheadz-a-tiny-transformer-for-your-shelf-n',
        permanent: true,
      },
      {
        source: '/news/lego-porco-rosso-beach-hideout-moc-a-dream-build-for-your-wa',
        destination: '/news/porco-rosso-beach-hideout-fan-build-is-it-worth-the-indian-w',
        permanent: true,
      },
      {
        source: '/news/porco-rossos-hideout-your-wallet-needs-this-miyazaki-lego-bu',
        destination: '/news/porco-rosso-beach-hideout-fan-build-is-it-worth-the-indian-w',
        permanent: true,
      },
      {
        source: '/news/lego-11380-road-bike-a-2-foot-bicycle-that-costs-12400',
        destination: '/news/big-bike-energy-lego-set-11380-road-bike-rolls-in',
        permanent: true,
      },
      // Found 2026-07-09 during a user-requested re-verification: the
      // original §2b search only ever matched slugs containing "11380",
      // so this 5th Road Bike article (no "11380" in its slug, set_number
      // never linked) was missed entirely and never evaluated. It's a
      // genuine duplicate of the-lego-road-bike-11380-worth-your-emi-in-
      // india -- both are pre-launch teasers for set 11380, published 10
      // minutes apart on 2026-05-09. Wrong image (Brickset's auto-generated
      // article-OG-image proxy, not a real product photo) beats the
      // survivor's real Rebrickable product image regardless of timing.
      {
        source: '/news/lego-icons-road-bike-rolls-into-india-a-17500-test-of-patien',
        destination: '/news/the-lego-road-bike-11380-worth-your-emi-in-india',
        permanent: true,
      },
      {
        source: '/news/woah-an-alternate-bossks-houndstooth-from-the-ucs-sailbarge-',
        destination: '/news/bossks-houndstooth-from-jabbas-sailbarge-set-75397-gets-a-cr',
        permanent: true,
      },
      // Issue #128, 2026-09-18: live slug collision between reviews and
      // news_articles -- both /reviews/lego-the-endurance-10335-worth-22899
      // and /news/lego-the-endurance-10335-worth-22899 were serving real,
      // distinct, self-canonicalizing 200s for the same set. Reviews kept
      // as authoritative (structured verdict/rating, the site's dedicated
      // buying-decision content type); news_articles row left dormant, not
      // deleted, per this file's own established rollback convention.
      {
        source: '/news/lego-the-endurance-10335-worth-22899',
        destination: '/reviews/lego-the-endurance-10335-worth-22899',
        permanent: true,
      },
      // Wave 1 item 9, 2026-09-26: two sets each had an old RADAR review that
      // said IMPORT ONLY and a newer retailer-sourced review (WAIT, in stock).
      // The newer review is authoritative; the old rows were exported to
      // boi-db-backups/2026-09-26-item9/ and deleted after this redirect
      // deployed (same procedure as #169).
      {
        source: '/reviews/lego-jaguar-e-type-11381-worth-19200',
        destination: '/reviews/lego-jaguar-e-type-11381-worth-21400',
        permanent: true,
      },
      {
        source: '/reviews/lego-boba-fett-75455-worth-21800',
        destination: '/reviews/lego-boba-fett-75455-worth-17999',
        permanent: true,
      },
    ];
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'cdn.rebrickable.com' },
      { protocol: 'https', hostname: 'rebrickable.com' },
      { protocol: 'https', hostname: 'www.lego.com' },
      { protocol: 'https', hostname: 'm.media-amazon.com' },
      { protocol: 'https', hostname: '*.supabase.co' },
      { protocol: 'https', hostname: 'img.youtube.com' },
      { protocol: 'https', hostname: 'jaysbrickblog.com' },
      { protocol: 'https', hostname: 'bricknerd.com' },
      { protocol: 'https', hostname: 'www.brothers-brick.com' },
      { protocol: 'https', hostname: 'newelementary.com' },
    ],
  },
  async headers() {
    // Revalidate audit (P10, scripts/ci/revalidate-audit.mjs): with
    // REVALIDATE_AUDIT=1 the fixed Cache-Control hints below are dropped, so a
    // response carries Next's own s-maxage = the route's EFFECTIVE revalidate
    // (the lowest of its segment config and every data read in the render).
    // Never set in production.
    const audit = process.env.REVALIDATE_AUDIT === '1';
    const rules = [
      // Security headers — all routes
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          // HTTPS for one year. No includeSubDomains or preload until every subdomain is confirmed
          // HTTPS (preload is hard to undo). No full URLs leaked to other sites; browser features the
          // site never uses switched off.
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()' },
          // Enforced (order 54). 'unsafe-inline' stays in script-src only because the GA snippet in src/app/layout.tsx is an
          // inline script; moving it to a nonce or hash is the next step (GEO-AUDIT-FIX-01). frame-src is the two YouTube
          // hosts used by the video embeds; everything else is closed.
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://*.googletagmanager.com https://www.google-analytics.com",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' https://fonts.gstatic.com",
              "img-src 'self' data: https:",
              "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com",
              "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'",
              "frame-ancestors 'none'",
            ].join('; '),
          },
        ],
      },
      // Admin — noindex + no-cache (defence in depth: robots.ts is politeness, header is enforcement)
      {
        source: '/admin/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, private' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive, nosnippet' },
        ],
      },
      // API routes — noindex
      {
        source: '/api/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
      // Legacy pending path — noindex (robots.txt no longer lists it; the header is what keeps it out of search)
      {
        source: '/pending/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive, nosnippet' },
        ],
      },
      // Cache hints below are aligned with each route's real ISR interval
      // (2026-09-26): a hint shorter than the page's revalidate only makes
      // downstream caches re-ask for a page that cannot have changed yet.
      // Set detail — 24h (SET_PAGE_REVALIDATE_SECONDS, src/app/sets/[slug]), 1d stale
      {
        source: '/sets/:slug',
        headers: [
          { key: 'Cache-Control', value: 'public, s-maxage=86400, stale-while-revalidate=86400' },
        ],
      },
      // Set pagination — 24h (prices via unstable_cache READ_REVALIDATE_SECONDS), 1d stale
      {
        source: '/sets/page/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, s-maxage=86400, stale-while-revalidate=86400' },
        ],
      },
      // /lab index — 24h fresh, 1d stale
      {
        source: '/lab',
        headers: [
          { key: 'Cache-Control', value: 'public, s-maxage=86400, stale-while-revalidate=86400' },
        ],
      },
      // Lab tool pages — 24h fresh, 1d stale
      {
        source: '/lab/:path+',
        headers: [
          { key: 'Cache-Control', value: 'public, s-maxage=86400, stale-while-revalidate=86400' },
        ],
      },
      // Content listing pages — 24h fresh, 1d stale
      {
        source: '/(news|blog|reviews)',
        headers: [
          { key: 'Cache-Control', value: 'public, s-maxage=86400, stale-while-revalidate=86400' },
        ],
      },
      // Content detail pages — 24h (their ISR revalidate), 1d stale
      {
        source: '/(news|blog|reviews)/:path+',
        headers: [
          { key: 'Cache-Control', value: 'public, s-maxage=86400, stale-while-revalidate=86400' },
        ],
      },
      // Sitemap — 1d (its revalidate, operator decision 2026-09-26)
      {
        source: '/sitemap.xml',
        headers: [
          { key: 'Cache-Control', value: 'public, s-maxage=86400' },
        ],
      },
    ];
    // Staging only (BOI_STAGING=1): nothing on the staging site is indexed, whatever its address.
    if (process.env.BOI_STAGING === '1') {
      rules.push({ source: '/(.*)', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] });
    }
    return audit
      ? rules.map((r) => ({ ...r, headers: r.headers.filter((h) => h.key !== 'Cache-Control') })).filter((r) => r.headers.length)
      : rules;
  },
};

export default nextConfig;
