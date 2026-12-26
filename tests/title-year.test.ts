// Page titles carry the year of today in Indian time, made when the page is built, never a typed year.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { titleYear } from '@/lib/title-year';

describe('titleYear', () => {
  it('gives the year in Indian time', () => {
    expect(titleYear(new Date('2027-01-05T06:00:00Z'))).toBe('2027');
  });

  it('the turn of the year counts in Indian time: 19:00 UTC on 31 Dec is 1 Jan in India', () => {
    expect(titleYear(new Date('2026-12-31T19:00:00Z'))).toBe('2027');
    expect(titleYear(new Date('2026-12-31T18:00:00Z'))).toBe('2026');
  });
});

// Files whose title names a future release year on purpose: the upcoming-sets page title.
const EXEMPT = new Set(['app/upcoming-sets/page.tsx']);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

describe('no typed year in a page title', () => {
  it('finds no literal year in a title string under src/app or src/lib', () => {
    const root = join(process.cwd(), 'src');
    const offenders: string[] = [];
    for (const file of [...walk(join(root, 'app')), ...walk(join(root, 'lib'))]) {
      const rel = relative(root, file).replace(/\\/g, '/');
      if (EXEMPT.has(rel)) continue;
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        // A range that is a fact about the data ("2010–2026" on the CMF pages) is not a typed current year.
        if (/20\d\d\s*–\s*20\d\d/.test(line)) return;
        // 2026 and later: a past year in a fact ("since August 2025") is not a typed current year.
        // Order 89 amendment 2: the scan covers a metadata default and a description as well as a title.
        if (/(\btitle\s*[:=]|\bogTitle\s*[:=]|\bdefault\s*:|\bdescription\s*[:=])/.test(line) && /\b20(2[6-9]|3\d)\b/.test(line)) {
          offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});
