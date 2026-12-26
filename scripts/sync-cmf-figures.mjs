/**
 * Sync ALL CMF individual figures from Rebrickable → cmf_figures table (Series 1–29).
 * Usage: node --env-file=.env.local scripts/sync-cmf-figures.mjs
 *
 * Requires cmf_figures table (migration 20260531000000_cmf_figures.sql).
 * Upserts on figure_number conflict — safe to re-run.
 */

import { createClient } from '@supabase/supabase-js';
import { protectCorrected } from './lib/cmf-corrected.mjs';
import { CMF_SERIES } from './lib/cmf-series.mjs';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
try {
  const raw = readFileSync(join(__dirname, '../.env.local'), 'utf-8');
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq < 0) continue;
    const k = t.slice(0, eq).trim(), v = t.slice(eq + 1).trim();
    if (k && !process.env[k]) process.env[k] = v;
  }
} catch {}

const sb     = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const RB_KEY = process.env.REBRICKABLE_API_KEY;
const UA     = 'BricksOfIndia-CMFSync/1.0 (+https://bricksofindia.com)';



async function fetchFigures(series) {
  const url = `https://rebrickable.com/api/v3/lego/sets/?search=${series.base}&page_size=50`;
  const res = await fetch(url, { headers: { Authorization: `key ${RB_KEY}`, 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return (data.results ?? [])
        .filter(s => new RegExp(`^${series.base}-\\d+$`).test(s.set_num) && !/\b(sealed|box|pack|complete|random|all sets)\b/i.test(s.name) && !/^\d+-\d+$/.test(s.name))
    .map(s => ({
      figure_number:     s.set_num,
      series_set_number: series.base,
      name:              s.name,
      image_url:         s.set_img_url ?? null,
      series_name:       series.name,
      year:              series.year,
      figure_index:      parseInt(s.set_num.split('-')[1], 10),
      updated_at:        new Date().toISOString(),
    }))
    .sort((a, b) => a.figure_index - b.figure_index);
}

async function main() {
  console.log('━━ sync-cmf-figures (Series 1–29) ━━━━━━━━━━━━━━━━━━━━━━━');
  let total = 0, failed = 0;

  for (const series of CMF_SERIES) {
    try {
      const figures = await fetchFigures(series);
      const { error } = await sb.from('cmf_figures').upsert(protectCorrected(figures), { onConflict: 'figure_number' });
      if (error) throw error;
      console.log(`✓ ${series.name}: ${figures.length} figures`);
      total += figures.length;
    } catch (e) {
      console.error(`✗ ${series.name}: ${e.message}`);
      failed++;
    }
    await new Promise(r => setTimeout(r, 1100));
  }

  const { count } = await sb.from('cmf_figures').select('*', { count: 'exact', head: true });
  console.log(`\n━━ Done: ${total} synced, ${failed} failed — ${count} rows in cmf_figures ━━`);
}

main().catch(err => { console.error('FATAL:', err); process.exit(1); });
