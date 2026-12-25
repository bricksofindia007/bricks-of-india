import { readFileSync, writeFileSync } from 'fs';

// Pure helpers for the health check (no network here: the caller passes fetched data).

/**
 * The newest run on main in which at least one job actually ran (not all jobs skipped).
 * runs: newest first, each { id, conclusion, created_at, head_branch, event }.
 * jobsOf: async (runId) => [{ name, conclusion }].
 * Returns { run, jobs } or null when no such run is found in the list.
 */
export async function lastRunWithJobs(runs, jobsOf) {
  for (const run of runs) {
    if (run.head_branch !== undefined && run.head_branch !== 'main') continue;
    const jobs = await jobsOf(run.id);
    const ran = jobs.some((j) => j.conclusion && j.conclusion !== 'skipped');
    if (ran) return { run, jobs };
  }
  return null;
}

/**
 * True when the quota gate paused the news collection: its main job (named `radar`) was skipped
 * in the newest main run in which a job ran, while the gate job itself completed.
 */
export function pausedByGuard(jobs) {
  const radar = jobs.find((j) => j.name === 'radar');
  const gate = jobs.find((j) => /gate/.test(j.name));
  return !!radar && radar.conclusion === 'skipped' && !!gate && gate.conclusion !== 'skipped';
}

/**
 * Pause state of a collection job, read from GitHub: true (the cost guard paused it), false (it did not), null (GitHub could not be read).
 * fetchFn and jobsOf are injectable for tests.
 */
export async function pauseStateOf({ workflow, repo, token, fetchFn = fetch, jobsOf }) {
  if (!token) return null;
  try {
    const rr = await fetchFn(`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/runs?branch=main&per_page=10`,
      { headers: { Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' } });
    if (!rr.ok) return null;
    const picked = await lastRunWithJobs((await rr.json()).workflow_runs ?? [], jobsOf ?? githubJobsOf(repo, token));
    return picked ? pausedByGuard(picked.jobs) : false;
  } catch {
    return null;
  }
}

/** The first line says why: the cost guard, not stale, or unknown. */
function reasonLine(paused, what, ageText) {
  if (paused === true) return `${what} is late because the cost guard paused it. The newest item is ${ageText} old.`;
  if (paused === null) return `The reason ${what} is late is unknown: GitHub could not be read. The newest item is ${ageText} old.`;
  return `${what} is stale: the newest item is ${ageText} old.`;
}

/** News stale mail. paused: true | false | null (unknown). */
export function newsStaleMail({ ageDays, paused, threshold = 7 }) {
  const age = `${ageDays.toFixed(1)} days`;
  return {
    subject: paused === true ? '⚠️ BOI Health Alert — /news late: cost guard paused collection' : '⚠️ BOI Health Alert — /news stale',
    body: `${reasonLine(paused, '/news', age)}\n\nLast news article published ${ageDays.toFixed(1)} days ago.\n\nThreshold: ${threshold} days.\n\nCheck /admin/pending for approved drafts waiting to publish.`,
  };
}

/** RADAR stale mail (check 3). paused: true | false | null (unknown). */
export function radarStaleMail({ ageHours, paused, threshold = 25 }) {
  const age = `${ageHours.toFixed(1)} hours`;
  return {
    subject: paused === true ? '⚠️ BOI Health Alert — RADAR late: cost guard paused collection' : '⚠️ BOI Health Alert — RADAR pipeline stale',
    body: `${reasonLine(paused, 'RADAR', age)}\n\nLast raw_signal fetched ${ageHours.toFixed(1)} hours ago.\n\nThreshold: ${threshold} hours.\n\nCheck GitHub Actions → radar.yml for failures.`,
  };
}

const THREE_DAYS_MS = 3 * 24 * 3600 * 1000;

/** While the guard is the reason, the RADAR mail goes at most every 3 days. state: { radarGuardMailAt } (ISO text or absent). */
export function guardMailDue(state, nowMs, key = 'radarGuardMailAt') {
  const at = state && state[key] ? Date.parse(state[key]) : NaN;
  if (!Number.isFinite(at)) return true;
  return nowMs - at >= THREE_DAYS_MS;
}

/** GitHub jobs of one run, for lastRunWithJobs. Throws on an API error so the caller's own error alert fires. */
export function githubJobsOf(repo, token) {
  return async (runId) => {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/runs/${runId}/jobs?per_page=100`, {
      headers: { Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' },
    });
    if (!res.ok) throw new Error(`jobs of run ${runId}: API error ${res.status}`);
    const json = await res.json();
    return (json.jobs ?? []).map((j) => ({ name: j.name, conclusion: j.conclusion }));
  };
}

/** Reads the small state file of the health check (missing or unreadable: empty state). */
export function readGuardState(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return {};
  }
}

export function writeGuardState(path, state) {
  writeFileSync(path, JSON.stringify(state, null, 2));
}
