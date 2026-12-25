/**
 * BOI Health Check — runs nightly at 02:30 UTC (08:00 IST)
 * Sends one email per failed check via Resend. Silence = green.
 */

import { pauseStateOf, newsStaleMail, radarStaleMail, guardMailDue, readGuardState, writeGuardState, lastRunWithJobs, githubJobsOf } from './lib/health-runs.mjs';

const HEALTH_STATE_FILE = process.env.HEALTH_STATE_FILE ?? '.health-state.json';
const healthState = readGuardState(HEALTH_STATE_FILE);
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { estimateCycleUsage, EGRESS_QUOTA_GB, LOG_INGEST_QUOTA_GB } from './lib/capacity-estimate.mjs';
import { egressAlertDecision } from './lib/egress-alert.mjs';
import { sendAlert } from './lib/alert.mjs';
import { socialCauses, alertDecision, postingOnFromWorkflow, SOCIAL_WORKFLOW, SOCIAL_SUCCESS_MAX_HOURS } from './lib/social-alerts.mjs';
import { zeroArticleAlert } from './lib/zero-article.mjs';
import { LIMITS } from './lib/quota-guard.mjs';
import { causeAlert } from './lib/cause-alert.mjs';
import { sendAlertChecked } from './lib/alert.mjs';
import { alertTestRequested, alertTestMessage } from './lib/alert-test.mjs';
import { freshnessCheck, REVIEW_MAX_DAYS, PRICE_MAX_HOURS, NEWS_MAX_DAYS, GUIDE_MAX_DAYS, NEW_SETS_MAX_DAYS, priceShareVerdict, alarmPlan } from './lib/freshness.mjs';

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

const SUPABASE_URL      = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY       = process.env.SUPABASE_SERVICE_ROLE_KEY;
// Strip BOM (U+FEFF, codepoint 65279) — GitHub Secrets copied from BOM-encoded files include it
const RESEND_API_KEY    = (process.env.RESEND_API_KEY ?? '').replace(/^﻿/, '').trim();
const BRIEF_EMAIL       = (process.env.BRIEF_EMAIL ?? '').replace(/^﻿/, '').trim();

// GITHUB_ACTIONS=true is set automatically by every real Actions run -- nothing
// to remember to flip. Local/manual runs (including verification testing) never
// hit the real inbox by default; FORCE_REAL_ALERTS=true is an explicit, deliberate
// opt-in for the rare case a live send genuinely needs testing outside Actions.
// Added 2026-07-26 after a verification pass sent real alerts to the production
// address from local test runs (see BOI_MASTER_TRACKER.md this date).
const IS_GITHUB_ACTIONS = process.env.GITHUB_ACTIONS === 'true';
const FORCE_REAL_ALERTS = process.env.FORCE_REAL_ALERTS === 'true';
// The social switch is the state of the weekly social workflow in GitHub (social-automation.yml): 'active' means posting is on,
// anything else (disabled_manually, and so on) means posting is on hold. A failed read leaves posting on (scripts/lib/social-alerts.mjs).
async function readSocialPostingOn() {
  const repo = process.env.GITHUB_REPOSITORY ?? 'bricksofindia007/bricks-of-india';
  const token = process.env.GITHUB_TOKEN;
  if (!token) return postingOnFromWorkflow({ ok: false, error: 'GITHUB_TOKEN not set' });
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${SOCIAL_WORKFLOW}`, {
      headers: { Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' },
    });
    if (!res.ok) return postingOnFromWorkflow({ ok: false, error: `HTTP ${res.status}` });
    const json = await res.json();
    return postingOnFromWorkflow({ ok: true, state: json.state });
  } catch (e) {
    return postingOnFromWorkflow({ ok: false, error: e.message });
  }
}

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const sb = createClient(SUPABASE_URL, SERVICE_KEY);

// alert_test input (manual runs only): one TEST email through the same sender, then exit. No alert state is read or written.
if (alertTestRequested(process.env)) {
  const msg = alertTestMessage(new Date());
  try {
    const sent = await sendAlertChecked(msg.subject, msg.body);
    console.log(sent ? '[alert-test] one TEST email sent through the alert sender; no alert state written.' : '[alert-test] test mode: nothing sent; no alert state written.');
    process.exit(0);
  } catch (e) {
    console.error(`[alert-test] ${e.message}`);
    process.exit(1);
  }
}

const failures = [];

// sendAlert moved verbatim to scripts/lib/alert.mjs (FP6.4) so the quota
// guards reuse this exact sender.

// ── Check 1: /news freshness (owner target: alarm after 3 days without any) ──
// Read through the shared helper: one mail per cause, and the cost-guard mail when the job is paused.
const newsFresh = await freshnessCheck({
  read: async () => {
    const { data, error } = await sb.from('news_articles').select('published_at').not('published_at', 'is', null)
      .order('published_at', { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    return data?.published_at ?? null;
  },
  maxAge: NEWS_MAX_DAYS, unitMs: 86_400_000,
});
await freshnessAlarm('news', newsFresh, {
  label: '/news', threshold: { text: `${NEWS_MAX_DAYS} days`, unit: 'days' }, subject: 'stale', pausedWorkflow: 'radar.yml',
  body: (r) => `Newest article is ${r.state === 'empty' ? 'missing (no articles)' : `${r.age.toFixed(1)} days old`}.\n\nThreshold: ${NEWS_MAX_DAYS} days (news daily when there is real news).`,
});

// ── Check 2: /guides freshness -- the page /blog now serves (owner target: alarm after 9 days) ──
// Issue #180 (2026-09-24): this used to read blog_posts with .single(). /blog
// has 308-redirected to /guides since the 2026-08-09 Nav & Content Overhaul
// (next.config.mjs), and blog_posts was hard-deleted to 0 rows on 2026-09-21
// (issue #161) -- .single() on zero rows throws "Cannot coerce the result to a
// single JSON object", so Check 2 crashed daily from 2026-09-22. It now reads
// the table /guides actually renders from, uses .maybeSingle(), and treats
// "no rows at all" as an explicit staleness alert rather than a crash.
// 9 days = one missed weekly guide run plus a margin (owner target, 25 Dec 2026)
// (generate-guide-weekly.yml, Thursdays).
try {
  const { data, error } = await sb
    .from('guides')
    .select('slug, published_at')
    .not('published_at', 'is', null)
    .order('published_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    console.log('[2] /guides (/blog) freshness: NO published guides at all');
    failures.push('guides-stale');
    await causeAlert(sb, 'guides-stale', true, {
      onFiring: () => sendAlertChecked(
      '⚠️ BOI Health Alert — /guides has no published guides',
      `The guides table returned zero published rows. /blog redirects to /guides, so both pages are empty.\n\nCheck generate-guide-weekly.yml and the guides table directly.`
      ),
      onCleared: () => sendAlertChecked('✅ BOI Health — /guides has published guides again', 'Published guides are back. The empty-/guides alert is cleared.'),
    });
  } else {
    const ageDays = (Date.now() - new Date(data.published_at).getTime()) / 86_400_000;
    console.log(`[2] /guides (/blog) freshness: last guide ${ageDays.toFixed(1)} days ago (${data.slug})`);
    await causeAlert(sb, 'guides-stale', ageDays > GUIDE_MAX_DAYS, {
      onFiring: () => sendAlertChecked(
        '⚠️ BOI Health Alert — /guides stale',
        `Last guide published ${ageDays.toFixed(1)} days ago (${data.slug}).\n\nThreshold: ${GUIDE_MAX_DAYS} days (one guide a week). /blog redirects here.\n\nCheck generate-guide-weekly.yml runs and /admin/pending for guide-format drafts.`
      ),
      onCleared: () => sendAlertChecked('✅ BOI Health — /guides is current again', `Last guide published ${ageDays.toFixed(1)} days ago (${data.slug}). The ${GUIDE_MAX_DAYS}-day threshold is met again.`),
    });
    if (ageDays > GUIDE_MAX_DAYS) failures.push('guides-stale');
  }
} catch (e) {
  console.error('[2] guides freshness check failed:', e.message);
  failures.push('guides-check-error');
  await sendAlert(
    '🔥 [BOI INFRA FAILURE] — /guides freshness check crashed',
    `Check 2 itself failed to run (this is not a normal staleness alert): ${e.message}\n\nThe health check's own query broke — Supabase error, schema drift, or similar. The real /guides freshness state is unknown until this is fixed. Investigate scripts/health-check.mjs Check 2 directly.`
  );
}

// ── Checks 2a and 2b: reviews (newest published review > 10 days) and store prices (newest scrape > 30 hours) ──
// One single-row read each per nightly run. A failed read is reported as unknown (infra email, alert state
// left as it was); it is never reported as fine (G14). Stale or empty fires the cause alert once, then clears once.
async function freshnessAlarm(name, r, { label, threshold, subject, body, pausedWorkflow }) {
  if (r.state === 'unknown') {
    console.error(`[${name}] freshness check failed: ${r.error ?? 'value is not a date'}`);
    failures.push(`${name}-check-error`);
    await sendAlert(
      `🔥 [BOI INFRA FAILURE] — ${label} freshness check crashed`,
      `The ${label} freshness read failed (this is not a normal staleness alert): ${r.error ?? 'the newest value is not a date'}\n\nThe ${label} freshness state is unknown until this is fixed. Investigate scripts/health-check.mjs.`
    );
    return;
  }
  const firing = r.state === 'stale' || r.state === 'empty';
  console.log(`[${name}] ${label} freshness: ${r.state}${r.age == null ? '' : `, newest ${r.age.toFixed(1)} ${threshold.unit} old`}`);
  // The cost guard's pause is asked only when the value is late and the job has one (then no cause mail goes).
  const paused = firing && pausedWorkflow
    ? await pauseStateOf({ workflow: pausedWorkflow, repo: process.env.GITHUB_REPOSITORY ?? 'bricksofindia007/bricks-of-india', token: process.env.GITHUB_TOKEN })
    : null;
  const plan = alarmPlan({ firing, paused });
  await causeAlert(sb, `${name}-stale`, firing, {
    onFiring: () => plan === 'paused'
      ? sendAlertChecked(`⚠️ BOI Health Alert — ${label}: cost guard paused collection`, `${label} is late because the cost guard has paused collection. This is not a pipeline fault; no cause mail is sent while the pause lasts.`)
      : sendAlertChecked(`⚠️ BOI Health Alert — ${label} ${subject}`, body(r)),
    onCleared: () => sendAlertChecked(`✅ BOI Health — ${label} is current again`, `The ${label} freshness limit (${threshold.text}) is met again.`),
  });
  if (firing) failures.push(`${name}-stale`);
}

const reviewsFresh = await freshnessCheck({
  read: async () => {
    const { data, error } = await sb.from('reviews').select('published_at').not('published_at', 'is', null)
      .order('published_at', { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    return data?.published_at ?? null;
  },
  maxAge: REVIEW_MAX_DAYS, unitMs: 86_400_000,
});
await freshnessAlarm('reviews', reviewsFresh, {
  label: 'reviews', threshold: { text: '10 days', unit: 'days' }, subject: 'reviews stale',
  body: (r) => `Newest published review is ${r.state === 'empty' ? 'missing (no published reviews)' : `${r.age.toFixed(1)} days old`}.\n\nThreshold: ${REVIEW_MAX_DAYS} days.\n\nCheck the review pipeline and /admin/pending.`,
});

const pricesFresh = await freshnessCheck({
  read: async () => {
    const { data, error } = await sb.from('store_prices').select('scraped_at')
      .order('scraped_at', { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    return data?.scraped_at ?? null;
  },
  maxAge: PRICE_MAX_HOURS, unitMs: 3_600_000,
});
await freshnessAlarm('prices', pricesFresh, {
  label: 'store prices', threshold: { text: '30 hours', unit: 'hours' }, subject: 'prices stale',
  body: (r) => `Newest store price check is ${r.state === 'empty' ? 'missing (no store prices)' : `${r.age.toFixed(1)} hours old`}.\n\nThreshold: ${PRICE_MAX_HOURS} hours (the price job runs daily).\n\nCheck the price job runs.`,
});

// ── Check 2c: new sets and list prices (owner target: alarm after 9 days) ──
const newSetsFresh = await freshnessCheck({
  read: async () => {
    // sets has created_at (no published_at in any migration): the newest set added.
    const { data, error } = await sb.from('sets').select('created_at').not('created_at', 'is', null)
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    return data?.created_at ?? null;
  },
  maxAge: NEW_SETS_MAX_DAYS, unitMs: 86_400_000,
});
await freshnessAlarm('new-sets', newSetsFresh, {
  label: 'new sets', threshold: { text: `${NEW_SETS_MAX_DAYS} days`, unit: 'days' }, subject: 'stale',
  body: (r) => `Newest set added is ${r.state === 'empty' ? 'missing' : `${r.age.toFixed(1)} days old`}.\n\nThreshold: ${NEW_SETS_MAX_DAYS} days.`,
});

// ── Check 2d: priced rows older than the site's own bound (48 hours, src/lib/price-freshness.ts PRICE_BOUND_HOURS), as a share ──
// Counted on enabled shops only (a switched-off shop must not keep this alarm on). Owner target: one mail above 10 percent.
// An unknown count is a failed check: it is reported as an infra failure and the alarm state is left as it was.
const PRICED_ROW_BOUND_HOURS = 48; // = PRICE_BOUND_HOURS in src/lib/price-freshness.ts (a test checks the two are equal)
{
  let share;
  try {
    const enabledRes = await sb.from('stores').select('id').eq('display_enabled', true);
    if (enabledRes.error) throw new Error(enabledRes.error.message);
    const enabledIds = (enabledRes.data ?? []).map((r) => r.id);
    if (enabledIds.length === 0) throw new Error('no enabled stores read');
    const cutoff = new Date(Date.now() - PRICED_ROW_BOUND_HOURS * 3_600_000).toISOString();
    const base = () => sb.from('store_prices').select('set_id', { count: 'exact', head: true }).not('price_inr', 'is', null).in('store_id', enabledIds);
    const total = await base();
    const stale = await base().lt('scraped_at', cutoff);
    if (total.error || stale.error) throw new Error((total.error ?? stale.error).message);
    share = priceShareVerdict({ stale: stale.count, total: total.count });
  } catch (e) {
    share = { state: 'unknown', share: null, error: e.message };
  }
  if (share.state === 'unknown') {
    console.error(`[2d] priced-row share check failed: ${share.error ?? 'count is not a number'}`);
    failures.push('priced-share-check-error');
    await sendAlert(
      '🔥 [BOI INFRA FAILURE] — priced-row share check crashed',
      `The priced-row share read failed (this is not a normal staleness alert): ${share.error ?? 'the count is not a number'}\n\nThe state is left as it was until this is fixed.`,
    );
  } else {
    console.log(`[2d] priced rows older than ${PRICED_ROW_BOUND_HOURS} hours (enabled shops): ${share.state} (${(share.share * 100).toFixed(1)} percent)`);
    await causeAlert(sb, 'priced-share-stale', share.state === 'over', {
      onFiring: () => sendAlertChecked('⚠️ BOI Health Alert — more than 10 percent of price rows are past the limit',
        `Share of priced rows older than ${PRICED_ROW_BOUND_HOURS} hours (enabled shops): ${(share.share * 100).toFixed(1)} percent.\n\nThreshold: 10 percent. Check the price job.`),
      onCleared: () => sendAlertChecked('✅ BOI Health — price rows are current again', 'The share of priced rows past the limit is back under 10 percent.'),
    });
    if (share.state === 'over') failures.push('priced-share-stale');
  }
}

// ── Check 3: RADAR pipeline (> 25 hours = alert) ────────────────────────────
try {
  const { data, error } = await sb
    .from('raw_signals')
    .select('fetched_at')
    .order('fetched_at', { ascending: false })
    .limit(1)
    .single();
  if (error) throw error;
  const ageHours = (Date.now() - new Date(data.fetched_at).getTime()) / 3_600_000;
  console.log(`[3] RADAR pipeline: last signal ${ageHours.toFixed(1)}h ago`);
  if (ageHours > 25) {
    failures.push('radar-stale');
    // Same first line about the cost guard; the reason is unknown when GitHub cannot be read.
    const paused = await pauseStateOf({
      workflow: 'radar.yml',
      repo: process.env.GITHUB_REPOSITORY ?? 'bricksofindia007/bricks-of-india',
      token: process.env.GITHUB_TOKEN,
    });
    const mail = radarStaleMail({ ageHours, paused, threshold: 25 });
    const now = Date.now();
    if (paused === true && !guardMailDue(healthState, now)) {
      console.log('[3] RADAR late because of the cost guard: mail already sent within 3 days, not sent again');
    } else {
      await sendAlert(mail.subject, mail.body);
      if (paused === true) {
        healthState.radarGuardMailAt = new Date(now).toISOString();
        writeGuardState(HEALTH_STATE_FILE, healthState);
      }
    }
  }
} catch (e) {
  console.error('[3] RADAR pipeline check failed:', e.message);
  failures.push('radar-check-error');
  await sendAlert(
    '🔥 [BOI INFRA FAILURE] — RADAR pipeline check crashed',
    `Check 3 itself failed to run (this is not a normal staleness alert): ${e.message}\n\nThe health check's own query broke — Supabase error, schema drift, or similar. The real RADAR pipeline state is unknown until this is fixed. Investigate scripts/health-check.mjs Check 3 directly.`
  );
}

// ── Check 4: REMOVED 2026-07-26 ──────────────────────────────────────────────
// Used to alert on posted_sets.posted_at > 25h, but that column only updates
// when an eligible new set is found (~7 of every 17 days, per the ≥10-gallery-
// image gate) -- not on every pipeline run. Confirmed via live posted_sets
// history: 5 of the last 14 real gaps between posts already exceeded 25h
// (up to 71.9h), unrelated to any actual failure -- this was firing real
// false alarms roughly weekly. Check 6 (Instagram) and Check 6c (YouTube)
// already cover "is the pipeline actually running" correctly via
// social_automation_heartbeat.last_attempt_at (updated on every run,
// including "no eligible candidates" days) with the same 26h threshold --
// making this check fully redundant once pointed at the right data, so it
// was removed rather than duplicated.

// ── Check 5: Store price scraper (> 26 hours = alert) ───────────────────────
try {
  const { data, error } = await sb
    .from('store_prices')
    .select('scraped_at')
    .order('scraped_at', { ascending: false })
    .limit(1)
    .single();
  if (error) throw error;
  const ageHours = (Date.now() - new Date(data.scraped_at).getTime()) / 3_600_000;
  console.log(`[5] Store prices: last scrape ${ageHours.toFixed(1)}h ago`);
  if (ageHours > 26) {
    failures.push('prices-stale');
    await sendAlert(
      '⚠️ BOI Health Alert — Store prices stale',
      `Last store price scraped ${ageHours.toFixed(1)} hours ago.\n\nThreshold: 26 hours.\n\nCheck GitHub Actions → scrape-prices.yml for failures.`
    );
  }
} catch (e) {
  console.error('[5] Store prices check failed:', e.message);
  failures.push('prices-check-error');
  await sendAlert(
    '🔥 [BOI INFRA FAILURE] — Store price scraper check crashed',
    `Check 5 itself failed to run (this is not a normal staleness alert): ${e.message}\n\nThe health check's own query broke — Supabase error, schema drift, or similar. The real store price freshness state is unknown until this is fixed. Investigate scripts/health-check.mjs Check 5 directly.`
  );
}

// ── Check 5b: Scrape coverage — % of in-stock rows fresh (<26h) ──────────────
try {
  const cutoff5b = new Date(Date.now() - 26 * 3_600_000).toISOString();
  const stores5b = ['toycra', 'mybrickhouse'];
  for (const store of stores5b) {
    const [{ count: total }, { count: fresh }] = await Promise.all([
      sb.from('store_prices').select('*', { count: 'exact', head: true })
        .eq('store_id', store).eq('in_stock', true),
      sb.from('store_prices').select('*', { count: 'exact', head: true })
        .eq('store_id', store).eq('in_stock', true).gte('scraped_at', cutoff5b),
    ]);
    const pct = total > 0 ? Math.round((fresh / total) * 100) : 0;
    console.log(`[5b] ScrapeCoverage ${store}: ${fresh}/${total} in-stock rows fresh (<26h) = ${pct}%`);
    if (pct < 80) {
      failures.push(`scrape-coverage-${store}`);
      await sendAlert(
        `⚠️ BOI Health Alert — Scrape coverage low: ${store}`,
        `Only ${pct}% of in-stock rows for ${store} scraped in last 26h (${fresh}/${total}).\n\nThreshold: 80%.\n\nCheck GitHub Actions → scrape-prices.yml.`
      );
    }
  }
} catch (e) {
  console.error('[5b] ScrapeCoverage check failed:', e.message);
  failures.push('scrape-coverage-error');
  await sendAlert(
    '🔥 [BOI INFRA FAILURE] — Scrape coverage check crashed',
    `Check 5b itself failed to run (this is not a normal coverage-threshold alert): ${e.message}\n\nThe health check's own query broke — Supabase error, schema drift, or similar. The real scrape coverage state is unknown until this is fixed. Investigate scripts/health-check.mjs Check 5b directly.`
  );
}

// Weekly social run (Mondays 09:10 IST) plus one day of margin, in hours. Used by Checks 6 and 6c.
const SOCIAL_ATTEMPT_MAX_HOURS = 7 * 24 + 24;
// Order 1580: facts for the social alerts, filled in by Checks 6, 6c and 9, sent once per cause before Check 10.
const social = { ig: null, yt: null, workflow: null, postingOn: true };

// ── Check 6: Instagram heartbeat ─────────────────────────────────────────────
// Replaces the old hardcoded-expiry-date check (removed 2026-07-26 -- it never
// tracked the real token, so once the constant's date passed it fired a false
// "expiring soon" alert every single day forever, regardless of actual token
// state). Reads the same social_automation_heartbeat table Check 6c already
// uses for YouTube -- real success/failure signal instead of a guessed date.
// Primary alert  (192h): last_attempt_at stale -> workflow itself hasn't run. The workflow runs weekly, Mondays 09:10 IST
// (social-automation.yml), so the limit is one week plus one day.
// Secondary alert (SOCIAL_SUCCESS_MAX_HOURS, 192h): last_success_at stale -> workflow runs but IG never succeeds.
// Widened from 72h to 120h 2026-07-26: live posted_sets history showed real,
// non-failure gaps up to 71.9h between eligible sets (the ~7-of-17-days gate),
// putting 72h at risk of the same false-positive shape Check 4 had. 120h gives
// margin above every observed real gap while still catching genuine outages
// well within a week.
try {
  const { data: igHb, error: igHbErr } = await sb
    .from('social_automation_heartbeat')
    .select('last_attempt_at, last_success_at')
    .eq('platform', 'instagram')
    .single();
  if (igHbErr) throw igHbErr;

  if (!igHb.last_attempt_at) {
    failures.push('ig-heartbeat-never-ran');
    await sendAlert(
      '⚠️ BOI Health Alert — Instagram pipeline never ran',
      'social_automation_heartbeat.instagram.last_attempt_at is NULL — social-automation.yml has never written a heartbeat.\n\nCheck that the migration was applied and the workflow is running.'
    );
  } else {
    const igAttemptAge = (Date.now() - new Date(igHb.last_attempt_at).getTime()) / 3_600_000;
    console.log(`[6] Instagram heartbeat: last attempt ${igAttemptAge.toFixed(1)}h ago`);
    // Order 1580: the social alerts are recorded here and sent once per cause, after all checks (scripts/lib/social-alerts.mjs).
    social.ig = {
      neverRan: false,
      attemptAgeH: igAttemptAge,
      successAgeH: igHb.last_success_at ? (Date.now() - new Date(igHb.last_success_at).getTime()) / 3_600_000 : null,
    };
    if (igAttemptAge > SOCIAL_ATTEMPT_MAX_HOURS) {
      failures.push('ig-heartbeat-stale');
    } else if (igHb.last_success_at) {
      const igSuccessAge = social.ig.successAgeH;
      console.log(`[6] Instagram heartbeat: last success ${igSuccessAge.toFixed(1)}h ago`);
      if (igSuccessAge > SOCIAL_SUCCESS_MAX_HOURS) {
        failures.push('ig-heartbeat-no-success');
      }
    } else {
      console.log('[6] Instagram heartbeat: pipeline running but no successful post yet');
    }
  }
} catch (e) {
  console.error('[6] Instagram heartbeat check failed:', e.message);
  failures.push('ig-heartbeat-error');
  await sendAlert(
    '🔥 [BOI INFRA FAILURE] — Instagram heartbeat check crashed',
    `Check 6 itself failed to run (this is not a normal heartbeat-staleness alert): ${e.message}\n\nThe health check's own query broke — Supabase error, schema drift, or similar. The real Instagram heartbeat state is unknown until this is fixed. Investigate scripts/health-check.mjs Check 6 directly.`
  );
}

// ── Check 6b: YouTube token expiry ───────────────────────────────────────────
// #150, root-caused 2026-09-20: the live secret's real shape (confirmed via a
// throwaway debug workflow reading its keys only, never its values) is
// `['token', 'refresh_token', 'token_uri', 'client_id', 'client_secret',
// 'scopes']` -- no `expiry` field at all. That's exactly Google
// google-auth-library's own `Credentials.to_json()` shape (what
// publisher.py's _load_youtube_credentials() produces after a real
// creds.refresh() call), not youtube_oauth_helper.py's shape (which adds a
// custom `expiry` string this check was written to read). Something along
// the way re-saved the secret using the library's own serialization,
// dropping the custom field -- not a credential problem (the token itself is
// live and working: Check 6c's real upload heartbeat confirms real
// successful uploads), a parsing bug in this check's own assumption that
// `expiry` is always present. Missing `expiry` is now a distinct, non-failing
// case -- Check 6c is the authoritative "does it still work" signal; this
// check can only warn on it, never crash on it.
try {
  const ytSecrets = (process.env.YOUTUBE_CLIENT_SECRETS || '').replace(/^﻿/, '').trim();
  if (!ytSecrets) {
    failures.push('yt-token-missing');
    await sendAlert(
      '⚠️ BOI Health Alert — YouTube token missing',
      'YOUTUBE_CLIENT_SECRETS not set — YouTube Shorts upload will be skipped.\n\nRe-authenticate via social-automation/youtube_oauth_helper.py and update the GitHub Secret.'
    );
  } else {
    const creds = JSON.parse(ytSecrets);
    if (creds.expiry === undefined || creds.expiry === null) {
      console.log('[6b] YouTube token: no custom `expiry` field in the stored secret (shape matches google-auth-library\'s own Credentials.to_json(), not youtube_oauth_helper.py\'s) -- expiry countdown unavailable; see Check 6c for the real working/not-working signal.');
    } else {
      const expiry = new Date(creds.expiry);
      if (isNaN(expiry.getTime())) {
        throw new Error(`creds.expiry is present but not a valid date: ${JSON.stringify(creds.expiry)}`);
      }
      const daysLeft = Math.floor((expiry - new Date()) / (1000 * 60 * 60 * 24));
      console.log(`[6b] YouTube token: expires in ${daysLeft} day(s) (${expiry.toISOString().slice(0, 10)})`);
      if (daysLeft <= 3) {
        failures.push('yt-token-expiring');
        await sendAlert(
          '⚠️ BOI Health Alert — YouTube token expiring',
          `Token expires in ${daysLeft} day(s) — re-auth required via social-automation/youtube_oauth_helper.py.\n\nUpdate YOUTUBE_CLIENT_SECRETS in GitHub Secrets before it expires.`
        );
      }
    }
  }
} catch (e) {
  console.error('[6b] YouTube token check failed:', e.message);
  failures.push('yt-token-malformed');
  await sendAlert(
    '⚠️ BOI Health Alert — YouTube token malformed',
    `YOUTUBE_CLIENT_SECRETS cannot be parsed: ${e.message}\n\nRe-authenticate via social-automation/youtube_oauth_helper.py and update the GitHub Secret.`
  );
}

// ── Check 6c: YouTube heartbeat ──────────────────────────────────────────────
// Primary alert  (192h): last_attempt_at stale → workflow itself hasn't run. Weekly run (Mondays 09:10 IST), one week plus one day.
// Secondary alert (SOCIAL_SUCCESS_MAX_HOURS, 192h): last_success_at stale → workflow runs but YouTube never succeeds.
// Widened from 72h to 120h 2026-07-26 -- same false-positive shape as Check 4
// (shared eligibility-gated posting cadence with Instagram), see Check 6 note.
try {
  const { data: hb, error: hbErr } = await sb
    .from('social_automation_heartbeat')
    .select('last_attempt_at, last_success_at')
    .eq('platform', 'youtube')
    .single();
  if (hbErr) throw hbErr;

  if (!hb.last_attempt_at) {
    failures.push('yt-heartbeat-never-ran');
    await sendAlert(
      '⚠️ BOI Health Alert — YouTube pipeline never ran',
      'social_automation_heartbeat.youtube.last_attempt_at is NULL — social-automation.yml has never written a heartbeat.\n\nCheck that the migration was applied and the workflow is running.'
    );
  } else {
    const attemptAge = (Date.now() - new Date(hb.last_attempt_at).getTime()) / 3_600_000;
    console.log(`[6c] YouTube heartbeat: last attempt ${attemptAge.toFixed(1)}h ago`);
    // Order 1580: recorded here, sent once per cause after all checks (scripts/lib/social-alerts.mjs).
    social.yt = {
      neverRan: false,
      attemptAgeH: attemptAge,
      successAgeH: hb.last_success_at ? (Date.now() - new Date(hb.last_success_at).getTime()) / 3_600_000 : null,
    };
    if (attemptAge > SOCIAL_ATTEMPT_MAX_HOURS) {
      failures.push('yt-heartbeat-stale');
    } else if (hb.last_success_at) {
      const successAge = social.yt.successAgeH;
      console.log(`[6c] YouTube heartbeat: last success ${successAge.toFixed(1)}h ago`);
      if (successAge > SOCIAL_SUCCESS_MAX_HOURS) {
        failures.push('yt-heartbeat-no-success');
      }
    } else {
      // last_attempt_at fresh but last_success_at NULL — pipeline ran, never succeeded
      console.log('[6c] YouTube heartbeat: pipeline running but no successful upload yet');
    }
  }
} catch (e) {
  console.error('[6c] YouTube heartbeat check failed:', e.message);
  failures.push('yt-heartbeat-error');
  await sendAlert(
    '🔥 [BOI INFRA FAILURE] — YouTube heartbeat check crashed',
    `Check 6c itself failed to run (this is not a normal heartbeat-staleness alert): ${e.message}\n\nThe health check's own query broke — Supabase error, schema drift, or similar. The real YouTube heartbeat state is unknown until this is fixed. Investigate scripts/health-check.mjs Check 6c directly.`
  );
}

// ── Check 7: Pending drafts backlog (> 50 approved = alert) ─────────────────
try {
  const { count, error } = await sb
    .from('pending_drafts')
    .select('*', { count: 'exact', head: true })
    .eq('status', 'approved');
  if (error) throw error;
  console.log(`[7] Pending drafts backlog: ${count} approved and unpublished`);
  if ((count ?? 0) > 50) {
    failures.push('drafts-backlog');
    await sendAlert(
      '⚠️ BOI Health Alert — Pending drafts backlog',
      `${count} approved drafts are waiting to be published.\n\nThreshold: 50.\n\nVisit /admin/pending to review and publish.`
    );
  }
} catch (e) {
  console.error('[7] Pending drafts check failed:', e.message);
  failures.push('drafts-check-error');
  await sendAlert(
    '🔥 [BOI INFRA FAILURE] — Pending drafts backlog check crashed',
    `Check 7 itself failed to run (this is not a normal backlog-threshold alert): ${e.message}\n\nThe health check's own query broke — Supabase error, schema drift, or similar. The real pending drafts backlog state is unknown until this is fixed. Investigate scripts/health-check.mjs Check 7 directly.`
  );
}

// ── Check 8: Per-store in-stock counts (alert if any store < 50) ─────────────
// Full 20%-drop detection requires cross-day comparison; this catches complete failures.
try {
  const stores = ['mybrickhouse', 'toycra'];
  const counts = {};
  for (const store of stores) {
    const { count } = await sb
      .from('store_prices')
      .select('*', { count: 'exact', head: true })
      .eq('store_id', store)
      .eq('in_stock', true);
    counts[store] = count ?? 0;
  }
  const countStr = stores.map(s => `${s}: ${counts[s]}`).join(', ');
  console.log(`[8] Store in-stock counts: ${countStr}`);
  const failed = stores.filter(s => counts[s] < 50);
  if (failed.length > 0) {
    failures.push('store-count-low');
    await sendAlert(
      '⚠️ BOI Health Alert — Store price count critically low',
      `In-stock counts: ${countStr}\n\nStores below threshold (50): ${failed.join(', ')}\n\nScraper may have failed. Check GitHub Actions → scrape-prices.yml.`
    );
  }
} catch (e) {
  console.error('[8] Store count check failed:', e.message);
  failures.push('store-count-error');
  await sendAlert(
    '🔥 [BOI INFRA FAILURE] — Store price count check crashed',
    `Check 8 itself failed to run (this is not a normal low-count alert): ${e.message}\n\nThe health check's own query broke — Supabase error, schema drift, or similar. The real store price count state is unknown until this is fixed. Investigate scripts/health-check.mjs Check 8 directly.`
  );
}

// ── Check 9b: zero-article run (latest generation run published nothing) ────
try {
  const { data: runRows, error } = await sb
    .from('generator_runs')
    .select('started_at, ended_at, drafts_attempted, drafts_succeeded')
    .order('started_at', { ascending: false })
    .limit(1);
  if (error) throw error;
  const verdict = zeroArticleAlert(runRows?.[0] ?? null);
  console.log(`[9b] Latest generation run: ${verdict.reason}`);
  await causeAlert(sb, 'zero-articles-run', verdict.alert, {
    onFiring: () => sendAlertChecked(
      '⚠️ BOI Health Alert — Generation run published no articles',
      `${verdict.reason}.

Check GitHub Actions → generate-drafts.yml for the run and its gate results.`
    ),
    onCleared: () => sendAlertChecked('✅ BOI Health — generation runs publish again', `Latest generation run: ${verdict.reason}.`),
  });
  if (verdict.alert) failures.push('zero-articles-run');
} catch (e) {
  console.error('[9b] zero-article check failed:', e.message);
  failures.push('zero-article-check-error');
}

// ── Check 9: Cron success timestamps + run-failure detection ────────────────
// Two independent conditions per workflow, both using data already fetched:
//  - stale (age > per-workflow threshold): hasn't run recently
//  - failed (conclusion === 'failure'): DID run, but the run itself failed --
//    added 2026-07-26. Previously this data was fetched and logged (the
//    console.log below always showed the real status) but never acted on --
//    a workflow running on schedule and failing every time produced zero
//    alert, which is exactly what happened with social-automation.yml's real
//    07-24/07-25 failures (both recent, so age-based staleness never caught
//    them). Confirmed against a real historical failed run
//    (repos/.../actions/runs/30151185064) that GitHub's API literally returns
//    conclusion: "failure" as this exact string.
try {
  const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
  const REPO         = process.env.GITHUB_REPOSITORY ?? 'bricksofindia007/bricks-of-india';
  if (!GITHUB_TOKEN) throw new Error('GITHUB_TOKEN not set');

  const workflows = [
    { file: 'radar.yml',             label: 'RADAR pipeline',        maxAgeHours: 26 },
    { file: 'social-automation.yml', label: 'Social automation',     maxAgeHours: 192 }, // weekly, Mondays 09:10 IST: one week plus one day (same limit as Checks 6 and 6c)
    { file: 'scrape-prices.yml',     label: 'Price scraper',         maxAgeHours: 26 },
    { file: 'generate-drafts.yml',   label: 'Batch generator',       maxAgeHours: 26 },
    // Added 2026-07-26 -- previously absent despite being two of the more
    // consequential workflows in the repo this week.
    { file: 'ig-token-refresh.yml',  label: 'IG token auto-refresh', maxAgeHours: 432 }, // 1st+15th cron; worst real gap is 17 days (31-day month, 15th -> 1st) + 1 day buffer
    // publish-drafts.yml entry removed 2026-09-22 -- workflow retired (issue
    // #170), would otherwise 404 against the GitHub API here forever.
    // Added 2026-09-22 -- flipped from dry-run-only to real live deletion
    // the same day; a write job with real effect deserves freshness
    // watching like the others above, not left out because it's newer.
    { file: 'cleanup-published-assets.yml', label: 'Storage cleanup', maxAgeHours: 194 }, // Sunday 04:00 UTC weekly; worst real gap 7 days + 2 day buffer
  ];

  for (const wf of workflows) {
    // Only runs on main in which a job ran count (a run on another branch, or one where every job was skipped, does not).
    const res = await fetch(
      `https://api.github.com/repos/${REPO}/actions/workflows/${wf.file}/runs?branch=main&per_page=10`,
      { headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, 'X-GitHub-Api-Version': '2022-11-28' } }
    );
    if (!res.ok) { console.warn(`[9] ${wf.file}: API error ${res.status}`); continue; }
    const json = await res.json();
    const picked = await lastRunWithJobs(json.workflow_runs ?? [], githubJobsOf(REPO, GITHUB_TOKEN));
    const lastRun = picked?.run;
    if (!lastRun) { console.log(`[9] ${wf.label}: no run on main with a job that ran`); continue; }
    const ageHours = (Date.now() - new Date(lastRun.created_at).getTime()) / 3_600_000;
    const status   = lastRun.conclusion ?? lastRun.status;
    console.log(`[9] ${wf.label}: last run ${ageHours.toFixed(1)}h ago (${status})`);

    // Order 1580: the weekly social job's facts go to the grouped social alert (one email per cause), not to their own emails.
    if (wf.file === SOCIAL_WORKFLOW) {
      social.workflow = { conclusion: lastRun.conclusion, status, ageH: ageHours, createdAt: lastRun.created_at };
    }
    if (lastRun.conclusion === 'failure') {
      failures.push(`cron-failed-${wf.file}`);
      if (wf.file !== SOCIAL_WORKFLOW) await sendAlert(
        `⚠️ BOI Health Alert — ${wf.label} run failed`,
        `Workflow: ${wf.file}\nMost recent run failed ${ageHours.toFixed(1)} hours ago (${lastRun.created_at}).\n\nThis fires regardless of how recently it ran — a workflow running on schedule but failing every time previously produced no alert here. Check the run logs.`
      );
    }
    if (ageHours > wf.maxAgeHours) {
      failures.push(`cron-stale-${wf.file}`);
      if (wf.file !== SOCIAL_WORKFLOW) await sendAlert(
        `⚠️ BOI Health Alert — ${wf.label} cron stale`,
        `Workflow: ${wf.file}\nLast run: ${ageHours.toFixed(1)} hours ago (${lastRun.created_at})\nStatus: ${status}\n\nThreshold: ${wf.maxAgeHours} hours.\n\nCheck GitHub Actions for failures.`
      );
    }
  }
} catch (e) {
  console.error('[9] Cron timestamp check failed:', e.message);
  failures.push('cron-check-error');
  await sendAlert(
    '🔥 [BOI INFRA FAILURE] — Cron timestamp check crashed',
    `Check 9 itself failed to run (this is not a normal cron-stale alert): ${e.message}\n\nLikely GITHUB_TOKEN missing or the GitHub API call failing — not a workflow being stale, the check itself broke. Investigate scripts/health-check.mjs Check 9 directly.`
  );
}

// ── Social alerts: one email per cause (order 1580, alert standard rules 6 and 7; order 1600 item 2) ──
// A real failure always emails. A register row only changes the decision by the state-change rule (alertDecision).
// The last-sent state is not stored anywhere yet (no alert-state table exists), so it is empty here.
{
  let register = [];
  try {
    register = JSON.parse(readFileSync(join(__dirname, '../config/known-issues.json'), 'utf-8')).issues ?? [];
  } catch (e) {
    console.warn('[social] known-issues register unreadable; sending every social cause:', e.message);
  }
  const lastSent = {};
  social.postingOn = await readSocialPostingOn();
  console.log(`[social] posting ${social.postingOn ? 'on' : 'on hold (weekly workflow is not active): no social alert is emailed'}`);
  for (const c of socialCauses(social)) {
    const d = alertDecision(c, register, lastSent);
    console.log(`[social] ${c.key}: ${d.emit ? 'EMAIL' : 'not emailed'} (${d.reason})`);
    if (!d.emit) continue;
    failures.push(`social-${c.key}`);
    await sendAlert(c.subject, c.body);
  }
}

// ── Check 10: Sets with zero store coverage (log weekly, no alert) ────────────
try {
  // Count distinct set_ids in store_prices
  let coveredSetIds = new Set();
  let offset = 0;
  const PAGE = 1000;
  while (true) {
    const { data } = await sb.from('store_prices').select('set_id').range(offset, offset + PAGE - 1);
    if (!data || data.length === 0) break;
    data.forEach(r => coveredSetIds.add(r.set_id));
    if (data.length < PAGE) break;
    offset += PAGE;
  }
  const { count: totalSets } = await sb.from('sets').select('*', { count: 'exact', head: true });
  const uncovered = (totalSets ?? 0) - coveredSetIds.size;
  const pct = totalSets ? ((coveredSetIds.size / totalSets) * 100).toFixed(1) : '0';
  console.log(`[10] Store coverage: ${coveredSetIds.size}/${totalSets} sets covered (${pct}%), ${uncovered} with zero coverage`);
} catch (e) {
  console.error('[10] Store coverage check failed:', e.message);
}

// ── Check 11: Free-plan capacity -- DB size + Storage buckets ─────────────────
// DB-size issue, 2026-09-25. The project is on the Supabase Free plan:
// database > 500 MB goes read-only (every pipeline write fails), and Storage
// over the 1 GB quota restricts the whole project (HTTP 402 on every call --
// what took the site's pipelines down 09-13/09-14). Weekly
// retention-cleanup.yml holds the DB flat; this check catches drift early.
// Values from public.db_usage_report() (service_role only).
// FP6.4 (P4 Step 2): alert lines = the guard lines in scripts/lib/quota-guard.mjs.
// WARNING at the alert line; CRITICAL at the line where guards refuse/pause.
const DB_WARN_MB = LIMITS.db.alertMb, DB_CRIT_MB = LIMITS.db.blockMb;
const STORAGE_WARN_MB = LIMITS.storage.alertMb, STORAGE_CRIT_MB = LIMITS.storage.blockMb;
try {
  const { data, error } = await sb.rpc('db_usage_report');
  if (error) throw error;
  const dbMb = Number(data.db_size_mb), stMb = Number(data.storage_mb);
  console.log(`[11] Capacity: database ${dbMb} MB of 500 MB (warn ${DB_WARN_MB}, critical ${DB_CRIT_MB}: non-essential writers pause); storage ${stMb} MB of 1024 MB (warn ${STORAGE_WARN_MB}, critical ${STORAGE_CRIT_MB}: uploads refused) ${JSON.stringify(data.storage_by_bucket)}`);
  if (dbMb >= DB_CRIT_MB) {
    failures.push('db-size-critical');
    await sendAlert(
      '🚨 BOI Health Alert — Database size CRITICAL',
      `Database is ${dbMb} MB. Free-plan limit is 500 MB -- above it the database goes READ-ONLY and every pipeline write fails.\n\nAct now: run retention-cleanup.yml, check which table grew (pg_total_relation_size), and see the 2026-09-25 DB-size entry in BOI_MASTER_TRACKER.md for the trim + VACUUM FULL runbook.`
    );
  } else if (dbMb >= DB_WARN_MB) {
    failures.push('db-size-warning');
    await sendAlert(
      '⚠️ BOI Health Alert — Database size warning',
      `Database is ${dbMb} MB (warning threshold ${DB_WARN_MB} MB, Free-plan read-only limit 500 MB). Retention is not keeping up -- check which table grew and whether retention-cleanup.yml's last run succeeded.`
    );
  }
  if (stMb >= STORAGE_CRIT_MB) {
    failures.push('storage-size-critical');
    await sendAlert(
      '🚨 BOI Health Alert — Storage CRITICAL: media uploads are being refused',
      `Storage buckets total ${stMb} MB, at or over the ${STORAGE_CRIT_MB} MB FP6.4 guard (1 GB Free-plan quota). Every media upload path (VID-P4, VID-QP, social) now refuses before uploading and dispatches cleanup-published-assets.yml.\n\nBy bucket: ${JSON.stringify(data.storage_by_bucket)}. The grace period is used up -- going over the quota restricts the project immediately.`
    );
  } else if (stMb >= STORAGE_WARN_MB) {
    failures.push('storage-size-warning');
    await sendAlert(
      '⚠️ BOI Health Alert — Storage buckets near Free-plan quota',
      `Storage buckets total ${stMb} MB of the 1 GB Free-plan quota (by bucket: ${JSON.stringify(data.storage_by_bucket)}).\n\nGoing over restricted the whole project with HTTP 402 on 09-13/09-14, and the grace period is already used -- a repeat restricts immediately. Check that cleanup-published-assets.yml is running live.`
    );
  }
} catch (e) {
  failures.push('capacity-error');
  console.error('[11] Capacity check failed:', e.message);
}

// ── Check 11b: Egress + log ingest, cycle-to-date estimate ────────────────────
// 2026-09-26: the Free plan's grace period is used up, so going over ANY
// quota stops the project serving. Egress (5 GB) and log ingest (1 GB) both
// scale with API request count; there is no usage API without a Management
// token (deliberately not provisioned), so this estimates them from a nightly
// snapshot of the API-role pg_stat_statements counter
// (public.capacity_snapshot, migration 20260926050000) -- calibration and
// thresholds in scripts/lib/capacity-estimate.mjs. Estimates, not the
// dashboard: confirm on the Supabase usage page when this fires.
try {
  const { data: snaps, error } = await sb.rpc('capacity_snapshot', { p_days: 40 });
  if (error) throw error;
  const est = estimateCycleUsage(snaps ?? []);
  if (!est.ok) {
    console.log(`[11b] Egress/log estimate: ${est.reason} (cycle from ${est.start.toISOString().slice(0, 10)}) -- first full estimate after the next run.`);
  } else {
    const gb = (x) => x.toFixed(2);
    const line =
      `cycle ${est.start.toISOString().slice(0, 10)} -> ${est.end.toISOString().slice(0, 10)}, day ${est.elapsedDays.toFixed(1)}` +
      `${est.extrapolated ? ` (extrapolated from ${est.observedDays.toFixed(1)} observed days)` : ''}: ` +
      `~${est.requests.toLocaleString('en-US')} API requests; egress ~${gb(est.egressGB)} of ${EGRESS_QUOTA_GB} GB (${est.egressPct.toFixed(0)}%, projected ${gb(est.projectedEgressGB)} GB); ` +
      `log ingest ~${gb(est.logGB)} of ${LOG_INGEST_QUOTA_GB} GB (${est.logPct.toFixed(0)}%, projected ${gb(est.projectedLogGB)} GB)`;
    console.log(`[11b] ${line}`);
    // FP6.4 (P4 Step 2g): egress is judged on the cycle-end PROJECTION against
    // the guard lines (WARNING >= 3.5 GB, CRITICAL >= 4.0 GB, where
    // non-essential readers pause). On 27 Sep the projection (~3.85 GB) is
    // already past 3.5 GB, so this raises a WARNING from the first run -- a real
    // reading, not a bug.
    const pe = est.projectedEgressGB;
    const egressLevel = pe >= LIMITS.egress.blockGb ? 'critical' : pe >= LIMITS.egress.alertGb ? 'warning' : null;
    if (egressLevel) failures.push(`egress-${egressLevel}`);
    // Order 1941 item 4: the email is sent only when the band changes (state in public.alert_state, key 'egress').
    // A read or write error throws, and the catch below reports it as capacity-estimate-error.
    const { data: egressRow, error: egressReadErr } = await sb
      .from('alert_state').select('band').eq('key', 'egress').maybeSingle();
    if (egressReadErr) throw egressReadErr;
    const egressDecision = egressAlertDecision(egressLevel, egressRow?.band ?? null);
    const { error: egressWriteErr } = await sb.from('alert_state').upsert({
      key: 'egress', band: egressDecision.nextState, updated_at: new Date().toISOString(),
    });
    if (egressWriteErr) throw egressWriteErr;
    console.log(`[11b] egress alert: ${egressDecision.reason}${egressDecision.emit ? ' -- emailing' : ' -- no email'}`);
    if (egressDecision.emit) {
      await sendAlert(
        `${egressLevel === 'critical' ? '🚨' : '⚠️'} BOI Health Alert — Supabase egress projected ${gb(pe)} GB (${egressLevel === 'critical' ? `>= ${LIMITS.egress.blockGb} GB guard: non-essential readers paused` : `>= ${LIMITS.egress.alertGb} GB alert line`})`,
        `Projected egress at cycle end is ~${gb(pe)} GB of the ${EGRESS_QUOTA_GB} GB Free-plan quota.\n\n${line}\n\nThe grace period is already used: going over stops the project serving. Confirm on the Supabase usage page, then cut API request volume (set-page renders, batch writers, CI builds -- see the 2026-09-26 capacity entry in BOI_MASTER_TRACKER.md).`
      );
    }
    // Log ingestion over 1 GB is known and not enforced until early 2027
    // (Supabase support, P0.3), so it's an INFO line, never an email -- the
    // nightly CRITICAL mail was drowning real alerts.
    console.log(`[11b] INFO log ingest ~${gb(est.logGB)} of ${LOG_INGEST_QUOTA_GB} GB (${est.logPct.toFixed(0)}%) -- known, not enforced until early 2027; no alert.`);
  }
} catch (e) {
  failures.push('capacity-estimate-error');
  console.error('[11b] Egress/log estimate failed:', e.message);
}

// ── Summary ──────────────────────────────────────────────────────────────────
console.log('\n═══════════════════════════════');
if (failures.length === 0) {
  console.log('  ALL CHECKS PASSED — no alerts sent');
} else {
  console.log(`  ${failures.length} CHECK(S) FAILED: ${failures.join(', ')}`);
  console.log(
    IS_GITHUB_ACTIONS || FORCE_REAL_ALERTS
      ? '  Alerts sent via Resend'
      : '  TEST MODE — no real alerts sent (see [TEST MODE] lines above)'
  );
}
console.log('═══════════════════════════════\n');

if (failures.some(f => f.endsWith('-error'))) process.exit(1);
