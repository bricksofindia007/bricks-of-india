import { describe, it, expect } from 'vitest';
import { cmfEntryKind } from '@/lib/cmf-entry-kind';

// The test set is the four series entries of the catalogue (71051 to 71054) as they are stored today.
describe('Collectible Minifigures entries: single or pack', () => {
  it('a numbered figure is a single figure', () => {
    expect(cmfEntryKind('71054-1', 'Spring Elf')).toEqual({ kind: 'single', problem: null });
  });
  it('the random box of a series (suffix 0) is a pack', () => {
    expect(cmfEntryKind('71054-0', 'Series 30 - Random Box')).toEqual({ kind: 'pack', problem: null });
  });
  it('a series entry with a pack name is fine', () => {
    expect(cmfEntryKind('71052', 'Series 29 - Complete - All Sets')).toEqual({ kind: 'pack', problem: null });
  });
  it('a series entry that carries a figure name is flagged (71051 "Frog Suit", 71053 "Thelonious")', () => {
    expect(cmfEntryKind('71051', 'Frog Suit')).toEqual({ kind: 'pack', problem: 'a figure name on a series entry' });
    expect(cmfEntryKind('71053', 'Thelonious')).toEqual({ kind: 'pack', problem: 'a figure name on a series entry' });
  });
  it('a numbered figure with a pack name is flagged', () => {
    expect(cmfEntryKind('71051-5', 'Series 28 - Complete')).toEqual({ kind: 'single', problem: 'a pack name on a single figure' });
  });
  it('a value that is not a catalogue number is reported, not guessed', () => {
    expect(cmfEntryKind('7105', 'x').problem).toBe('not a catalogue number');
  });
});
