// One letter-size scale for the whole site (the letter sizes and headings change): a new size outside the scale, a size under 14,
// a clamp() for a letter size, or a heading of three or more words in capitals fails this test.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '..', 'src');
/** The nine sizes, in pixels (rem = pixels / 16). */
const SCALE_PX = [14, 16, 18, 20, 24, 28, 32, 36, 44];
/** Files the scale does not cover: the heat map (lab chart text), with its reason. */
const SKIP = ['unrouted/lab-heat-map/'];
/** Headings-in-capitals exceptions: brand and code words that stay as they are, with nothing else. */
const CAPS_EXCEPTIONS = ['LEGO', 'MRP', 'BOI', 'LAB', 'CMF', 'FAQ'];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx|ts|css)$/.test(name)) out.push(p);
  }
  return out;
}

const files = walk(SRC).filter((f) => !SKIP.some((s) => f.replace(/\\/g, '/').includes('/' + s)));

function toPx(tok: string): number | null {
  const m = /^([\d.]+)(px|rem)?$/.exec(tok.trim());
  if (!m) return null;
  const v = Number(m[1]);
  return m[2] === 'rem' ? v * 16 : v;
}

describe('one letter-size scale', () => {
  it('no arbitrary pixel letter size in a class', () => {
    const bad = files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/text-\[\d+(?:\.\d+)?px\]/g)].map((m) => `${f}: ${m[0]}`));
    expect(bad).toEqual([]);
  });

  it('no clamp() for a letter size', () => {
    const bad = files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/(?:fontSize:\s*['"]clamp\(|text-\[clamp\()/g)].map((m) => `${f}: ${m[0]}`));
    expect(bad).toEqual([]);
  });

  it('every inline font size is on the scale and none is under 14', () => {
    const bad: string[] = [];
    for (const f of files) {
      for (const m of readFileSync(f, 'utf8').matchAll(/fontSize:\s*(['"]?)([\d.]+(?:px|rem)?)\1/g)) {
        const px = toPx(m[2]);
        if (px === null || !SCALE_PX.includes(Math.round(px * 1000) / 1000)) bad.push(`${f}: ${m[0]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('no heading of three or more words is written in capitals', () => {
    const bad: string[] = [];
    for (const f of files.filter((x) => x.endsWith('.tsx'))) {
      for (const m of readFileSync(f, 'utf8').matchAll(/>([^<{}]*)</g)) {
        const words = m[1].match(/[A-Za-z]+/g) ?? [];
        const caps = words.filter((w) => w.length >= 2 && w === w.toUpperCase() && !CAPS_EXCEPTIONS.includes(w));
        if (words.length >= 3 && caps.length >= 3 && caps.length === words.length) bad.push(`${f}: ${m[1].trim()}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
