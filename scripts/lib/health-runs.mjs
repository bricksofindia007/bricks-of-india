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

/** News stale mail. The first line says why when the cost guard paused collection; the newest item's age is always given. */
export function newsStaleMail({ ageDays, paused, threshold = 7 }) {
  const age = ageDays.toFixed(1);
  const first = paused
    ? `News collection is late because the cost guard paused it. The newest item is ${age} days old.`
    : `/news is stale: the newest item is ${age} days old.`;
  return {
    subject: paused ? '⚠️ BOI Health Alert — /news late: cost guard paused collection' : '⚠️ BOI Health Alert — /news stale',
    body: `${first}\n\nLast news article published ${age} days ago.\n\nThreshold: ${threshold} days.\n\nCheck /admin/pending for approved drafts waiting to publish.`,
  };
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
