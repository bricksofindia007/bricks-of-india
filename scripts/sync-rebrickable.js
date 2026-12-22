/**
 * Syncs LEGO sets from Rebrickable API into Supabase.
 * Run: node scripts/sync-rebrickable.js
 *
 * Fetches the full Rebrickable catalogue (no year filter, no page cap).
 * After sync, derives lego_mrp_inr for sets where usd_msrp is populated.
 *
 * Dedup note: set_num.replace(/-\d+$/, '') strips the variant suffix so
 * 75192-1 and 75192-2 both map to set_number "75192" — intentional, keeps one
 * row per base set. Rebrickable's ~26k entries dedup to ~10k unique set_numbers.
 *
 * Expected row count after a full sync: ~10,000 (post-dedup).
 * Assertion fails loudly if < 8,000 rows are present after sync.
 */

require('dotenv').config({ path: '.env.local' });
const { createClient } = require('@supabase/supabase-js');

// ── Env validation ────────────────────────────────────────────────────────────

const REBRICKABLE_API_KEY = process.env.REBRICKABLE_API_KEY;
const SUPABASE_URL        = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE_KEY    = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!REBRICKABLE_API_KEY) {
  console.error('ERROR: REBRICKABLE_API_KEY is not set');
  process.exit(1);
}
if (!SUPABASE_URL) {
  console.error('ERROR: NEXT_PUBLIC_SUPABASE_URL is not set');
  process.exit(1);
}
if (!SERVICE_ROLE_KEY) {
  console.error(
    'ERROR: SUPABASE_SERVICE_ROLE_KEY is not set\n' +
    'Get it from: Supabase dashboard → Settings → API → service_role secret key',
  );
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
const BASE_URL = 'https://rebrickable.com/api/v3/lego';

// ── Helpers ───────────────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// Every Rebrickable request (page and theme) waits for this pacer, set up in run(). Bursts of theme lookups
// between pages were what triggered the 429s (run 42633246866, page 27).
let pace = async () => {};

/** Fetch with exponential backoff on 429. */
async function fetchWithRetry(url, options = {}, retries = 3) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    await pace();
    const res = await fetch(url, options);
    if (res.status === 429) {
      const delay = 2000 * Math.pow(2, attempt); // 2 s, 4 s, 8 s
      console.warn(`[RB] 429 rate limit — retry in ${delay}ms (attempt ${attempt + 1}/${retries + 1})`);
      await sleep(delay);
      continue;
    }
    return res;
  }
  throw new Error(`Still getting 429 after ${retries} retries: ${url}`);
}

// ── Theme name cache ──────────────────────────────────────────────────────────

const themeCache = {};

async function getThemeName(themeId) {
  if (themeCache[themeId] !== undefined) return themeCache[themeId];
  try {
    const res = await fetchWithRetry(
      `${BASE_URL}/themes/${themeId}/`,
      { headers: { Authorization: `key ${REBRICKABLE_API_KEY}` } },
    );
    // (g) 1 Oct 2026: a failed lookup used to be cached and written as theme "Unknown" (48 live set
    // pages showed it). Now it's not cached (retried next page/run) and the theme column is left alone.
    if (!res.ok) return null;
    const data = await res.json();
    if (!data.name) return null;
    themeCache[themeId] = data.name;
  } catch (err) {
    console.warn(`[RB] Theme ${themeId} lookup failed: ${err.message}`);
    return null;
  }
  return themeCache[themeId];
}

// ── Batch upsert for one page ─────────────────────────────────────────────────

async function upsertPage(results) {
  // Warm theme cache for uncached IDs — sequential to respect Rebrickable rate limits
  const uncachedIds = [...new Set(results.map((s) => s.theme_id))].filter(
    (id) => !(id in themeCache),
  );
  for (const id of uncachedIds) {
    await getThemeName(id);
  }

  // Deduplicate within this page (keep first occurrence per set_number).
  // Necessary because multiple Rebrickable variants (e.g. 75192-1, 75192-2)
  // map to the same set_number and PostgreSQL rejects duplicate conflict keys
  // in a single INSERT ... ON CONFLICT statement.
  const seen = new Set();
  const rows = [];
  for (const set of results) {
    const setNumber = set.set_num.replace(/-\d+$/, '');
    if (seen.has(setNumber)) continue;
    seen.add(setNumber);
    rows.push({
      set_number:     setNumber,
      name:           set.name,
      theme:          themeCache[set.theme_id] ?? null,
      year:           set.year,
      pieces:         set.num_parts,
      image_url:      set.set_img_url,
      rebrickable_id: set.set_num,
      updated_at:     new Date().toISOString(), // kept only for new or changed rows (see stampChangedRows below)
    });
  }

  // Only a new or changed row gets updated_at (stampChangedRows). Stored rows are read first, in chunks, so the
  // comparison is against what the database holds. A failed read ends this page as failed, never as a silent write.
  const { stampChangedRows, chunkNumbers } = await import('./lib/set-change.mjs');
  const existingByNumber = new Map();
  for (const part of chunkNumbers(rows.map((r) => r.set_number))) {
    const { data, error: readErr } = await supabase.from('sets')
      .select('set_number, name, theme, year, pieces, image_url, rebrickable_id')
      .in('set_number', part);
    if (readErr) {
      console.error(`  ✗ Could not read stored sets for the change check: ${readErr.message}`);
      return { synced: 0, failed: results.length, deduped: results.length - rows.length };
    }
    for (const row of data ?? []) existingByNumber.set(row.set_number, row);
  }
  const stamped = stampChangedRows(rows, existingByNumber, new Date().toISOString());

  // One Supabase call per group. Rows whose theme lookup failed are upserted WITHOUT the theme column, so an
  // existing theme is never overwritten (a new row gets NULL, never "Unknown"). Rows with and without updated_at
  // are separate calls, so a missing key in one row cannot reset updated_at on the unchanged rows.
  const withTheme = stamped.filter((r) => r.theme);
  const noTheme = stamped.filter((r) => !r.theme).map(({ theme, ...r }) => r);
  const groups = [
    withTheme.filter((r) => 'updated_at' in r), withTheme.filter((r) => !('updated_at' in r)),
    noTheme.filter((r) => 'updated_at' in r), noTheme.filter((r) => !('updated_at' in r)),
  ];
  let error = null;
  for (const group of groups) {
    if (!group.length) continue;
    const res = await supabase.from('sets').upsert(group, { onConflict: 'set_number', defaultToNull: false });
    if (res.error) { error = res.error; break; }
  }

  if (error) {
    console.error(`  ✗ Batch upsert failed: ${error.message}`);
    return { synced: 0, failed: results.length, deduped: results.length - rows.length };
  }
  return { synced: rows.length, failed: 0, deduped: results.length - rows.length };
}

// ── USD/INR exchange rate ─────────────────────────────────────────────────────

const FALLBACK_RATE = 83.0;

async function fetchUsdInrRate() {
  try {
    const res = await fetch('https://api.frankfurter.app/latest?from=USD&to=INR');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const rate = data.rates?.INR;
    if (!rate) throw new Error('INR rate missing from response');
    console.log(`[FX]  USD/INR: ${rate} (source: frankfurter.app, date: ${data.date})`);
    return rate;
  } catch (err) {
    console.warn(`[FX]  Rate fetch failed: ${err.message}`);
    console.warn(`[FX]  Using fallback rate: ${FALLBACK_RATE}`);
    return FALLBACK_RATE;
  }
}

// ── INR derivation ────────────────────────────────────────────────────────────

async function deriveIndiaPrices(usdInrRate) {
  console.log('\n[DERIVE] Deriving lego_mrp_inr from usd_msrp (formula: usd_msrp × 1.35 × rate)...');
  const { data: rows, error } = await supabase
    .from('sets')
    .select('id, set_number, usd_msrp')
    .not('usd_msrp', 'is', null);

  if (error) {
    // Column likely doesn't exist yet — schema migration required first.
    console.warn(`[DERIVE] Skipped — query error: ${error.message}`);
    console.warn('[DERIVE] To enable INR derivation: add usd_msrp NUMERIC column to sets table,');
    console.warn('[DERIVE] then populate it from Brickset or another MSRP source.');
    return;
  }

  if (!rows || rows.length === 0) {
    console.log('[DERIVE] 0 rows have usd_msrp populated — nothing to derive.');
    console.log('[DERIVE] To populate: add usd_msrp column and ingest from Brickset.');
    return;
  }

  let derived = 0;
  let failed = 0;
  for (const row of rows) {
    const mrp_inr = Math.round(row.usd_msrp * 1.35 * usdInrRate);
    const { error: updErr } = await supabase
      .from('sets')
      .update({ lego_mrp_inr: mrp_inr })
      .eq('id', row.id);
    if (updErr) {
      console.error(`  ✗ Update failed for ${row.set_number}: ${updErr.message}`);
      failed++;
    } else {
      derived++;
    }
  }

  console.log(`[DERIVE] ${derived} rows derived, ${failed} failed. Rate used: ${usdInrRate}`);
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function run() {
  const startTime = Date.now();
  console.log('🧱 Syncing LEGO sets from Rebrickable (full catalogue — no year filter, no page cap)');
  console.log(`   Started: ${new Date().toISOString()}\n`);

  // Page loop lives in lib/rebrickable-pages.mjs: a page failure or an incomplete run throws (exit 1).
  const { createPacer, paginateCatalogue } = await import('./lib/rebrickable-pages.mjs');
  pace = createPacer(1100); // Rebrickable ~1 req/s free-tier limit, applied to every request

  const totals = await paginateCatalogue({
    firstUrl: `${BASE_URL}/sets/?page_size=1000&ordering=-year`,
    fetchPage: async (url) => {
      const res = await fetchWithRetry(url, {
        headers: { Authorization: `key ${REBRICKABLE_API_KEY}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    upsertPage, // one Supabase call per page
    log: (pageNum, entries, result, running) => {
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(0);
      console.log(
        `  Page ${pageNum}: ${entries} entries, ${result.synced} unique — ` +
        `running total: ${running.synced} synced, ${running.deduped} deduped, ${running.failed} failed (${elapsed}s elapsed)`,
      );
    },
  });
  const synced = totals.synced;
  const failed = totals.failed;
  const deduped = totals.deduped;

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`\n[SYNC] Complete — ${synced} unique rows upserted, ${deduped} deduped, ${failed} failed in ${elapsed}s`);
  if (failed > 0) console.error(`[SYNC] ⚠️  ${failed} sets failed — check errors above`);

  // ── Post-write assertion ──────────────────────────────────────────────────

  const { count: totalRows, error: countErr } = await supabase
    .from('sets')
    .select('*', { count: 'exact', head: true });

  if (countErr) {
    console.error(`[ASSERT] Could not count rows: ${countErr.message}`);
    process.exit(1);
  }

  console.log(`[ASSERT] sets table row count: ${totalRows}`);
  if (totalRows < 8000) {
    console.error(`[ASSERT] FAIL — expected ≥ 8,000 rows after full sync, got ${totalRows}`);
    console.error('[ASSERT] Note: ~26k Rebrickable entries dedup to ~10k unique set_numbers (see script header).');
    console.error('[ASSERT] Possible causes: Rebrickable API key expired, sync aborted early, or partial fetch.');
    process.exit(1);
  }
  console.log('[ASSERT] PASS — row count ≥ 8,000 ✓');

  // ── INR derivation ────────────────────────────────────────────────────────

  const usdInrRate = await fetchUsdInrRate();
  await deriveIndiaPrices(usdInrRate);

  console.log(`\n🏁 All done. ${new Date().toISOString()}`);
}

run().catch((err) => {
  console.error('Sync script crashed:', err);
  process.exit(1);
});
