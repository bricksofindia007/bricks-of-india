// Catalogue Health Audit, live search check: an empty or unreachable answer is retried before the
// check fails; a 403 is UNVERIFIED at once. Runs the real script against a scripted fake curl (no network).
// Bash for the test: SL4_BASH (for example Git Bash on Windows); default 'bash'.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';

// 'bash' is found on PATH; SL4_BASH (a path to bash, possibly with spaces) only adds its folder to PATH.
const BASH = 'bash';
const SCRIPT = resolve('scripts/ci/catalogue-search-check.sh');
const PATH_WITH_BASH = process.env.SL4_BASH ? `${dirname(process.env.SL4_BASH)}${delimiter}${process.env.PATH ?? ''}` : process.env.PATH;
const URL_UNDER_TEST = 'https://example.test/api/sets/search?q=Concorde';

// Each fake curl call takes the next line of the sequence: "<http code> <total>". A 000 line writes no body.
function run(sequence: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'sl4-')).replace(/\\/g, '/');
  const seq = join(dir, 'seq.txt');
  const count = join(dir, 'count.txt');
  const fake = join(dir, 'fake-curl.sh');
  writeFileSync(seq, sequence.join('\n') + '\n');
  writeFileSync(count, '0');
  writeFileSync(fake, [
    '#!/usr/bin/env bash',
    'n=$(cat "$FAKE_COUNT"); n=$((n+1)); echo $n > "$FAKE_COUNT"',
    'line=$(sed -n "${n}p" "$FAKE_SEQ"); code=${line%% *}; total=${line#* }',
    'out=""; while [ $# -gt 0 ]; do if [ "$1" = "-o" ]; then out="$2"; shift; fi; shift; done',
    'if [ "$code" = "200" ] && [ -n "$out" ]; then echo "{\\"total\\": $total}" > "$out"; fi',
    'printf "%s" "$code"',
  ].join('\n') + '\n');
  const res = spawnSync(BASH, [SCRIPT, URL_UNDER_TEST], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: PATH_WITH_BASH,
      CURL: `${BASH} ${fake}`,
      FAKE_SEQ: seq.replace(/\\/g, '/'),
      FAKE_COUNT: count.replace(/\\/g, '/'),
      SEARCH_ATTEMPTS: '3',
      SEARCH_WAIT: '0',
      BOI_MONITOR_KEY: 'test-key-not-real',
    },
  });
  const calls = Number(readFileSync(count, 'utf8').trim());
  return { status: res.status, out: `${res.stdout}${res.stderr}`, calls };
}

describe('catalogue search check', () => {
  it('passes on the first answer with results', () => {
    const r = run(['200 3']);
    expect(r.status).toBe(0);
    expect(r.out).toContain('Search: 3 results (attempt 1 of 3)');
    expect(r.calls).toBe(1);
  });

  it('a first empty answer is retried, and a later answer with results passes', () => {
    const r = run(['200 0', '200 4']);
    expect(r.status).toBe(0);
    expect(r.out).toContain('attempt 1 of 3: 0 results');
    expect(r.out).toContain('(attempt 2 of 3)');
    expect(r.calls).toBe(2);
  });

  it('an unreachable first answer (000) is retried, and a later answer passes', () => {
    const r = run(['000', '000', '200 2']);
    expect(r.status).toBe(0);
    expect(r.calls).toBe(3);
  });

  it('three empty answers fail, after three attempts and no more', () => {
    const r = run(['200 0', '200 0', '200 0']);
    expect(r.status).toBe(1);
    expect(r.out).toContain('gave no results after 3 attempts');
    expect(r.calls).toBe(3);
  });

  it('a 403 is UNVERIFIED at once and is not retried', () => {
    const r = run(['403', '200 5']);
    expect(r.status).toBe(1);
    expect(r.out).toContain('UNVERIFIED');
    expect(r.calls).toBe(1);
  });
});
