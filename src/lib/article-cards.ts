// Columns the article and review list cards show. List queries read these, not '*',
// so a list never carries columns the card doesn't use.
import { readingTime } from '@/lib/utils';

/**
 * News card fields. The reading time comes from the stored reading_minutes column (worked out in the database from the
 * article text), so a list never carries the article text itself.
 */
export const NEWS_CARD_COLS = 'id, slug, title, category, excerpt, hero_image, published_at, reading_minutes';

/** Review card fields (ReviewCard), with the set it reviews. */
export const REVIEW_CARD_COLS =
  'id, slug, title, rating, verdict, published_at, set:sets(name, image_url, rebrickable_id, set_number, theme)';

type NewsRow = {
  id: string; slug: string; title: string; category: string; excerpt: string;
  hero_image: string | null; published_at: string; content?: string | null; reading_minutes?: number | null;
};

/** Card shape for a list: the reading time is kept, the article text is not. */
export function toNewsCard({ content, reading_minutes, ...rest }: NewsRow) {
  const reading_time =
    reading_minutes != null ? `${reading_minutes} min read` : content ? readingTime(content) : null;
  return { ...rest, reading_time };
}
