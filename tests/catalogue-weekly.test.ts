import { describe, it, expect } from 'vitest';
import {
  parseCsv, baseNumber, pickEntries, pickNewEntry, entriesByBase, entryFor, themeNames, toDbRow, changedColumns, planWeekly, payloadFor, buildWriteCalls,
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
    expect(Object.keys(plan).sort()).toEqual(['changedDetail', 'changedRows', 'counts', 'newMulti', 'newRows']);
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

describe('writes are grouped by column list, so a theme is never sent as empty to a row without one', () => {
  const withTheme = { set_number: '1', rebrickable_id: '1-1', name: 'A', theme: 'Star Wars', themeKnown: true, year: 2026, updated_at: NOW };
  const withoutTheme = { set_number: '2', rebrickable_id: '2-1', name: 'B', year: 2026, updated_at: NOW };

  it('a call never mixes a row that sends a theme with a row that does not', () => {
    const calls = buildWriteCalls([withTheme, withoutTheme]);
    expect(calls.length).toBe(2);
    for (const call of calls) {
      const hasTheme = call.columns.includes('theme');
      for (const row of call.rows) expect(Object.keys(row).includes('theme')).toBe(hasTheme);
    }
  });

  it('the call itself lists the columns: no theme column in a call for rows without one', () => {
    const calls = buildWriteCalls([withoutTheme]);
    expect(calls[0].columns).not.toContain('theme');
    expect(calls[0].columns).toEqual(['name', 'rebrickable_id', 'set_number', 'updated_at', 'year']);
  });

  it('every row in a call has exactly the call\'s columns', () => {
    const rows = [withTheme, withoutTheme, { ...withTheme, set_number: '3', rebrickable_id: '3-1' }];
    for (const call of buildWriteCalls(rows)) {
      for (const row of call.rows) expect(Object.keys(row).sort()).toEqual(call.columns);
    }
  });

  it('splits a long group into calls of the chunk size', () => {
    const rows: Record<string, unknown>[] = Array.from({ length: 1201 }, (_, i) => ({ set_number: String(i), rebrickable_id: `${i}-1`, updated_at: NOW }));
    const calls = buildWriteCalls(rows, 500);
    expect(calls.map((c) => c.rows.length)).toEqual([500, 500, 201]);
  });
});

describe('an empty value in the file never replaces a stored value', () => {
  const stored = { name: 'Old name', theme: 'Star Wars', year: 2026, pieces: 100, image_url: 'https://img/old.jpg', rebrickable_id: '75192-1' };

  it('an empty name, year, piece count or picture is not sent', () => {
    const row = toDbRow(csv('75192-1', '', '158', '', '', ''), THEMES);
    const payload = payloadFor(row, NOW);
    expect(payload).not.toHaveProperty('name');
    expect(payload).not.toHaveProperty('year');
    expect(payload).not.toHaveProperty('pieces');
    expect(payload).not.toHaveProperty('image_url');
  });

  it('an empty value is not counted as a change', () => {
    const row = toDbRow(csv('75192-1', '2026', '158', '', '', ''), THEMES);
    expect(changedColumns(row, stored)).toEqual([]);
  });

  it('a set with only an empty value differing is left unchanged in the plan', () => {
    const picked = pickEntries([csv('75192-1', '2026', '158', '', '100', 'https://img/old.jpg')]);
    const plan = planWeekly({ picked, themes: THEMES, storedNumbers: new Set(['75192']), storedRecent: new Map([['75192', stored]]), nowIso: NOW });
    expect(plan.changedRows).toEqual([]);
  });
});

describe('the dry run counts the differences per column and keeps the old and new values', () => {
  it('counts each changed column and gives the old and new value per set', () => {
    const picked = pickEntries([csv('75192-1', '2026', '158', 'New name', '120', 'https://img/old.jpg')]);
    const stored = new Map([['75192', { set_number: '75192', name: 'Old name', theme: 'Star Wars', year: 2026, pieces: 100, image_url: 'https://img/old.jpg', rebrickable_id: '75192-1' }]]);
    const plan = planWeekly({ picked, themes: THEMES, storedNumbers: new Set(['75192']), storedRecent: stored, nowIso: NOW });
    expect(plan.counts.changed_by_column).toMatchObject({ name: 1, pieces: 0, theme: 0, year: 0 });
    expect(plan.changedDetail[0]).toEqual({
      set_number: '75192',
      columns: { name: { old: 'Old name', new: 'New name' } },
    });
    expect(countLines(plan, { downloaded: 1, read: 2, wouldWrite: 3 }).join('\n')).toContain('changed, column name: 1');
  });
});

describe('a piece count of 0 means not counted yet', () => {
  it('0 becomes empty: never sent, never a difference, so a stored count above 0 stays', () => {
    const row = toDbRow(csv('40992-1', '2026', '158', 'Set', '0', 'https://img/x.jpg'), THEMES);
    expect(row.pieces).toBeNull();
    const stored = { name: 'Set', theme: 'Star Wars', year: 2026, pieces: 611, image_url: 'https://img/x.jpg', rebrickable_id: '40992-1' };
    expect(changedColumns(row, stored)).not.toContain('pieces');
    expect(payloadFor(row, NOW)).not.toHaveProperty('pieces');
  });

  it('a real count still counts as a difference', () => {
    const row = toDbRow(csv('40992-1', '2026', '158', 'Set', '620', 'https://img/x.jpg'), THEMES);
    const stored = { name: 'Set', theme: 'Star Wars', year: 2026, pieces: 611, image_url: 'https://img/x.jpg', rebrickable_id: '40992-1' };
    expect(changedColumns(row, stored)).toEqual(['pieces']);
  });
});

describe('a set we already hold keeps its own file entry', () => {
  const file = [
    csv('71051-1', '2026', '158', 'Series entry one', '100', ''),
    csv('71051-5', '2026', '158', 'Series entry five', '120', ''),
  ];
  const entries = entriesByBase(file);
  const picked = pickEntries(file);

  it('uses the entry whose number is the stored catalogue number', () => {
    expect(entryFor('71051', '71051-5', entries).name).toBe('Series entry five');
  });

  it('uses the -1 entry only when the stored entry is no longer in the file', () => {
    expect(entryFor('71051', '71051-9', entries).name).toBe('Series entry one');
  });

  it('a stored set whose own entry matches is unchanged, even though the -1 entry differs', () => {
    const stored = { name: 'Series entry five', theme: 'Star Wars', year: 2026, pieces: 120, image_url: null, rebrickable_id: '71051-5' };
    const plan = planWeekly({ picked, entries, themes: THEMES, storedNumbers: new Set(['71051']), storedRecent: new Map([['71051', stored]]), nowIso: NOW });
    expect(plan.changedRows).toEqual([]);
    expect(plan.counts.unchanged_sets).toBe(1);
  });
});

describe('new sets with more than one file entry are listed, not decided', () => {
  it('lists every entry and the one the pick rule chose', () => {
    const file = [csv('11111-1', '2026', '158', 'First', '10', ''), csv('11111-2', '2026', '158', 'Second', '10', '')];
    const plan = planWeekly({ picked: pickEntries(file), entries: entriesByBase(file), themes: THEMES, storedNumbers: new Set(), storedRecent: new Map(), nowIso: NOW });
    expect(plan.newMulti).toEqual([{
      set_number: '11111',
      entries: [{ rebrickable_id: '11111-1', name: 'First' }, { rebrickable_id: '11111-2', name: 'Second' }],
      picked: '11111-1',
    }]);
  });
});

describe('a stored piece count above 0 is never replaced', () => {
  const stored = (pieces: number | null) => ({ name: 'Set', theme: 'Star Wars', year: 2026, pieces, image_url: 'https://img/x.jpg', rebrickable_id: '72051-1' });
  const file = [csv('72051-1', '2026', '158', 'Set', '620', 'https://img/x.jpg')];

  it('a stored 611 stays 611 when the file says 620, and no pieces write is sent', () => {
    const plan = planWeekly({ picked: pickEntries(file), entries: entriesByBase(file), themes: THEMES, storedNumbers: new Set(['72051']), storedRecent: new Map([['72051', stored(611)]]), nowIso: NOW });
    expect(plan.changedRows).toEqual([]);
    expect(plan.counts.changed_by_column.pieces).toBe(0);
  });

  it('a stored 0 is filled from the file', () => {
    const plan = planWeekly({ picked: pickEntries(file), entries: entriesByBase(file), themes: THEMES, storedNumbers: new Set(['72051']), storedRecent: new Map([['72051', stored(0)]]), nowIso: NOW });
    expect(plan.changedRows.length).toBe(1);
    expect(plan.changedRows[0].pieces).toBe(620);
  });

  it('a stored empty count is filled from the file', () => {
    const plan = planWeekly({ picked: pickEntries(file), entries: entriesByBase(file), themes: THEMES, storedNumbers: new Set(['72051']), storedRecent: new Map([['72051', stored(null)]]), nowIso: NOW });
    expect(plan.changedRows[0].pieces).toBe(620);
  });
});

describe('a new number with an -0 entry takes that entry', () => {
  it('the -0 entry is chosen over -1 and over the first entry', () => {
    const list = [csv('71054-1', '2026', '158', 'Spring Elf', '10', ''), csv('71054-0', '2026', '158', 'Series 30 - Random Box', '10', '')];
    expect(pickNewEntry(list).set_num).toBe('71054-0');
    expect(pickEntries(list).get('71054').name).toBe('Series 30 - Random Box');
  });

  it('without an -0 entry the -1 entry is still chosen', () => {
    const list = [csv('11111-2', '2026', '158', 'Second', '10', ''), csv('11111-1', '2026', '158', 'First', '10', '')];
    expect(pickNewEntry(list).set_num).toBe('11111-1');
  });
});
