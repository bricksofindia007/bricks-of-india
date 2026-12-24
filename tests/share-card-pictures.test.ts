import { describe, expect, it } from 'vitest';
import { cardCopy, drawShareCard, pictureTiles, type CardCanvas, type CardImage } from '@/lib/share-card';

const AREA = { x: 80, y: 500, w: 920, h: 620 };

describe('pictureTiles', () => {
  it('centres one tile inside the area', () => {
    const [t] = pictureTiles(1, AREA);
    expect(t.w).toBe(620);
    expect(t.h).toBe(620);
    expect(t.x + t.w / 2).toBe(AREA.x + AREA.w / 2);
  });
  it('puts two tiles side by side, each inside its half', () => {
    const [a, b] = pictureTiles(2, AREA);
    expect(a.y).toBe(b.y);
    expect(a.x + a.w).toBeLessThanOrEqual(b.x);
    expect(a.x).toBeGreaterThanOrEqual(AREA.x);
    expect(b.x + b.w).toBeLessThanOrEqual(AREA.x + AREA.w);
  });
  it('lays out three or four tiles in a two-column grid that fits the area', () => {
    for (const n of [3, 4]) {
      const tiles = pictureTiles(n, AREA);
      expect(tiles).toHaveLength(n);
      for (const t of tiles) {
        expect(t.x).toBeGreaterThanOrEqual(AREA.x);
        expect(t.y).toBeGreaterThanOrEqual(AREA.y);
        expect(t.x + t.w).toBeLessThanOrEqual(AREA.x + AREA.w + 1e-9);
        expect(t.y + t.h).toBeLessThanOrEqual(AREA.y + AREA.h + 1e-9);
      }
    }
  });
  it('never places more than four tiles', () => {
    expect(pictureTiles(9, AREA)).toHaveLength(4);
    expect(pictureTiles(0, AREA)).toEqual([]);
  });
});

type Call = { op: string; args: unknown[] };

function recordingCanvas(): { ctx: CardCanvas; calls: Call[] } {
  const calls: Call[] = [];
  const rec = (op: string) => (...args: unknown[]) => { calls.push({ op, args }); };
  const ctx = {
    fillStyle: '', strokeStyle: '', font: '', textAlign: 'center', textBaseline: 'middle', lineWidth: 1, lineJoin: 'round',
    fillRect: rec('fillRect'), fillText: rec('fillText'), strokeText: rec('strokeText'),
    measureText: (t: string) => ({ width: t.length * 20 }),
    beginPath: rec('beginPath'), closePath: rec('closePath'), moveTo: rec('moveTo'), lineTo: rec('lineTo'),
    arcTo: rec('arcTo'), arc: rec('arc'), fill: rec('fill'), drawImage: rec('drawImage'),
  } as unknown as CardCanvas;
  return { ctx, calls };
}

const pic = (w: number, h: number, tag: string) => Object.assign({ tag, naturalWidth: w, naturalHeight: h }) as unknown as CardImage;

describe('drawShareCard with set pictures', () => {
  const copy = cardCopy('wishlist', 2);
  const mascot = pic(100, 200, 'mascot');

  it('keeps the mascot when no picture loaded (the count-only fallback)', () => {
    const { ctx, calls } = recordingCanvas();
    drawShareCard(ctx, 'square', copy, { family: null, mascot, setImages: [] });
    const drawn = calls.filter((c) => c.op === 'drawImage').map((c) => (c.args[0] as { tag: string }).tag);
    expect(drawn).toEqual(['mascot']);
  });

  it('draws the loaded pictures in place of the mascot, each whole and on a white tile', () => {
    const { ctx, calls } = recordingCanvas();
    drawShareCard(ctx, 'square', copy, { family: null, mascot, setImages: [pic(400, 200, 'a'), pic(300, 300, 'b')] });
    const drawn = calls.filter((c) => c.op === 'drawImage').map((c) => (c.args[0] as { tag: string }).tag);
    expect(drawn).toEqual(['a', 'b']);
    // Whole picture: the source rectangle is the full image.
    const a = calls.filter((c) => c.op === 'drawImage')[0].args;
    expect(a.slice(1, 5)).toEqual([0, 0, 400, 200]);
  });

  it('draws at most four pictures even if more are passed', () => {
    const { ctx, calls } = recordingCanvas();
    const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((t) => pic(100, 100, t));
    drawShareCard(ctx, 'story', cardCopy('collection', 6), { family: null, mascot, setImages: many });
    expect(calls.filter((c) => c.op === 'drawImage')).toHaveLength(4);
  });

  it('skips a picture with no size rather than drawing it', () => {
    const { ctx, calls } = recordingCanvas();
    drawShareCard(ctx, 'square', copy, { family: null, mascot: null, setImages: [pic(0, 0, 'empty'), pic(200, 100, 'ok')] });
    const drawn = calls.filter((c) => c.op === 'drawImage').map((c) => (c.args[0] as { tag: string }).tag);
    expect(drawn).toEqual(['ok']);
  });
});
