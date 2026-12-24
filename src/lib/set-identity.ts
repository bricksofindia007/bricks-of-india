// Set identity for generated content (2026-09-26, after the Donkey Kong
// article). A 4-7 digit number in text is NOT a set citation just because a
// catalogue row with that number exists:
//   - generate-approved-drafts' extractSetNumber() took the FIRST number in a
//     source title ("The Kong-o-Matic 2000" -> set 2000), priced the article
//     from set 2000's store row (then a mis-matched MyBrickHouse listing,
//     Rs.3,199), and the model wrote "Donkey Kong Arcade (2000)".
//   - Gate 10 (link-set-mentions.ts) then linked a model-written "(10332)"
//     to /sets/10332-medieval-town-square without checking the name.
// The fix everywhere: a number is accepted as a set only when the catalogue
// NAME for that number also appears in the text around it. Years and part
// numbers ("Cargo Wagon (1977)", "Bar 6L (7078)") are not exempted by a year
// range here -- if they are written like a set citation and collide with a
// catalogue number, they fail the name check and get flagged.
import type { SupabaseClient } from '@supabase/supabase-js';
import { slugify } from './utils';

const STOP = new Set([
  'lego', 'the', 'and', 'of', 'with', 'set', 'for', 'in', 'on', 'to', 'kit', 'pack',
  'edition', 'collection', 'mini', 'building', 'build', 'bricks', 'brick', 'box', 'toy', 'new',
]);

/** Significant lowercase tokens of a set name (>= 3 chars, not stopwords). */
export function nameTokens(name: string): string[] {
  return name.toLowerCase().replace(/[™®©]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w));
}

/**
 * True when at least half of the set name's significant tokens occur in `text`.
 * Names with no significant tokens ("AT-AT", "KIT") must appear whole, on word
 * boundaries.
 */
export function nameMatchesText(name: string, text: string): boolean {
  const tk = nameTokens(name);
  const low = text.toLowerCase();
  if (!tk.length) {
    const whole = name.toLowerCase().replace(/[™®©]/g, '').trim();
    if (!whole) return false;
    const esc = whole.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![a-z0-9])${esc}(?![a-z0-9])`).test(low);
  }
  return tk.filter((w) => low.includes(w)).length / tk.length >= 0.5;
}

/** Canonical /sets/ slug for a catalogue row -- the same shape the set pages use. */
export function canonicalSetSlug(setNumber: string, name: string): string {
  return `${setNumber}-${slugify(name)}`;
}
