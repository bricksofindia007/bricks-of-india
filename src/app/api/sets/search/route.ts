import { NextRequest, NextResponse } from 'next/server';
import { likeContains } from '@/lib/search-text';
import { createClient } from '@supabase/supabase-js';
import { searchSets } from '@/lib/rebrickable';
import { mergeRebrickableHits, mergedTotal, stripVariantSuffix, type CatalogueRow } from '@/lib/search-merge';

const PAGE_SIZE = 48;

// Public search: the anonymous key only. The service-role key is never used here, and there is
// no fallback to it: a missing anonymous key is an error, not a reason to read with more rights.
function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error('Missing Supabase env vars');
  }
  return createClient(url, key);
}

/** Price rows are not served by this endpoint, and the key is not sent at all. Set pages show prices. */
function withoutPrices<T extends Record<string, unknown>>(row: T): Omit<T, 'prices'> {
  const { prices: _dropped, ...rest } = row;
  return rest;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get('q') ?? '').trim();
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1'));
  const themeFilter = searchParams.get('theme') ?? '';
  const priceMin = searchParams.get('price_min') ? parseInt(searchParams.get('price_min')!) : null;
  const priceMax = searchParams.get('price_max') ? parseInt(searchParams.get('price_max')!) : null;

  // ── Rebrickable-first path (plain text search, no price filter) ─────────────
  // Price/theme filters can't be applied to Rebrickable, so those go Supabase-only.
  const useRebrickable = !!q && !themeFilter && priceMin === null && priceMax === null;

  if (useRebrickable) {
    try {
      const rbResult = await searchSets(q, page, PAGE_SIZE);

      if (rbResult.results.length > 0) {
        // Hydrate with Supabase price/MRP data where available
        const setNumbers = rbResult.results.map((s) => stripVariantSuffix(s.set_num));

        const supabase = getSupabase();
        const { data: supabaseSets } = await supabase
          .from('sets')
          .select('id, set_number, name, pieces, image_url, year, lego_mrp_inr, age_range, theme, subtheme, minifigs')
          .in('set_number', setNumbers);

        const supabaseMap = new Map<string, any>(
          (supabaseSets ?? []).map((s) => [s.set_number, s]),
        );

        // Variants of one set are one entry; the same merge as the Compare page (lib/search-merge.ts).
        const merged = mergeRebrickableHits(rbResult.results, new Map<string, CatalogueRow>((supabaseSets ?? []).map((s) => [s.set_number, s])));
        const sets = merged.map((m) => {
          const sn = m.set_number;
          const sup = supabaseMap.get(sn);
          return {
            id:            sup?.id ?? m.rebrickable_id,
            set_number:    sn,
            rebrickable_id: m.rebrickable_id,
            name:          m.name,
            year:          m.year,
            theme:         sup?.theme ?? '',
            subtheme:      sup?.subtheme ?? null,
            pieces:        m.pieces,
            minifigs:      sup?.minifigs ?? null,
            image_url:     m.image_url,
            description:   null,
            age_range:     sup?.age_range ?? null,
            lego_mrp_inr:  sup?.lego_mrp_inr ?? null,
            created_at:    '',
            updated_at:    '',
          };
        });

        return NextResponse.json({ sets, total: mergedTotal(rbResult.count, rbResult.results.length, merged.length) });
      }
    } catch (err) {
      console.error('[Search] Rebrickable search error:', err);
      // Fall through to Supabase
    }
  }

  // ── Supabase fallback — used when: ──────────────────────────────────────────
  //   • theme or price filter is active (Rebrickable has no filter API)
  //   • Rebrickable returned 0 results or errored
  try {
    const supabase = getSupabase();
    const from = (page - 1) * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    let query = supabase
      .from('sets')
      .select('*', { count: 'exact' })
      .order('year', { ascending: false })
      .range(from, to);

    const pattern = q ? likeContains(q) : null;
    if (pattern) query = query.or(`name.ilike.${pattern},set_number.ilike.${pattern}`);
    if (themeFilter) query = query.ilike('theme', `%${themeFilter}%`);
    if (priceMin !== null) query = query.gte('lego_mrp_inr', priceMin);
    if (priceMax !== null) query = query.lte('lego_mrp_inr', priceMax);

    const { data, count, error } = await query;

    if (error) {
      console.error('[Search] Supabase error:', error.message);
      return NextResponse.json({ sets: [], total: 0, error: 'Search failed' }, { status: 500 });
    }

    return NextResponse.json({ sets: (data ?? []).map(withoutPrices), total: count ?? 0 });
  } catch (err) {
    console.error('[Search] Fatal error:', err);
    return NextResponse.json({ sets: [], total: 0, error: 'Search failed' }, { status: 500 });
  }
}
