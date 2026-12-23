// The fake 2D context for the card tests: every method the drawing calls, recording each line with its font and width.
import type { CardCanvas } from '../../src/lib/share-card';

export type Rec = CardCanvas & { texts: { text: string; x: number; y: number; font: string; width: number }[]; images: number; fills: number; crops: { sx: number; sy: number; sw: number; sh: number }[] };

// A fake 2D context: each text line is measured at 0.55 x its font size per character (a plain approximation),
// so wrapping and the width check are real arithmetic, not a browser.
export function recorder(): Rec {
  const texts: Rec['texts'] = [];
  let font = '';
  const sizeOf = () => Number((font.match(/(\d+)px/) ?? [0, 16])[1]);
  const width = (t: string) => t.length * sizeOf() * 0.55;
  const rec: Rec = {
    fillStyle: '', strokeStyle: '', font: '', textAlign: 'start', textBaseline: 'alphabetic', lineWidth: 1, lineJoin: 'miter',
    fillRect() {}, strokeText() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arcTo() {}, arc() {},
    fill() { rec.fills += 1; },
    drawImage(_img: unknown, sx: number, sy: number, sw: number, sh: number) { rec.images += 1; rec.crops.push({ sx, sy, sw, sh }); },
    measureText: (t: string) => ({ width: width(t) }),
    fillText(t: string, x: number, y: number) { texts.push({ text: t, x, y, font, width: width(t) }); },
    texts,
    images: 0,
    fills: 0,
    crops: [],
  };
  Object.defineProperty(rec, 'font', { get: () => font, set: (v: string) => { font = v; } });
  return rec;
}

