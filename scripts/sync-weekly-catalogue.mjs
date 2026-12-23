/**
 * Weekly catalogue update, started by hand (no schedule yet). Source: the public sets file and themes file.
 * No pages. Writes only new sets (any year) and changed sets from 2026 on. See scripts/lib/catalogue-weekly.mjs.
 *
 * Environment:
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  (the key is used for writes only; a dry run never writes)
 *   DRY_RUN            'true' (default) prints counts only; 'false' writes
 *   ALLOW_LARGE        'true' lets a run add or change more than the row limit
 */
import { gunzipSync } from 'node:zlib';
import { createClient } from '@supabase/supabase-js';
import {
  parseCsv, pickEntries, themeNames, planWeekly, checkSource, checkLimits, countLines, RECENT_FROM_YEAR,
} from './lib/catalogue-weekly.mjs';

const SETS_URL = 'https://cdn.rebrickable.com/media/downloads/sets.csv.gz';
const THEMES_URL = 'https://cdn.rebrickable.com/media/downloads/themes.csv.gz';
const PAGE = 1000;
const CHUNK = 500;

const dryRun = (process.env.DRY_RUN ?? 'true') !== 'false';
const allowLarge = process.env.ALLOW_LARGE === 'true';
const traffic = { downloaded: 0, read: 0, wouldWrite: 0 };

function stop(reason) {
  console.error(`[weekly] stopped before any write: ${reason}`);
  process.exit(1);
}

async function download(url) {
  let res;
  try {
    res = await fetch(url);
  } catch (err) {
    stop(`download failed (${url.split('/').pop()}): ${err.message}`);
  }
  if (!res.ok) stop(`download failed (${url.split('/').pop()}): HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  traffic.downloaded += buf.length;
  try {
    return gunzipSync(buf).toString('utf8');
  } catch {
    stop(`file unreadable (${url.split('/').pop()})`);
  }
}

async function pageAll(build) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) stop(`database read failed: ${error.message}`);
    traffic.read += JSON.stringify(data).length;
    out.push(...data);
    if (data.length < PAGE) break;
  }
  return out;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) stop('database settings are not set');
  const supabase = createClient(url, key);

  const setsText = await download(SETS_URL);
  const themesText = await download(THEMES_URL);
  const setRows = parseCsv(setsText);
  const themeRows = parseCsv(themesText);
  if (setRows.length === 0 || themeRows.length === 0) stop('a source file is empty');
  const picked = pickEntries(setRows);
  const themes = themeNames(themeRows);

  const stored = await pageAll(() => supabase.from('sets').select('set_number').order('set_number'));
  const storedNumbers = new Set(stored.map((r) => r.set_number));
  const recent = await pageAll(() => supabase.from('sets')
    .select('set_number,name,theme,year,pieces,image_url,rebrickable_id')
    .gte('year', RECENT_FROM_YEAR).order('set_number'));
  const storedRecent = new Map(recent.map((r) => [r.set_number, r]));

  const source = checkSource({ fileSets: picked.size, storedCount: storedNumbers.size });
  if (!source.ok) stop(source.reason);

  const nowIso = new Date().toISOString();
  const plan = planWeekly({ picked, themes, storedNumbers, storedRecent, nowIso });
  const limit = checkLimits({ newCount: plan.counts.new_sets, changedCount: plan.counts.changed_sets, allowLarge });
  const writes = [...plan.newRows, ...plan.changedRows];
  traffic.wouldWrite = JSON.stringify(writes).length;

  for (const line of countLines(plan, traffic)) console.log(line);
  console.log(`total bytes this run (downloads and reads): ${traffic.downloaded + traffic.read}`);

  if (!limit.ok) stop(limit.reason);
  if (dryRun) {
    console.log('dry run: nothing written');
    return;
  }

  let written = 0;
  for (let i = 0; i < writes.length; i += CHUNK) {
    const part = writes.slice(i, i + CHUNK);
    const { error } = await supabase.from('sets').upsert(part, { onConflict: 'set_number', defaultToNull: false });
    if (error) stop(`database write failed after ${written} rows: ${error.message}`);
    written += part.length;
  }
  console.log(`written: ${written} rows`);
}

main().catch((err) => stop(`unexpected error: ${err.message}`));
