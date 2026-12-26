// News writer checks. Pure and deterministic; no model call, no database read.
// The writer gets only the article's own text (never the comments under it), and the set's facts
// from our tables. These checks run on the written text before it is kept.
// The rules (patterns and refused topics) are not in this file: they are read from the private
// copy named by BOI_NEWS_WRITER_RULES_PATH. Unset or unreadable, the checks stop; no public rule is used.
import { readFileSync } from 'node:fs';

export type WriterFinding = { rule: 'foreign-source' | 'forecast' | 'entrance' | 'other-subject'; detail: string; sentence: string };

type RawRules = {
  foreign_price: string;
  named_source: string;
  forecast: string;
  not_news: { pattern: string; flags: string; why: string }[];
};

type LoadedRules = {
  foreign: RegExp;
  named: RegExp;
  forecast: RegExp;
  notNews: { re: RegExp; why: string }[];
};

let cachedRules: LoadedRules | null = null;

function rules(): LoadedRules {
  if (cachedRules) return cachedRules;
  const path = (process.env.BOI_NEWS_WRITER_RULES_PATH ?? '').trim();
  if (!path) throw new Error('BOI_NEWS_WRITER_RULES_PATH is not set; the writer checks stop (no public rules are used)');
  let raw: RawRules;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8')) as RawRules;
  } catch {
    throw new Error('BOI_NEWS_WRITER_RULES_PATH is set but its file cannot be read or parsed; the writer checks stop');
  }
  cachedRules = {
    foreign: new RegExp(raw.foreign_price, 'g'),
    named: new RegExp(raw.named_source, 'i'),
    forecast: new RegExp(raw.forecast, 'i'),
    notNews: raw.not_news.map((n) => ({ re: new RegExp(n.pattern, n.flags), why: n.why })),
  };
  return cachedRules;
}

const sentences = (t: string) => t.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

/** Lower case, apostrophes unified, punctuation and extra spaces removed: the form two sentences are compared in. */
const normClaim = (t: string): string =>
  t.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9%₹£€$ ]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * A foreign-currency price is written only with its source named in the same sentence, and only when the
 * source text holds that number. Otherwise a finding.
 */
export function foreignPriceFindings(body: string, sourceText: string): WriterFinding[] {
  const r = rules();
  const out: WriterFinding[] = [];
  for (const s of sentences(body)) {
    for (const m of s.matchAll(r.foreign)) {
      const num = m[1].replace(/,/g, '');
      if (!r.named.test(s)) out.push({ rule: 'foreign-source', detail: `foreign price ${m[0]} without a named source`, sentence: s });
      else if (!sourceText.replace(/,/g, '').includes(num)) out.push({ rule: 'foreign-source', detail: `foreign price ${m[0]} is not in the source text`, sentence: s });
    }
  }
  return out;
}

/** A price or stock forecast without a source is a finding. A sentence whose claim the source text holds is not. */
export function forecastFindings(body: string, sourceText: string): WriterFinding[] {
  const r = rules();
  const out: WriterFinding[] = [];
  for (const s of sentences(body)) {
    const m = s.match(r.forecast);
    if (!m) continue;
    // The same claim, not the same words: the whole sentence must stand in one sentence of the source.
    const supported = sentences(sourceText).some((src) => normClaim(src).includes(normClaim(s)));
    if (!supported) out.push({ rule: 'forecast', detail: `forecast "${m[0]}" without a source`, sentence: s });
  }
  return out;
}

/** Refuses a topic that is not news. Returns the reason, or null when the topic may be written. */
export function refuseTopic(topic: { title: string; setNumber?: string }, alreadyWritten: string[] = []): string | null {
  for (const n of rules().notNews) if (n.re.test(topic.title)) return n.why;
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
