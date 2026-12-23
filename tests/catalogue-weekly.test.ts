import { describe, it, expect } from 'vitest';
import {
  parseCsv, baseNumber, pickEntries, themeNames, toDbRow, changedColumns, planWeekly,
  checkSource, checkLimits, countLines, ROW_LIMIT,
} from '../scripts/lib/catalogue-weekly.mjs';

const THEMES = themeNames([{ id: '158', name: 'Star Wars' }, { id: '1', name: 'Technic' }]);
const NOW = '2026-12-23T12:00:00.000Z';

function csv(set_num: string, year: string, theme_id = '158', name = 'A Set', num_parts = '100', img_url = 'https://img/x.jpg') {
  return { set_num, name, year, theme_id, num_parts, img_url };
}

describe('file parsing', () => {
  it('reads quoted fields with commas, doubled quotes and line breaks inside quotes', () => {
    const rows = parseCsv('set_num,name,year\n1-1,"Castle, the ""big"" one",2026\n2-1,"two\nlines",2027\n');
    expect(rows).toEqual([
      { set_num: '1-1', name: 'Castle, the "big" one', year: '2026' },
      { set_num: '2-1', name: 'two\nlines', year: '2027' },
    ]);
  });

  it('strips the -N ending to get the set number', () => {
    expect(baseNumber('75192-1')).toBe('75192');
    expect(baseNumber('R2D2-2')).toBe('R2D2');
  });
});

describe('one row per set number, the -1 entry preferred', () => {
  it('keeps the -1 entry even when another variant comes first', () => {
    const picked = pickEntries([csv('75192-2', '2010', '158', 'Variant'), csv('75192-1', '2010', '158', 'Main')]);
    expect(picked.size).toBe(1);
    expect(picked.get('75192')?.name).toBe('Main');
  });

  it('keeps the first entry when there is no -1 entry', () => {
    const picked = pickEntries([csv('99-2', '2010', '158', 'First'), csv('99-3', '2010', '158', 'Second')]);
    expect(picked.get('99')?.name).toBe('First');
  });
});

describe('the database row', () => {
  it('maps the file columns and flags a theme that is not in the theme file', () => {
    const known = toDbRow(csv('75192-1', '2026', '158'), THEMES);
    expect(known).toMatchObject({ set_number: '75192', theme: 'Star Wars', themeKnown: true, year: 2026, pieces: 100 });
    const unknown = toDbRow(csv('75192-1', '2026', '999'), THEMES);
    expect(unknown).toMatchObject({ theme: null, themeKnown: false });
  });
});

describe('what is written', () => {
  const stored = new Set(['75192']);
  const picked = pickEntries([
    csv('11111-1', '2019'), // new, older year: written (new sets of any year)
    csv('22222-1', '2027'), // new, 2027: written
    csv('75192-1', '2026', '158', 'Changed name'), // stored, 2026 on, name differs: written as changed
    csv('33333-1', '2010'), // stored, older, not in the stored-recent read: left alone
  ]);
  const storedRecent = new Map([['75192', { set_number: '75192', name: 'Old name', theme: 'Star Wars', year: 2026, pieces: 100, image_url: 'https://img/x.jpg', rebrickable_id: '75192-1' }]]);
  const plan = planWeekly({ picked, themes: THEMES, storedNumbers: new Set([...stored, '33333']), storedRecent, nowIso: NOW });

  it('writes new sets of any year', () => {
    expect(plan.newRows.map((r) => r.set_number).sort()).toEqual(['11111', '22222']);
  });

  it('writes a changed set only when it is from 2026 or later', () => {
    expect(plan.changedRows.map((r) => r.set_number)).toEqual(['75192']);
    expect(plan.changedRows[0].name).toBe('Changed name');
  });

  it('sends updated_at only with new or changed rows', () => {
    for (const r of [...plan.newRows, ...plan.changedRows]) expect(r.updated_at).toBe(NOW);
  });

  it('never sends a price column', () => {
    for (const r of [...plan.newRows, ...plan.changedRows]) {
      expect(Object.keys(r).some((k) => /price|msrp|mrp/i.test(k))).toBe(false);
    }
  });

  it('counts unchanged and out-of-scope sets and writes nothing for them', () => {
    expect(plan.counts).toMatchObject({ new_sets: 2, changed_sets: 1, unchanged_sets: 1, out_of_scope: 0 });
  });

  it('never plans a delete: the plan has no field for one', () => {
    expect(Object.keys(plan).sort()).toEqual(['changedRows', 'counts', 'newRows']);
  });

  it('an unchanged 2026 set is not written', () => {
    const same = pickEntries([csv('75192-1', '2026', '158', 'Old name', '100', 'https://img/x.jpg')]);
    const p = planWeekly({
      picked: same, themes: THEMES, storedNumbers: new Set(['75192']),
      storedRecent: storedRecent, nowIso: NOW,
    });
    expect(p.changedRows).toEqual([]);
    expect(p.counts.unchanged_sets).toBe(1);
  });
});

describe('a stored set from before 2026 is not changed by a 2026 date in the file', () => {
  it('counts it as out of scope and writes nothing', () => {
    const picked = pickEntries([csv('44444-1', '2026', '158', 'Renamed')]);
    const plan = planWeekly({ picked, themes: THEMES, storedNumbers: new Set(['44444']), storedRecent: new Map(), nowIso: NOW });
    expect(plan.changedRows).toEqual([]);
    expect(plan.counts.out_of_scope).toBe(1);
  });
});

describe('a missing theme never overwrites a stored one', () => {
  it('leaves the theme key out of the payload when the theme is unknown', () => {
    const picked = pickEntries([csv('75192-1', '2026', '999', 'New name')]);
    const storedRecent = new Map([['75192', { set_number: '75192', name: 'Old', theme: 'Star Wars', year: 2026, pieces: 100, image_url: 'https://img/x.jpg', rebrickable_id: '75192-1' }]]);
    const plan = planWeekly({ picked, themes: THEMES, storedNumbers: new Set(['75192']), storedRecent, nowIso: NOW });
    expect(plan.changedRows).toHaveLength(1);
    expect('theme' in plan.changedRows[0]).toBe(false);
  });

  it('does not count an unknown theme as a change', () => {
    const incoming = toDbRow(csv('75192-1', '2026', '999'), THEMES);
    const stored = { name: 'A Set', theme: 'Star Wars', year: 2026, pieces: 100, image_url: 'https://img/x.jpg', rebrickable_id: '75192-1' };
    expect(changedColumns({ ...incoming, name: 'A Set' }, stored)).toEqual([]);
  });
});

describe('the source must be whole', () => {
  it('stops when the file has fewer sets than 95 percent of our count', () => {
    expect(checkSource({ fileSets: 9499, storedCount: 10000 }).ok).toBe(false);
    expect(checkSource({ fileSets: 9500, storedCount: 10000 }).ok).toBe(true);
  });

  it('stops on an empty file', () => {
    expect(checkSource({ fileSets: 0, storedCount: 10 }).ok).toBe(false);
  });
});

describe('the row limit', () => {
  it('stops a run that would add more than the limit', () => {
    expect(checkLimits({ newCount: ROW_LIMIT + 1, changedCount: 0, allowLarge: false }).ok).toBe(false);
  });

  it('stops a run that would change more than the limit', () => {
    expect(checkLimits({ newCount: 0, changedCount: ROW_LIMIT + 1, allowLarge: false }).ok).toBe(false);
  });

  it('lets a run at the limit through, and a manual input allow a larger one', () => {
    expect(checkLimits({ newCount: ROW_LIMIT, changedCount: ROW_LIMIT, allowLarge: false }).ok).toBe(true);
    expect(checkLimits({ newCount: ROW_LIMIT + 1, changedCount: 0, allowLarge: true }).ok).toBe(true);
  });
});

describe('the dry run prints counts only', () => {
  it('prints numbers and no set names', () => {
    const picked = pickEntries([csv('11111-1', '2019', '158', 'Secret Castle Name')]);
    const plan = planWeekly({ picked, themes: THEMES, storedNumbers: new Set(), storedRecent: new Map(), nowIso: NOW });
    const lines = countLines(plan, { downloaded: 10, read: 20, wouldWrite: 30 });
    expect(lines.join('\n')).not.toContain('Secret Castle Name');
    for (const l of lines) expect(l).toMatch(/: \d+$/);
  });
});
