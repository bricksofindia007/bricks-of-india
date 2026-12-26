// News writer mends. Pure and deterministic: no model call, no database read.
// Used by the news writer job (scripts/generate-approved-drafts.ts) and by the lint gate (lint.ts, India paragraph).

/** The WAIT verdict line the writer's text ends with. The old line is recognised too: texts written before the change keep it. */
export const WAIT_LINE_OLD = 'Verdict: WAIT. Good set, but the price will drop.';
export const WAIT_LINE_NEW = 'Verdict: WAIT. Good set, but the price can do better.';

/** True for either WAIT line (old or new), ignoring surrounding spaces. Other verdict lines are not WAIT lines. */
export function isWaitLine(line: string): boolean {
  const t = line.trim();
  return t === WAIT_LINE_OLD || t === WAIT_LINE_NEW;
}

/** The sentence used when no Indian shop we follow has the set. It stands in for an Indian price; no figure is invented. */
export const NO_INDIA_SHOP_SENTENCE = 'No Indian shop we follow has this set yet.';

/** True when a text (or India paragraph) carries that stand-in, in any reasonable wording. */
export function hasNoIndiaShopSentence(text: string): boolean {
  return /\bno indian shop\b[^.\n]*\byet\b/i.test(text);
}

/**
 * The article's own text: everything from its first discussion heading on is cut off. Readers' comments, replies and
 * "join the discussion" blocks are never news. Matched on a line of its own only, so an article sentence is never cut.
 */
const DISCUSSION_HEADING = /^[ \t]*(?:#+[ \t]*)?(?:reader comments?|comments?|\d+ comments?|responses?|\d+ responses?|leave a (?:reply|comment)|join the (?:discussion|conversation)|what do you think\??)[ \t]*:?[ \t]*$/im;

export function articleOnly(text: string): string {
  const m = DISCUSSION_HEADING.exec(text);
  return m ? text.slice(0, m.index).replace(/\s+$/, '') : text;
}

/**
 * A sale, a programme or a story about many sets is not a verdict on one set. Its verdict is NONE and it has no verdict
 * line. Decided from the source title (the writer's own answer is checked by noneVerdictFindings).
 */
const SALE_OR_PROGRAMME = /\b(sale|sales|discounts?|offers?|programme|programmes|program|promotion|promo|price cuts?|festive|reduced)\b|\b(?:\d{2,}|many|several|dozens of|all)\s+sets\b|%\s*off\b/i;

export function isSaleOrProgrammeTopic(title: string): boolean {
  return SALE_OR_PROGRAMME.test(title);
}

/** The verdict a topic gets: NONE for a sale or programme story, otherwise the writer's own verdict. */
export function verdictForTopic(title: string, writerVerdict: string | null): string | null {
  return isSaleOrProgrammeTopic(title) ? 'NONE' : writerVerdict;
}

/** The verdict line for a verdict, or null for NONE (no line at all). WAIT uses the new line. */
export function verdictLineFor(verdict: string): string | null {
  switch (verdict) {
    case 'BUY NOW': return 'Verdict: BUY NOW. The price is right — grab it.';
    case 'WAIT': return WAIT_LINE_NEW;
    case 'IMPORT ONLY': return 'Verdict: IMPORT ONLY. Not in Indian stores — grey market or wait.';
    case 'AVOID': return 'Verdict: AVOID. Save your money for something better.';
    default: return null;
  }
}

export type MendFinding = { rule: 'verdict-none' | 'reader-source'; detail: string; sentence: string };

const sentences = (t: string) => t.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

/** A NONE verdict with a verdict line in the body is a finding: the story has no single verdict. */
export function noneVerdictFindings(body: string, verdict: string | null): MendFinding[] {
  if (verdict !== 'NONE') return [];
  return sentences(body)
    .filter((s) => /^verdict\s*:/i.test(s) || isWaitLine(s))
    .map((s) => ({ rule: 'verdict-none' as const, detail: 'verdict NONE but the body has a verdict line', sentence: s }));
}

const READER_WORDS = /\b(fans?|readers?|commenters?|forums?|reddit|comments?|users? (?:said|wrote|pointed)|reports? from)\b/i;
const normClaim = (t: string): string =>
  t.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9%₹£€$ ]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * A sentence that reports readers, fans or a forum is a finding unless the article's own text holds it. Comments under
 * the article are never a source.
 */
export function readerAttributionFindings(body: string, articleText: string): MendFinding[] {
  const src = articleOnly(articleText);
  return sentences(body)
    .filter((s) => READER_WORDS.test(s))
    .filter((s) => !sentences(src).some((x) => normClaim(x).includes(normClaim(s))))
    .map((s) => ({ rule: 'reader-source' as const, detail: 'reports readers or fans that the article does not hold', sentence: s }));
}

/** A review is written only for a set some shop we follow lists. Otherwise it waits once, with this reason. */
export function reviewWaitReason(listed: boolean, setNumber: string | null): string | null {
  if (listed) return null;
  return `waiting: no shop we follow lists set ${setNumber ?? '(not identified)'} now; re-approve when one does`;
}

export type DealRow = { set_id: string; discount_pct: number | null; best_store_ids: string[] | null };

/**
 * Three facts for a sale story, from our own stored deal lists (deals sorted biggest discount first): how many sets have
 * their best price at LEGO.in and at Toycra, the biggest discount, and one example. Null when there are no deals.
 */
export function saleFactsFrom(deals: DealRow[]): string | null {
  const withDiscount = deals.filter((d) => d.discount_pct != null && Number(d.discount_pct) > 0);
  if (!withDiscount.length) return null;
  const at = (store: string) => withDiscount.filter((d) => (d.best_store_ids ?? []).includes(store)).length;
  const top = withDiscount[0];
  const example = withDiscount[1] ?? top;
  return [
    `SALE FACTS (from our own stored lists, not a source): ${at('mybrickhouse')} sets have their best price at LEGO.in and ${at('toycra')} at Toycra with a discount now.`,
    `Biggest discount: ${Number(top.discount_pct)}% on set ${top.set_id}.`,
    `Example: set ${example.set_id} at ${Number(example.discount_pct)}% off.`,
  ].join('\n');
}
