// The checks every writer runs: the admin button (generate-body.ts) and the daily job
// (scripts/generate-approved-drafts.ts). Pure rules sit in news-writer-checks.ts; this file reads our tables.
import type { SupabaseClient } from '@supabase/supabase-js';
import { refuseTopic, foreignPriceFindings, forecastFindings, otherSubjectFindings, writerSourceText, type WriterFinding } from './news-writer-checks';

export type { WriterFinding };

/** A draft that must not be written or kept. The reason is the only text that leaves the function. */
export class WriterHeld extends Error {
  constructor(public readonly reason: string) {
    super(reason);
    this.name = 'WriterHeld';
  }
}

/**
 * The set's facts from our tables, for the writer: number, name, pieces, India launch date.
 * A set with no sets row (a launch-only set) takes its number, name and date from set_launches (India).
 */
export async function buildSetFacts(sb: SupabaseClient, setNumber: string | null): Promise<string> {
  if (!setNumber) return '';
  const [{ data: set }, { data: launch }] = await Promise.all([
    sb.from('sets').select('set_number, name, pieces').eq('set_number', setNumber).maybeSingle(),
    sb.from('set_launches').select('set_number, name, launch_date, status').eq('set_number', setNumber).eq('region', 'IN').maybeSingle(),
  ]);
  const row = set ?? (launch ? { set_number: launch.set_number, name: launch.name, pieces: null } : null);
  if (!row) return '';
  const launchText = launch ? `${launch.launch_date} (${launch.status})` : 'not recorded';
  return `SET FACTS (from our tables; use these and no others): number ${row.set_number}; name "${row.name}"; pieces ${row.pieces ?? 'unknown'}; India launch date ${launchText}.`;
}

/**
 * Before any model call: refuses a topic that is not news (throws WriterHeld), and returns the set facts.
 */
export async function writerPreflight(sb: SupabaseClient, topic: { title: string; setNumber: string | null }): Promise<{ setFacts: string }> {
  const refused = refuseTopic({ title: topic.title, setNumber: topic.setNumber ?? undefined });
  if (refused) throw new WriterHeld(`refused topic: ${refused}`);
  return { setFacts: await buildSetFacts(sb, topic.setNumber) };
}

/** Names of the other sets in the last 30 days of news (not this draft's set). */
export async function otherRecentSetNames(sb: SupabaseClient, setNumber: string | null): Promise<string[]> {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data } = await sb.from('news_articles').select('set_number').gte('published_at', since).not('set_number', 'is', null);
  const nums = [...new Set(((data ?? []) as { set_number: string }[]).map((r) => r.set_number))].filter((n) => n && n !== setNumber);
  if (!nums.length) return [];
  const { data: sets } = await sb.from('sets').select('name').in('set_number', nums);
  return ((sets ?? []) as { name: string }[]).map((s) => s.name).filter(Boolean);
}

/** After the model call: the checks on the written text. The caller holds the draft when there are findings. */
export function writerPostcheck(args: {
  body: string;
  fullBody: string | null;
  excerpt: string | null;
  setName: string | null;
  otherSubjects: string[];
}): WriterFinding[] {
  const sourceText = writerSourceText({ body: args.fullBody ?? args.excerpt ?? '' });
  return [
    ...foreignPriceFindings(args.body, sourceText),
    ...forecastFindings(args.body, sourceText),
    ...otherSubjectFindings(args.body, args.setName ?? '', args.otherSubjects),
  ];
}
