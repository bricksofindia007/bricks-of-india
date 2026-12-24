import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// Every workflow whose scripts reach src/lib/prompts/drafting-text.ts must fetch the private text at the pin and write it
// in before the first step that uses it. Without that, the job runs with the committed stub (empty rules).
// The fetch is pinned to one commit of the private repository and names the drafting text file.
const FETCH = /private-job\/start\.sh"?\s+--fetch\s+[0-9a-f]{40}\s+prompts\/drafting-text\.ts/;
const WRITE = 'scripts/build/write-drafting-text.mjs';

const CONSUMERS: Record<string, string> = {
  // Script that imports the drafting text through draft-prompt.ts (import closure, order 39 item 5 / amendment 26 item 1a).
  'generate-drafts.yml': 'scripts/generate-approved-drafts.ts',
  // The two website builds.
  'deploy-cloudflare.yml': 'npm run build',
  'deploy-cloudflare-staging.yml': 'npm run build',
};

/** Pure: the index of the first step that uses the consumer, or -1, and whether the fetch and write come before it. */
export function missingSteps(yaml: string, consumer: string): string[] {
  const missing: string[] = [];
  const fetchMatch = FETCH.exec(yaml);
  const fetchAt = fetchMatch ? fetchMatch.index : -1;
  const writeAt = yaml.indexOf(WRITE);
  const useAt = yaml.indexOf(consumer);
  if (fetchAt < 0) missing.push('fetch at the pin');
  if (writeAt < 0) missing.push('write the text in');
  if (useAt < 0) missing.push(`consumer ${consumer}`);
  if (fetchAt >= 0 && useAt >= 0 && fetchAt > useAt) missing.push('fetch after the consumer');
  if (writeAt >= 0 && useAt >= 0 && writeAt > useAt) missing.push('write after the consumer');
  return missing;
}

const WF = path.resolve(__dirname, '..', '.github', 'workflows');

describe('drafting text reaches every job that uses it', () => {
  for (const [file, consumer] of Object.entries(CONSUMERS)) {
    it(`${file}: fetch and write before ${consumer}`, () => {
      const yaml = fs.readFileSync(path.join(WF, file), 'utf8');
      expect(missingSteps(yaml, consumer)).toEqual([]);
    });
  }

  it('the check fails on a planted job that skips the fetch and write (negative control)', () => {
    const planted = 'jobs:\n  x:\n    steps:\n      - run: npm ci\n      - run: npx tsx scripts/generate-approved-drafts.ts\n';
    expect(missingSteps(planted, CONSUMERS['generate-drafts.yml'])).toEqual(
      expect.arrayContaining(['fetch at the pin', 'write the text in']),
    );
  });
});
