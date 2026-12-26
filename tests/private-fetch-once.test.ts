// One fetch per job (order 71, point 5a). start.sh --fetch deletes the folder of the fetch before it, so a second
// fetch in the same job removes the first one's files. Each job makes at most one fetch call, and the jobs that
// build or run the news writer fetch both private texts in that one call.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

const WORKFLOWS = join(process.cwd(), '.github', 'workflows');
const FETCH = /start\.sh"?\s+--fetch\b/;
const BOTH = ['prompts/drafting-text.ts', 'prompts/news-writer-rules.json'];
const WRITER_JOBS = ['generate-drafts.yml', 'deploy-cloudflare.yml', 'deploy-cloudflare-staging.yml', 'news-writer-dry-run.yml'];

function fetchLinesByJob(file: string): Record<string, string[]> {
  const doc = parse(readFileSync(join(WORKFLOWS, file), 'utf8')) ?? {};
  const out: Record<string, string[]> = {};
  for (const [job, def] of Object.entries<any>(doc.jobs ?? {})) {
    const lines: string[] = [];
    for (const step of def?.steps ?? []) {
      if (typeof step?.run === 'string') lines.push(...step.run.split('\n').filter((l: string) => FETCH.test(l)));
    }
    out[job] = lines;
  }
  return out;
}

const files = readdirSync(WORKFLOWS).filter((f) => f.endsWith('.yml'));

describe('private texts are fetched once per job', () => {
  for (const file of files) {
    it(`${file}: at most one fetch call per job`, () => {
      for (const [job, lines] of Object.entries(fetchLinesByJob(file))) {
        expect(lines.length, `${file} job ${job} fetches ${lines.length} times`).toBeLessThanOrEqual(1);
      }
    });
  }
  for (const file of WRITER_JOBS) {
    it(`${file}: the fetch that the writer needs names both private texts`, () => {
      const jobs = Object.values(fetchLinesByJob(file)).flat();
      expect(jobs.length, `${file} has no fetch`).toBeGreaterThan(0);
      for (const rel of BOTH) expect(jobs.join('\n'), `${file} does not fetch ${rel}`).toContain(rel);
    });
  }
});
