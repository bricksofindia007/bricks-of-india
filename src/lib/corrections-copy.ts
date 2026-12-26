// The corrections page's list, computed once and kept as one shared copy for 24 hours (23 Dec 2026).
// Server only. Reads the title and the correction notes of every news article, review and guide; never the article text is kept.
import { createServerClient } from '@/lib/supabase';
import { extractCorrections, STORE_RENAME_NOTE } from '@/lib/corrections';
import { cachedValueRenewable, HOUR_MS, siteKv, type KvLike } from '@/lib/kv-list-cache';

export type Row = { date: string; text: string; href: string; title: string };
const SOURCES = [
  { table: 'news_articles', path: '/news' },
  { table: 'reviews', path: '/reviews' },
  { table: 'guides', path: '/guides' },
] as const;

export type Computed = { rows: Row[]; renameCount: number; renameDate: string | null };

/** One shared copy of the computed result, for 24 hours. A read error is an error: nothing is stored, and the page fails. */
export const CORRECTIONS_COPY_MS = 24 * HOUR_MS;
export const CORRECTIONS_COPY_NAME = 'corrections';

/** Reads every news article, review and guide and computes the list. Throws on any read error, so nothing partial is stored. */
export async function computeCorrections(sb: ReturnType<typeof createServerClient>): Promise<Computed> {
  const rows: Row[] = [];
  let renameCount = 0, renameDate: string | null = null;
  for (const { table, path } of SOURCES) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(table).select('slug, title, content').range(from, from + 999);
      if (error) throw new Error(`corrections: ${table} read failed: ${error.message}`);
      if (!data) throw new Error(`corrections: ${table} read returned no data`);
      for (const r of data as { slug: string; title: string; content: string | null }[]) {
        for (const n of extractCorrections(r.content)) {
          if (STORE_RENAME_NOTE.test(n.text)) {
            renameCount++;
            if (renameDate === null || n.date > (renameDate as string)) renameDate = n.date;
            continue;
          }
          rows.push({ ...n, href: `${path}/${r.slug}`, title: r.title });
        }
      }
      if (data.length < 1000) break;
    }
  }
  rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.title.localeCompare(b.title)));
  return { rows, renameCount, renameDate };
}

/**
 * The fingerprint of the sources: a row count and the newest change time of each table. Read before a full read;
 * unchanged, the stored copy is renewed instead of read again. A failed read throws.
 */
export async function correctionsFingerprint(sb: ReturnType<typeof createServerClient>): Promise<string> {
  const parts: string[] = [];
  for (const { table, col } of FINGERPRINT_COLUMNS) {
    const { count, error } = await sb.from(table).select('slug', { count: 'exact', head: true });
    if (error) throw new Error(`corrections: ${table} count failed: ${error.message}`);
    const { data, error: newestError } = await sb.from(table).select(col).order(col, { ascending: false }).limit(1);
    if (newestError) throw new Error(`corrections: ${table} newest failed: ${newestError.message}`);
    const newest = (data?.[0] as Record<string, string | null> | undefined)?.[col] ?? '';
    parts.push(`${table}:${count ?? 0}:${newest}`);
  }
  return parts.join('|');
}
const FINGERPRINT_COLUMNS = [
  { table: 'news_articles', col: 'published_at' },
  { table: 'reviews', col: 'updated_at' },
  { table: 'guides', col: 'updated_at' },
] as const;

/** The computed result through one shared copy: a fresh copy means no database read; an unchanged one is renewed (not re-read). */
export function correctionsThroughCopy(kv: KvLike | null, sb: ReturnType<typeof createServerClient>): Promise<Computed> {
  return cachedValueRenewable<Computed>(kv, CORRECTIONS_COPY_NAME, CORRECTIONS_COPY_MS, () => correctionsFingerprint(sb), async () => ({
    value: await computeCorrections(sb),
    storable: true,
  }));
}

export async function loadCorrections(): Promise<Computed> {
  return cachedValueRenewable<Computed>(await siteKv(), CORRECTIONS_COPY_NAME, CORRECTIONS_COPY_MS,
    () => correctionsFingerprint(createServerClient({ revalidate: 86400 })),
    async () => ({ value: await computeCorrections(createServerClient({ revalidate: 86400 })), storable: true }));
}

