'use strict';
/**
 * RADAR-03 — Signal classifier + pending_drafts writer
 *
 * Reads raw_signals where dedup_status IN ('unique', 'cross_source_primary'),
 * scores and classifies each signal, writes qualifying signals to pending_drafts.
 *
 * Scoring (max 9 pts):
 *   Tier 1 = 5 | Tier 2 = 4 | Tier 3 = 3 | Tier 4 = 2 | Tier 5 = 1
 *   Has body (>20 chars): +2
 *   Published < 7 days ago: +2 | < 30 days: +1
 *
 * Qualify threshold: score >= 4
 *   Tier 1 always qualifies. Tier 2 always qualifies.
 *   Tier 3 qualifies if has body OR published <7d. Tier 4/5 almost never qualify.
 *
 * Format classification (keyword-based, first match wins):
 *   community  → skipped (MOC/discussion/help threads — not draftable)
 *   review     → draft_format: 'review'
 *   set-release / default → draft_format: 'news'
 *   Rebrickable API signals (source_type='api') → null (skip drafting — catalogue data, not editorial)
 *
 * Opinion is NOT produced here (Nav & Content Overhaul, 2026-08-09) — it's a
 * deterministic fortnightly branch, not a reactive classification. See
 * scripts/radar/opinion-cadence.js, which runs as the next step in
 * radar.yml and reclassifies one of THIS run's 'news' rows to 'opinion' on
 * a 14-day cycle, preferring one that matches opinion-signal.js's
 * OPINION_RE (the regex this file used to use as an autonomous trigger).
 *
 * Idempotency note: pending_drafts has NO unique constraint on source_url
 * (dropped by migration 20260503120000_pending_drafts_iteration.sql to
 * allow multiple iteration rows per source — see CLAUDE.md). The line that
 * used to claim a UNIQUE INDEX enforced this was wrong as of that
 * migration; re-running this script safely avoids duplicates only via the
 * fetchExistingUrls() pre-check below (a real, working guard — just an
 * application-level one, not a DB constraint).
 *
 * Usage:
 *   node scripts/radar/classify-signals.js --dry-run
 *   node scripts/radar/classify-signals.js --dry-run --verbose
 *   node scripts/radar/classify-signals.js --limit 20
 */

require('dotenv').config({ path: '.env.local' });
const fs = require('fs');
const { createClient } = require('@supabase/supabase-js');
const { isFillerPattern } = require('./filler-patterns');
const { buyerRelevance, newRelevanceContext, ADVENT_RE, WEEK_MS } = require('./buyer-relevance');
const { isAutoApproveTier } = require('./auto-approve-policy');

// ── CLI flags ─────────────────────────────────────────────────────────────────
const DRY_RUN = process.argv.includes('--dry-run');
const VERBOSE = process.argv.includes('--verbose');
const LIMIT   = (() => {
  const i = process.argv.indexOf('--limit');
  return i !== -1 ? parseInt(process.argv[i + 1], 10) : Infinity;
})();

// ── Env ───────────────────────────────────────────────────────────────────────
const SUPABASE_URL         = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

// ── Scoring ───────────────────────────────────────────────────────────────────

const TIER_SCORE = { 1: 5, 2: 4, 3: 3, 4: 2, 5: 1 };
// BOI_QUALIFY_THRESHOLD_FILE, when set, is a JSON file {"qualify_threshold": N}. A set file that cannot be read or is not a whole number from 1 to 10 stops the run.
const QUALIFY_THRESHOLD = (() => {
  const f = process.env.BOI_QUALIFY_THRESHOLD_FILE;
  if (!f) return 4;
  const v = JSON.parse(fs.readFileSync(f, 'utf8')).qualify_threshold;
  if (!Number.isInteger(v) || v < 1 || v > 10) throw new Error('threshold file not valid; stopped');
  return v;
})();
const NOW_MS = Date.now();
const DAY_MS = 86_400_000;

function scoreSignal(signal) {
  let pts = TIER_SCORE[signal.source_tier] ?? 1;
  if (signal.body && signal.body.length > 20) pts += 2;
  if (signal.published_at) {
    const ageMs = NOW_MS - new Date(signal.published_at).getTime();
    if (ageMs < 7  * DAY_MS) pts += 2;
    else if (ageMs < 30 * DAY_MS) pts += 1;
  }
  return pts;
}

// ── Classification ────────────────────────────────────────────────────────────

// community signals: MOC posts, weekly threads, help/advice — not draftable
const COMMUNITY_RE  = /\b(moc|ama|weekly|thread|discussion|question|help|advice|tips?|haul|showcase|share|digest|round.?up|headline|contest)\b/i;
// review signals: hands-on, verdict, rating
const REVIEW_RE     = /\b(review|verdict|worth it|hands.?on|unboxing|rating|tested|first.?impression|in.?depth)\b/i;

function classifyFormat(signal) {
  // Rebrickable API = structured catalogue data — skip drafting (not editorial)
  if (signal.source_type === 'api') return null;

  const t = (signal.title || '').toLowerCase();

  // Community check first — skip these entirely
  if (COMMUNITY_RE.test(t)) return null;

  // Specificity order: review > news (default). Opinion is deliberately not
  // classified here — see opinion-cadence.js.
  if (REVIEW_RE.test(t))  return 'review';
  return 'news';
}

// ── DB helpers ────────────────────────────────────────────────────────────────

async function fetchCandidates() {
  const { data, error } = await sb
    .from('raw_signals')
    .select('id, source_name, source_tier, source_type, url, title, body, published_at, fetched_at')
    .in('dedup_status', ['unique', 'cross_source_primary'])
    .order('fetched_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

// Paginate to bypass PostgREST 1000-row default cap
async function fetchExistingUrls() {
  const seen = new Set();
  const PAGE = 1000;
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await sb
      .from('pending_drafts')
      .select('source_url')
      .range(offset, offset + PAGE - 1);
    if (error) throw error;
    for (const r of data ?? []) seen.add(r.source_url);
    if ((data ?? []).length < PAGE) break;
  }
  return seen;
}

// Advent titles from the last 7 days in news_articles and pending_drafts (draft or approved). Matched as the word
// "advent" in code, so "Adventure" does not count. Throws if either read fails.
async function fetchRecentAdventCount() {
  const since = new Date(Date.now() - WEEK_MS).toISOString();
  const news = await sb.from('news_articles').select('title').gte('published_at', since).limit(1000);
  if (news.error) throw news.error;
  const drafts = await sb.from('pending_drafts').select('source_title')
    .in('status', ['draft', 'approved']).gte('created_at', since).limit(1000);
  if (drafts.error) throw drafts.error;
  const hits = (news.data ?? []).filter((r) => ADVENT_RE.test(r.title || ''))
    .concat((drafts.data ?? []).filter((r) => ADVENT_RE.test(r.source_title || '')));
  return hits.length;
}

async function writeDrafts(drafts) {
  // Plain insert — pre-filtering via fetchExistingUrls handles idempotency.
  // 23505 unique_violation is caught as a soft warning (race condition guard only).
  const BATCH = 100;
  for (let i = 0; i < drafts.length; i += BATCH) {
    const chunk = drafts.slice(i, i + BATCH);
    const { error } = await sb.from('pending_drafts').insert(chunk);
    if (error) {
      if (error.code === '23505') {
        console.warn(`  WARN: duplicate source_url in batch ${i}–${i + chunk.length} (skipped)`);
      } else {
        throw error;
      }
    }
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

(async () => {
  const t0   = Date.now();
  const mode = DRY_RUN ? ' [DRY-RUN]' : '';
  console.log(`━━ RADAR-03 classifier${mode} ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);

  const [candidates, existingUrls] = await Promise.all([
    fetchCandidates(),
    fetchExistingUrls(),
  ]);
  console.log(`Candidates: ${candidates.length} (unique + cross_source_primary)`);
  console.log(`Already in pending_drafts: ${existingUrls.size}`);
  console.log('');

  const limited = LIMIT === Infinity ? candidates : candidates.slice(0, LIMIT);

  let countSkippedExisting = 0;
  let countCommunity       = 0;
  let countBelowThreshold  = 0;
  let countSkippedFiller   = 0;
  let countQueued          = 0;
  let countAutoApproved    = 0;
  // No 'opinion' key here — classifyFormat() can no longer produce it (see
  // opinion-cadence.js), so a permanently-zero counter would be misleading
  // rather than informative.
  const byFormat           = { news: 0, review: 0 };
  const drafts             = [];
  const fillerDrafts       = [];
  // Advent limit across runs (see buyer-relevance.js). A failed read rejects every Advent title.
  let recentAdvent = 0;
  let adventCheckFailed = false;
  try {
    recentAdvent = await fetchRecentAdventCount();
  } catch (err) {
    adventCheckFailed = true;
    console.warn(`[relevance] Advent check read failed; Advent titles will be rejected: ${err.message || err}`);
  }
  const relevanceCtx       = newRelevanceContext({ recentAdventFound: recentAdvent > 0, adventCheckFailed });
  let countSkippedRelevance = 0;

  for (const sig of limited) {
    if (existingUrls.has(sig.url)) {
      countSkippedExisting++;
      continue;
    }

    const format = classifyFormat(sig);

    if (format === null) {
      countCommunity++;
      if (VERBOSE) {
        console.log(`  [SKIP:community] T${sig.source_tier} ${sig.source_name} | "${sig.title.slice(0, 70)}"`);
      }
      continue;
    }

    const pts = scoreSignal(sig);

    if (pts < QUALIFY_THRESHOLD) {
      countBelowThreshold++;
      if (VERBOSE) {
        console.log(`  [SKIP:score=${pts}] T${sig.source_tier} ${sig.source_name} | "${sig.title.slice(0, 70)}"`);
      }
      continue;
    }

    if (isFillerPattern(sig.title)) {
      countSkippedFiller++;
      fillerDrafts.push({
        source_url          : sig.url,
        source_title        : sig.title,
        source_excerpt      : sig.body ? sig.body.slice(0, 500).trim() : null,
        source_published_at : sig.published_at || null,
        draft_format        : format,
        status              : 'rejected',
        discard_reason      : 'filler_pattern_skipped: title matches Brickset "Random <type> of the (day|week)" recurring filler pattern.',
      });
      if (VERBOSE || DRY_RUN) {
        console.log(`  [SKIP:filler] T${sig.source_tier} ${sig.source_name} | "${sig.title.slice(0, 70)}"`);
      }
      continue;
    }

    const relevance = buyerRelevance(sig, relevanceCtx);
    if (!relevance.keep) {
      countSkippedRelevance++;
      fillerDrafts.push({
        source_url          : sig.url,
        source_title        : sig.title,
        source_excerpt      : sig.body ? sig.body.slice(0, 500).trim() : null,
        source_published_at : sig.published_at || null,
        draft_format        : format,
        status              : 'rejected',
        discard_reason      : `buyer_relevance_skipped: ${relevance.reason}`,
      });
      if (VERBOSE || DRY_RUN) {
        console.log(`  [SKIP:relevance] T${sig.source_tier} ${sig.source_name} | "${sig.title.slice(0, 70)}" -- ${relevance.reason}`);
      }
      continue;
    }

    countQueued++;
    byFormat[format]++;
    // Incremental update (CRITICAL-2, 2026-06-28) — existingUrls was a static
    // snapshot taken once before this loop. Without this line, two candidates
    // for the same URL within one run both pass the existingUrls.has() check
    // above and both get queued, producing duplicate published_drafts rows.
    // Primary fix is in dedupe-signals.js (Pass 0); this is defense in depth.
    existingUrls.add(sig.url);

    // Auto-approve policy (2026-06-29, Abhinav, explicit) — see
    // scripts/radar/auto-approve-policy.js for the full rationale and the
    // unit-tested decision logic. This does NOT touch any downstream
    // quality gate (factuality, source fidelity, voice, Gate 7) — those
    // still run on every draft regardless of tier, exactly as before. This
    // only removes the human judgment call on whether a TOPIC from a
    // trusted source is worth covering at all; it does not relax any check
    // on whether the eventual ARTICLE is accurate or well-written.
    const autoApprove = isAutoApproveTier(sig.source_tier);
    if (autoApprove) countAutoApproved++;

    if (DRY_RUN || VERBOSE) {
      const routeLabel = autoApprove ? 'AUTO-APPROVED' : 'QUEUE(needs approval)';
      console.log(`  [${routeLabel} format=${format} score=${pts}] T${sig.source_tier} ${sig.source_name} | "${sig.title.slice(0, 70)}"`);
    }

    drafts.push({
      source_url          : sig.url,
      source_title        : sig.title,
      source_excerpt      : sig.body ? sig.body.slice(0, 500).trim() : null,
      source_published_at : sig.published_at || null,
      draft_format        : format,
      status              : autoApprove ? 'approved' : 'draft',
      ...(autoApprove ? {
        approved_at: new Date().toISOString(),
        // Distinct from the manual-approval action's approved_by:'admin' —
        // this was not a human decision, and the audit trail should say so
        // honestly rather than look identical to a real admin click.
        approved_by: 'radar-auto-tier1-2',
      } : {}),
    });
  }

  if (!DRY_RUN && drafts.length > 0) {
    await writeDrafts(drafts);
    console.log(`Wrote ${drafts.length} rows to pending_drafts.`);
  } else if (DRY_RUN) {
    console.log(`[DRY-RUN] Would write ${drafts.length} rows to pending_drafts.`);
  }

  if (!DRY_RUN && fillerDrafts.length > 0) {
    await writeDrafts(fillerDrafts);
    console.log(`Wrote ${fillerDrafts.length} rejected rows to pending_drafts (status=rejected; discard_reason=filler_pattern_skipped or buyer_relevance_skipped).`);
  } else if (DRY_RUN && fillerDrafts.length > 0) {
    console.log(`[DRY-RUN] Would write ${fillerDrafts.length} rejected rows to pending_drafts.`);
  }

  const dur = ((Date.now() - t0) / 1000).toFixed(1);
  console.log('');
  console.log(
    `CLASSIFY SUMMARY: candidates=${limited.length}` +
    ` skipped_existing=${countSkippedExisting}` +
    ` skipped_community=${countCommunity}` +
    ` below_threshold=${countBelowThreshold}` +
    ` skipped_filler=${countSkippedFiller}` +
    ` skipped_relevance=${countSkippedRelevance}` +
    ` queued=${countQueued}` +
    ` (auto_approved=${countAutoApproved} needs_approval=${countQueued - countAutoApproved})` +
    ` (news=${byFormat.news} review=${byFormat.review})` +
    ` duration=${dur}s` +
    (DRY_RUN ? ' [DRY-RUN]' : '')
  );
})().catch(err => {
  console.error('FATAL:', err);
  process.exit(1);
});
