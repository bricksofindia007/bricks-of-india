import { describe, expect, it } from 'vitest';
import { likeContains } from '@/lib/search-text';
import { readFileSync } from 'node:fs';

describe('search text goes into the filter quoted (item 3, list C #1062)', () => {
  it('a comma stays inside the value', () => {
    expect(likeContains('star wars, x-wing')).toBe('"%star wars, x-wing%"');
  });
  it('a bracket stays inside the value', () => {
    expect(likeContains('ninjago (lloyd')).toBe('"%ninjago (lloyd%"');
  });
  it('a quote is escaped', () => {
    expect(likeContains('the "best" set')).toBe('"%the \\"best\\" set%"');
  });
  it('a percent sign and an underscore match as plain characters', () => {
    expect(likeContains('50% off_sale')).toBe('"%50\\% off\\_sale%"');
  });
  it('spaces only means no search', () => {
    expect(likeContains('   ')).toBeNull();
    expect(likeContains('')).toBeNull();
  });
  it('a set number and a normal name pass through', () => {
    expect(likeContains('75192')).toBe('"%75192%"');
    expect(likeContains('Millennium Falcon')).toBe('"%Millennium Falcon%"');
  });
  it('the set search route uses the quoted pattern for both columns', () => {
    const src = readFileSync('src/app/api/sets/search/route.ts', 'utf8');
    expect(src).toMatch(/name\.ilike\.\$\{pattern\},set_number\.ilike\.\$\{pattern\}/);
    expect(src).not.toMatch(/name\.ilike\.%\$\{q\}%/);
  });
});
