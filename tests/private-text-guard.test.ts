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
    'private repository name': ['// the ', 'boi', '-ops', ' repo'].join(''),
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

// Narrowed rules: private names in working lines, row forms that are not ours, two-digit order numbers, lock files.
describe('private-text guard: narrowed rules', () => {
  const added2 = (file: string, text: string) => [{ file, line: 1, text }];
  const kindsOf = (file: string, text: string) => guard(added2(file, text), listFor(PLANTED)).patterns.map((h: { kind: string }) => h.kind);
  const repo = ['boi', '-ops'].join('');
  it('a private repository name in a working line is not judged', () => {
    expect(kindsOf('.github/workflows/x.yml', 'run: node "$RUNNER_TEMP/' + repo + '-files/a.txt"')).toEqual([]);
    expect(kindsOf('scripts/x.sh', 'URL="https://github.com/owner/' + repo + '.git"')).toEqual([]);
  });
  it('a private repository name in a comment, in a text file, or in a title is judged', () => {
    expect(kindsOf('scripts/x.sh', '# see the ' + repo + ' repo')).toContain('private repository name');
    expect(kindsOf('docs/notes.md', 'The ' + repo + ' repo holds it.')).toContain('private repository name');
    const r = guard([], listFor(PLANTED), { title: 'Work in ' + repo });
    expect(r.patterns.map((h: { kind: string }) => h.kind)).toContain('private repository name');
  });
  it('row forms: SHA-1, N-1, AT-1 and UTF-8 pass; our forms fail', () => {
    for (const ok of ['use SHA-1 here', 'a starfighter, N-1 class', 'the AT-1 test', 'encoded as UTF-8']) expect(kindsOf('src/a.ts', ok)).toEqual([]);
    expect(kindsOf('src/a.ts', ['the row SL', '-28 is open'].join(''))).toContain('tracker row name');
    expect(kindsOf('src/a.ts', ['the row CF', '-22 is open'].join(''))).toContain('tracker row name');
    expect(kindsOf('src/a.ts', ['the row C-N', '31 is open'].join(''))).toContain('tracker row name');
  });
  it('a lock file line passes', () => {
    expect(kindsOf('package-lock.json', ['"integrity": "sha512-AT-1 C-N', '31 ', 'boi', '-ops"'].join(''))).toEqual([]);
    expect(kindsOf('pnpm-lock.yaml', ['resolution: {integrity: sha512-SL', '-28}'].join(''))).toEqual([]);
  });
  it('order: two digits or more fail; one digit, "sort order 10" and "in order 2" pass', () => {
    expect(kindsOf('src/a.ts', ['see order ', '53 for this'].join(''))).toContain('work-order number');
    expect(kindsOf('src/a.ts', 'sort order 10 by price')).toEqual([]);
    expect(kindsOf('src/a.ts', 'in order 2 steps')).toEqual([]);
    expect(kindsOf('src/a.ts', 'order 5 items')).toEqual([]);
  });
});
