// News writer checks. Pure and deterministic; no model call, no database read.
// The writer gets only the article's own text (never the comments under it), and the set's facts
// from our tables. These checks run on the written text before it is kept.

export type WriterFinding = { rule: 'foreign-source' | 'forecast' | 'entrance' | 'other-subject'; detail: string; sentence: string };

const sentences = (t: string) => t.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

// A foreign-currency price: $, US$, USD, £, €, EUR, GBP followed by a number.
const FOREIGN_PRICE = /(?:US\$|\$|USD\s?|£|€|EUR\s?|GBP\s?)\s?(\d[\d,]*(?:\.\d+)?)/g;
// A source named in the same sentence (a retailer's own list, a database, or the store itself).
const NAMED = /\b(LEGO\.com|LEGO Shop|LEGO lists|LEGO's (?:own )?(?:site|store)|official LEGO|Brickset|Rebrickable|Amazon|shop\.lego\.com)\b/i;

/**
 * A foreign price is written only with its source named in the same sentence, and only when the
 * source text holds that number. Otherwise a finding.
 */
export function foreignPriceFindings(body: string, sourceText: string): WriterFinding[] {
  const out: WriterFinding[] = [];
  for (const s of sentences(body)) {
    for (const m of s.matchAll(FOREIGN_PRICE)) {
      const num = m[1].replace(/,/g, '');
      if (!NAMED.test(s)) out.push({ rule: 'foreign-source', detail: `foreign price ${m[0]} without a named source`, sentence: s });
      else if (!sourceText.replace(/,/g, '').includes(num)) out.push({ rule: 'foreign-source', detail: `foreign price ${m[0]} is not in the source text`, sentence: s });
    }
  }
  return out;
}

// A forecast: a future price or stock statement. Allowed only when the source text itself says it.
// Price and stock only: a true launch date ("will be available in shops from 1 January") is not a forecast here.
const FORECAST = /\b(will (?:drop|fall|rise|go up|go down|be cheaper|stock|restock|sell out|be restocked)|(?:\d+|four|five|six)\s+(?:to|-|–)\s+(?:\d+|six|eight)\s+weeks? after|in the coming (?:weeks|months)|price (?:is )?(?:expected|set) to)\b/i;

/** Lower case, apostrophes unified, punctuation and extra spaces removed: the form two sentences are compared in. */
const normClaim = (t: string): string =>
  t.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9%₹£€$ ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** A price or stock forecast without a source is a finding. A sentence whose claim the source text holds is not. */
export function forecastFindings(body: string, sourceText: string): WriterFinding[] {
  const out: WriterFinding[] = [];
  for (const s of sentences(body)) {
    const m = s.match(FORECAST);
    if (!m) continue;
    // The same claim, not the same words: the whole sentence must stand in one sentence of the source.
    const supported = sentences(sourceText).some((src) => normClaim(src).includes(normClaim(s)));
    if (!supported) out.push({ rule: 'forecast', detail: `forecast "${m[0]}" without a source`, sentence: s });
  }
  return out;
}

// Topics that are no news: refused at the entrance, before any writing.
const NOT_NEWS: { re: RegExp; why: string }[] = [
  { re: /merry christmas|happy (?:new year|holidays|diwali)|season'?s greetings/i, why: 'greeting' },
  { re: /recent reviews|this week'?s top (?:news )?articles|top news articles/i, why: 'site listing' },
  { re: /press release|for immediate release/i, why: 'press release' },
  { re: /\b(?:our|their) (?:own )?(?:programme|program|sale calendar|loyalty)\b/i, why: 'another site’s own programme' },
];

/** Refuses a topic that is not news. Returns the reason, or null when the topic may be written. */
export function refuseTopic(topic: { title: string; setNumber?: string }, alreadyWritten: string[] = []): string | null {
  for (const n of NOT_NEWS) if (n.re.test(topic.title)) return n.why;
  if (topic.setNumber && alreadyWritten.includes(topic.setNumber)) return 'the same set twice';
  return null;
}

/** The text the writer receives: the article's own text only. Comments are never a source. */
export function writerSourceText(article: { body: string; comments?: string[] }): string {
  return article.body; // comments under the article are dropped here, by design
}

/**
 * The writer must not carry over the subject of another article (for example an Advent opening
 * for a set that is not an Advent set). A phrase from another article's subject that the set's
 * own facts do not hold is a finding.
 */
export function otherSubjectFindings(body: string, setName: string, otherSubjects: string[]): WriterFinding[] {
  const out: WriterFinding[] = [];
  const own = setName.toLowerCase();
  for (const subj of otherSubjects) {
    if (!subj || own.includes(subj.toLowerCase())) continue;
    for (const s of sentences(body)) {
      if (s.toLowerCase().includes(subj.toLowerCase())) out.push({ rule: 'other-subject', detail: `mentions "${subj}", the subject of another article`, sentence: s });
    }
  }
  return out;
}
