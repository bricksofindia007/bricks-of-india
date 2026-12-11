// 12 Dec 2026 (database egress): on the no-storage build a read is kept in this Worker's memory for its window, never longer
// than one hour; failed reads are never kept; the number of copies is capped.
import { describe, it, expect, beforeEach } from 'vitest';
import { memoryWindow, clearMemoryWindow, MEMORY_WINDOW_MAX_ENTRIES } from '../src/lib/no-storage-render';
import { NO_STORAGE_PRICE_MEMORY_SECONDS } from '../src/lib/price-freshness';

beforeEach(() => clearMemoryWindow());

describe('memoryWindow', () => {
  it('reads once within the window and again after it', async () => {
    let t = 0;
    let calls = 0;
    const read = memoryWindow(async () => ++calls, ['a'], 60, () => t);
    expect(await read()).toBe(1);
    t = 59_999;
    expect(await read()).toBe(1);
    t = 60_000;
    expect(await read()).toBe(2);
    expect(calls).toBe(2);
  });

  it('never keeps a copy longer than one hour, whatever window the read asks for', async () => {
    let t = 0;
    let calls = 0;
    const read = memoryWindow(async () => ++calls, ['b'], 86_400, () => t);
    await read();
    t = NO_STORAGE_PRICE_MEMORY_SECONDS * 1000;
    expect(await read()).toBe(2);
  });

  it('a window of 0 returns the read itself (nothing kept)', () => {
    const fn = async () => 1;
    expect(memoryWindow(fn, ['c'], 0)).toBe(fn);
  });

  it('a failed read is not kept: the next request reads again', async () => {
    let calls = 0;
    const read = memoryWindow(async () => {
      calls += 1;
      if (calls === 1) throw new Error('read failed');
      return 'ok';
    }, ['d'], 3600);
    await expect(read()).rejects.toThrow('read failed');
    expect(await read()).toBe('ok');
    expect(calls).toBe(2);
  });

  it('keys by key parts and arguments', async () => {
    let calls = 0;
    const read = memoryWindow(async (n: number) => { calls += 1; return n * 2; }, ['e'], 3600);
    expect(await read(1)).toBe(2);
    expect(await read(2)).toBe(4);
    expect(await read(1)).toBe(2);
    expect(calls).toBe(2);
    const other = memoryWindow(async (n: number) => n * 3, ['f'], 3600);
    expect(await other(1)).toBe(3);
  });

  it('caps the number of copies; the oldest goes first', async () => {
    let calls = 0;
    const read = memoryWindow(async (n: number) => { calls += 1; return n; }, ['g'], 3600);
    for (let i = 0; i <= MEMORY_WINDOW_MAX_ENTRIES; i += 1) await read(i);
    expect(calls).toBe(MEMORY_WINDOW_MAX_ENTRIES + 1);
    await read(0); // the oldest was dropped, so it is read again
    expect(calls).toBe(MEMORY_WINDOW_MAX_ENTRIES + 2);
    await read(MEMORY_WINDOW_MAX_ENTRIES); // the newest is still kept
    expect(calls).toBe(MEMORY_WINDOW_MAX_ENTRIES + 2);
  });
});
