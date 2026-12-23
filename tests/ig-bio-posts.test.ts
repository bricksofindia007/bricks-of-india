// The Instagram link-in-bio data: at most 12 posts, each with a square image under 80 KB and a set page path.
import { describe, it, expect } from 'vitest';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { igBioProblems, type IgBioPost } from '../src/lib/ig-bio';
import posts from '../src/content/ig-bio-posts.json';

const root = join(__dirname, '..');
const list = posts as IgBioPost[];

describe('ig bio posts file', () => {
  it('holds at most 12 posts, each usable', () => {
    expect(list.length).toBeGreaterThan(0);
    expect(list.length).toBeLessThanOrEqual(12);
    for (const p of list) expect(igBioProblems(p)).toEqual([]);
  });
  it('every post has its own image file under /public, at most 80 KB', () => {
    for (const p of list) {
      const size = statSync(join(root, 'public', p.image)).size;
      expect(size).toBeLessThanOrEqual(80000);
    }
  });
  it('every image file is a JPEG', () => {
    for (const p of list) {
      const buf = readFileSync(join(root, 'public', p.image));
      expect(buf[0]).toBe(0xff);
      expect(buf[1]).toBe(0xd8);
    }
  });
  it('every site path names a set number and a slug', () => {
    for (const p of list) expect(p.sitePath).toMatch(/^\/sets\/\d{5}-[a-z0-9-]+$/);
  });
  it('the post ids are unique', () => {
    expect(new Set(list.map((p) => p.id)).size).toBe(list.length);
  });
});
