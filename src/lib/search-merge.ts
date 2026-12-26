// One search result per set number. Rebrickable lists variants of a set as "<number>-1", "<number>-2" and so on (a box, a
// figure, a different pack). Cutting the suffix gives the same number for all of them. They are one set, so they become one
// entry, in the order of their first variant. When the number is in our catalogue, the entry carries our name, pieces and
// picture. Pure: no database, no network. Used by the Compare page and by the search API.

export type RebrickableHit = {
  set_num: string;
  name: string;
  year: number | null;
  num_parts: number | null;
  set_img_url: string | null;
};

export type CatalogueRow = {
  name?: string | null;
  pieces?: number | null;
  image_url?: string | null;
  year?: number | null;
};

export type MergedHit = {
  set_number: string;
  /** The first variant's Rebrickable number, as returned. */
  rebrickable_id: string;
  name: string;
  year: number | null;
  pieces: number | null;
  image_url: string | null;
  /** Our catalogue row for this number, when there is one. */
  catalogue: CatalogueRow | null;
};

/** The set number without the Rebrickable variant suffix: "71053-3" → "71053". */
export function stripVariantSuffix(setNum: string): string {
  return setNum.replace(/-\d+$/, '');
}

/** Merges variants that share a set number. `catalogue` is keyed by set number. */
export function mergeRebrickableHits(hits: readonly RebrickableHit[], catalogue: ReadonlyMap<string, CatalogueRow>): MergedHit[] {
  const byNumber = new Map<string, MergedHit>();
  for (const hit of hits) {
    const number = stripVariantSuffix(hit.set_num);
    if (byNumber.has(number)) continue; // the first variant decides the entry
    const ours = catalogue.get(number) ?? null;
    byNumber.set(number, {
      set_number: number,
      rebrickable_id: hit.set_num,
      name: ours?.name || hit.name,
      year: ours?.year ?? hit.year,
      pieces: ours?.pieces ?? hit.num_parts ?? null,
      image_url: ours?.image_url ?? hit.set_img_url ?? null,
      catalogue: ours,
    });
  }
  return [...byNumber.values()];
}

/**
 * The total to show for a page of raw hits: the raw total, less the variants that were merged away on this page. A later
 * page can hold more merges, so this is never more than the raw total and never less than the entries on this page.
 */
export function mergedTotal(rawTotal: number, rawOnPage: number, mergedOnPage: number): number {
  const removed = Math.max(0, rawOnPage - mergedOnPage);
  return Math.max(mergedOnPage, rawTotal - removed);
}
