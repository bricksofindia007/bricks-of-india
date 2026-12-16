import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { WIDTH, HEIGHT, validateSpec, slideHtml, captionLine } from '../scripts/social/carousel-template.mjs';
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

  it('names what is missing', () => {
    const bad = { ...fixture, set_number: '', slides: [{ layout: 'cover', image: 'a.png' }] };
    const problems = validateSpec(bad);
    expect(problems).toContain('missing set_number');
    expect(problems).toContain('the last slide must be the alert layout');
  });

  it('rejects an unknown layout and a slide with no image', () => {
    const problems = validateSpec({ ...fixture, slides: [{ layout: 'collage' }, { layout: 'alert' }] });
    expect(problems).toContain('slide 1: unknown layout collage');
    expect(problems).toContain('slide 1: no image path');
  });
});

describe('slide output', () => {
  it('is 1080 by 1350', () => {
    expect(WIDTH).toBe(1080);
    expect(HEIGHT).toBe(1350);
    expect(slideHtml(fixture, fixture.slides[1], 'file:///x.png')).toContain('width:1080px');
  });

  it('every slide carries the header, the caption line and the BOI watermark', () => {
    for (const slide of fixture.slides) {
      const html = slideHtml(fixture, slide, 'file:///x.png');
      expect(html).toContain('New LEGO set · January 2027');
      expect(html).toContain(captionLine(fixture));
      expect(html).toContain('bricksofindia.com');
    }
  });

  it('the caption line names the set, number, pieces, US price and date', () => {
    expect(captionLine(fixture)).toBe('The Marvel Skyline · 67006 · 1,261 pieces · US $99.99 · 1 Jan 2027');
  });

  it('escapes text from the spec', () => {
    const html = slideHtml({ ...fixture, set_name: '<b>x</b>' }, fixture.slides[0], 'file:///x.png');
    expect(html).not.toContain('<b>x</b>');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });

  it('the alert slide says the India price is not listed yet unless a price is given', () => {
    const html = slideHtml(fixture, fixture.slides[2], 'file:///x.png');
    expect(html).toContain('India price: not listed yet');
    expect(html).toContain('Images: LEGO. Fan account, not affiliated with the LEGO Group.');
  });
});
