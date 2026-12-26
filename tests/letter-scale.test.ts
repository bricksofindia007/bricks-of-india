// One letter-size scale for the whole site (the letter sizes and headings change): a new size outside the scale, a size under 14,
// a clamp() for a letter size outside the scale file, a heading written in capitals (any length), a capital-letter label from
// the uppercase class, or the largest heading size outside the home page fails this test.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '..', 'src');
/** The sizes that may appear inline, in pixels (rem = pixels / 16). */
const SCALE_PX = [14, 16, 18, 20, 24, 28, 32, 36, 44];
/** Files the scale does not cover: the heat map (lab chart text) and the private admin pages, with their reason. */
const SKIP = ['unrouted/lab-heat-map/', 'app/admin/'];
/** Words that stay in capitals: brand and code words, and short abbreviations that a sentence case would change. */
const CAPS_EXCEPTIONS = ['LEGO', 'MRP', 'BOI', 'LAB', 'CMF', 'FAQ', 'OOS', 'TBD'];
/** Files that may use the uppercase class: the logo words, which stay as they are. */
const UPPERCASE_OK = ['components/layout/Navbar.tsx', 'components/layout/Footer.tsx', 'app/guides/page.tsx'];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx|ts|css)$/.test(name)) out.push(p);
  }
  return out;
}

const norm = (f: string) => f.replace(/\\/g, '/');
const files = walk(SRC).filter((f) => !SKIP.some((s) => norm(f).includes('/' + s)));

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

  it('no clamp() for a letter size outside the scale file', () => {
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

  it('the largest heading size (7xl) is used on the home page only', () => {
    const bad = files.filter((f) => /\btext-7xl\b/.test(readFileSync(f, 'utf8')) && !norm(f).endsWith('/app/page.tsx'));
    expect(bad).toEqual([]);
  });
});

describe('headings and labels in sentence case', () => {
  it('no heading is written in capitals, whatever its length', () => {
    const bad: string[] = [];
    for (const f of files.filter((x) => x.endsWith('.tsx'))) {
      for (const m of readFileSync(f, 'utf8').matchAll(/<h[1-6]\b[^>]*>([^<{}]*)</g)) {
        const words = (m[1].match(/[A-Za-z][A-Za-z'’]*/g) ?? []).filter((w) => w.length >= 3);
        const caps = words.filter((w) => w === w.toUpperCase() && !CAPS_EXCEPTIONS.includes(w));
        if (caps.length) bad.push(`${f}: ${m[1].trim()}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('the uppercase class is used only on the logo words', () => {
    const bad = files.filter((f) => /className=["'][^"']*\buppercase\b|textTransform:\s*['"]uppercase/.test(readFileSync(f, 'utf8'))
      && !UPPERCASE_OK.some((ok) => norm(f).endsWith('/' + ok)));
    expect(bad).toEqual([]);
  });
});
