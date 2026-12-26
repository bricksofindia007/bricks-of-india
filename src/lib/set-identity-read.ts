// Set identity, reading the catalogue (24 Dec 2026): the checks that read the sets table. Used by the article writers and the
// lint of drafts only. No public page imports this module, so no public request reads the database here. The pure checks stay in
// set-identity.ts.
import type { SupabaseClient } from '@supabase/supabase-js';
import { slugify } from './utils';
import { canonicalSetSlug, nameMatchesText, nameTokens } from './set-identity';

const NUM_RE = /(?<!\d)(\d{4,7})(?!\d)/g;

async function catalogNames(sb: SupabaseClient, nums: string[]): Promise<Map<string, string>> {
  if (!nums.length) return new Map();
  const wanted = [...new Set(nums)];
  const { data } = await sb.from('sets').select('set_number, name').in('set_number', wanted);
  const map = new Map((data ?? []).map((s: { set_number: string; name: string }) => [s.set_number, s.name]));
  // A launch-only set (no catalogue row yet) is named from set_launches (India).
  const missing = wanted.filter((n) => !map.has(n));
  if (missing.length) {
    const { data: launches } = await sb.from('set_launches').select('set_number, name').eq('region', 'IN').in('set_number', missing);
    for (const l of (launches ?? []) as { set_number: string; name: string }[]) if (!map.has(l.set_number)) map.set(l.set_number, l.name);
  }
  return map;
}

export type ResolvedSourceSet = { setNumber: string; name: string; via: 'url' | 'title' | 'excerpt' };

// A number from 2020 to 2030 is far more often a year ("Mustafar Duel ... 2027") than a set number.
const YEAR_LIKE = (n: string) => Number(n) >= 2020 && Number(n) <= 2030;

/**
 * The set a source article is actually about, or null. Candidates are, in
 * order: a /sets/ or /products/ number in the URL, then the set-like numbers in
 * the title, then the set-like numbers in the excerpt. Years (2020 to 2030) are
 * candidates only when the title and excerpt hold no other number at all.
 * When the title holds a set-like number, the excerpt is not consulted, so a
 * title number missing from the catalogue fails honestly (null) instead of
 * falling through to some other number in the article.
 * A candidate is accepted only if it exists in the catalogue AND its catalogue
 * name appears in the source's own title + excerpt + URL words. Never "the first number".
 */
export async function resolveSourceSet(
  sb: SupabaseClient,
  sourceUrl: string,
  sourceTitle: string | null,
  sourceExcerpt?: string | null,
): Promise<ResolvedSourceSet | null> {
  const urlNum = sourceUrl.match(/\/(?:sets?|products?)\/(\d{4,7})(?:[-/]|$)/i)?.[1];
  const titleAll = [...(sourceTitle ?? '').matchAll(NUM_RE)].map((m) => m[1]);
  const excerptAll = [...(sourceExcerpt ?? '').matchAll(NUM_RE)].map((m) => m[1]);
  const titleSetLike = titleAll.filter((n) => !YEAR_LIKE(n));
  const excerptSetLike = excerptAll.filter((n) => !YEAR_LIKE(n));
  const textPool = titleSetLike.length ? titleSetLike.map((n) => ({ n, via: 'title' as const }))
    : excerptSetLike.map((n) => ({ n, via: 'excerpt' as const }));
  // Years are a last resort: used only when the title and excerpt hold no set-like number at all.
  const yearPool = textPool.length ? []
    : [...titleAll.map((n) => ({ n, via: 'title' as const })), ...excerptAll.map((n) => ({ n, via: 'excerpt' as const }))];
  const ordered: { n: string; via: ResolvedSourceSet['via'] }[] = [
    ...(urlNum ? [{ n: urlNum, via: 'url' as const }] : []),
    ...textPool,
    ...yearPool,
  ];
  if (!ordered.length) return null;
  const names = await catalogNames(sb, ordered.map((c) => c.n));
  const context = `${sourceTitle ?? ''} ${sourceExcerpt ?? ''} ${decodeURIComponent(sourceUrl).replace(/[-_/]+/g, ' ')}`;
  for (const c of ordered) {
    const name = names.get(c.n);
    if (name && nameMatchesText(name, context)) return { setNumber: c.n, name, via: c.via };
  }
  return null;
}

export type SetCitation = { setNumber: string; name: string; form: string };

// Forms that present a number AS a set citation.
const CITATION_RES: { re: RegExp; form: string }[] = [
  { re: /\((\d{4,7})\)/g, form: '(NNNN)' },
  { re: /\[(\d{4,7})\]\(\/sets\//g, form: 'link' },
  { re: /\b(?:LEGO|set)\s+(\d{4,7})\b/gi, form: 'LEGO NNNN' },
  { re: /#(\d{4,7})\b/g, form: '#NNNN' },
];

/**
 * Catalogue set numbers cited in `text` whose catalogue name does not appear
 * anywhere in `text` -- i.e. the citation points at a different set than the
 * one the article is about (or at a year / part number that collides with a
 * catalogue number). Numbers not in the catalogue are ignored here (nothing
 * links or prices them).
 */
export async function unverifiedSetCitations(sb: SupabaseClient, text: string): Promise<SetCitation[]> {
  const found = new Map<string, string>();
  for (const { re, form } of CITATION_RES) {
    for (const m of text.matchAll(re)) if (!found.has(m[1])) found.set(m[1], form);
  }
  if (!found.size) return [];
  const names = await catalogNames(sb, [...found.keys()]);
  const out: SetCitation[] = [];
  for (const [n, form] of found) {
    const name = names.get(n);
    if (name && !nameMatchesText(name, text)) out.push({ setNumber: n, name, form });
  }
  return out;
}

/** Feedback text for the one regeneration allowed when citations fail (same pattern as #194). */
export function citationFeedback(bad: SetCitation[]): string {
  const list = bad.map((b) => `${b.setNumber} (catalogue: "${b.name}")`).join('; ');
  return `Your draft cited set numbers that do not match the set being discussed: ${list}. ` +
    'Cite years and part numbers without parentheses, or name the set. Only write a set number next to the set it belongs to.';
}
