import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { topLevelCrons, cronsMatch, normalizeCron } from '../scripts/ci/check-scheduler-crons.mjs';

// The deploy-time schedule check.
const wranglerText = fs.readFileSync(new URL('../workers/boi-scheduler/wrangler.jsonc', import.meta.url), 'utf8');

describe('top-level crons from the wrangler file', () => {
  it('reads the production crons, and has no Quiet Panic slot (D-2026-12-01-07)', () => {
    const crons = topLevelCrons(wranglerText);
    expect(crons).toContain('5 14 * * SUN,WED,FRI');
    expect(crons).not.toContain('5 14 * * TUE,THU,SAT');
    expect(crons).not.toContain('5 15 * * TUE,THU,SAT');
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
    expect(r.missing).toEqual(['5 15 * * 3,5,7']); // reported in normal form
  });

  it('an extra live cron fails and is named (the old MON,WED,FRI slot left in place)', () => {
    const r = cronsMatch(file, [...file, '35 18 * * MON,WED,FRI']);
    expect(r.ok).toBe(false);
    expect(r.extra).toEqual(['35 18 * * 2,4,6']); // reported in normal form
  });

  it('a duplicate live cron with the same set fails on count', () => {
    expect(cronsMatch(file, [...file, file[0]]).ok).toBe(false);
  });
});

describe('both forms of a cron compare equal (day names and numbers, spaces)', () => {
  it('day names and Cloudflare numbers give the same normal form', () => {
    expect(normalizeCron('5 14 * * TUE,THU,SAT')).toBe('5 14 * * 3,5,7');
    expect(normalizeCron('5 14 * * 3,5,7')).toBe('5 14 * * 3,5,7');
    expect(normalizeCron('5 14 * * 7,3,5')).toBe('5 14 * * 3,5,7');
  });

  it('spaces after commas, lower case and ranges are normal too', () => {
    expect(normalizeCron('5 14 * * TUE, THU, SAT')).toBe('5 14 * * 3,5,7');
    expect(normalizeCron('5 14 * * tue,thu,sat')).toBe('5 14 * * 3,5,7');
    expect(normalizeCron('0 3 * * MON-FRI')).toBe('0 3 * * 2,3,4,5,6');
    expect(normalizeCron('  5   14 * *  *  ')).toBe('5 14 * * *');
  });

  it('a live schedule in numbers matches the file in names', () => {
    expect(cronsMatch(['5 14 * * TUE,THU,SAT'], ['5 14 * * 3,5,7']).ok).toBe(true);
    expect(cronsMatch(['5 14 * * TUE,THU,SAT'], ['5 14 * * TUE, THU, SAT']).ok).toBe(true);
  });

  it('a different day set still fails, in either form', () => {
    // 2,4,6 in Cloudflare numbers is Mon, Wed, Fri: not the Tue, Thu, Sat the file asks for.
    const r = cronsMatch(['5 14 * * TUE,THU,SAT'], ['5 14 * * 2,4,6']);
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(['5 14 * * 3,5,7']);
    expect(r.extra).toEqual(['5 14 * * 2,4,6']);
  });

  it('an unknown day name is an error, not a silent match', () => {
    expect(() => normalizeCron('5 14 * * FUN')).toThrow(/unknown day/);
  });
});