import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const guardMod = await import('../scripts/ci/private-text-guard.mjs');
const reportMod = await import('../scripts/ci/private-leak-report.mjs');
const { guard } = guardMod;
const { normalizeText, fingerprintOf, FP_WINDOW } = reportMod;

const here = path.dirname(fileURLToPath(import.meta.url));
const guardScript = path.join(here, '..', 'scripts', 'ci', 'private-text-guard.mjs');

// A planted piece stands in for private text: its windows are the list, and the test adds it as a pull request would.
const PLANTED = 'Planted sentence for the private text guard test only: it stands in for private drafting text.';

function listFor(text: string): string {
  const s = normalizeText(text);
  const lines: string[] = [];
  for (let i = 0; i + FP_WINDOW <= s.length; i++) lines.push(fingerprintOf(s.slice(i, i + FP_WINDOW)));
  return lines.join('\n');
}

const added = (text: string) => [{ file: 'src/example.ts', line: 1, text }];

describe('private-text guard', () => {
  it('fails when the added lines hold a planted piece of private text', () => {
    const r = guard(added(`const x = 1;\n${PLANTED}\n`), listFor(PLANTED));
    expect(r.ok).toBe(false);
    expect(r.hits.map((h: { file: string }) => h.file)).toEqual(['src/example.ts']);
  });

  it('passes a clean change', () => {
    const r = guard(added('An ordinary added line about a set of bricks and its price, with nothing private in it.'), listFor(PLANTED));
    expect(r.ok).toBe(true);
    expect(r.hits).toEqual([]);
  });

  it('fails when the list is missing', () => {
    const r = guard(added('An ordinary added line.'), null);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/missing/);
  });

  it('fails when the list is empty', () => {
    const r = guard(added('An ordinary added line.'), '   \n');
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/empty/);
  });

  it('the script exits 1 when the list path is not set (run against this branch)', () => {
    let status = 0;
    try {
      execFileSync('node', [guardScript], {
        env: { ...process.env, BASE_SHA: 'HEAD~1', HEAD_SHA: 'HEAD', FINGERPRINTS_PATH: '' },
        stdio: 'pipe',
      });
    } catch (e) {
      status = (e as { status: number }).status;
    }
    expect(status).toBe(1);
  });
});
