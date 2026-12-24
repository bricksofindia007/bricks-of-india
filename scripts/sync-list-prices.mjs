#!/usr/bin/env node
// Weekly list-price check (see scripts/lib/list-price-check.mjs). Dry run unless --write is given.
// Reads our own tables only. Prints counts only; the listed differences go to a file for Chat, not to the log.
// Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (set by the workflow, never printed).
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { planListPriceChanges, latestFullPrices } from './lib/list-price-check.mjs';

const STORE_ID = 'mybrickhouse'; // the main store row in our price table
const PAGE = 1000;
const MAX_AGE_MS = 14 * 24 * 3600 * 1000;

async function pageAll(build) {
  const out = [];
  for (let off = 0; ; off += PAGE) {
    const { data, error } = await build().range(off, off + PAGE - 1);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    out.push(...data);
    if (data.length < PAGE) break;
  }
  return out;
}

async function main() {
  const write = process.argv.includes('--write');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error('NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set; stopped'); process.exit(1); }
  const sb = createClient(url, key);
  const sets = await pageAll(() => sb.from('sets').select('id, set_number, lego_mrp_inr, mrp_verified')
    .eq('mrp_verified', true).not('lego_mrp_inr', 'is', null).order('id'));
  const rows = await pageAll(() => sb.from('store_prices').select('set_id, compare_at_price_inr, price_inr, scraped_at, in_stock')
    .eq('store_id', STORE_ID).eq('in_stock', true).order('set_id'));
  const storeSetNumbers = new Set(rows.map((r) => String(r.set_id)));
  const plan = planListPriceChanges(sets, latestFullPrices(rows, Date.now(), MAX_AGE_MS), { storeSetNumbers });
  console.log(`list-price check: ${plan.verifiedAll} verified sets, ${plan.verifiedWithRow} with a store row, ${plan.matched} matched, ${plan.updates.length} to correct, ${plan.listed.length} listed for Chat, ${plan.unchanged} unchanged, ${plan.skipped} skipped`);
  const outDir = process.env.OUT_DIR || 'list-price-out';
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'listed.json'), JSON.stringify(plan.listed, null, 2));
  if (!write) { console.log('dry run: nothing written'); return; }
  let done = 0;
  for (const u of plan.updates) {
    const { error } = await sb.from('sets').update({ lego_mrp_inr: u.next, mrp_review_reason: 'Corrected weekly from main-store full price' }).eq('id', u.id);
    if (error) throw new Error(error.message);
    done += 1;
  }
  console.log(`written: ${done}`);
}

main().catch((err) => { console.error(err.message); process.exit(1); });
