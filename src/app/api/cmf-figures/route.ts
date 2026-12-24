// The saved collectible minifigures of a visitor, by figure id. The ids are the visitor's own saved list, so this is a private read
// and is never kept in a copy (the rule for /api routes). At most the saved-list cap of ids, each checked as a UUID, read in
// batches of 150. A failed read answers 503, never a guessed row.
import { NextResponse } from 'next/server';
import { createPublicClient } from '@/lib/supabase';
import { FIGURE_COLUMNS, FIGURE_LIMIT, type FigureRow } from '@/lib/cmf-figures';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BATCH = 150;

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get('ids') ?? '';
  const ids = [...new Set(raw.split(',').filter((id) => UUID.test(id)))].slice(0, FIGURE_LIMIT);
  if (ids.length === 0) return NextResponse.json({ rows: [] });
  const supabase = createPublicClient(); // the public key only (the table allows anonymous reads)
  const rows: FigureRow[] = [];
  try {
    for (let i = 0; i < ids.length; i += BATCH) {
      const { data, error } = await supabase.from('cmf_figures').select(FIGURE_COLUMNS).in('id', ids.slice(i, i + BATCH));
      if (error || !data) return NextResponse.json({ error: 'unavailable' }, { status: 503 });
      rows.push(...(data as FigureRow[]));
    }
    return NextResponse.json({ rows });
  } catch {
    return NextResponse.json({ error: 'unavailable' }, { status: 503 });
  }
}
