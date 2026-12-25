// What a Collectible Minifigures catalogue entry is: one mystery box, one single figure, or a pack. Pure: no network, no database.
// The rule (amendment 2 of order 55, 25 Dec 2026):
//  - no suffix (71051) is ONE mystery box with one figure inside; suffix 0 is the same box;
//  - suffix 1 to 12 is a single figure (71054-1 is figure 1 of series 30);
//  - suffix 13 ("complete") and 14 ("sealed box") are packs.
// A box whose name is not a box name, or a single whose name is a pack name, is flagged. Other suffixes are not in the rule.

export type CmfEntryKind = 'box' | 'single' | 'pack' | 'unknown';
export type CmfEntryCheck = { kind: CmfEntryKind; problem: string | null };

const BOX_NAME = /series|shrek/i;                 // the official box names carry "Series" or "Shrek"
const PACK_NAME = /complete|sealed|all sets|pack|random box/i;

export function cmfEntryKind(setNumber: string, name: string): CmfEntryCheck {
  const m = /^(\d{5})(?:-(\d+))?$/.exec(setNumber.trim());
  if (!m) return { kind: 'unknown', problem: 'not a catalogue number' };
  const suffix = m[2] === undefined ? null : Number(m[2]);

  if (suffix === null || suffix === 0) {
    return { kind: 'box', problem: BOX_NAME.test(name) ? null : 'a name that is not a box name' };
  }
  if (suffix >= 1 && suffix <= 12) {
    return { kind: 'single', problem: PACK_NAME.test(name) ? 'a pack name on a single figure' : null };
  }
  if (suffix === 13 || suffix === 14) {
    return { kind: 'pack', problem: null };
  }
  return { kind: 'unknown', problem: `suffix ${suffix} is not in the rule` };
}
