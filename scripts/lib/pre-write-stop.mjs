/**
 * Pre-write stop for a guarded store (#450, P14 Phase 4). Pure decisions plus
 * one policy fetch; the caller (scrape-now.mjs) writes only when
 * planStoreWrite() says so. Runs BEFORE any write for that store.
 *
 * Holds the store's writes (and alerts) when:
 *   - robots.txt / agents.md fetched directly don't match the approved sha256
 *     (or answer anything but HTTP 200 without a redirect). Not overridable:
 *     a new fingerprint needs a reviewed baseline change.
 *   - parsed products < 90% of the approved baseline. Not overridable.
 *   - parsed products < 90% of the last written run: held. An approval of the exact parsed count (approve_products) releases it for that one run.
 *   - available products < half of the approved available count (the fixed
 *     floor). Not overridable, and an approval does not lift it: small steps
 *     cannot add up to a drop nobody sees.
 *   - without approval: the available share moves > 25 points from the last
 *     WRITTEN run (its own feed counts, stored by that run in store_scrape_written;
 *     the approved baseline only while no such record exists), OR > 25% of
 *     the rows compared with store_prices change price or stock.
 * Approval (workflow_dispatch inputs approve_store + approve_available) lets
 * that one run write only if its own available count is within +-2% of the
 * approved count. Nothing persists: the next run is judged afresh.
 *
 * Failure behaviour (G14): a hold writes nothing for that store, so its last
 * rows age past 12h and stop badging -- older-but-labelled, never wrong.
 * A store without a baseline entry is never held (both stores have one since B2, 1 Oct 2026).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RULES = { minParsedRatio: 0.9, maxShareMovePts: 25, maxChangedRatio: 0.25, approvalTolerance: 0.02, minAvailableFloorRatio: 0.5 };
const BOT_UA = 'BricksOfIndiaBot/1.0 (+https://bricksofindia.com/bot; bot@bricksofindia.com)';
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

export function loadBaselines(file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'store-baselines.json')) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Fetch each policy file directly (no redirect followed) and compare its sha256. File text is data only. */
export async function checkPolicy(policy, fetchImpl = fetch) {
  const results = [];
  for (const p of policy ?? []) {
    try {
      const res = await fetchImpl(p.url, { headers: { 'User-Agent': BOT_UA }, redirect: 'manual', signal: AbortSignal.timeout(30_000) });
      const body = await res.text();
      const got = sha256(body);
      results.push({ url: p.url, status: res.status, sha256: got, expected: p.sha256, match: res.status === 200 && got === p.sha256 });
    } catch (e) {
      results.push({ url: p.url, status: null, error: String(e.message ?? e), expected: p.sha256, match: false });
    }
  }
  return { ok: results.length > 0 && results.every((r) => r.match), results };
}

const tagList = (p) => (Array.isArray(p.tags) ? p.tags : String(p.tags ?? '').split(',')).map((t) => t.trim()).filter(Boolean);

/** Per-run feed facts (P14 4.4). `tags` is for the artifact only. */
export function feedStats(products) {
  const s = { products: products.length, variants: 0, available_products: 0, available_variants: 0, unavailable_variants: 0,
    compare_at: { present: 0, null: 0, equal: 0, greater: 0, less: 0 }, sale_tagged_products: 0, tags: {} };
  for (const p of products) {
    let any = false;
    for (const v of p.variants ?? []) {
      s.variants++;
      if (v.available === true) { s.available_variants++; any = true; } else s.unavailable_variants++;
      if (v.compare_at_price == null) s.compare_at.null++;
      else {
        s.compare_at.present++;
        const c = parseFloat(v.compare_at_price), pr = parseFloat(v.price);
        if (c === pr) s.compare_at.equal++; else if (c > pr) s.compare_at.greater++; else s.compare_at.less++;
      }
    }
    if (any) s.available_products++;
    const tags = tagList(p);
    if (tags.some((t) => /sale/i.test(t))) s.sale_tagged_products++;
    for (const t of tags) s.tags[t] = (s.tags[t] ?? 0) + 1;
  }
  return s;
}

/** Share of compared rows whose price or stock differ from store_prices. New rows aren't compared. */
export function changedRatio(rows, storedRows) {
  const stored = new Map(storedRows.map((r) => [r.set_id, r]));
  let compared = 0, changed = 0;
  for (const r of rows) {
    const s = stored.get(r.set_id);
    if (!s) continue;
    compared++;
    if (Number(s.price_inr) !== Number(r.price_inr) || Boolean(s.in_stock) !== Boolean(r.in_stock)) changed++;
  }
  return { compared, changed, ratio: compared ? changed / compared : 0 };
}

/**
 * The reference for the share rule: the last run that WROTE (its own feed counts, stored by that run),
 * or the approved baseline while no such record exists (first run after deploy, or no record).
 * `lastWritten` is { products, available_products } or null.
 */
export function shareReference(baseline, lastWritten) {
  if (lastWritten && lastWritten.products > 0 && Number.isFinite(lastWritten.available_products)) {
    return { products: lastWritten.products, available: lastWritten.available_products, source: 'last written run' };
  }
  return { products: baseline.approved_products, available: baseline.approved_available, source: 'approved baseline' };
}

/**
 * @param {{ baseline: any, stats: any, rows: any[], storedRows: any[], policy: any, approval: any, lastWritten?: { products: number, available_products: number } | null }} args
 * @returns {{ write: boolean, held: boolean, reasons: string[], metrics: any }}
 */
export function planStoreWrite({ baseline, stats, rows, storedRows, policy, approval, lastWritten = null }) {
  if (!baseline) return { write: true, held: false, reasons: [], metrics: {} }; // unguarded store (none today)
  const reasons = [];
  const share = stats.products ? stats.available_products / stats.products : 0;
  const ref = shareReference(baseline, lastWritten);
  const refShare = ref.available / ref.products;
  const ch = changedRatio(rows, storedRows);
  const floor = RULES.minAvailableFloorRatio * baseline.approved_available;
  const metrics = {
    parsed: stats.products, approved_products: baseline.approved_products,
    available: stats.available_products, approved_available: baseline.approved_available,
    share_pts: +(share * 100).toFixed(2), reference_share_pts: +(refShare * 100).toFixed(2),
    share_reference: ref.source, reference_products: ref.products, reference_available: ref.available,
    available_floor: floor,
    changed: ch.changed, compared: ch.compared, changed_pct: +(ch.ratio * 100).toFixed(2),
    policy_ok: policy?.ok ?? false,
  };

  if (!policy?.ok) reasons.push(`policy: robots/agents hash or status differs from the approved fingerprint (${(policy?.results ?? []).filter((r) => !r.match).map((r) => `${r.url} status=${r.status} sha256=${r.sha256 ?? r.error ?? ''}`).join('; ')})`);
  // Under 90% of the APPROVED baseline: a hard stop, an approval does not lift it.
  if (stats.products < RULES.minParsedRatio * baseline.approved_products) reasons.push(`parsed ${stats.products} < 90% of the approved baseline ${baseline.approved_products}: stops always, an approval does not lift it`);
  // Under 90% of the LAST WRITTEN run: held, and an approval of this exact parsed count releases it.
  const parsedHold = Boolean(lastWritten && lastWritten.products > 0 && stats.products < RULES.minParsedRatio * lastWritten.products);
  const parsedReleased = Boolean(approval && approval.store === baseline.approve_key && Number.isFinite(approval.products) && approval.products === stats.products);
  if (parsedHold && !parsedReleased) reasons.push(`parsed ${stats.products} < 90% of the last written run ${lastWritten.products}: held until approved with this exact count (approve_products ${stats.products})`);
  if (parsedHold) metrics.parsed_hold = { last_written: lastWritten.products, released_by_exact_count: parsedReleased };
  if (stats.available_products < floor) reasons.push(`available ${stats.available_products} is under half of the approved ${baseline.approved_available} (floor ${floor}): stops always, an approval does not lift it`);

  const approved = approval && approval.store === baseline.approve_key && Number.isFinite(approval.available) && approval.available > 0;
  if (parsedReleased && !approved) reasons.push('approval: approve_products needs approve_available too');
  if (approved) {
    const tol = Math.abs(stats.available_products - approval.available) <= RULES.approvalTolerance * approval.available;
    metrics.approval = { store: approval.store, available: approval.available, within_2pct: tol };
    if (!tol) reasons.push(`approval: this run's available ${stats.available_products} is not within 2% of approved ${approval.available}`);
  } else {
    // A8: a feed that lists in-stock products only (Toycra's collection) is 100% available by
    // construction, so the share rule says nothing there; its sell-outs are guarded by
    // planReconcile below instead.
    if (!baseline.feed_lists_in_stock_only && Math.abs(share - refShare) * 100 > RULES.maxShareMovePts) reasons.push(`available share ${metrics.share_pts}% moved > 25 points from the ${ref.source} ${metrics.reference_share_pts}%`);
    if (ch.ratio > RULES.maxChangedRatio) reasons.push(`${ch.changed}/${ch.compared} rows (${metrics.changed_pct}%) change price or stock (> 25%)`);
  }
  return { write: reasons.length === 0, held: reasons.length > 0, reasons, metrics };
}

/**
 * A8 (P14 round 7): the stale reconcile flips rows that left the feed to in_stock=false.
 * For a store whose feed lists in-stock products only, that is how sell-outs reach us -- and
 * also how a broken or truncated feed would mass-write false out-of-stock rows (the lego.in
 * incident's shape). Hold the reconcile when it would flip more than the baseline's cap.
 */
export function planReconcile({ baseline, staleCount }) {
  const cap = baseline?.max_reconcile_flips;
  if (!Number.isFinite(cap)) return { reconcile: true, held: false, reasons: [] };
  return staleCount > cap
    ? { reconcile: false, held: true, reasons: [`reconcile would flip ${staleCount} rows to out of stock (> ${cap} per run)`] }
    : { reconcile: true, held: false, reasons: [] };
}

/** Workflow inputs -> approval object, or null. */
/** @param {Record<string, string | undefined>} [env] */
export function approvalFromEnv(env = process.env) {
  const store = (env.APPROVE_STORE ?? '').trim();
  const available = Number((env.APPROVE_AVAILABLE ?? '').trim());
  const products = Number((env.APPROVE_PRODUCTS ?? '').trim());
  if (!(store && Number.isFinite(available) && available > 0)) return null;
  return Number.isFinite(products) && products > 0 ? { store, available, products } : { store, available };
}

/**
 * Plain-words explanation for the hold email (order 0560, permanent fix 3a). Pure: it reads the
 * reason strings that planStoreWrite() already produced and never changes whether a write happens.
 * Each reason maps to one cause and one action a person can take. Unknown reasons get the generic text.
 */
export function explainHold(storeName, reasons, approveKey = 'the store') {
  const text = (reasons ?? []).join(' | ');
  const approve = `If the count is right, approve one run: dispatch scrape-prices.yml with approve_store=${approveKey} and approve_available=<the expected available count>.`;
  let cause;
  let action;
  if (/policy:/.test(text)) {
    cause = "The store's rules file changed since we last approved it, so we have not updated its prices.";
    action = "Read the store's new rules file. If it is acceptable, a reviewed change to the stored approval is needed (a code change, not an approval input). Until then this store's prices stay as they were and get older.";
  } else if (/could not read stored rows/.test(text)) {
    cause = 'The stored prices could not be read, so nothing could be compared. Nothing was written.';
    action = 'Check the database connection and the scrape log, then re-run the scrape for this store.';
  } else if (/under half of the approved/.test(text)) {
    cause = "The store's available count fell under half of the approved count. Nothing was written. This is a hard floor: an approval cannot release it.";
    action = "Check the store's site and feed. If the store has really lost that many listings, the approved baseline must change in a reviewed code change; the approval input is not enough.";
  } else if (/< 90% of the approved baseline/.test(text)) {
    cause = "The store's catalogue returned far fewer products than the approved count. Nothing was written. This is a hard floor: an approval cannot release it.";
    action = "Check the store's site and feed. The approved count must change in a reviewed code change; the approval input is not enough.";
  } else if (/< 90% of the last written run/.test(text)) {
    cause = "The store's catalogue returned far fewer products than the last run that was written. Nothing was written.";
    action = `Check the store's site. If the drop is real, approve one run with the exact parsed count: dispatch scrape-prices.yml with approve_store=${approveKey}, approve_available=<the expected available count> and approve_products=<the parsed product count shown in the log>.`;
  } else if (/< 90% of (approved|last written)/.test(text)) {
    cause = "The store's catalogue returned far fewer products than usual. Nothing was written.";
    action = `Check the store's site. If the drop is real, ${approve}`;
  } else if (/approval:/.test(text)) {
    cause = 'The approved count did not match this run. Nothing was written.';
    action = `Check the store's available count, then re-approve with the right number. ${approve}`;
  } else {
    cause = 'Too many prices or stock levels changed at once for the safety limits. Nothing was written.';
    action = `Check the store's site. If the change is real, ${approve}`;
  }
  // A robots.txt hold names the change in the subject, so it is understood without opening the mail (E-N8).
  const subject = /policy:/.test(text)
    ? `[BOI] Prices paused for ${storeName}: robots.txt changed, nothing was written`
    : `[BOI] Prices paused for ${storeName}: nothing was written`;
  return { subject, cause, action };
}
