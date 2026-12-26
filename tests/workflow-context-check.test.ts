import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { badContexts, checkDir } from '../scripts/ci/workflow-context-check.mjs';

const WF = path.resolve(__dirname, '../.github/workflows');

describe('step-only contexts are not used in workflow-level or job-level env', () => {
  it('fails on a job env that uses runner.temp', () => {
    const doc = parse(`
jobs:
  radar:
    env:
      P: \${{ runner.temp }}/x
    steps: []`);
    expect(badContexts(doc)).toEqual([{ where: 'job radar env', names: ['P'] }]);
  });

  it('fails on a workflow env that uses steps or job', () => {
    const doc = parse(`
env:
  A: \${{ steps.x.outputs.y }}
  B: \${{ job.status }}
jobs: {}`);
    expect(badContexts(doc)).toEqual([{ where: 'workflow env', names: ['A', 'B'] }]);
  });

  it('passes a step env that uses runner.temp, and a job env with github or secrets', () => {
    const doc = parse(`
env:
  G: \${{ github.sha }}
jobs:
  a:
    env:
      S: \${{ secrets.X }}
    steps:
      - env:
          P: \${{ runner.temp }}/x
        run: echo`);
    expect(badContexts(doc)).toEqual([]);
  });

  it('every workflow file in the repository passes', () => {
    expect(checkDir(WF)).toEqual([]);
  });

  it('the radar workflow reads its two settings only in the steps that use them', () => {
    const doc = parse(fs.readFileSync(path.join(WF, 'radar.yml'), 'utf8')) as {
      jobs: { radar: { env: Record<string, string>; steps: { name?: string; env?: Record<string, string> }[] } };
    };
    expect(doc.jobs.radar.env.BOI_SOURCES_PATH).toBeUndefined();
    expect(doc.jobs.radar.env.BOI_QUALIFY_THRESHOLD_PATH).toBeUndefined();
    const withSources = doc.jobs.radar.steps.filter((s) => s.env?.BOI_SOURCES_PATH).map((s) => s.name);
    const withThreshold = doc.jobs.radar.steps.filter((s) => s.env?.BOI_QUALIFY_THRESHOLD_PATH).map((s) => s.name);
    expect(withSources).toEqual(['RADAR-01 — fetch signals']);
    expect(withThreshold).toEqual(['RADAR-03 — classify + queue to pending_drafts']);
  });
});
