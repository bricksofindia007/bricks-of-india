// Catalogue sync: updated_at moves only when a tracked column changes (scripts/lib/set-change.mjs).
import { describe, it, expect } from 'vitest';
import { chunkNumbers, stampChangedRows } from '../scripts/lib/set-change.mjs';

const NOW = '2026-11-30T03:00:00.000Z';
const stored = (over: Record<string, unknown> = {}) => ({
  set_number: '75192', name: 'Millennium Falcon', theme: 'Star Wars', year: 2017, pieces: 7541,
  image_url: 'https://img/75192.jpg', rebrickable_id: '75192-1', ...over,
});
const incoming = (over: Record<string, unknown> = {}) => ({
  set_number: '75192', name: 'Millennium Falcon', theme: 'Star Wars', year: 2017, pieces: 7541,
  image_url: 'https://img/75192.jpg', rebrickable_id: '75192-1', updated_at: NOW, ...over,
});

describe('stampChangedRows', () => {
  it('an unchanged row is sent without updated_at, so the stored time stays', () => {
    const existing = new Map([['75192', stored()]]);
    const [row] = stampChangedRows([incoming()], existing, NOW);
    expect(row).not.toHaveProperty('updated_at');
    expect(row.name).toBe('Millennium Falcon');
  });

  it('a changed tracked column (name) is stamped', () => {
    const existing = new Map([['75192', stored()]]);
    const [row] = stampChangedRows([incoming({ name: 'Millennium Falcon (2024 ed.)' })], existing, NOW);
    expect(row.updated_at).toBe(NOW);
  });

  it('a changed image url is stamped', () => {
    const existing = new Map([['75192', stored()]]);
    const [row] = stampChangedRows([incoming({ image_url: 'https://img/new.jpg' })], existing, NOW);
    expect(row.updated_at).toBe(NOW);
  });

  it('a set not in the database yet is stamped', () => {
    const [row] = stampChangedRows([incoming()], new Map(), NOW);
    expect(row.updated_at).toBe(NOW);
  });

  it('a number stored as a number equals the same text from the API (year 2017 vs "2017")', () => {
    const existing = new Map([['75192', stored({ year: 2017 })]]);
    const [row] = stampChangedRows([incoming({ year: '2017' })], existing, NOW);
    expect(row).not.toHaveProperty('updated_at');
  });

  it('null and missing values compare equal; a value gained or lost is a change', () => {
    const existing = new Map([['75192', stored({ image_url: null })]]);
    const [same] = stampChangedRows([incoming({ image_url: null })], existing, NOW);
    expect(same).not.toHaveProperty('updated_at');
    const [gained] = stampChangedRows([incoming({ image_url: 'https://img/x.jpg' })], existing, NOW);
    expect(gained.updated_at).toBe(NOW);
  });

  it('a row without a theme (lookup failed) ignores the stored theme', () => {
    const existing = new Map([['75192', stored({ theme: 'Star Wars' })]]);
    const { theme, ...noTheme } = incoming();
    const [row] = stampChangedRows([noTheme], existing, NOW);
    expect(row).not.toHaveProperty('updated_at');
    expect(row).not.toHaveProperty('theme');
  });

  it('only the tracked columns decide: a sync-only field change does not stamp', () => {
    const existing = new Map([['75192', stored()]]);
    const [row] = stampChangedRows([incoming({ extra_field: 'x' })], existing, NOW);
    expect(row).not.toHaveProperty('updated_at');
  });

  it('a 19,545-row catalogue with 3 changes stamps exactly 3', () => {
    const existing = new Map<string, ReturnType<typeof stored>>();
    const rows = Array.from({ length: 19545 }, (_, i) => {
      const n = String(10000 + i);
      existing.set(n, stored({ set_number: n, name: `Set ${n}`, rebrickable_id: `${n}-1` }));
      return incoming({ set_number: n, name: `Set ${n}`, rebrickable_id: `${n}-1` });
    });
    rows[5] = incoming({ set_number: rows[5].set_number, name: 'renamed', rebrickable_id: rows[5].rebrickable_id });
    rows[9000] = incoming({ set_number: rows[9000].set_number, name: rows[9000].name, pieces: 1, rebrickable_id: rows[9000].rebrickable_id });
    rows.push(incoming({ set_number: '99999', name: 'New set', rebrickable_id: '99999-1' }));
    const out = stampChangedRows(rows, existing, NOW);
    expect(out.filter((r: Record<string, unknown>) => 'updated_at' in r).length).toBe(3);
  });
});

describe('chunkNumbers', () => {
  it('splits 19,545 set numbers into 40 chunks of at most 500, losing none', () => {
    const items = Array.from({ length: 19545 }, (_, i) => String(i));
    const chunks = chunkNumbers(items, 500);
    expect(chunks.length).toBe(40);
    expect(Math.max(...chunks.map((c) => c.length))).toBe(500);
    expect(chunks.flat()).toEqual(items);
  });

  it('an empty list gives no chunks; a bad size throws', () => {
    expect(chunkNumbers([])).toEqual([]);
    expect(() => chunkNumbers(['1'], 0)).toThrow();
  });
});
