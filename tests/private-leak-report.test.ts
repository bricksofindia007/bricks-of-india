import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// The module is ESM (.mjs); dynamic import keeps the test in the same runner.
const mod = await import('../scripts/ci/private-leak-report.mjs');
const { parseDiff, scan, CLOSED_PATH } = mod as unknown as {
  parseDiff: (d: string) => { addedFiles: string[]; added: { file: string; line: number; text: string }[] };
  scan: (p: { addedFiles: string[]; added: { file: string; line: number; text: string }[] }, t: Record<string, string[]>) => { kind: string; file: string; line: number; category?: string }[];
  CLOSED_PATH: RegExp;
};
void require;

const TERMS = { planted: ['zorblax-marker'] };

function diffOf(files: { path: string; isNew: boolean; lines: string[] }[]): string {
  return files.map((f) => [
    `diff --git a/${f.path} b/${f.path}`,
    f.isNew ? 'new file mode 100644' : 'index 1111111..2222222 100644',
    f.isNew ? '--- /dev/null' : `--- a/${f.path}`,
    `+++ b/${f.path}`,
    '@@ -0,0 +1,' + f.lines.length + ' @@',
    ...f.lines.map((l) => `+${l}`),
  ].join('\n')).join('\n') + '\n';
}

describe('a planted file in a closed place is reported', () => {
  it('a new prompt file is reported as a closed place', () => {
    const d = diffOf([{ path: 'scripts/prompts/new-prompt.txt', isNew: true, lines: ['hello'] }]);
    const f = scan(parseDiff(d), {});
    expect(f.some((x) => x.kind === 'closed-place' && x.file === 'scripts/prompts/new-prompt.txt')).toBe(true);
  });

  it('a new source list and an evidence file are reported', () => {
    expect(CLOSED_PATH.test('radar/sources.json')).toBe(true);
    expect(CLOSED_PATH.test('logs/evidence/2026-12-23/x.md')).toBe(true);
    expect(CLOSED_PATH.test('docs/runbooks/x.md')).toBe(true);
  });

  it('an existing file that is only edited is not a new closed-place finding', () => {
    const d = diffOf([{ path: 'scripts/prompts/old.txt', isNew: false, lines: ['edited'] }]);
    const f = scan(parseDiff(d), {});
    expect(f.filter((x) => x.kind === 'closed-place')).toEqual([]);
  });
});

describe('a planted term is reported, from the list given', () => {
  it('an added line with the planted term is reported with its file and line', () => {
    const d = diffOf([{ path: 'src/app/page.tsx', isNew: false, lines: ['const x = 1;', 'the zorblax-marker text'] }]);
    const f = scan(parseDiff(d), TERMS);
    expect(f).toEqual([{ kind: 'term', category: 'planted', file: 'src/app/page.tsx', line: 2 }]);
  });

  it('a term that is not added (only context) is not reported', () => {
    const d = [
      'diff --git a/src/a.ts b/src/a.ts', 'index 1..2 100644', '--- a/src/a.ts', '+++ b/src/a.ts',
      '@@ -1,1 +1,1 @@', '-zorblax-marker removed', '+clean line',
    ].join('\n') + '\n';
    expect(scan(parseDiff(d), TERMS)).toEqual([]);
  });
});

describe('a planted personal email is reported; business and example addresses are not', () => {
  it('a personal address is reported', () => {
    const d = diffOf([{ path: 'docs/note.md', isNew: true, lines: ['contact name@gmail.com for it'] }]);
    expect(scan(parseDiff(d), {}).map((x) => x.kind)).toEqual(['email']);
  });

  it('the business and example addresses are not reported', () => {
    const d = diffOf([{ path: 'docs/note.md', isNew: true, lines: ['write to hello@bricksofindia.com or a@example.com'] }]);
    expect(scan(parseDiff(d), {})).toEqual([]);
  });
});

describe('a clean pull request reports nothing', () => {
  it('ordinary code and a normal new page give no findings', () => {
    const d = diffOf([
      { path: 'src/app/new/page.tsx', isNew: true, lines: ['export default function Page() { return null; }'] },
      { path: 'docs/guide.md', isNew: true, lines: ['A short guide to the page.'] },
    ]);
    expect(scan(parseDiff(d), TERMS)).toEqual([]);
  });
});

describe('reviewed exceptions (Chat, 24 Dec 2026)', () => {
  const { REVIEWED_ADDRESSES, REVIEWED_PATHS } = mod as unknown as { REVIEWED_ADDRESSES: string[]; REVIEWED_PATHS: string[] };

  it('the BOI contact address is not reported', () => {
    expect(REVIEWED_ADDRESSES).toContain('bricksofindia007@gmail.com');
    const f = scan({ addedFiles: [], added: [{ file: 'src/x.ts', line: 1, text: 'contact bricksofindia007@gmail.com' }] }, {});
    expect(f.length).toBe(0);
  });

  it('any other personal-provider address is still reported', () => {
    const f = scan({ addedFiles: [], added: [{ file: 'src/x.ts', line: 1, text: 'write to someone@gmail.com' }] }, {});
    expect(f.map((x) => x.kind)).toEqual(['email']);
  });

  it('a reviewed test path is not reported for its name or its content', () => {
    const file = 'tests/private-prompt-readers.test.ts';
    expect(REVIEWED_PATHS).toContain(file);
    const f = scan({ addedFiles: [file], added: [{ file, line: 1, text: 'write to someone@gmail.com' }] }, {});
    expect(f.length).toBe(0);
  });

  it('a new closed-place file that is not reviewed is still reported', () => {
    const f = scan({ addedFiles: ['docs/new-runbook.md'], added: [] }, {});
    expect(f.map((x) => x.kind)).toEqual(['closed-place']);
  });

  it('the owner personal address is never an exception', () => {
    expect(REVIEWED_ADDRESSES.every((a) => !a.startsWith('bhargav'))).toBe(true);
  });
});
