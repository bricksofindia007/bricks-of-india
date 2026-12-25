// What a Collectible Minifigures catalogue entry is: a single figure, a pack, or an entry whose name does not match its number.
// Pure: no network, no database. Rules (25 Dec 2026):
//  - a number with a suffix of 1 or more is one figure (71054-1 is figure 1 of series 30);
//  - a number with the suffix 0 is the random box of a series (a pack);
//  - a number with no suffix is the series entry (a pack). A figure's name on it is a mismatch.

export type CmfEntryKind = 'single' | 'pack';
export type CmfEntryCheck = { kind: CmfEntryKind; problem: string | null };

// A figure's name on a series entry: a name that reads like a figure's (a single word or two, no "Series", "Box", "Set", "Complete").
const PACK_WORDS = /series|box|complete|all sets|pack|set\b/i;

export function cmfEntryKind(setNumber: string, name: string): CmfEntryCheck {
  const m = /^(\d{5})(?:-(\d+))?$/.exec(setNumber.trim());
  if (!m) return { kind: 'pack', problem: 'not a catalogue number' };
  const suffix = m[2];
  if (suffix !== undefined && Number(suffix) >= 1) {
    return { kind: 'single', problem: PACK_WORDS.test(name) ? 'a pack name on a single figure' : null };
  }
  const looksLikePack = PACK_WORDS.test(name);
  return { kind: 'pack', problem: looksLikePack ? null : 'a figure name on a series entry' };
}
