// The home page's shared copy (23 Dec 2026): reviews, news, guides, featured videos, the video strip and the four
// counts, one copy of one hour (LIST_CLOCKS.home), the same clock as /news and /reviews. The deal sets stay on their own
// copy (getDeals). A read error stores nothing: the copy is then rebuilt on the next render, and this render still shows
// what could be read, as before.
import { cachedValue, LIST_CLOCKS } from '@/lib/kv-list-cache';
import { supabaseRead as supabase, createServerClient } from '@/lib/supabase';
import { NEWS_CARD_COLS, REVIEW_CARD_COLS, toNewsCard } from '@/lib/article-cards';
import { readStripVideos } from '@/lib/youtube-strip-videos';
import { readingTime } from '@/lib/utils';

export type StripVideo = {
  id: string;
  external_id: string | null;
  url: string;
  title: string;
  source_name: string;
  published_at: string | null;
};

export type HomeGuide = {
  slug: string;
  title: string;
  category: string;
  excerpt: string;
  reading_time: string | undefined;
  hero_image: string | null;
  published_at: string;
};

export type HomeCopy = {
  reviews: any[];
  news: any[];
  guides: HomeGuide[];
  featuredVideos: any[];
  stripVideos: StripVideo[];
  setsCount: number;
  newsCount: number;
  reviewsCount: number;
  cmfCount: number | null;
};

/**
 * A guide card's reading time: the same words-per-minute text the card showed when it read the full text, computed here
 * from the text (the stored read_time_minutes is empty on most guides, so it is not used). Undefined when there is no text.
 */
export function guideReadingTime(content: string | null | undefined): string | undefined {
  return content ? readingTime(content) : undefined;
}

export function guideCardFromRow(g: any): HomeGuide {
  return {
    slug: g.slug,
    title: g.title,
    category: g.category ?? 'Guide',
    excerpt: g.excerpt ?? '',
    reading_time: guideReadingTime(g.content),
    hero_image: g.featured_image_url ?? null,
    published_at: g.published_at,
  };
}

const EMPTY: HomeCopy = {
  reviews: [], news: [], guides: [], featuredVideos: [], stripVideos: [], setsCount: 0, newsCount: 0, reviewsCount: 0, cmfCount: null,
};

/** Reads the copy from the database. `storable` is false after any read error, so nothing partial is stored. */
export async function loadHomeCopy(): Promise<{ value: HomeCopy; storable: boolean }> {
  const [reviewsRes, newsRes, guidesRes, featuredRes, setsCountRes, newsCountRes, reviewsCountRes, cmfCountRes] = await Promise.allSettled([
    supabase.from('reviews').select(REVIEW_CARD_COLS).not('published_at', 'is', null).order('published_at', { ascending: false }).limit(3),
    supabase.from('news_articles').select(NEWS_CARD_COLS).eq('not_listed', false).order('published_at', { ascending: false }).limit(3),
    // The guide card's reading time is computed from the text here, so the text is read (the card gets only the time).
    supabase.from('guides').select('slug, title, category, excerpt, content, featured_image_url, published_at').order('published_at', { ascending: false }).limit(3),
    supabase.from('featured_videos').select('youtube_video_id, title').eq('is_active', true).order('display_order', { ascending: true }).limit(3),
    supabase.from('sets').select('*', { count: 'exact', head: true }),
    supabase.from('news_articles').select('id', { count: 'exact', head: true }).eq('not_listed', false),
    supabase.from('reviews').select('id', { count: 'exact', head: true }),
    // #379: same table /minifig-hq renders (every cmf_figures row).
    supabase.from('cmf_figures').select('*', { count: 'exact', head: true }),
  ]);

  let stripFailed = false;
  let stripVideos: StripVideo[] = [];
  try {
    const sb = createServerClient();
    ({ videos: stripVideos } = await readStripVideos(async (from, to) =>
      sb.from('raw_signals')
        .select('id, external_id, url, title, source_name, published_at')
        .eq('source_type', 'youtube')
        .eq('source_name', 'Bricks of India')
        .not('external_id', 'is', null)
        .order('published_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to)));
  } catch (e) {
    stripFailed = true;
    console.error('[youtube-strip] read failed:', (e as Error).message);
  }

  const settled = [reviewsRes, newsRes, guidesRes, featuredRes, setsCountRes, newsCountRes, reviewsCountRes, cmfCountRes];
  const failed = stripFailed || settled.some((r) => r.status === 'rejected' || (r.status === 'fulfilled' && !!(r.value as any).error));

  const value: HomeCopy = {
    reviews: reviewsRes.status === 'fulfilled' ? (reviewsRes.value.data || []) : [],
    news: newsRes.status === 'fulfilled' ? ((newsRes.value.data as any[]) || []).map(toNewsCard) : [],
    guides: guidesRes.status === 'fulfilled' ? ((guidesRes.value as any).data || []).map(guideCardFromRow) : [],
    featuredVideos: featuredRes.status === 'fulfilled' ? ((featuredRes.value as any).data || []) : [],
    stripVideos,
    setsCount: setsCountRes.status === 'fulfilled' ? (setsCountRes.value.count ?? 0) : 0,
    newsCount: newsCountRes.status === 'fulfilled' ? (newsCountRes.value.count ?? 0) : 0,
    reviewsCount: reviewsCountRes.status === 'fulfilled' ? (reviewsCountRes.value.count ?? 0) : 0,
    // #379: live CMF figure count; null (tile hidden) if the read fails -- never a hardcoded number.
    cmfCount: cmfCountRes.status === 'fulfilled' && !cmfCountRes.value.error && cmfCountRes.value.count != null ? cmfCountRes.value.count : null,
  };
  return { value, storable: !failed };
}

/** The home copy, from the shared copy when it is fresh. A failure here shows the empty copy, never an error page. */
export async function getHomeCopy(): Promise<HomeCopy> {
  try {
    return await cachedValue('home', LIST_CLOCKS.home, loadHomeCopy);
  } catch (e) {
    console.error('[home] copy failed:', (e as Error).message);
    return EMPTY;
  }
}
