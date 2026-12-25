// Daily topic-queue rule. Dry run unless --apply is passed. A backup of every row that would change is written
// before any update, so the change can be undone from the backup file.
//
// Rules, applied to pending_drafts rows with status 'draft':
//  - news drafts older than 14 days become 'rejected'.
//  - review drafts whose set number (from the title in brackets) has no in-stock priced listing become 'rejected'.
//    An in-stock priced listing is a store_prices row with in_stock true and price_inr above 0.
// discard_reason names the rule, so each rejection can be traced to it.

import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

export const NEWS_MAX_AGE_DAYS = 14;
export const REASON_NEWS = 'daily topic-queue rule: news draft older than 14 days';
export const REASON_UNLISTED = 'daily topic-queue rule: review with no in-stock Indian listing';

/** Pure. The set number written in brackets in a title, e.g. "Star Wars [75192] review" -> "75192". */
export function setNumberFromTitle(title) {
  const m = String(title ?? '').match(/[\[(](\d{4,6})[\])]/);
  return m ? m[1] : null;
}

/** Pure. True when a news draft is older than the limit. */
// The table's columns are draft_format and draft_title; format and title are read too, for rows made by hand.
export const formatOf = (row) => row.draft_format ?? row.format;
export const titleOf = (row) => row.draft_title ?? row.title;

export function isStaleNews(row, now) {
  if (formatOf(row) !== 'news' || !row.created_at) return false;
  const ageDays = (now.getTime() - new Date(row.created_at).getTime()) / 86_400_000;
  return ageDays > NEWS_MAX_AGE_DAYS;
}

/** Pure. True when a review draft has no in-stock priced listing for its set number. */
export function isUnlistedReview(row, listedSetNumbers) {
  if (formatOf(row) !== 'review') return false;
  const setNumber = setNumberFromTitle(titleOf(row));
  if (!setNumber) return false; // no set number in the title: the rule does not apply, leave the row alone
  return !listedSetNumbers.has(setNumber);
}

/** Pure. The rows to reject, with the reason for each. */
export function planChanges(drafts, listedSetNumbers, now) {
  const changes = [];
  for (const row of drafts) {
    if (isStaleNews(row, now)) changes.push({ id: row.id, reason: REASON_NEWS, row });
    else if (isUnlistedReview(row, listedSetNumbers)) changes.push({ id: row.id, reason: REASON_UNLISTED, row });
  }
  return changes;
}

/**
 * Pure. Set numbers that have at least one in-stock priced listing. Prices name their set by id, so the set number is
 * looked up from numberById (set id -> set number). Without a map, the id is used as given (tests with set numbers).
 */
export function listedSetNumbers(priceRows, numberById = null) {
  const set = new Set();
  for (const r of priceRows) {
    if (r.in_stock === true && Number(r.price_inr) > 0) {
      const n = numberById ? numberById.get(String(r.set_id)) : String(r.set_id);
      if (n) set.add(n);
    }
  }
  return set;
}

async function readAll(sb, table, select, filter) {
  const out = [];
  const PAGE = 1000;
  for (let offset = 0; ; offset += PAGE) {
    let q = sb.from(table).select(select).range(offset, offset + PAGE - 1);
    q = filter(q);
    const { data, error } = await q;
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const backupArg = process.argv.find(a => a.startsWith('--backup='));
  const backupPath = backupArg ? backupArg.slice('--backup='.length) : 'topic-queue-backup.json';
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error('::error::NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set.');
    process.exit(1);
  }
  const sb = createClient(url, key);
  const now = new Date();
  const drafts = await readAll(sb, 'pending_drafts', '*', q => q.eq('status', 'draft'));
  const sets = await readAll(sb, 'sets', 'id, set_number', q => q);
  const numberById = new Map(sets.map(s => [String(s.id), String(s.set_number)]));
  const prices = await readAll(sb, 'store_prices', 'set_id, in_stock, price_inr', q => q.eq('in_stock', true));
  const listed = listedSetNumbers(prices, numberById);
  const changes = planChanges(drafts, listed, now);

  console.log(`[topic-queue] drafts ${drafts.length}; to reject ${changes.length} (news ${changes.filter(c => c.reason === REASON_NEWS).length}, unlisted review ${changes.filter(c => c.reason === REASON_UNLISTED).length}); mode ${apply ? 'APPLY' : 'dry run'}`);
  if (changes.length === 0) return;

  // Backup before any write: every row that would change, whole, with the time of the backup.
  fs.writeFileSync(backupPath, JSON.stringify({ taken_at: now.toISOString(), rows: changes.map(c => c.row) }, null, 2));
  console.log(`[topic-queue] backup written: ${backupPath} (${changes.length} rows)`);
  if (!apply) return;

  for (const c of changes) {
    const { error } = await sb.from('pending_drafts')
      .update({ status: 'rejected', discard_reason: c.reason })
      .eq('id', c.id)
      .eq('status', 'draft');
    if (error) throw error;
    console.log(`[topic-queue] rejected ${c.id}: ${c.reason}`);
  }
}

if (process.argv[1] && process.argv[1].endsWith('topic-queue-rule.mjs')) {
  main().catch(err => {
    console.error(`::error::${err.message}`);
    process.exit(1);
  });
}
