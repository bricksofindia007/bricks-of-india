import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { topLevelCrons, cronsMatch } from '../scripts/ci/check-scheduler-crons.mjs';

// Order 1984 item 2e (D-23): the deploy-time schedule check.
const wranglerText = fs.readFileSync(new URL('../workers/boi-scheduler/wrangler.jsonc', import.meta.url), 'utf8');

describe('top-level crons from the wrangler file', () => {
  it('reads the production crons, including the moved Quiet Panic slot', () => {
    const crons = topLevelCrons(wranglerText);
    expect(crons).toContain('5 14 * * TUE,THU,SAT');
    expect(crons).toContain('5 15 * * TUE,THU,SAT');
    expect(crons).not.toContain('35 18 * * MON,WED,FRI');
    expect(crons).not.toContain('35 19 * * MON,WED,FRI');
  });

  it('does not read the staging crons from the env block', () => {
    const crons = topLevelCrons(wranglerText);
    expect(crons).not.toContain('10 3 * * *');
    expect(crons).not.toContain('* * * * *');
  });

  it('ignores comment lines and trailing comments', () => {
    const text = [
      '{',
      '  // "35 18 * * MON,WED,FRI" in a comment must not count',
      '  "name": "x", // trailing note',
      '  "triggers": { "crons": ["5 14 * * TUE,THU,SAT"] }',
      '}',
    ].join('\n');
    expect(topLevelCrons(text)).toEqual(['5 14 * * TUE,THU,SAT']);
  });

  it('throws when there is no top-level crons array', () => {
    expect(() => topLevelCrons('{ "name": "x" }')).toThrow(/triggers\.crons/);
  });
});

describe('comparison with the live schedules', () => {
  const file = ['0 3 * * *', '5 14 * * TUE,THU,SAT', '5 15 * * TUE,THU,SAT'];

  it('equal sets match, in any order', () => {
    expect(cronsMatch(file, ['5 15 * * TUE,THU,SAT', '0 3 * * *', '5 14 * * TUE,THU,SAT']).ok).toBe(true);
  });

  it('a cron missing from the live schedule fails and is named', () => {
    const r = cronsMatch(file, ['0 3 * * *', '5 14 * * TUE,THU,SAT']);
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(['5 15 * * TUE,THU,SAT']);
  });

  it('an extra live cron fails and is named (the old MON,WED,FRI slot left in place)', () => {
    const r = cronsMatch(file, [...file, '35 18 * * MON,WED,FRI']);
    expect(r.ok).toBe(false);
    expect(r.extra).toEqual(['35 18 * * MON,WED,FRI']);
  });

  it('a duplicate live cron with the same set fails on count', () => {
    expect(cronsMatch(file, [...file, file[0]]).ok).toBe(false);
  });
});
