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
