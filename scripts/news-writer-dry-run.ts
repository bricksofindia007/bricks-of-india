/**
 * News writer dry run (manual job, never scheduled). Writes up to LIMIT drafts for the topic ids given,
 * with at most PAID_CALL_CAP model calls in total. Nothing is published and nothing goes to the public log.
 * Each written draft is stored as a rejected draft with discard_reason 'dry_run', so it can be read and deleted.
 *
 * Needs BOI_NEWS_WRITER_RULES_PATH (the private rules, fetched by the workflow). Unset, it stops before any call.
 *
 * Usage (from the workflow only):
 *   TOPIC_IDS="id1,id2" LIMIT=5 npx tsx --env-file=.env.local scripts/news-writer-dry-run.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import { createClient } from '@supabase/supabase-js';
import { generateBody, type DraftInput } from '../src/lib/generate-body';

const PAID_CALL_CAP = 10;
const LIMIT = Math.min(Number(process.env.LIMIT ?? 5), 5);

async function main(): Promise<void> {
  if (!(process.env.BOI_NEWS_WRITER_RULES_PATH ?? '').trim()) {
    throw new Error('BOI_NEWS_WRITER_RULES_PATH is not set; the dry run stops before any call');
  }
  const ids = (process.env.TOPIC_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, LIMIT);
  if (!ids.length) throw new Error('TOPIC_IDS is empty; nothing to do');

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  let calls = 0;
  for (const id of ids) {
    if (calls >= PAID_CALL_CAP) { console.log('paid-call cap reached; stopping'); break; }
    const { data: draft, error } = await supabase
      .from('pending_drafts')
      .select('id, source_url, source_title, source_excerpt, source_published_at, draft_format')
      .eq('id', id)
      .single();
    if (error || !draft) { console.log(`topic ${id}: not found`); continue; }

    calls += 1;
    try {
      const out = await generateBody(supabase, draft as DraftInput);
      const held = out.findings.map((f) => f.rule).join(', ') || 'none';
      const { error: upErr } = await supabase
        .from('pending_drafts')
        .update({ draft_title: out.title, draft_body: out.body, draft_verdict: out.verdict, draft_rating: out.rating,
                  draft_format: out.format, word_count: out.wordCount, status: 'rejected', discard_reason: 'dry_run' })
        .eq('id', id);
      console.log(`topic ${id}: written as a dry run; writer checks: ${held}${upErr ? `; save failed (${upErr.code})` : ''}`);
    } catch (exc) {
      // Report the error class only: the message can carry draft text.
      console.log(`topic ${id}: no draft (${(exc as Error).name})`);
    }
  }
  console.log(`paid calls used: ${calls} of ${PAID_CALL_CAP}`);
}

main().catch((exc) => {
  console.error(`dry run stopped: ${(exc as Error).name}`);
  process.exit(1);
});
