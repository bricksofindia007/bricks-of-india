// Above the limit the change list names the newest changed sets and stores the OLDEST of them as the "all sets" time.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const DAY = 24 * 3600 * 1000;
const T0 = Date.parse('2026-12-20T00:00:00Z'); // the mass update
const iso = (t: number) => new Date(t).toISOString();

// A fake table: the chain the change list uses (head count, order, limit, range), answered from memory.
function builder(table: string, rows: { set_number?: string; updated_at?: string }[]) {
  let data = rows;
  let head = false;
  let limitN: number | null = null;
  let range: [number, number] | null = null;
  const b: any = {
    select(_c: string, o?: { head?: boolean }) { head = Boolean(o?.head); return b; },
    gte(c: string, v: string) { if (table === 'sets' && c === 'updated_at') data = data.filter((r) => (r.updated_at ?? '') >= v); return b; },
    or() { return b; },
    in() { return b; },
    order(c: string, o?: { ascending?: boolean }) {
      if (c === 'updated_at') data = [...data].sort((x, y) => (o?.ascending === false ? (y.updated_at! > x.updated_at! ? 1 : -1) : (x.updated_at! > y.updated_at! ? 1 : -1)));
      return b;
    },
    limit(n: number) { limitN = n; return b; },
    range(f: number, t: number) { range = [f, t]; return b; },
    then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) {
      let out: unknown;
      if (head) out = { count: data.length, error: null };
      else {
        let d = data;
        if (limitN !== null) d = d.slice(0, limitN);
        if (range) d = d.slice(range[0], range[1] + 1);
        out = { data: d, error: null };
      }
      return Promise.resolve(out).then(res, rej);
    },
  };
  return b;
}

let sets: { set_number: string; updated_at: string }[] = [];
vi.mock('@/lib/supabase', () => ({
  createServerClient: () => ({ from: (table: string) => builder(table, table === 'sets' ? sets : []) }),
}));

beforeEach(() => { vi.resetModules(); });

describe('a mass update does not make every copy old', () => {
  it('names the newest 1,000 changed sets; a copy of another set read on day 1 stays current; the set edited on day 3 is named', async () => {
    // 3,001 sets changed on day 0 (one per second), then one set edited on day 3.
    sets = Array.from({ length: 3001 }, (_, i) => ({ set_number: `M${i}`, updated_at: iso(T0 + i * 1000) }));
    sets.push({ set_number: 'EDITED', updated_at: iso(T0 + 3 * DAY) });
    const now = T0 + 3 * DAY + 3600 * 1000;
    const { loadChangeRows, changesFrom, copyChecksFor, changeKey } = await import('@/lib/change-list');
    const rows = await loadChangeRows(now);
    expect(rows.sets).toHaveLength(1000);
    expect(rows.sets.map((s) => s.set_number)).toContain('EDITED');
    const list = changesFrom(rows, now);
    expect(list.changes[changeKey.set('EDITED')]).toBe(T0 + 3 * DAY);

    const readOnDay1 = T0 + 1 * DAY;
    const other = copyChecksFor(list, changeKey.set('SOMEOTHER'));
    expect(other.isCurrent!(readOnDay1)).toBe(true);
    const edited = copyChecksFor(list, changeKey.set('EDITED'));
    expect(edited.isCurrent!(readOnDay1)).toBe(false);
  });

  it('a copy read before the oldest named time is not current for an unnamed set', async () => {
    sets = Array.from({ length: 3001 }, (_, i) => ({ set_number: `M${i}`, updated_at: iso(T0 + i * 1000) }));
    const now = T0 + DAY;
    const { loadChangeRows, changesFrom, copyChecksFor, changeKey } = await import('@/lib/change-list');
    const list = changesFrom(await loadChangeRows(now), now);
    const oldest = list.changes['*sets'];
    expect(oldest).toBeGreaterThan(T0);
    expect(copyChecksFor(list, changeKey.set('UNNAMED')).isCurrent!(oldest - 1000)).toBe(false);
  });
});
