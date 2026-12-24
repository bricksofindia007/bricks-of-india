// The change list (24 Dec 2026): what changed in the last 8 days, and how a copy is judged against it.
import { describe, it, expect } from 'vitest';
import { changesFrom, changeKey, currentFor, setNumbersLinkedIn, CHANGE_WINDOW_MS, type ChangeRows } from '@/lib/change-list';

const NOW = Date.parse('2026-12-24T06:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3600 * 1000).toISOString();
const empty = (): ChangeRows => ({ sets: [], reviews: [], setIds: [], news: [], guides: [] });

describe('what counts as changed', () => {
  it('an edited set is marked at its update time', () => {
    const rows = { ...empty(), sets: [{ set_number: '76337', updated_at: hoursAgo(2) }] };
    expect(changesFrom(rows, NOW).changes[changeKey.set('76337')]).toBe(NOW - 2 * 3600 * 1000);
  });
  it('an untouched set is not in the list', () => {
    expect(changesFrom(empty(), NOW).changes).toEqual({});
  });
  it('items older than the 8-day window are left out', () => {
    const old = new Date(NOW - CHANGE_WINDOW_MS - 3600 * 1000).toISOString();
    const rows = { ...empty(), sets: [{ set_number: '76337', updated_at: old }] };
    expect(changesFrom(rows, NOW).changes).toEqual({});
  });
  it('a review marks its address and its set (through the set id)', () => {
    const rows = {
      ...empty(),
      reviews: [{ slug: 'brick-review', set_id: 'uuid-1', updated_at: hoursAgo(1), published_at: hoursAgo(5) }],
      setIds: [{ id: 'uuid-1', set_number: '76337' }],
    };
    const c = changesFrom(rows, NOW).changes;
    expect(c[changeKey.review('brick-review')]).toBe(NOW - 3600 * 1000);
    expect(c[changeKey.set('76337')]).toBe(NOW - 3600 * 1000);
  });
  it('a news article marks the set it names (its set number and the sets it links to)', () => {
    const rows = {
      ...empty(),
      news: [{ slug: 'big-news', set_number: '42176', published_at: hoursAgo(3), content: 'See [the set](/sets/76337-name) too.' }],
    };
    const c = changesFrom(rows, NOW).changes;
    expect(c[changeKey.set('42176')]).toBe(NOW - 3 * 3600 * 1000);
    expect(c[changeKey.set('76337')]).toBe(NOW - 3 * 3600 * 1000);
    expect(c[changeKey.news('big-news')]).toBe(NOW - 3 * 3600 * 1000);
  });
  it('a guide marks its own address and the sets its content links to', () => {
    const rows = { ...empty(), guides: [{ slug: 'how-to', updated_at: hoursAgo(4), content: 'Look at /sets/75192-millennium-falcon.' }] };
    const c = changesFrom(rows, NOW).changes;
    expect(c[changeKey.guide('how-to')]).toBe(NOW - 4 * 3600 * 1000);
    expect(c[changeKey.set('75192')]).toBe(NOW - 4 * 3600 * 1000);
  });
});

describe('a copy against the list', () => {
  const list = changesFrom({ ...empty(), sets: [{ set_number: '76337', updated_at: hoursAgo(2) }] }, NOW);
  it('an edited set makes a copy read before the edit stale', () => {
    const readBeforeEdit = NOW - 5 * 3600 * 1000;
    expect(currentFor(list, changeKey.set('76337'))(readBeforeEdit)).toBe(false);
  });
  it('a copy read after the edit is current', () => {
    expect(currentFor(list, changeKey.set('76337'))(NOW - 1 * 3600 * 1000)).toBe(true);
  });
  it('an untouched set is served from its copy', () => {
    expect(currentFor(list, changeKey.set('42176'))(NOW - 20 * 3600 * 1000)).toBe(true);
  });
  it('with no list, every copy is judged current (the caller caps its life at 24 h)', () => {
    expect(currentFor(null, changeKey.set('76337'))(0)).toBe(true);
  });
});

describe('set numbers named in a text', () => {
  it('reads set links, including a bare number', () => {
    expect(setNumbersLinkedIn('x /sets/76337-name y /sets/42176 z')).toEqual(['76337', '42176']);
  });
  it('reads nothing from text without set links', () => {
    expect(setNumbersLinkedIn('no links here')).toEqual([]);
  });
});
