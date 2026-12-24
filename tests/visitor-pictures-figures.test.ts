// Pictures a visitor's browser asks for, and the share cards and structured data (23 Dec 2026).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { visitorPicture, visitorPictureSrcs, HERO_FALLBACK_PICTURE } from '@/lib/visitor-pictures';
import { socialCardImage } from '@/lib/utils';

const read = (f: string) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

describe('visitorPicture', () => {
  it('a brickset.com address gives no picture', () => {
    expect(visitorPicture('https://images.brickset.com/sets/images/10243-1.jpg')).toBeNull();
    expect(visitorPicture('https://brickset.com/x.jpg')).toBeNull();
  });
  it('a rebrickable address is kept', () => {
    expect(visitorPicture('https://cdn.rebrickable.com/media/sets/cmf-1.jpg')).toBe('https://cdn.rebrickable.com/media/sets/cmf-1.jpg');
  });
  it('empty gives no picture', () => {
    expect(visitorPicture(null)).toBeNull();
    expect(visitorPicture('')).toBeNull();
  });
  it('the list helper keeps order and drops brickset', () => {
    expect(visitorPictureSrcs(['https://images.brickset.com/a.jpg', '/fallback-hero.png'])).toEqual(['/fallback-hero.png']);
  });
});

describe('socialCardImage: a share card never sends a brickset address', () => {
  it('brickset gives the section fallback', () => {
    expect(socialCardImage('https://images.brickset.com/sets/images/10243-1.jpg', HERO_FALLBACK_PICTURE)).toBe(HERO_FALLBACK_PICTURE);
  });
  it('no picture and no fallback gives null (as before)', () => {
    expect(socialCardImage(null)).toBeNull();
  });
  it('a rebrickable picture still goes through the image proxy', () => {
    expect(socialCardImage('https://cdn.rebrickable.com/media/sets/10243.jpg')).toContain('/api/img?src=');
  });
});

describe('the figure pictures go through the helper', () => {
  it('MinifigHq has no raw figure picture address in an img tag', () => {
    const s = read('src/app/minifig-hq/MinifigHq.tsx');
    expect(s).not.toMatch(/src=\{figure\.image_url\}/);
    expect(s).not.toMatch(/src=\{fig\.image_url\}/);
    expect(s).toContain('visitorPicture(figure.image_url)');
  });
  it('retiring-soon uses the helper', () => {
    expect(read('src/app/lab/retiring-soon/page.tsx')).toContain('visitorPicture(r.image_url)');
  });
  it('the brickset figure sync script is retired', () => {
    expect(fs.existsSync(new URL('../scripts/sync-cmf-figure-images-brickset.mjs', import.meta.url))).toBe(false);
  });
  it('the deals picture never sends an empty src', () => {
    expect(read('src/app/lab/deals/page.tsx')).not.toMatch(/\[0\]!/);
  });
});
