import { describe, it, expect } from 'vitest';
import { cmfEntryKind } from '@/lib/cmf-entry-kind';

// The four series entries as they are named on the official product pages (order 55, amendment 2).
describe('Collectible Minifigures entries: box, single or pack', () => {
  it('71051 "Animals Series 28" is one mystery box', () => {
    expect(cmfEntryKind('71051', 'Animals Series 28')).toEqual({ kind: 'box', problem: null });
  });
  it('71052 "Series 29" is one mystery box', () => {
    expect(cmfEntryKind('71052', 'Series 29')).toEqual({ kind: 'box', problem: null });
  });
  it('71053 "Shrek Series" is one mystery box', () => {
    expect(cmfEntryKind('71053', 'Shrek Series')).toEqual({ kind: 'box', problem: null });
  });
  it('71054 "Series 30" is one mystery box', () => {
    expect(cmfEntryKind('71054', 'Series 30')).toEqual({ kind: 'box', problem: null });
  });
  it('suffix 0 is the same box', () => {
    expect(cmfEntryKind('71054-0', 'Series 30 - Random Box').kind).toBe('box');
  });
  it('suffix 1 to 12 is a single figure, and a figure name is fine', () => {
    expect(cmfEntryKind('71054-1', 'Spring Elf')).toEqual({ kind: 'single', problem: null });
    expect(cmfEntryKind('71051-12', 'Frog Suit')).toEqual({ kind: 'single', problem: null });
  });
  it('a single with a pack name is flagged', () => {
    expect(cmfEntryKind('71051-5', 'Series 28 - Complete')).toEqual({ kind: 'single', problem: 'a pack name on a single figure' });
  });
  it('suffix 13 "complete" and 14 "sealed box" are packs', () => {
    expect(cmfEntryKind('71052-13', 'Series 29 Complete').kind).toBe('pack');
    expect(cmfEntryKind('71052-14', 'Series 29 Sealed Box').kind).toBe('pack');
  });
  it('a box entry with a figure name is flagged (the names the collector stored: "Frog Suit", "Thelonious")', () => {
    expect(cmfEntryKind('71051', 'Frog Suit').problem).toBe('a name that is not a box name');
    expect(cmfEntryKind('71053', 'Thelonious').problem).toBe('a name that is not a box name');
  });
  it('a suffix outside the rule and a value that is not a number are reported, not guessed', () => {
    expect(cmfEntryKind('71051-15', 'x').kind).toBe('unknown');
    expect(cmfEntryKind('7105', 'x').problem).toBe('not a catalogue number');
  });
});
