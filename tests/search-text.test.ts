import { describe, expect, it } from 'vitest';
import { likeContains } from '@/lib/search-text';
import { readFileSync } from 'node:fs';

// The exact text sent to the database filter, for each kind of input.
describe('search text goes into the filter quoted', () => {
  it('a comma stays inside the value', () => {
    expect(likeContains('star wars, x-wing')).toBe('"%star wars, x-wing%"');
  });
  it('a bracket stays inside the value', () => {
    expect(likeContains('ninjago (lloyd')).toBe('"%ninjago (lloyd%"');
  });
  it('a quote is escaped for the quoted value', () => {
    expect(likeContains('the "best" set')).toBe('"%the \\"best\\" set%"');
  });
  it('a percent sign matches as a plain character: 100% becomes "%100\\\\%%"', () => {
    expect(likeContains('100%')).toBe('"%100\\\\%%"');
  });
  it('an underscore matches as a plain character', () => {
    expect(likeContains('50_off')).toBe('"%50\\\\_off%"');
  });
  it('a backslash is escaped twice, once per step', () => {
    expect(likeContains('a\\b')).toBe('"%a\\\\\\\\b%"');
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
