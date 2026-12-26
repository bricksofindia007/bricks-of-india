// The compare page's set list is kept in this Worker's memory for one hour on the no-storage build (memoryWindow). Two searches
// within the hour read the store once; after the hour, or on builds with storage, every call goes through to the read.
import { describe, it, expect, beforeEach } from 'vitest';
import { withSearchListMemory, type SearchList } from '../src/lib/compare-sets';
import { clearMemoryWindow } from '../src/lib/no-storage-render';

const LIST: SearchList = { themes: ['Star Wars'], rows: [{ n: '75192', nm: 'Millennium Falcon', t: 0, y: 2017 }] };

beforeEach(() => clearMemoryWindow());

describe('withSearchListMemory', () => {
  it('on the no-storage build, two searches within the hour read the store once', async () => {
    let t = 0;
    let reads = 0;
    const search = withSearchListMemory(async () => { reads += 1; return LIST; }, true, () => t);
    expect(await search()).toEqual(LIST);
    t = 30 * 60 * 1000;
    expect(await search()).toEqual(LIST);
    expect(reads).toBe(1);
  });

  it('on the no-storage build the copy ends after one hour, whatever window the list asks for', async () => {
    let t = 0;
    let reads = 0;
    const search = withSearchListMemory(async () => { reads += 1; return LIST; }, true, () => t);
    await search();
    t = 60 * 60 * 1000 - 1;
    await search();
    expect(reads).toBe(1);
    t = 60 * 60 * 1000;
    await search();
    expect(reads).toBe(2);
  });

  it('on a build with storage, every call goes through to the read (the store keeps the list)', async () => {
    let reads = 0;
    const search = withSearchListMemory(async () => { reads += 1; return LIST; }, false);
    await search();
    await search();
    expect(reads).toBe(2);
  });

  it('a failed read is not kept: the next search reads again', async () => {
    let reads = 0;
    const search = withSearchListMemory(async () => {
      reads += 1;
      if (reads === 1) throw new Error('store read failed');
      return LIST;
    }, true);
    await expect(search()).rejects.toThrow('store read failed');
    expect(await search()).toEqual(LIST);
    expect(reads).toBe(2);
  });
});
