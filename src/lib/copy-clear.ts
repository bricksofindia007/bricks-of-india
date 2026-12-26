// Clears the shared copies of a page when an admin publishes it (24 Dec 2026). Runs through the Worker's own KV binding, which the
// site already holds; no new credential and no clearing script. The names are built exactly as the pages build them (copyName
// with the same key parts and arguments), so a cleared copy is the one the next request would read.
// Lists (1 hour) are not cleared: they expire within the hour on their own.
import { copyName, clearCopies } from './shared-copy';
import { siteKv } from './kv-list-cache';

/** The article copies (24 hours) a published path can have, by the key parts each page uses. */
async function namesForPath(path: string): Promise<string[]> {
  const m = /^\/(news|reviews|guides|blog|opinion|community|author)\/([^/?#]+)\/?$/.exec(path);
  if (!m) return [];
  const [, section, slug] = m;
  const byKind: Record<string, string[][]> = {
    news: [['news_article_page']],
    reviews: [['review_meta'], ['review_page']],
    guides: [['guide_meta_search'], ['guide_page']],
    blog: [['blog_post']],
    opinion: [['opinion_meta'], ['opinion_page']],
    community: [['spotlight_meta'], ['spotlight_page']],
    author: [['author']],
  };
  return Promise.all((byKind[section] ?? []).map((parts) => copyName(parts, [slug])));
}

/** Clears the article copies of one published path. A failure is logged and never fails the publish. */
export async function clearCopiesForPath(path: string): Promise<number> {
  try {
    const kv = await siteKv();
    if (!kv) return 0;
    const names = await namesForPath(path);
    return names.length ? await clearCopies(kv, names) : 0;
  } catch (e) {
    console.warn(`[copy-clear] could not clear copies: ${e instanceof Error ? e.message : String(e)}`);
    return 0;
  }
}
