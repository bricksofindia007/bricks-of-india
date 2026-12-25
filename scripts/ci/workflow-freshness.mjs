// The workflow freshness check (the workflow-freshness-watchdog job). Pure logic first, then one main() that the job runs.
// A workflow GitHub reports as switched off (state other than active) is not stale: it is named once with its state and the
// date GitHub gives for its last change. Held (quota guard) and paused workflows are not alerted, as before.
// A failed read of the switch leaves the workflow checked as before (fail honest).
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// filename -> [expected interval hours, alert multiple]
export const WATCHLIST = {
  'technical-hygiene.yml': [7 * 24, 2],
  'catalogue-audit.yml': [7 * 24, 2],
  'code-audit.yml': [7 * 24, 2],
  'health-check.yml': [24, 2],
  // Weekly schedule (Monday 06:30 UTC). 192 hours (one week plus one day), the same limit the health check uses.
  'social-automation.yml': [7 * 24 + 24, 1],
  // Prices are scraped once a day (03:00 UTC). The threshold is 26 hours, the same window the site uses for a fresh price.
  'scrape-prices.yml': [26, 1],
  'generate-drafts.yml': [24, 2],
  'generate-guide-weekly.yml': [7 * 24, 2],
  'radar.yml': [24, 2],
  'model-canary.yml': [24, 2],
  'snapshot-prices.yml': [24, 2],
  'retiring-soon.yml': [7 * 24, 2],
  'reviews-weekly-refresh.yml': [7 * 24, 2],
  'sync-catalogue.yml': [7 * 24, 2],
  'retention-cleanup.yml': [7 * 24, 2],
};

// Paused on purpose: reported in the log, not alerted, until they resume.
export const PAUSED = {
  'retiring-soon.yml': 'paused 4 Oct 2026 (egress freeze); resumes after the 16 Nov 2026 catalogue run',
  'sync-catalogue.yml': 'paused 4 Oct 2026 (egress freeze); resumes after the 16 Nov 2026 catalogue run',
};

/**
 * checkAll({ repo, held, now, exec, watch, paused }) -> { stale, errors, off, log }
 * exec(command) returns the command's stdout, or throws. Pure apart from exec.
 */
export function checkAll({ repo, held = [], now = Date.now(), exec, watch = WATCHLIST, paused = PAUSED }) {
  const stale = [];
  const errors = [];
  const off = [];
  const log = [];
  for (const [file, [hours, mult]] of Object.entries(watch)) {
    const name = file.replace(/\.yml$/, '');
    if (held.includes(name)) { log.push(`  HELD by the quota guard (not alerted): ${file}`); continue; }
    if (paused[file]) { log.push(`  PAUSED (not alerted): ${file} -- ${paused[file]}`); continue; }
    // The switch first: a workflow that is switched off is not stale.
    try {
      const w = JSON.parse(exec(`gh api "repos/${repo}/actions/workflows/${file}"`));
      if (typeof w.state === 'string' && w.state !== 'active') {
        off.push({ file, state: w.state, since: w.updated_at ?? null });
        log.push(`  SWITCHED OFF (not stale): ${file} (${w.state})`);
        continue;
      }
    } catch { /* the switch could not be read: the workflow is checked as before */ }
    try {
      const runs = JSON.parse(exec(`gh api "repos/${repo}/actions/workflows/${file}/runs?per_page=1&status=completed"`)).workflow_runs || [];
      if (runs.length === 0) { stale.push({ file, reason: 'no completed runs found at all' }); continue; }
      const ageHours = (now - new Date(runs[0].created_at).getTime()) / 3600000;
      const thresholdHours = hours * mult;
      if (ageHours > thresholdHours) {
        stale.push({ file, reason: `last run ${ageHours.toFixed(1)}h ago, expected within ~${thresholdHours}h (${hours}h interval x${mult})`, lastRun: runs[0].created_at });
      }
    } catch (e) {
      errors.push({ file, error: String(e.message || e).slice(0, 200) });
    }
  }
  return { stale, errors, off, log };
}

/** The switched-off line for the mail (names what is off and since when). Empty when nothing is off. */
export function switchedOffLine(off) {
  if (!off.length) return '';
  return `Switched off, not checked for freshness: ${off.map((o) => `${o.file} (${o.state}${o.since ? ' since ' + o.since.slice(0, 10) : ''})`).join('; ')}.`;
}

/** The mail body lines (same wording as before, plus the switched-off line). */
export function mailLines(result, repo) {
  return [
    `${result.stale.length} watched workflow(s) have gone stale -- no recent run within their expected interval.`,
    '',
    ...result.stale.map((s) => `- ${s.file}: ${s.reason}`),
    ...(result.errors.length ? ['', `${result.errors.length} workflow(s) could not be checked:`, ...result.errors.map((e) => `- ${e.file}: ${e.error}`)] : []),
    ...(result.off.length ? ['', switchedOffLine(result.off)] : []),
    '',
    `Check: https://github.com/${repo}/actions`,
  ];
}

export function main(env, exec = (c) => execSync(c, { encoding: 'utf8' })) {
  const dir = env.WATCHDOG_DIR || '/tmp';
  let held = [];
  try {
    held = Object.values(JSON.parse(readFileSync('.quota-state/state.json', 'utf8')).guards ?? {}).flatMap((g) => Object.keys(g?.held ?? {}));
  } catch { /* no state: nothing held */ }
  const result = checkAll({ repo: env.GITHUB_REPOSITORY, held, exec });
  writeFileSync(`${dir}/stale.json`, JSON.stringify(result.stale));
  writeFileSync(`${dir}/errors.json`, JSON.stringify(result.errors));
  writeFileSync(`${dir}/off.json`, JSON.stringify(result.off));
  for (const l of result.log) console.log(l);
  console.log(`Checked ${Object.keys(WATCHLIST).length} workflows: ${result.stale.length} stale, ${result.errors.length} check errors, ${result.off.length} switched off.`);
  for (const s of result.stale) console.log(`  STALE: ${s.file} -- ${s.reason}`);
  for (const e of result.errors) console.log(`  ERROR checking ${e.file}: ${e.error}`);
  return result;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) main(process.env);
