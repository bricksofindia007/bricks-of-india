// The change list read from its stored state must give the same list as a full read, on the same rows:
// a changed guide, a new news article, a removed guide, and untouched items. Only the changed and new texts are read.
import { describe, it, expect } from 'vitest';
import {
  changesFrom, stateFrom, rowsFromState, textsNeeded, needsFullRead, FULL_READ_EVERY_MS, setsOf,
  type ChangeRows,
} from '@/lib/change-list';

const H = 3600 * 1000;
const T0 = Date.parse('2026-12-24T06:00:00Z'); // the full read (the stored state)
const T1 = T0 + H;                              // the hourly read after it
const at = (ms: number) => new Date(ms).toISOString();

const full0: ChangeRows = {
  sets: [], reviews: [], setIds: [],
  guides: [
    { slug: 'g-keep', updated_at: at(T0 - 10 * H), content: 'See [a](/sets/76337-x).' },
    { slug: 'g-edit', updated_at: at(T0 - 9 * H), content: 'See [b](/sets/10001-b).' },
    { slug: 'g-gone', updated_at: at(T0 - 30 * H), content: 'See [c](/sets/10002-c).' },
  ],
  news: [
    { slug: 'n-keep', set_number: '42176', published_at: at(T0 - 20 * H), content: 'Also [d](/sets/10003-d).' },
  ],
};

// One hour later: g-gone is removed; g-edit is edited (new link, its change time moved); g-new is new; n-new is new;
// g-keep and n-keep are untouched.
const full1: ChangeRows = {
  sets: [], reviews: [], setIds: [],
  guides: [
    { slug: 'g-keep', updated_at: at(T0 - 10 * H), content: 'See [a](/sets/76337-x).' },
    { slug: 'g-edit', updated_at: at(T1 - 0.5 * H), content: 'Now [e](/sets/10005-e) and [b](/sets/10001-b).' },
    { slug: 'g-new', updated_at: at(T1 - 0.2 * H), content: 'New [f](/sets/10006-f).' },
  ],
  news: [
    { slug: 'n-keep', set_number: '42176', published_at: at(T0 - 20 * H), content: 'Also [d](/sets/10003-d).' },
    { slug: 'n-new', set_number: '42180', published_at: at(T1 - 0.5 * H), content: 'Fresh [g](/sets/10004-g).' },
  ],
};

const textsOf1 = new Map<string, string | null>([
  ['guide:g-keep', full1.guides[0].content ?? null], ['guide:g-edit', full1.guides[1].content ?? null],
  ['guide:g-new', full1.guides[2].content ?? null], ['news:n-keep', full1.news[0].content ?? null],
  ['news:n-new', full1.news[1].content ?? null],
]);
const short1 = (rows: ChangeRows): ChangeRows => ({
  sets: [], reviews: [], setIds: [],
  guides: rows.guides.map(({ slug, updated_at }) => ({ slug, updated_at })),
  news: rows.news.map(({ slug, set_number, published_at }) => ({ slug, set_number, published_at })),
});

describe('the list from the stored state is the list of a full read', () => {
  it('gives the same change times on the same rows (changed, new, removed and untouched items)', () => {
    const state = stateFrom(full0, T0);
    const fromState = changesFrom(rowsFromState(short1(full1) as never, state, (k, s) => textsOf1.get(`${k}:${s}`) ?? null), T1);
    const full = changesFrom(full1, T1);
    expect(fromState.changes).toEqual(full.changes);
    expect(fromState.readAt).toBe(T1);
  });

  it('the removed guide no longer marks its set, and the changed guide marks its new link', () => {
    const c = changesFrom(full1, T1).changes;
    expect(c['set:10002']).toBeUndefined();
    expect(c['set:10005']).toBeDefined();
  });

  it('reads the text only of the new and changed items', () => {
    const state = stateFrom(full0, T0);
    const need = textsNeeded(short1(full1), state);
    expect(need.guides.sort()).toEqual(['g-edit', 'g-new']);
    expect(need.news.sort()).toEqual(['n-new']);
  });

  it('calls the text reader only for those items, not for the untouched ones', () => {
    const state = stateFrom(full0, T0);
    const asked: string[] = [];
    rowsFromState(short1(full1) as never, state, (k, s) => { asked.push(`${k}:${s}`); return textsOf1.get(`${k}:${s}`) ?? null; });
    expect(asked.sort()).toEqual(['guide:g-edit', 'guide:g-new', 'news:n-new']);
  });

  it('an untouched item keeps the set numbers of the stored state', () => {
    const state = stateFrom(full0, T0);
    expect(state.guides['g-keep'].sets).toEqual(['76337']);
    const rows = rowsFromState(short1(full1) as never, state, () => null);
    expect(setsOf(rows.guides.find((g) => g.slug === 'g-keep')!)).toEqual(['76337']);
  });
});

describe('when the full read is due', () => {
  it('a missing state is a full read', () => {
    expect(needsFullRead(null, T1)).toBe(true);
  });
  it('a state read recently is not', () => {
    expect(needsFullRead(stateFrom(full0, T0), T1)).toBe(false);
  });
  it('a state older than a day is replaced by a full read', () => {
    expect(needsFullRead(stateFrom(full0, T0), T0 + FULL_READ_EVERY_MS)).toBe(true);
  });
});
