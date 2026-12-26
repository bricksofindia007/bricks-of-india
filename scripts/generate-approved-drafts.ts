import { appendFileSync } from 'node:fs';
import { readPageText, readPageJson } from '../src/lib/page-read';
/**
 * RADAR-04 (batch) — Generate article bodies for all approved pending_drafts
 * that have no draft_body yet.
 *
 * Runs on GitHub Actions (no Netlify function timeout).
 * Also safe to run locally:
 *   npx tsx --env-file=.env.local scripts/generate-approved-drafts.ts
 *   npx tsx --env-file=.env.local scripts/generate-approved-drafts.ts --limit 3
 *
 * Prompt and lint logic lives in src/lib/prompts/draft-prompt.ts and src/lib/lint.ts.
 * Generation with Gemini→Cerebras failover lives in src/lib/generate-with-failover.ts.
 * Rate: rolling 10-calls/60s window (free tier RPM) plus a 4-6s minimum gap
 * between consecutive calls — the window alone permits bursting all 10 calls
 * in under a second, which is correct for total-volume RPM but still looks
 * like a burst/QPS spike server-side. Pacing applies at any billing tier.
 */

import { resolveSourceSet } from '../src/lib/set-identity-read';
import { sendAlert } from './lib/alert.mjs';
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import { createClient } from '@supabase/supabase-js';
import { generateWithFailover, BothProvidersFailedError, type DraftGenerationInput, type GenerationOutcome } from '../src/lib/generate-with-failover';
import { writerPreflight, writerPostcheck, saleFactsForWriter, WriterHeld, type WriterFinding } from '../src/lib/writer-guard';
import { articleOnly, isSaleOrProgrammeTopic, reviewWaitReason } from '../src/lib/news-writer-mends';
import { dryRunKeep, dryRunReason } from '../src/lib/dry-run-keep';
import { paidCallCount, setPaidCallCap, PaidCallCapReached } from '../src/lib/paid-calls';
import { getSecret } from '../src/lib/get-secret';
import { passesAutoPublishGates } from '../src/lib/auto-publish-gate';
import { publishOneDraft, PublishInsertError, UnsourcedReviewRefused } from '../src/lib/publish-draft';
import { reviewListingCheck } from './lib/review-listing-guard.mjs';
import { buildRetailerSourcePriceContext } from '../src/lib/prompts/draft-prompt';
import { STORE_DISPLAY_NAME } from './lib/reviews-source.mjs';
import { loadRecentNews, cataloguedCandidates, decideSameSet, holdReason } from '../src/lib/same-set-guard';
import { resolveGate14Facts, catalogueFactsPrompt, writeBackPieces, isUnverifiableOnly } from '../src/lib/gate14-facts';
import { blocking } from '../src/lib/gate14';

// #525: prefix of discard_reason for drafts rejected by the quality gates (kept 30 days, then purged).
const REJECTED_BY_GATES = 'rejected_by_gates: ';
import { FEATURE_FLAGS } from '../src/lib/feature-flags';
import { formatHardRuleFailures } from '../src/lib/hard-rules';
import { AiLimitError } from './lib/ai-guard.mjs';
import { sendAlertChecked } from './lib/alert.mjs';
import { guideOpenerAlert } from './lib/guide-opener-alert';

// ── CLI flags ─────────────────────────────────────────────────────────────────

const LIMIT = (() => {
  const i = process.argv.indexOf('--limit');
  return i !== -1 ? parseInt(process.argv[i + 1], 10) : 50;
})();

// Dry run (manual job, news-writer-dry-run.yml): the daily writer runs on the ids given, at most five drafts and ten
// model requests, and nothing is published: each draft is kept as rejected with discard_reason dry_run.
const DRY_RUN = process.env.DRY_RUN === '1';

const DRY_RUN_IDS = (process.env.DRY_RUN_IDS ?? '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 5);
if (DRY_RUN) {
  if (!DRY_RUN_IDS.length) throw new Error('DRY_RUN is set but DRY_RUN_IDS is empty; stopped before any call');
  setPaidCallCap(10);
  // The count goes to the job summary: a number only, no draft text.
  process.on('exit', () => {
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `paid model requests: ${paidCallCount()} of 10\n`);
  });
}

const DRAFT_ID = (() => {
  const i = process.argv.indexOf('--id');
  return i !== -1 ? process.argv[i + 1] : null;
})();

// Token-bucket rate limiter: tracks the wall-clock timestamp of each Gemini
// slot acquisition. Before each call we ensure fewer than GEMINI_RPM_LIMIT
// slots have been taken within the rolling GEMINI_WINDOW_MS window.
// This is more precise than the old fixed DELAY_MS approach: a fixed pre-call
// sleep can't account for cases where many calls fail quickly (< 1 s each),
// which could put 8-9 calls into a single 60 s window and trigger Gemini's
// rolling-window rate limit even though each individual inter-call gap was ≥ 7 s.
const GEMINI_RPM_LIMIT = 10;
const GEMINI_WINDOW_MS = 60_000;
const _geminiCallLog: number[] = [];

// Inter-request pacing (2026-07-05): the rolling-window limiter above bounds
// total calls per minute but not their spacing — it will happily let all 10
// through in under a second if the window is otherwise empty. That's correct
// for RPM accounting but still bursty enough to look like a QPS spike to
// Gemini's servers, independent of which billing tier/quota applies. Enforce
// a minimum 4-6s (randomized, not a fixed cadence) gap between consecutive
// calls on top of the window check.
const GEMINI_MIN_GAP_MS = 4_000;
const GEMINI_MAX_GAP_MS = 6_000;
let _lastGeminiCallAt = 0;

async function acquireGeminiSlot(): Promise<void> {
  while (true) {
    const now = Date.now();
    while (_geminiCallLog.length > 0 && now - _geminiCallLog[0] >= GEMINI_WINDOW_MS) {
      _geminiCallLog.shift();
    }
    if (_geminiCallLog.length >= GEMINI_RPM_LIMIT) {
      const waitMs = GEMINI_WINDOW_MS - (now - _geminiCallLog[0]) + 150;
      console.log(`  [rate-limit] ${_geminiCallLog.length}/10 slots used in last 60 s — waiting ${(waitMs / 1000).toFixed(1)} s`);
      await new Promise<void>(r => setTimeout(r, waitMs));
      continue;
    }

    const targetGap = GEMINI_MIN_GAP_MS + Math.random() * (GEMINI_MAX_GAP_MS - GEMINI_MIN_GAP_MS);
    const sinceLastCall = now - _lastGeminiCallAt;
    if (_lastGeminiCallAt > 0 && sinceLastCall < targetGap) {
      const waitMs = targetGap - sinceLastCall;
      console.log(`  [pacing] ${(sinceLastCall / 1000).toFixed(1)} s since last call — waiting ${(waitMs / 1000).toFixed(1)} s more`);
      await new Promise<void>(r => setTimeout(r, waitMs));
      continue;
    }

    _geminiCallLog.push(now);
    _lastGeminiCallAt = now;
    return;
  }
}

// ── Env ───────────────────────────────────────────────────────────────────────

const SUPABASE_URL    = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY     = getSecret('SUPABASE_SERVICE_ROLE_KEY');
const GEMINI_KEY      = getSecret('GEMINI_API_KEY');
const GROQ_KEY        = getSecret('GROQ_API_KEY');
const CEREBRAS_KEY    = getSecret('CEREBRAS_API_KEY');

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}
if (!GEMINI_KEY) {
  console.error('Missing GEMINI_API_KEY');
  process.exit(1);
}

const sb = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

// ── Generation constants ──────────────────────────────────────────────────────

const SKIP_FETCH_DOMAINS = new Set([
  'rebrickable.com', 'youtube.com', 'reddit.com', 'i.redd.it',
]);
const UA = 'BricksOfIndia-RadarBot/1.0 (+https://bricksofindia.com)';

const INDIA_STORE_PRIORITY: Record<string, number> = { mybrickhouse: 1, toycra: 2 };
const INDIA_STORE_LABELS:   Record<string, string>  = { mybrickhouse: 'LEGO.in', toycra: 'Toycra' };

// ── Helpers ───────────────────────────────────────────────────────────────────

async function fetchFullBody(url: string): Promise<string | null> {
  let hostname: string;
  try { hostname = new URL(url).hostname.replace(/^www\./, ''); }
  catch { return null; }
  if (SKIP_FETCH_DOMAINS.has(hostname)) return null;

  try {
    const { load } = await import('cheerio');
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept': 'text/html' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const html = await readPageText(res);
    const $ = load(html);

    $('nav, header, footer, aside, script, style, iframe, figure').remove();
    $('.sidebar, .widget-area, .widget, #sidebar, .advertisement, .ads').remove();
    $('[class*="share-"], [class*="-share"], [class*="social-"], [class*="related-"], ' +
      '[class*="comment-"], [class*="-comments"], .commentlist, .sharedaddy').remove();

    const SELECTORS = ['article', '.post-content', '.entry-content', '.article-body', '.layout-grid-content'];
    for (const sel of SELECTORS) {
      const text = $(sel).first().text().replace(/\s+/g, ' ').trim();
      if (text.length >= 300) return text.slice(0, 4000);
    }
    const parts: string[] = [];
    $('main p').each((_, el: any) => { const t = $(el).text().trim(); if (t) parts.push(t); });
    const joined = parts.join(' ');
    if (joined.length >= 300) return joined.slice(0, 4000);
    return null;
  } catch { return null; }
}

export function extractSetNumber(sourceUrl: string, sourceTitle: string | null): string | null {
  const urlMatch = sourceUrl.match(/\/(?:sets?|products?)\/(\d{4,6})(?:[-/]|$)/i);
  if (urlMatch) return urlMatch[1];
  const titleStr = sourceTitle ?? '';
  const titleMatch = titleStr.match(/\b(\d{4,6})(?:-\d+)?\b/);
  return titleMatch ? titleMatch[1] : null;
}

function fmtInr(n: number): string {
  const s    = Math.round(n).toString();
  const last3 = s.slice(-3);
  const rest  = s.slice(0, -3);
  if (!rest) return last3;
  return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
}

// 2026-09-26: the model must see WHICH set the prices belong to, so it can't
// attach them to a different product (Donkey Kong "(2000)" incident).
function setIdentityHeader(setNumber: string | null, setName?: string | null): string {
  return setNumber && setName
    ? `SET IDENTIFIED: ${setNumber} "${setName}" (catalogue). Attach the prices below ONLY to this set; cite no other set numbers unless the source names them.
`
    : '';
}

/** Brickset availability "LEGO Gift with Purchase" (one call; false on any failure -> the old path). */
async function bricksetIsGwp(setNumber: string): Promise<boolean> {
  const key = getSecret('BRICKSET_API_KEY');
  if (!key) return false;
  try {
    const params = JSON.stringify({ setNumber: `${setNumber}-1`, pageSize: 1 });
    const r = await fetch(`https://brickset.com/api/v3.asmx/getSets?apiKey=${encodeURIComponent(key)}&userHash=&params=${encodeURIComponent(params)}`, { signal: AbortSignal.timeout(8000) });
    const j = r.ok ? await readPageJson(r) as { status?: string; sets?: { availability?: string }[] } : null;
    return j?.status === 'success' && j.sets?.[0]?.availability === 'LEGO Gift with Purchase';
  } catch { return false; }
}

export async function buildIndiaPriceContext(setNumber: string | null, setName?: string | null): Promise<string> {
  const head = setIdentityHeader(setNumber, setName);
  if (!setNumber) return 'INDIA PRICE DATA: set number could not be identified. Acknowledge price uncertainty; do not state a specific figure.';

  const { data: sp } = await sb
    .from('store_prices')
    .select('store_id, price_inr, in_stock')
    .eq('set_id', setNumber);

  const priced = (sp ?? [])
    .sort((a: any, b: any) => (INDIA_STORE_PRIORITY[a.store_id] ?? 9) - (INDIA_STORE_PRIORITY[b.store_id] ?? 9));

  if (priced.length > 0) {
    const lines = priced.map((p: any) => {
      const label = INDIA_STORE_LABELS[p.store_id] ?? p.store_id;
      const stock = p.in_stock ? '' : ' (may be out of stock)';
      return `  ${label}: ₹${fmtInr(Number(p.price_inr))}${stock}`;
    });
    return head + `INDIA PRICE DATA — use these exact figures, do not calculate:\n${lines.join('\n')}`;
  }

  const { data: setRow } = await sb
    .from('sets')
    .select('lego_mrp_inr, is_gwp')
    .eq('set_number', setNumber)
    .maybeSingle();

  // P10 item 4 (behind FEATURE_FLAGS.gwpNoPriceContext): a gift with purchase that no Indian
  // store lists has NO price. Without this branch the "USD x 1.35" estimate below turned spend
  // thresholds into invented import prices (40900: US$100 -> "₹12,600"; 11 articles found).
  // Checked before the MRP branch: some GWPs carry a catalogue MRP (40697).
  if (FEATURE_FLAGS.gwpNoPriceContext && (setRow?.is_gwp === true || await bricksetIsGwp(setNumber))) {
    return head + `INDIA PRICE DATA: ${setNumber} is a GIFT WITH PURCHASE and no Indian store lists it on its own. It is NOT sold separately and has NO retail price. Do NOT state or estimate any price, import price or ₹/$ figure for it. Say it isn't sold separately and comes free with a qualifying LEGO order; a spend threshold may be mentioned only as the requirement to get it, never as its price. Verdict: IMPORT ONLY.`;
  }
  if (setRow?.lego_mrp_inr) {
    return head + `INDIA PRICE DATA: Official LEGO India MRP ₹${fmtInr(Number(setRow.lego_mrp_inr))} (no live store prices). Use this figure.`;
  }

  // G19 + chat (1 Oct 2026): no US-price formula. The model states that Indian pricing isn't announced.
  return head + `INDIA PRICE DATA: no store prices or official India MRP in our database. Do NOT estimate an Indian price from a US, UK or EU price, an exchange rate or any formula, and give no ₹ figure for this set. In the India Paragraph write exactly: "Official Indian pricing hasn't been announced yet." Then name the stores to watch (Toycra and LEGO.in).`;

}

// ── Auto-publish ──────────────────────────────────────────────────────────────
// makeSlug() and the local fetchOgImage() were removed 2026-06-28 — superseded
// by generateSlug() and the full hero-image resolution chain in
// src/lib/publish-draft.ts, used via publishOneDraft() below.

// Unified 2026-06-28 (full merge with publish-drafts.mjs / actions.ts):
// autoPublish() now delegates to the shared publishOneDraft() in
// src/lib/publish-draft.ts instead of its own news-only, no-hero-fallback-
// guarantee, no-review-schema implementation. This is what actually lets
// review/opinion/guide drafts auto-publish on a clean gate pass (Abhinav,
// this session: "let review/opinion/guide auto-publish too, IF they pass
// the exact same gates as news") — passesAutoPublishGates() already checks
// outcome.lintResult.overallPass uniformly per format; this function used
// to only know how to write to news_articles regardless of format, which
// would have silently mislabeled review/opinion/guide content. Now it uses
// the same resolveTarget()/insert/hero-fallback path as every other publish
// call site, including the verdict+set_number columns for review-format
// (feeds buildReviewSchema()).
//
// The outcome's lintResult was already computed moments ago by
// generateBodyWithFailover() — constructing updated_at as "now" makes
// publishOneDraft's freshness check correctly skip a redundant live re-lint
// of something this process just linted itself.
async function autoPublish(draft: any, outcome: GenerationOutcome): Promise<{ path: string; slug: string }> {
  const publishable = {
    id:                  draft.id,
    draft_title:         outcome.title,
    draft_body:          outcome.body,
    draft_verdict:       outcome.verdict,
    draft_rating:        outcome.rating,
    draft_format:        outcome.format,
    word_count:          outcome.wordCount,
    source_url:          draft.source_url,
    source_title:        draft.source_title,
    source_excerpt:      draft.source_excerpt,
    lint_result:         outcome.lintResult,
    updated_at:          new Date().toISOString(),
    // Retailer-pipeline metadata (2026-07-30) — undefined (not null) for
    // RADAR-sourced drafts, so publishOneDraft's `draft.source_retailer`
    // check behaves the same as "column absent" for every other content type.
    source_retailer:     draft.source_retailer ?? undefined,
    source_price_inr:    draft.source_price_inr ?? undefined,
    source_stock_status: draft.source_stock_status ?? undefined,
    source_checked_at:   draft.source_checked_at ?? undefined,
    draft_category:      draft.draft_category ?? undefined,
  };

  const { path, slug } = await publishOneDraft(publishable, sb);

  const { error: markErr } = await sb.from('pending_drafts').update({
    provider:                 outcome.provider,
    requires_manual_approval: false,
  }).eq('id', draft.id);
  if (markErr) {
    // publishOneDraft already wrote status='published' + published_url —
    // this second update only adds provider/requires_manual_approval, which
    // are specific to the generation pipeline's telemetry, not something
    // publishOneDraft's shared callers (cron, admin button) need to know.
    console.error('[supabase-write] table=pending_drafts op=update(autoPublish-provider) error:', markErr);
  }

  return { path, slug };
}

// ── Per-draft generation wrapper ──────────────────────────────────────────────

async function generateBodyWithFailover(draft: any, batchOpeners?: string[]): Promise<GenerationOutcome & { writerFindings: WriterFinding[] }> {
  if (!draft.draft_format) throw new Error('Draft has no format — re-run RADAR-03');

  // Set identity (2026-09-26): catalogue number AND matching catalogue name,
  // never "the first number in the title" -- see src/lib/set-identity.ts.
  const resolvedSet = await resolveSourceSet(sb, draft.source_url, draft.source_title ?? null, draft.source_excerpt ?? null);
  const setNumber = resolvedSet?.setNumber ?? null;

  // The writer's refusal and the set facts from our tables (shared with the admin button; writer-guard.ts).
  const pre = await writerPreflight(sb, { title: draft.source_title ?? '', setNumber });

  // Reviews sourced from the MyBrickHouse/Toycra retailer pipeline (2026-07-30)
  // carry their own confirmed price/stock, fetched moments before this draft
  // was queued — always more current and more authoritative than a fresh
  // store_prices lookup here, and framed so the model never estimates or
  // invents a number. RADAR-sourced drafts (source_retailer is null) are
  // unaffected — they still go through buildIndiaPriceContext() exactly as
  // before.
  const [fullBody, indiaPriceContext, saleFacts] = await Promise.all([
    // The article only: readers' comments under it are never a source (news-writer-mends.ts).
    fetchFullBody(draft.source_url).then((b: string | null) => (b ? articleOnly(b) : b)),
    draft.source_retailer
      ? Promise.resolve(buildRetailerSourcePriceContext({
          retailerDisplayName: (STORE_DISPLAY_NAME as Record<string, string>)[draft.source_retailer as string] ?? draft.source_retailer,
          priceInrFormatted:   fmtInr(Number(draft.source_price_inr)),
          stockStatus:         draft.source_stock_status,
          checkedAt:           draft.source_checked_at,
        }))
      : buildIndiaPriceContext(setNumber, resolvedSet?.name)
          .catch(() => 'INDIA PRICE DATA: price lookup failed. Acknowledge price uncertainty; do not state a specific figure.'),
    isSaleOrProgrammeTopic(draft.source_title ?? '') ? saleFactsForWriter() : Promise.resolve(null),
  ]);

  // Evidence trail (2026-09-26): the exact set/price context the model was
  // given, per draft, in the run log -- so a wrong price or set citation can
  // be traced from evidence rather than inferred.
  console.log(`[context] draft=${draft.id} set=${setNumber ?? 'none'} via=${resolvedSet?.via ?? '-'} name=${JSON.stringify(resolvedSet?.name ?? null)} price_context=${JSON.stringify(indiaPriceContext)}`);

  // Gate 14 (#398 1b): catalogue facts for review drafts. Shadow unless
  // FEATURE_FLAGS.gate14ReviewEnforce (step 1d). A failed lookup = no facts,
  // and the draft proceeds exactly as before (shadow) -- see gate14-facts.ts.
  let gate14: DraftGenerationInput['gate14'];
  let factsBlock = '';
  const g14News = draft.draft_format === 'news' && FEATURE_FLAGS.gate14News;
  if ((draft.draft_format === 'review' || g14News) && setNumber) {
    const enforce = draft.draft_format === 'review' ? FEATURE_FLAGS.gate14ReviewEnforce : FEATURE_FLAGS.gate14NewsEnforce;
    const resolved = await resolveGate14Facts(sb, setNumber, {
      rebrickableKey: getSecret('REBRICKABLE_API_KEY'), bricksetKey: getSecret('BRICKSET_API_KEY'),
    }).catch((e) => { console.warn(`[gate14] facts lookup failed for ${setNumber}: ${(e as Error).message}`); return null; });
    if (resolved) {
      if (draft.source_price_inr) resolved.facts.prices.push(Number(draft.source_price_inr));
      gate14 = { facts: resolved.facts, enforce };
      console.log(`[gate14] ${enforce ? 'enforce' : 'shadow'} facts set=${setNumber} pieces=${resolved.facts.pieces ?? '?'}(${resolved.piecesSource ?? '-'}) minifigs=${resolved.facts.minifigs ?? '?'}(${resolved.minifigsSource ?? '-'}) year=${resolved.facts.year ?? '?'} prices=${resolved.facts.prices.length} mrp=${resolved.facts.mrp.length}`);
      if (enforce) {
        factsBlock = `

${catalogueFactsPrompt(resolved.facts)}`;
        const wb = await writeBackPieces(sb, resolved);
        if (wb !== 'not-needed') console.log(`[gate14] pieces write-back set=${setNumber}: ${wb}`);
      }
    }
  } else if (g14News) {
    // Round 11: a news draft with no catalogued set still gets the rules that need no facts
    // (foreign / import-estimate prices, narrated source).
    gate14 = { facts: { setNumber: '', name: '', pieces: null, minifigs: null, year: null, prices: [], mrp: [], verdict: null, noSet: true }, enforce: FEATURE_FLAGS.gate14NewsEnforce };
    console.log(`[gate14] ${gate14.enforce ? 'enforce' : 'shadow'} news without a catalogued set: price-source and voice rules only`);
  }

  const input: DraftGenerationInput = {
    format:            draft.draft_format as string,
    sourceTitle:       draft.source_title as string | null,
    sourceUrl:         draft.source_url as string,
    sourcePublishedAt: draft.source_published_at as string | null,
    setNumber,
    fullBody,
    sourceExcerpt:     draft.source_excerpt as string | null,
    indiaPriceContext: (pre.setFacts ? pre.setFacts + '\n\n' : '') + indiaPriceContext + (saleFacts ? '\n\n' + saleFacts : '') + factsBlock,
    forceOpinionTake:  draft.opinion_forced_take === true,
    gate14,
  };

  const outcome = await generateWithFailover(input, sb, GEMINI_KEY!, GROQ_KEY ?? undefined, CEREBRAS_KEY ?? undefined, batchOpeners);
  const writerFindings = writerPostcheck({
    body: outcome.body,
    fullBody,
    excerpt: (draft.source_excerpt as string | null) ?? null,
    setName: resolvedSet?.name ?? null,
    verdict: isSaleOrProgrammeTopic(draft.source_title ?? '') ? 'NONE' : outcome.verdict,
  });
  return { ...outcome, writerFindings };
}

// ── Main (entry-point guard — skipped when imported as a module) ──────────────

const IS_MAIN = process.argv[1]?.endsWith('generate-approved-drafts.ts') ||
                process.argv[1]?.endsWith('generate-approved-drafts.js');

if (IS_MAIN) (async () => {
  const t0       = Date.now();
  const limitStr = LIMIT === Infinity ? 'all' : String(LIMIT);
  console.log(`━━ generate-approved-drafts (limit=${limitStr}) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);

  let q = sb
    .from('pending_drafts')
    .select('id, source_url, source_title, source_excerpt, source_published_at, draft_format, draft_title, source_retailer, source_price_inr, source_stock_status, source_checked_at, opinion_forced_take, draft_category, approved_by, discard_reason')
    .eq('status', 'approved')
    .is('draft_body', null)
    .order('created_at', { ascending: true });
  if (DRAFT_ID && DRAFT_ID.length === 36) q = q.eq('id', DRAFT_ID);
  if (DRY_RUN) q = q.in('id', DRY_RUN_IDS);
  const { data: drafts, error } = await q;

  if (error) throw error;

  // Support short prefix IDs (e.g. "93a23b18") — uuid type has no ilike operator in PG
  const matched = DRAFT_ID && DRAFT_ID.length < 36
    ? (drafts ?? []).filter(d => d.id.startsWith(DRAFT_ID))
    : (drafts ?? []);

  const queue = LIMIT === Infinity ? matched : matched.slice(0, LIMIT);
  console.log(`Approved + awaiting body: ${matched.length} total, processing ${queue.length}\n`);

  if (queue.length === 0) {
    console.log('Nothing to generate.');
    return;
  }

  // ── Insert generator_runs row ──────────────────────────────────────────────
  let runId: string | null = null;
  const trigger = process.env.GITHUB_ACTIONS === 'true'
    ? (process.env.GITHUB_EVENT_NAME ?? 'github_action')
    : 'manual';

  const { data: runRow, error: insertErr } = await sb
    .from('generator_runs')
    .insert({
      trigger,
      drafts_attempted: queue.length,
    })
    .select('id')
    .maybeSingle();

  if (insertErr) {
    console.error('[generator] generator_runs insert failed:', insertErr);
    // Continue run anyway — telemetry failure should not block draft processing
  }
  runId = runRow?.id ?? null;

  let geminiAttempted = 0, geminiOk = 0, geminiLintFailed = 0;
  // Renamed from cerebras* 2026-08-19: failoverUsed now covers Groq (new
  // default fallback) as well as Cerebras (opt-in, see feature-flags.ts) --
  // outcome.provider distinguishes which one per-draft; these counters
  // track "any fallback", not Cerebras specifically anymore.
  let fallbackAttempted = 0, fallbackOk = 0, fallbackLintFailed = 0;
  let deferred = 0, failed = 0, bothFailed = 0, publishRejected = 0;

  // Gate 8 same-batch race fix (2026-07-02): bodies published earlier in THIS
  // run, so a later draft in the same batch can't reuse an opener the DB
  // hasn't been queried for yet (both Jul-1 "Your wallet called…" articles
  // shipped in one batch precisely this way).
  const batchOpeners: string[] = [];
  let heldGate14 = 0;  // #398

  // #422 same-set repeat guard (src/lib/same-set-guard.ts): news already
  // published about a set in the last 7 days (one query per run), plus sets
  // published earlier in THIS run (the 40900 pair shipped 41 s apart).
  const recentNews = await loadRecentNews(sb);
  const batchSets = new Map<string, string>();
  let heldSameSet = 0;
  let reviewGuardSkipped = 0;

  for (let i = 0; i < queue.length; i++) {
    await acquireGeminiSlot();

    const draft = queue[i];
    const label = (draft.draft_title || draft.source_title || draft.id).slice(0, 70);
    process.stdout.write(`[${i + 1}/${queue.length}] ${label}... `);

    try {
      // #422: before drafting, so a repeat costs no model tokens.
      const catalogued = await cataloguedCandidates(sb, draft);
      const hit = decideSameSet(draft, catalogued, recentNews, batchSets);
      if (hit && DRY_RUN) {
        const ok = await dryRunKeep(sb, draft.id, null, `dry_run: held (same set ${hit.set_number})`);
        console.log(`DRY RUN: held (same set ${hit.set_number}); save ${ok ? 'ok' : 'failed'}`);
        continue;
      }
      if (hit) {
        const { error: holdErr } = await sb.from('pending_drafts').update({
          status: 'draft',
          discard_reason: holdReason(hit).slice(0, 500),
        }).eq('id', draft.id);
        if (holdErr) {
          console.error('[supabase-write] table=pending_drafts op=update(holdSameSet) error:', holdErr);
          failed++;
        } else {
          heldSameSet++;
        }
        console.log(`HELD (same set ${hit.set_number}: ${hit.path}) -- back in /admin/pending`);
        continue;
      }

      // Interim guard: a review is written only for a set in the catalogue with an in-stock listing.
      // Otherwise the draft is left untouched, ungenerated.
      if (draft.draft_format === 'review') {
        const resolved = await resolveSourceSet(sb, draft.source_url, draft.source_title ?? null, draft.source_excerpt ?? null);
        const listing = await reviewListingCheck(sb, resolved?.setNumber ?? null);
        if (!listing.ok) {
          reviewGuardSkipped++;
          // Back to waiting once, with the reason. It is not picked again until someone approves it again.
          const why = reviewWaitReason(false, resolved?.setNumber ?? null) ?? String(listing.reason);
          if (DRY_RUN) {
            console.log(`[review-guard] dry run, nothing written: ${listing.reason}`);
          } else {
            const { error: wErr } = await sb.from('pending_drafts').update({ status: 'draft', discard_reason: why.slice(0, 500) }).eq('id', draft.id);
            if (wErr) console.error('[supabase-write] table=pending_drafts op=update(reviewWait) error:', wErr);
            console.log(`[review-guard] ${listing.reason}; back to waiting once: ${why}`);
          }
          continue;
        }
      }

      const outcome = await generateBodyWithFailover(draft, batchOpeners);

      if (DRY_RUN) {
        const g14Hold = !!outcome.gate14?.enforce && blocking(outcome.gate14.findings).length > 0;
        const { reason } = dryRunReason(outcome as any, passesAutoPublishGates(outcome), g14Hold);
        const ok = await dryRunKeep(sb, draft.id, outcome, reason);
        console.log(`DRY RUN: ${reason} (${outcome.wordCount}w, provider=${outcome.provider}); save ${ok ? 'ok' : 'failed'}; paid calls so far ${paidCallCount()}`);
        continue;
      }

      // Writer checks (writer-guard.ts): a draft with findings is held for a person, never published.
      if (outcome.writerFindings.length) {
        const rules = [...new Set(outcome.writerFindings.map((f) => f.rule))].join(', ');
        const { error: wErr } = await sb.from('pending_drafts').update({ status: 'draft', discard_reason: `writer_checks: ${rules}`.slice(0, 500) }).eq('id', draft.id);
        if (wErr) { console.error('[supabase-write] table=pending_drafts op=update(holdWriter) error:', wErr); failed++; }
        console.log(`HELD (writer checks: ${rules}) -- back in /admin/pending`);
        continue;
      }
      // Gate 14 (#398): shadow findings are logged only. Enforced (chat, 2 Oct
      // 2026): HOLD-FOR-REVIEW mode, never discard. A draft whose only failing
      // gate is Gate 14 (after the one shared regeneration) goes back to
      // /admin/pending with the findings as its reason, for a person to fix or
      // approve. Drafts that also fail other gates keep those gates' policy.
      if (outcome.gate14) {
        const g = outcome.gate14;
        const hard = blocking(g.findings);
        const advisory = g.findings.length - hard.length;
        if (advisory) console.log(`[gate14] advisory (logged, not held): ${g.findings.filter((x) => x.advisory).map((x) => `[${x.rule}] ${x.detail}`).join('; ')}`);
        console.log(`[gate14] ${g.enforce ? 'enforce' : 'shadow'} findings=${g.findings.length}${g.findings.length ? ' ' + JSON.stringify(g.findings.map((x) => `[${x.rule}] ${x.detail}`)) : ''}`);
        const otherLintFails = Object.entries(outcome.lintResult?.gates ?? {})
          .filter(([name, r]) => name !== 'gate14' && r && !r.pass && r.severity === 'fail').length;
        const otherHardFails = outcome.hardRules.filter((r) => !r.pass).length;
        const gate14Only = hard.length > 0 && otherLintFails === 0 && otherHardFails === 0 && !!outcome.lintResult;
        if (g.enforce && (isUnverifiableOnly(g.findings) || gate14Only)) {
          const reason = `${isUnverifiableOnly(g.findings) ? 'gate14_unverifiable' : 'gate14_hold'}: ${hard.map((x) => `[${x.rule}] ${x.detail}`).join('; ')}`.slice(0, 500);
          const { error: holdErr } = await sb.from('pending_drafts').update({ status: 'draft', discard_reason: reason }).eq('id', draft.id);
          if (holdErr) { console.error('[supabase-write] table=pending_drafts op=update(holdGate14) error:', holdErr); failed++; }
          else heldGate14++;
          console.log(`HELD (Gate 14, ${reason.split(':')[0]}) -- back in /admin/pending`);
          continue;
        }
      }

      // Policy change 2026-06-28 (Abhinav, this session): "let review/opinion/
      // guide auto-publish too, IF they pass the exact same gates as news (no
      // extra human gate)". Previously this condition was format === 'news'
      // only — MEDIUM-13's deliberate human-gate-regardless-of-pass-fail for
      // other formats is superseded by this decision. passesAutoPublishGates()
      // already checks outcome.lintResult.overallPass uniformly per format
      // (factuality, source fidelity, word count, India paragraph, verdict —
      // see src/lib/auto-publish-gate.ts); Gate 7's hard rules (hard-rules.ts)
      // are also already format-aware on their own merits (e.g. A8 correctly
      // allows first-person build claims for review format). So removing the
      // format restriction here doesn't weaken anything — it just lets every
      // format reach the same already-rigorous gate news always had.
      if (!outcome.requiresManualApproval && passesAutoPublishGates(outcome)) {
        const { path, slug } = await autoPublish(draft, outcome);
        batchOpeners.push(outcome.body);
        for (const set of catalogued) batchSets.set(set, `${path}/${slug}`);
        geminiAttempted++;
        if (outcome.failoverUsed) { fallbackAttempted++; fallbackOk++; } else { geminiOk++; }
        const failoverNote = outcome.failoverUsed ? ` [${outcome.provider.toUpperCase()} FAILOVER]` : '';
        console.log(`AUTO-PUBLISHED -> ${path}/${slug} (${outcome.wordCount}w, format=${outcome.format}, provider=${outcome.provider}${failoverNote})`);
      } else {
        // Reaching this branch means !(if-condition) above, which by De
        // Morgan's law is exactly: requiresManualApproval ||
        // !passesAutoPublishGates(outcome). Every reachable case here is a
        // genuine quality-gate failure — there is no remaining "format
        // requires manual review regardless of pass/fail" population now
        // that today's policy change (auto-publish extended to review/
        // opinion/guide) removed MEDIUM-13's carve-out on one side of this
        // if/else, and the reject+delete policy (also today) removed the
        // "park in status=draft forever" destination on the other side.
        // DEFERRED rows (Cerebras-ineligible + Gemini retryable) never reach
        // this branch at all — they're handled in the catch block below.
        //
        // Policy locked 2026-06-28 (Abhinav, this session): a draft that
        // completes generation but genuinely fails quality gates (factuality,
        // source fidelity, lint, or Gate 7 voice/tone) is rejected and deleted
        // outright rather than parked in pending_drafts indefinitely.
        // Rationale: a row sitting in failed_lint/draft forever provides no
        // value and was the dominant contributor to the unbounded backlog
        // growth — see HIGH-52.
        // #187 (2026-09-25): hard-failing lint gates are listed FIRST, by
        // name and reason. Before this, only Gate 7 ids and lint *warnings*
        // were logged -- a guide rejected by a failing gate showed only a
        // Gate 3 WARN, hiding the real cause for three consecutive weeks.
        const failedGates = Object.entries(outcome.lintResult?.gates ?? {})
          .filter(([, g]) => g && !g.pass && g.severity === 'fail')
          .map(([name, g]) => `${name}: ${g!.reason ?? 'fail'}`);
        const failureReasons = [
          ...failedGates,
          ...formatHardRuleFailures(outcome.hardRules),
          ...(outcome.lintResult?.warnings ?? []),
          !outcome.lintResult ? 'lint_runner_threw' : null,
        ].filter(Boolean).join('; ').slice(0, 500);

        // #525 (Abhinav, 2 Oct 2026): keep the rejected draft for 30 days with its reason and text,
        // instead of deleting it; scripts/retention-cleanup.mjs deletes it after that.
        const { error: rejErr } = await sb.from('pending_drafts').update({
          status: 'rejected',
          discard_reason: `${REJECTED_BY_GATES}${failureReasons || 'gate failure'}`.slice(0, 500),
          draft_title: outcome.title, draft_body: outcome.body, word_count: outcome.wordCount,
          provider: outcome.provider, lint_result: outcome.lintResult ?? null,
          updated_at: new Date().toISOString(),
        }).eq('id', draft.id);
        if (rejErr) {
          console.error('[supabase-write] table=pending_drafts op=update(rejectFailed) error:', rejErr);
          throw rejErr;
        }

        geminiAttempted++;
        if (outcome.failoverUsed) { fallbackAttempted++; fallbackLintFailed++; } else { geminiLintFailed++; }
        const failoverNote = outcome.failoverUsed ? ` [${outcome.provider.toUpperCase()} FAILOVER]` : '';
        console.log(`REJECTED, kept 30 days (${outcome.wordCount}w, format=${outcome.format}, provider=${outcome.provider}${failoverNote}) — ${failureReasons || 'gate failure'}`);
        // A guide rejected at the opener gate (after its one regeneration) sends one alert naming the draft.
        const openerAlert = guideOpenerAlert({ format: draft.draft_format, title: draft.draft_title ?? draft.source_title, draftId: draft.id, reasons: failureReasons });
        if (openerAlert) {
          try { await sendAlertChecked(openerAlert.subject, openerAlert.body); }
          catch (alertErr) { console.error(`[guide-opener-alert] not sent: ${(alertErr as Error).message}`); }
        }
      }
    } catch (err: unknown) {
      // A safety-limit refusal stops the whole run (fail loudly); it is not counted as one failed draft.
      if (err instanceof AiLimitError) throw err;
      if (err instanceof PaidCallCapReached) throw err;
      if (err instanceof WriterHeld && DRY_RUN) {
        const ok = await dryRunKeep(sb, draft.id, null, `dry_run: held (${err.reason})`);
        console.log(`DRY RUN: held (${err.reason}); save ${ok ? 'ok' : 'failed'}`);
        continue;
      }
      if (err instanceof WriterHeld) {
        const { error: hErr } = await sb.from('pending_drafts').update({ status: 'draft', discard_reason: err.reason.slice(0, 500) }).eq('id', draft.id);
        if (hErr) { console.error('[supabase-write] table=pending_drafts op=update(holdWriterRefusal) error:', hErr); failed++; }
        console.log(`HELD (${err.reason}) -- back in /admin/pending`);
        continue;
      }
      // Policy locked 2026-06-28 (Abhinav, this session): "what fails through
      // Gemini and Cerebras both should be put in a rejected category and
      // [then] deleted" (Abhinav clarified "recycled" was a slip for
      // "deleted" — no ambiguity). Checked via instanceof, not string-
      // matching error.message, for the same robustness reason
      // BothProvidersFailedError exists as a dedicated type — distinct from
      // DEFERRED (Cerebras never attempted, kept retrying) and from a plain
      // Gemini-non-retryable Error (also kept retrying, per Abhinav: only
      // the genuinely-both-attempted-both-failed case gets deleted).
      if (err instanceof BothProvidersFailedError && DRY_RUN) {
        const ok = await dryRunKeep(sb, draft.id, null, 'dry_run: held (both providers failed)');
        console.log(`DRY RUN: held (both providers failed); save ${ok ? 'ok' : 'failed'}`);
        continue;
      }
      if (err instanceof BothProvidersFailedError) {
        geminiAttempted++;
        fallbackAttempted++;
        bothFailed++;
        const reasonForLog = `gemini="${err.geminiMessage.slice(0, 150)}" ${err.fallbackProvider}="${err.fallbackMessage.slice(0, 150)}"`;

        // Two-step (status update, then delete) rather than a single delete:
        // if the delete itself fails for any reason, the row is left as
        // status='rejected' with the failure reason recorded, not silently
        // unchanged with no trace — same rationale as the existing
        // reject+delete path below for genuine quality-gate failures.
        // #525: kept 30 days with the reason (retention-cleanup.mjs deletes it after that).
        const { error: rejErr } = await sb.from('pending_drafts').update({
          status: 'rejected',
          discard_reason: `both_providers_failed: ${reasonForLog}`.slice(0, 500),
          updated_at: new Date().toISOString(),
        }).eq('id', draft.id);
        if (rejErr) {
          console.error('[supabase-write] table=pending_drafts op=update(bothProvidersFailed) error:', rejErr);
        } else {
          console.log(`REJECTED, kept 30 days (both providers failed) — ${reasonForLog}`);
        }
        continue;
      }

      const msg = err instanceof Error ? err.message : String(err);
      const statusMatch = msg.match(/\[(\d{3})/);
      const status = statusMatch ? statusMatch[1] : 'unknown';

      // Gemini retryable + fallback ineligible → deferred (excerpt too short).
      // Matched text updated 2026-08-19 -- generate-with-failover.ts's
      // message changed from "Cerebras not eligible" to "fallback not
      // eligible" when Groq became the default fallback (caught here
      // specifically because this IS a string match, the exact fragility
      // BothProvidersFailedError elsewhere in this file was designed to
      // avoid -- if that message text changes again, this must be updated
      // too).
      if (msg.includes('fallback not eligible')) {
        geminiAttempted++;  // Gemini was tried (retryable fail); fallback ineligible
        deferred++;
        console.log(`DEFERRED (status=${status}): ${msg}`);
        continue;
      }

      // #387 (2026-09-27): an insert rejected by a data-integrity constraint
      // (Postgres class 23, e.g. reviews.verdict NOT NULL) can never succeed
      // on retry. Give the draft a real terminal state instead of leaving it
      // 'approved' to burn a slot and fail again every run: status='rejected'
      // (the generator only picks up 'approved'), cause in discard_reason.
      // Kept, not deleted -- unlike a quality-gate reject this is our bug,
      // so the row stays for diagnosis.
      // Interim guard: a review with no retailer source is not published. The draft is left as it is.
      if (err instanceof UnsourcedReviewRefused) {
        reviewGuardSkipped++;
        console.log(`[review-guard] not published: ${err.message}`);
        continue;
      }

      if (err instanceof PublishInsertError && err.permanent) {
        geminiAttempted++;
        publishRejected++;
        const { error: rejErr } = await sb.from('pending_drafts').update({
          status: 'rejected',
          discard_reason: `publish_insert_failed: ${err.message}`.slice(0, 500),
        }).eq('id', draft.id);
        if (rejErr) {
          console.error('[supabase-write] table=pending_drafts op=update(publishInsertFailed) error:', rejErr);
          failed++;  // could not mark it terminal -- it will retry, visibly
        }
        console.log(`REJECTED (terminal, kept for diagnosis) -- ${err.message}`);
        continue;
      }

      geminiAttempted++;
      failed++;
      console.log(`FAIL (status=${status}): ${msg}`);
      if (msg.includes('[429')) {
        console.log('Rate limit (429) — stopping batch to avoid quota waste.');
        break;
      }
    }
  }

  // ── Update generator_runs row ──────────────────────────────────────────────
  if (runId) {
    // routed_to_review removed from provider_stats and the drafts_routed_to_review
    // column omitted from this update 2026-06-28 — that outcome is now structurally
    // impossible (see the removed manual-review branch above): every generated
    // draft either auto-publishes or is rejected+deleted. The DB column itself
    // (NOT NULL DEFAULT 0) is left in place — it's part of the schema's history
    // and other tooling may reference it — but this script no longer writes a
    // fake "always zero" value into it; it simply keeps its default.
    //
    // bothFailed (both Gemini and Cerebras genuinely attempted and failed,
    // 2026-06-28 policy) is folded into drafts_failed for the DB column — it
    // is a real failure, just a more specific one with a different DB outcome
    // (rejected+deleted vs. left untouched to retry). Kept as its own field
    // in provider_stats and the console summary for visibility.
    const providerStats = {
      gemini:      { attempted: geminiAttempted,   ok: geminiOk,   lint_failed: geminiLintFailed },
      // Renamed from 'cerebras' 2026-08-19 -- now covers any fallback
      // provider (Groq by default, Cerebras only if feature-flags.ts's
      // cerebrasFallbackEnabled is true). Per-draft provider is still
      // recorded exactly on pending_drafts.provider ('gemini'|'groq'|
      // 'cerebras'); this is just the run-level rollup.
      fallback:    { attempted: fallbackAttempted, ok: fallbackOk, lint_failed: fallbackLintFailed },
      both_failed: bothFailed,
      held_same_set: heldSameSet,  // #422
      held_gate14: heldGate14,  // #398
    };
    const { error: updateErr } = await sb
      .from('generator_runs')
      .update({
        ended_at:                new Date().toISOString(),
        drafts_succeeded:        geminiOk + fallbackOk,
        drafts_lint_failed:      geminiLintFailed + fallbackLintFailed,
        drafts_deferred:         deferred,
        drafts_failed:           failed + bothFailed,
        provider_stats:          providerStats,
      })
      .eq('id', runId);
    if (updateErr) {
      console.error('[generator] generator_runs update failed:', updateErr);
      // Telemetry failure — run completed; do not re-throw
    }
  }

  const total = geminiOk + fallbackOk;
  const lintFailed = geminiLintFailed + fallbackLintFailed;
  const dur   = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\nSUMMARY: ${total} auto-published (${geminiOk} gemini, ${fallbackOk} fallback), ${lintFailed} rejected (quality gates, kept 30 days), ${bothFailed} rejected (both providers failed, kept 30 days), ${failed} failed (retrying next run), ${publishRejected} rejected at insert (terminal), ${deferred} deferred, ${heldSameSet} held (same set, #422), ${heldGate14} held for review (Gate 14) of ${queue.length} — ${dur}s total`);
  // Alert when a run had drafts queued and published none (approved bundle, 10 Oct 2026).
  if (queue.length > 0 && total === 0) {
    await sendAlert(
      'Generator: 0 articles published this run',
      `Run ${runId ?? '(no run row)'} had ${queue.length} draft(s) queued and published 0. Rejected: ${lintFailed} quality, ${bothFailed} both providers failed. Failed (retry next run): ${failed}. Held: ${heldSameSet} same set, ${heldGate14} Gate 14.`,
    );
  }
})().catch(err => {
  console.error('FATAL:', err);
  process.exit(1);
});
