// Share card for My Collection and the wishlist (pillar H, flag off). The card carries the list name, the set count and
// the approved line only: no rupee value, no set name, no price, no store.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cardCopy, cardFileName, drawShareCard, toolCardCopy, wrapLines, CARD_SIZES, CARD_MASCOT_SOURCE } from '../src/lib/share-card';
import { SHARE_TEXT } from '../src/lib/share';
import { recorder, type Rec } from './support/card-canvas';

const root = join(__dirname, '..');

describe('card words', () => {
  it('uses the approved collection share line exactly', () => {
    expect(SHARE_TEXT.collectionShared).toBe('Your list, shared. Take a bow');
    expect(cardCopy('collection', 3).line).toBe('My LEGO collection. Running out of shelf space, savings, and excuses.');
    expect(cardCopy('wishlist', 3).line).toBe("My LEGO wishlist. What my bank account doesn't know won't hurt it.");
  });
  it('names the list and counts sets, singular and plural', () => {
    expect(cardCopy('collection', 1)).toMatchObject({ heading: 'My Collection', count: '1 set' });
    expect(cardCopy('wishlist', 12)).toMatchObject({ heading: 'My Wishlist', count: '12 sets' });
    expect(cardCopy('wishlist', 0).count).toBe('0 sets');
  });
  it('clamps a bad count to zero or a whole number', () => {
    expect(cardCopy('collection', -4).count).toBe('0 sets');
    expect(cardCopy('collection', Number.NaN).count).toBe('0 sets');
    expect(cardCopy('collection', 2.9).count).toBe('2 sets');
  });
  it('never contains a rupee value, a price, a store or a set name', () => {
    const all = JSON.stringify([cardCopy('collection', 40), cardCopy('wishlist', 40)]);
    expect(all).not.toMatch(/₹|Rs\.?\s?\d|INR|\$|price|store/i);
  });
  it('the file name carries the list and the format only', () => {
    expect(cardFileName('collection', 'square')).toBe('my-collection-square.png');
    expect(cardFileName('wishlist', 'story')).toBe('my-wishlist-story.png');
  });
});

describe('drawing', () => {
  it('draws only the card words (and the wordmark), in the approved size', () => {
    const ctx = recorder();
    drawShareCard(ctx, 'story', cardCopy('wishlist', 5));
    const drawn = ctx.texts.map((t) => t.text);
    expect(drawn[0]).toBe('BRICKS OF INDIA');
    expect(drawn[1]).toBe('My Wishlist');
    expect(drawn[2]).toBe('5 sets');
    expect(drawn.slice(3, -1).join(' ')).toBe("My LEGO wishlist. What my bank account doesn't know won't hurt it.");
    expect(drawn[drawn.length - 1]).toBe('bricksofindia.com');
  });
  it('no drawn line is wider than the card, in both sizes, for every kind of card', () => {
    const titles = ['Minifig HQ', 'The very long title of a Lab tool that goes on and on and on past any sensible width for a card'];
    const cards = [cardCopy('collection', 1), cardCopy('wishlist', 1234), toolCardCopy(titles[0]), toolCardCopy(titles[1])];
    for (const format of ['square', 'story'] as const) {
      for (const card of cards) {
        const ctx = recorder();
        drawShareCard(ctx, format, card);
        for (const t of ctx.texts) expect(t.width, `${format}: ${t.text}`).toBeLessThanOrEqual(CARD_SIZES[format].width);
        for (const t of ctx.texts) expect(t.width, `${format}: ${t.text}`).toBeLessThanOrEqual(CARD_SIZES[format].width - 160 - 112);
      }
    }
  });
  it('a long tool title wraps: every line stays inside the panel', () => {
    const ctx = recorder();
    drawShareCard(ctx, 'square', toolCardCopy('The very long title of a Lab tool that goes on and on and on past any sensible width for a card'));
    const headingLines = ctx.texts.filter((t) => t.font.includes('700'));
    expect(headingLines.length).toBeGreaterThan(1);
    for (const t of headingLines) expect(t.width).toBeLessThanOrEqual(1080 - 160 - 112);
  });
  it('the joke wraps to several lines instead of running off the card', () => {
    const ctx = recorder();
    ctx.font = '600 52px sans-serif';
    const lines = wrapLines(ctx, cardCopy('wishlist', 1).line, 1080 - 160 - 112);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(ctx.measureText(l).width).toBeLessThanOrEqual(1080 - 160 - 112);
  });
  it('the mascot is drawn when it loaded, and the card is still drawn when it did not', () => {
    const withMascot = recorder();
    drawShareCard(withMascot, 'square', cardCopy('wishlist', 3), { family: null, mascot: {} as CanvasImageSource, mascotSize: { width: 2752, height: 1536 } });
    expect(withMascot.images).toBe(1);
    const without = recorder();
    drawShareCard(without, 'square', cardCopy('wishlist', 3), { family: null, mascot: null });
    expect(without.images).toBe(0);
    expect(without.texts.map((t) => t.text)).toContain('My Wishlist');
  });
  it('story format is 1080 by 1920; square is 1080 by 1080', () => {
    expect(CARD_SIZES.story).toEqual({ width: 1080, height: 1920 });
    expect(CARD_SIZES.square).toEqual({ width: 1080, height: 1080 });
  });
});

describe('the component is gated by the share flag', () => {
  const src = readFileSync(join(root, 'src/components/share/CollectionShare.tsx'), 'utf8');
  it('renders nothing while shareEnabled is off, and checks the flag before any work', () => {
    const gate = src.indexOf('if (!shareEnabled(FEATURE_FLAGS) || !FEATURE_FLAGS.shareCardImage) return null;');
    expect(gate).toBeGreaterThan(0);
    expect(gate).toBeLessThan(src.indexOf('async function buildCard'));
  });
  it('the Instagram path draws the story-format card and falls back to the approved line', () => {
    const fn = src.slice(src.indexOf('async function onInstagram'), src.indexOf('async function onShare'));
    expect(fn).toMatch(/buildCard\('story'\)/);
    expect(fn).toMatch(/SHARE_TEXT\.instagramFallback/);
  });
  it('sends nothing: no fetch, no beacon, no analytics call', () => {
    expect(src).not.toMatch(/fetch\(|sendBeacon|trackEvent|XMLHttpRequest/);
  });
  it('the flag is on in both mirrored files', () => {
    const ts = readFileSync(join(root, 'src/lib/feature-flags.ts'), 'utf8');
    const py = readFileSync(join(root, 'config/feature_flags.py'), 'utf8');
    expect(ts).toMatch(/shareEnabled: true,/);
    expect(py).toMatch(/"share_enabled": True,/);
  });
});

describe('finishing the card (23 Dec 2026)', () => {
  const PICTURE = { wishlist: [2752, 1536], collection: [2752, 1536], tool: [1792, 2390] } as const;

  it('each mascot draws only its own figure: the source rectangle is inside the picture and matches the measured figure', () => {
    for (const kind of ['wishlist', 'collection', 'tool'] as const) {
      const ctx = recorder();
      drawShareCard(ctx, 'story', kind === 'tool' ? toolCardCopy('Minifig HQ') : cardCopy(kind, 3), { family: null, mascot: {} as CanvasImageSource });
      expect(ctx.crops).toHaveLength(1);
      const c = ctx.crops[0];
      expect(c).toEqual(CARD_MASCOT_SOURCE[kind]);
      const [pw, ph] = PICTURE[kind];
      expect(c.sx + c.sw).toBeLessThanOrEqual(pw);
      expect(c.sy + c.sh).toBeLessThanOrEqual(ph);
    }
  });

  it('the wishlist joke does not leave "it." alone on its last line', () => {
    const ctx = recorder();
    ctx.font = '600 52px sans-serif';
    const lines = wrapLines(ctx, cardCopy('wishlist', 1).line, 1080 - 160 - 112);
    expect(lines[lines.length - 1].split(' ').length).toBeGreaterThanOrEqual(2);
  });

  it('the collection line does not leave "excuses." alone on its last line', () => {
    const ctx = recorder();
    ctx.font = '600 52px sans-serif';
    const lines = wrapLines(ctx, cardCopy('collection', 1).line, 1080 - 160 - 112);
    expect(lines[lines.length - 1].split(' ').length).toBeGreaterThanOrEqual(2);
  });

  it('a long tool title, as drawn (heading size chosen by the card), does not leave one word alone on its last line', () => {
    for (const format of ['square', 'story'] as const) {
      const ctx = recorder();
      drawShareCard(ctx, format, toolCardCopy('Which LEGO Set Are You? — A Quiz With Opinions'));
      const heading = ctx.texts.filter((t) => t.font.includes('700') && t.text !== 'BRICKS OF INDIA' && t.text !== 'bricksofindia.com');
      expect(heading.length).toBeGreaterThan(1);
      const last = heading[heading.length - 1].text;
      expect(last.split(' ').length, `${format}: "${last}"`).toBeGreaterThanOrEqual(2);
    }
  });
});
