// The YouTube strip's read (CF-28). The strip shows STRIP_VIDEO_COUNT videos, one per external_id, newest first. It used
// to read 50 rows for that. This reads a page of STRIP_VIDEO_COUNT rows at a time and stops as soon as the strip is full,
// so a typical render reads 5 rows. It never reads past STRIP_ROW_CAP rows, which is the old limit, so the shown videos
// are the same as before (same order; the id tiebreak only orders rows with the same publish time).

export const STRIP_VIDEO_COUNT = 5;
export const STRIP_ROW_CAP = 50;

export type StripRow = { external_id: string | null };

/**
 * Reads the strip's rows page by page through `readPage(from, to)` (inclusive range) and returns the first
 * STRIP_VIDEO_COUNT distinct external ids' rows. Throws on a read error (the strip is then hidden, as before).
 */
export async function readStripVideos<T extends StripRow>(
  readPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ videos: T[]; rowsRead: number }> {
  const videos: T[] = [];
  const seen = new Set<string>();
  let rowsRead = 0;
  for (let from = 0; from < STRIP_ROW_CAP && videos.length < STRIP_VIDEO_COUNT; from += STRIP_VIDEO_COUNT) {
    const to = Math.min(from + STRIP_VIDEO_COUNT, STRIP_ROW_CAP) - 1;
    const { data, error } = await readPage(from, to);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rowsRead += page.length;
    for (const row of page) {
      if (row.external_id && !seen.has(row.external_id)) {
        seen.add(row.external_id);
        videos.push(row);
        if (videos.length === STRIP_VIDEO_COUNT) break;
      }
    }
    if (page.length < to - from + 1) break;
  }
  return { videos, rowsRead };
}
