import { keepEnabled } from '@/lib/store-filter';
import { requireEnabledStoreIds } from '@/lib/stores';
import { MetadataRoute } from 'next';
import { createServerClient } from '@/lib/supabase';
import { slugify } from '@/lib/utils';
import { THEMES } from '@/lib/brand';
import { SITE_URL } from '@/lib/metadata';
import { hasIndianPrice } from '@/lib/indexing-price';
import { themeIsThin } from '@/lib/theme-metadata';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { STORIES, storyPath } from '@/content/brick-stories';
import { cachedList, readAllRows, LIST_CLOCKS } from '@/lib/kv-list-cache';
import { readStorePriceRows } from '@/lib/price-index';

// Real bug, found in a Netlify credit-usage audit (2026-08-14): this route
// had no revalidate export at all, so it was purely build-time static --
// the only way it could ever pick up a newly-added set/guide/news/review
// was a full site rebuild (see the "Daily Cron Rebuild" investigation).
// The dynamic-rendering fixes in #30/#31 didn't touch this file at all; it
// was static before them and stays static after -- ISR here is additive,
// not a side effect of that work.
//
// 24h chosen from real evidence, not copied from /deals's 6h by
// assumption: content that actually changes this sitemap's set of URLs
// updates on a WEEKLY cadence, not continuously --
// .github/workflows/sync-catalogue.yml (new sets) runs Sunday 02:00 UTC,
// generate-guide-weekly.yml (new guides) runs Thursday 04:20 UTC. Queried
// live: real growth.sets insert timestamps land in weekly bursts exactly
// matching the Sunday sync (2026-08-09, -08-02, -07-26, -07-19, all ~7
// days apart -- 26 to 251 new rows per burst, zero on the days between).
// 24h keeps the sitemap within at most one day of whatever a given week's
// ingestion added, without revalidating far more often than the
// underlying data ever actually changes.
export const revalidate = 86400;
// Supabase reads here expire DAILY via per-read `next.revalidate` (86400,
// matching the segment revalidate above; operator decision 2026-09-26 --
// only the price/content routes go hourly),
// NOT fetchCache='default-cache', which cached them until the next deploy.

type Db = ReturnType<typeof createServerClient>;

/** Keeps only sets with a store price above zero (E6). Reads the prices in pages. Used only when sitemapPricedOnly is on. */
export async function pricedOnly<T extends { set_number: string }>(supabase: Db, sets: T[]): Promise<T[]> {
  // the priced sets come from the shared price list (store_prices, one copy; a read error throws, nothing is listed).
  void supabase;
  const pricedSets = new Set<string>();
  const enabled = await requireEnabledStoreIds();
  const rows = (await readStorePriceRows()).filter((r) => (r.price_inr ?? 0) > 0);
  for (const r of keepEnabled(rows, enabled)) if (hasIndianPrice([r.price_inr])) pricedSets.add(r.set_id);
  return sets.filter((s) => pricedSets.has(s.set_number));
}

type SitemapSet = { set_number: string; name: string; updated_at: string; index_tier: string };

/** Every listed set, read a page at a time. Throws on any read error, so a partial list is never listed or stored. */
async function readSitemapSets(): Promise<SitemapSet[]> {
  const supabase = createServerClient({ revalidate: 86400 }); // the sitemap's own cadence, as its page read
  return readAllRows<SitemapSet>((from, to) =>
    supabase
      .from('sets')
      .select('set_number, name, updated_at, index_tier')
      .neq('index_tier', 'tier3')
      .eq('noindex_override', false)
      .order('year', { ascending: false })
      .order('set_number', { ascending: true })
      .range(from, to));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = SITE_URL; // the build's own address: production in production, the staging address in staging
  const supabase = createServerClient({ revalidate: 86400 });

  const staticPages = [
    // Brick-Mas Bash: listed only while its switch is on.
    ...(FEATURE_FLAGS.brickmasBashPage ? [{ url: `${base}/brickmas-bash`, priority: 0.8 }] : []),
    ...(FEATURE_FLAGS.brickStories ? [{ url: `${base}/brick-stories`, priority: 0.8 }] : []),
    // A7 (1 Oct 2026): the homepage exactly as Google inspects it ("https://bricksofindia.com/"),
    // which Search Console reported as having no referring sitemap.
    { url: `${base}/`, priority: 1.0 },
    { url: `${base}/sets`, priority: 0.9 },
    { url: `${base}/deals`, priority: 0.9 },
    { url: `${base}/upcoming-sets`, priority: 0.8 },
    { url: `${base}/reviews`, priority: 0.8 },
    { url: `${base}/news`, priority: 0.8 },
    { url: `${base}/lab`, priority: 0.8 },
    { url: `${base}/lab/biryani-index`, priority: 0.7 },
    { url: `${base}/lab/which-set`, priority: 0.7 },
    { url: `${base}/lab/budget-calculator`, priority: 0.7 },
    { url: `${base}/lab/retiring-soon`, priority: 0.7 },
    { url: `${base}/lab/price-drops`, priority: 0.7 },
    { url: `${base}/minifig-hq`, priority: 0.8 }, // graduated to a top-nav page, 2026-08-11 — no longer a /lab tool
    { url: `${base}/compare`, priority: 0.9 },
    { url: `${base}/themes`, priority: 0.8 },
    { url: `${base}/guides`, priority: 0.8 },
    { url: `${base}/community`, priority: 0.8 },
    { url: `${base}/about`, priority: 0.6 },
    { url: `${base}/contact`, priority: 0.5 },
    { url: `${base}/bot`, priority: 0.3 }, // FP5.10: who our price bot is
    { url: `${base}/legal/disclaimer`, priority: 0.3 },
    { url: `${base}/legal/affiliate-disclosure`, priority: 0.3 },
    { url: `${base}/legal/privacy`, priority: 0.3 },
    { url: `${base}/legal/terms`, priority: 0.3 },
    { url: `${base}/corrections`, priority: 0.4 },
    { url: `${base}/review-policy`, priority: 0.4 },
    ...THEMES.filter((t) => !themeIsThin(t.slug)).map((t) => ({ url: `${base}/themes/${t.slug}`, priority: 0.7 })),
  ].map((p) => ({
    url: p.url,
    // No date: a fixed page or theme page has no true change date here (a date of today would be false every day).
    changeFrequency: 'daily' as const,
    priority: p.priority,
  }));

  // Dynamic set pages — paginate to bypass PostgREST 1000-row cap.
  // GSC-01 Part A: Tier 3 (noindex candidates -- merch/parts/exclusives,
  // not real LEGO sets) is excluded from the sitemap entirely rather than
  // included with a low priority -- a noindexed page listed in a sitemap
  // sends Google a mixed signal. Tier 1 (recent + priced + core-retail
  // theme) gets priority 0.8, matching this file's existing top-level
  // section priority; Tier 2 (everything else that isn't excluded) gets
  // 0.5 -- lower than Tier 1 but still above the lowest static pages
  // (/legal/* at 0.3), since Tier 2 still includes plenty of real,
  // legitimately older sets.
  //
  // noindex_override (2026-08-29): same "don't list a noindexed page"
  // reasoning as the tier3 exclusion above, for the separate tier2/
  // year<2020/zero-price-history-ever cutoff -- see
  // src/app/sets/[slug]/page.tsx's generateMetadata for the matching
  // robots-meta side of this, and migration
  // 20260829010000_tier2_stale_noindex_override.sql for why this is its
  // own column rather than a index_tier='tier3' reclassification.
  // the set list is one shared KV copy, refreshed every 24 h (LIST_CLOCKS.sitemapSets). A failed read throws.
  const allSets = await cachedList('sitemap-sets', LIST_CLOCKS.sitemapSets, readSitemapSets);
  // E6, behind FEATURE_FLAGS.unpricedSetsHidden (off): when on, only sets with a store price above zero are listed.
  // When off (live behaviour) every set is listed and the prices are not read.
  const listed = FEATURE_FLAGS.unpricedSetsHidden ? await pricedOnly(supabase, allSets) : allSets;
  // A1: set numbers containing "-" resolve to their own page again (src/lib/set-slug.ts), so all are listed.
  const setPages = listed.map((s) => ({
    url: `${base}/sets/${s.set_number}-${slugify(s.name)}`,
    lastModified: new Date(s.updated_at),
    changeFrequency: 'daily' as const,
    priority: s.index_tier === 'tier1' ? 0.8 : 0.5,
  }));

  // blog_posts is now dormant (Nav & Content Overhaul, 2026-08-09) — every
  // row was copied into guides or news_articles, and /blog + /opinion now
  // 301 to their new homes. Deliberately NOT sitemapped from here anymore:
  // listing a URL that permanently redirects is the exact "Page with
  // redirect" GSC issue this project already fixed once (see §GSC-02). The
  // migrated content is sitemapped below via guidePages/newsPages instead.

  // #446: published rows only -- this client is the service role (bypasses RLS), so filter here the
  // same way anon's "published read" policy does, or a future-dated row would be sitemapped and 404.
  const publishedBy = new Date().toISOString();

  // News articles
  // Read a page at a time: a request returns at most 1,000 rows (24 Dec 2026).
  const news = await readAllRows<any>((from, to) => supabase.from('news_articles').select('slug, published_at')
    .eq('not_listed', false)
    .not('published_at', 'is', null).lte('published_at', publishedBy).order('slug', { ascending: true }).range(from, to));
  const newsPages = (news || []).map((n: any) => ({
    url: `${base}/news/${n.slug}`,
    lastModified: new Date(n.published_at),
    changeFrequency: 'weekly' as const,
    priority: 0.7,
  }));

  // Reviews
  const reviews = await readAllRows<any>((from, to) => supabase.from('reviews').select('slug, published_at, updated_at')
    .not('published_at', 'is', null).lte('published_at', publishedBy).order('slug', { ascending: true }).range(from, to));
  const reviewPages = (reviews || []).map((r: any) => ({
    url: `${base}/reviews/${r.slug}`,
    // The later of published and corrected: a correction is a change a visitor or Google should see.
    lastModified: new Date(Math.max(Date.parse(r.published_at), Date.parse(r.updated_at ?? r.published_at))),
    changeFrequency: 'weekly' as const,
    priority: 0.7,
  }));

  // Guides
  const { data: guides } = await supabase.from('guides').select('slug, updated_at')
    .not('published_at', 'is', null).lte('published_at', publishedBy);
  const guidePages = (guides || []).map((g: any) => ({
    url: `${base}/guides/${g.slug}`,
    lastModified: new Date(g.updated_at),
    changeFrequency: 'weekly' as const,
    priority: 0.8,
  }));

  // Opinion no longer has a dedicated section or listing page — pieces
  // publish into news_articles (category='Opinion') and are already
  // included via newsPages above.

  // Community spotlights
  const { data: spotlights } = await supabase
    .from('community_spotlights')
    .select('slug, published_at')
    .eq('published', true);
  const communityPages = (spotlights || []).map((s: any) => ({
    url: `${base}/community/${s.slug}`,
    lastModified: new Date(s.published_at),
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }));

  // Brick Stories: from the code, no database read. Listed only while the section is on.
  const storyPages = (FEATURE_FLAGS.brickStories ? STORIES : []).map((s) => ({
    url: `${base}${storyPath(s.slug)}`,
    ...(s.publishedOn && { lastModified: new Date(s.publishedOn) }),
    changeFrequency: 'monthly' as const,
    priority: 0.8,
  }));

  return [...staticPages, ...storyPages, ...setPages, ...newsPages, ...reviewPages, ...guidePages, ...communityPages];
}
