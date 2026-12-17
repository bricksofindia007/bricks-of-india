import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { WIDTH, HEIGHT, MAX_LINE, validateSpec, slideHtml } from '../scripts/social/carousel-template.mjs';
import { renderCarousel, templateEnabled } from '../scripts/social/render-carousel.mjs';

const fixture = JSON.parse(readFileSync(new URL('../scripts/social/fixtures/marvel-skyline-67006.json', import.meta.url), 'utf8'));

describe('social post template: switched off by default', () => {
  it('the flag is off unless SOCIAL_TEMPLATE_ENABLED is exactly 1', () => {
    expect(templateEnabled({})).toBe(false);
    expect(templateEnabled({ SOCIAL_TEMPLATE_ENABLED: '0' })).toBe(false);
    expect(templateEnabled({ SOCIAL_TEMPLATE_ENABLED: 'true' })).toBe(false);
    expect(templateEnabled({ SOCIAL_TEMPLATE_ENABLED: '1' })).toBe(true);
  });

  it('renderCarousel does nothing when the flag is off: no browser, no files', async () => {
    const outDir = 'C:/BOI/95-scratch/should-not-exist-social-template-test';
    const result = await renderCarousel({ spec: fixture, imagesDir: 'C:/nowhere', outDir, env: {} });
    expect(result.skipped).toBe(true);
    expect(existsSync(outDir)).toBe(false);
  });
});

describe('spec checks', () => {
  it('the fixture spec is valid', () => {
    expect(validateSpec(fixture)).toEqual([]);
  });

  it('a slide with no image file is refused', () => {
    expect(validateSpec({ slides: [{ top: 'x' }] })).toContain('slide 1: no image file');
  });

  it('more than ten slides is refused', () => {
    const slides = Array.from({ length: 11 }, () => ({ image: 'a.png' }));
    expect(validateSpec({ slides })).toContain('too many slides: 11 (Instagram allows 10)');
  });

  it('a top or bottom line longer than the limit is refused', () => {
    const long = 'x'.repeat(MAX_LINE + 1);
    expect(validateSpec({ slides: [{ image: 'a.png', top: long }] })).toContain(`slide 1: top line longer than ${MAX_LINE} characters`);
    expect(validateSpec({ slides: [{ image: 'a.png', bottom: long }] })).toContain(`slide 1: bottom line longer than ${MAX_LINE} characters`);
  });

  it('no slides is refused', () => {
    expect(validateSpec({ slides: [] })).toEqual(['no slides']);
  });
});

describe('slide output', () => {
  it('is 1080 by 1350', () => {
    expect(WIDTH).toBe(1080);
    expect(HEIGHT).toBe(1350);
    expect(slideHtml(fixture, fixture.slides[1], 'file:///x.png')).toContain('width:1080px');
  });

  it('every slide has the whole image fitted inside (never cropped) and the small BOI watermark', () => {
    for (const slide of fixture.slides) {
      const html = slideHtml(fixture, slide, 'file:///x.png');
      expect(html).toContain('class="photo"');
      expect(html).toContain('object-fit:contain');
      expect(html).not.toContain('object-fit:cover');
      expect(html).toContain('class="watermark">bricksofindia.com');
      expect(html).toContain('opacity:.35');
    }
  });

  it('shows only the optional top and bottom lines, and no panel or box', () => {
    const html = slideHtml(fixture, { image: 'a.png', top: 'Top line' }, 'file:///x.png');
    expect(html).toContain('class="top">Top line');
    expect(html).not.toContain('class="bottom"');
    expect(html).not.toMatch(/background:\s*rgba?\(/);
  });

  it('escapes text from the spec', () => {
    const html = slideHtml(fixture, { image: 'a.png', top: '<b>x</b>' }, 'file:///x.png');
    expect(html).not.toContain('<b>x</b>');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});
