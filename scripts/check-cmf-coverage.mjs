// Weekly report line: a due minifigure series with no rows in cmf_figures. Prints; never fails the run, sends no mail.
import { createClient } from '@supabase/supabase-js';
import { CMF_SERIES } from './lib/cmf-series.mjs';
import { coverageLines } from './lib/cmf-coverage.mjs';

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const counts = new Map();
for (const s of CMF_SERIES) {
  const { count, error } = await sb.from('cmf_figures').select('*', { count: 'exact', head: true }).eq('series_set_number', s.base);
  if (error) { console.log(`cmf coverage: read failed for ${s.base} (no details printed)`); continue; }
  counts.set(s.base, count ?? 0);
}
const lines = coverageLines(CMF_SERIES, new Date().getUTCFullYear(), counts);
if (lines.length === 0) console.log('cmf coverage: every due series has rows');
for (const l of lines) console.log(l);

// Catalogue series our list does not name: read only, one request a second, never fails the run.
import { seriesThemes, baseFromSets, unlistedLines, COLLECTIBLE_MINIFIGURES_THEME_ID } from './lib/cmf-catalogue-series.mjs';
const RB = 'https://rebrickable.com/api/v3/lego/';
const RB_HEADERS = { Authorization: `key ${process.env.REBRICKABLE_API_KEY ?? ''}`, 'User-Agent': 'BricksOfIndia-CMFSync/1.0 (+https://bricksofindia.com)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function rb(path) {
  const res = await fetch(RB + path, { headers: RB_HEADERS, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
try {
  const themes = (await rb('themes/?page_size=1000')).results ?? [];
  const found = [];
  for (const t of seriesThemes(themes, COLLECTIBLE_MINIFIGURES_THEME_ID)) {
    await sleep(1100);
    const sets = (await rb(`sets/?theme_id=${t.id}&page_size=1000`)).results ?? [];
    const base = baseFromSets(sets);
    if (base) found.push({ base, name: t.name });
  }
  const listed = new Set(CMF_SERIES.map((s) => s.base));
  const extra = unlistedLines(found, listed);
  if (extra.length === 0) console.log('cmf coverage: every catalogue series is in the list');
  for (const l of extra) console.log(l);
} catch (e) {
  console.log(`cmf coverage: catalogue read failed (${e.message}); no list comparison this run`);
}
