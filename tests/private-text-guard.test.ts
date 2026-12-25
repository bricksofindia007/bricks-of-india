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

// Internal-text patterns. Each planted line is built at run time, so this file's own added lines hold no internal form.
describe('private-text guard: internal words and forms', () => {
  const planted: Record<string, string> = {
    'work-order number': ['ord', 'er 53 is the next piece'].join(''),
    'tracker row name': ['the row ', 'C-N', '31 is open'].join(''),
    'decision id': ['decided ', 'D-2026-12-', '15-03 applies'].join(''),
    'owner word': ['wait for Chat', '’s word first'].join(''),
    'private repository name': ['the ', 'boi', '-ops', ' repo'].join(''),
    'private local path': ['work in C:', '\\', 'BOI', '\\', 'x'].join(''),
  };

  for (const [kind, text] of Object.entries(planted)) {
    it(`fails on a planted line of the kind: ${kind}`, () => {
      const r = guard([{ file: 'src/example.ts', line: 3, text }], listFor(PLANTED));
      expect(r.ok).toBe(false);
      expect(r.patterns.map((h: { kind: string }) => h.kind)).toContain(kind);
    });
  }

  it('fails on a planted branch name, title and body', () => {
    const clean = added('An ordinary added line.');
    const branch = ['t1-', 'order', '-', '1984', '-x'].join('');
    expect(guard(clean, listFor(PLANTED), { branch }).ok).toBe(false);
    expect(guard(clean, listFor(PLANTED), { title: planted['work-order number'] }).ok).toBe(false);
    expect(guard(clean, listFor(PLANTED), { body: planted['owner word'] }).ok).toBe(false);
  });

  it('passes ordinary public text, including UTF-8 and a plain number', () => {
    const text = 'Stores send UTF-8 text in 2 steps; the order of the list is by price.';
    const r = guard(added(text), listFor(PLANTED), { branch: 'fix-cache-headers', title: 'Tidy the list', body: 'Plain text.' });
    expect(r.ok).toBe(true);
    expect(r.patterns).toEqual([]);
  });
});
