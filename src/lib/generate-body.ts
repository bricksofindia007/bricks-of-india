import { readPageText } from './page-read';
/**
 * Shared article generation logic — no Next.js imports.
 * Used by: src/app/admin/pending/actions.ts (Server Action context)
 * Mirrored by: scripts/generate-approved-drafts.ts (Node.js / GHA context)
 */

import { resolveSourceSet } from './set-identity-read';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildSystemPrompt,
  buildUserPrompt,
  parseDraftResponse,
  MODEL_CONFIG,
} from './prompts/draft-prompt';
import { storeDisplayName } from './store-display-names';
import { requireEnabledStoreIdsFrom } from './store-list-read';

// ── Constants ─────────────────────────────────────────────────────────────────

const SKIP_FETCH_DOMAINS = new Set([
  'rebrickable.com', 'youtube.com', 'reddit.com', 'i.redd.it',
]);
const UA = 'BricksOfIndia-RadarBot/1.0 (+https://bricksofindia.com)';

// ── Types ─────────────────────────────────────────────────────────────────────

import { foreignPriceFindings, forecastFindings, refuseTopic, writerSourceText, type WriterFinding } from './news-writer-checks';

export type DraftInput = {
  source_url: string;
  source_title: string | null;
  source_excerpt: string | null;
  source_published_at: string | null;
  draft_format: string | null;
  id?: string;
};

export type GenerationResult = {
  title: string;
  body: string;
  verdict: string | null;
  rating: number | null;
  format: string;
  wordCount: number;
  /** Writer checks on the written text. A draft with findings is not kept (the caller refuses it). */
  findings: WriterFinding[];
};

// ── Helpers ───────────────────────────────────────────────────────────────────

export async function fetchFullBody(url: string): Promise<string | null> {
  let hostname: string;
  try { hostname = new URL(url).hostname.replace(/^www\./, ''); }
  catch { return null; }
  if (SKIP_FETCH_DOMAINS.has(hostname)) return null;

  try {
    const { load } = await import('cheerio');
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept': 'text/html' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const html = await readPageText(res);
    const $ = load(html);

    $('nav, header, footer, aside, script, style, iframe, figure').remove();
    $('.sidebar, .widget-area, .widget, #sidebar, .advertisement, .ads').remove();
    $('[class*="share-"], [class*="-share"], [class*="social-"], [class*="related-"], ' +
      '[class*="comment-"], [class*="-comments"], .commentlist, .sharedaddy').remove();

    const SELECTORS = ['article', '.post-content', '.entry-content', '.article-body', '.layout-grid-content'];
    for (const sel of SELECTORS) {
      const text = $(sel).first().text().replace(/\s+/g, ' ').trim();
      if (text.length >= 300) return text.slice(0, 4000);
    }
    const parts: string[] = [];
    $('main p').each((_, el) => { const t = $(el).text().trim(); if (t) parts.push(t); });
    const joined = parts.join(' ');
    if (joined.length >= 300) return joined.slice(0, 4000);
    return null;
  } catch { return null; }
}

export function extractSetNumber(sourceUrl: string, sourceTitle: string | null): string | null {
  const urlMatch = sourceUrl.match(/\/(?:sets?|products?)\/(\d{4,6})(?:[-\/]|$)/i);
  if (urlMatch) return urlMatch[1];
  const titleStr = sourceTitle ?? '';
  const titleMatch = titleStr.match(/\b(\d{4,6})(?:-\d+)?\b/);
  return titleMatch ? titleMatch[1] : null;
}

function fmtInr(n: number): string {
  const s = Math.round(n).toString();
  const last3 = s.slice(-3);
  const rest  = s.slice(0, -3);
  if (!rest) return last3;
  return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
}

// 2026-09-26: the model must see WHICH set the prices belong to, so it can't
// attach them to a different product (Donkey Kong "(2000)" incident).
function setIdentityHeader(setNumber: string | null, setName?: string | null): string {
  return setNumber && setName
    ? `SET IDENTIFIED: ${setNumber} "${setName}" (catalogue). Attach the prices below ONLY to this set; cite no other set numbers unless the source names them.
`
    : '';
}

export async function buildIndiaPriceContext(
  supabase: SupabaseClient,
  setNumber: string | null,
  setName?: string | null,
): Promise<string> {
  const head = setIdentityHeader(setNumber, setName);
  if (!setNumber) return 'INDIA PRICE DATA: set number could not be identified. Acknowledge price uncertainty; do not state a specific figure.';

  const enabledStores = await requireEnabledStoreIdsFrom(supabase);
  const { data: sp } = await supabase
    .from('store_prices')
    .select('store_id, price_inr, in_stock')
    .eq('set_id', setNumber)
    .in('store_id', enabledStores);

  const INDIA_STORE_PRIORITY: Record<string, number> = { mybrickhouse: 1, toycra: 2 };
  // Any store in the shared display-name file gets its name; an unknown id shows as itself.

  const priced = (sp ?? [])
    .sort((a: any, b: any) => (INDIA_STORE_PRIORITY[a.store_id] ?? 9) - (INDIA_STORE_PRIORITY[b.store_id] ?? 9));

  if (priced.length > 0) {
    const lines = priced.map((p: any) => {
      const label = storeDisplayName(p.store_id);
      const stock = p.in_stock ? '' : ' (may be out of stock)';
      return `  ${label}: ₹${fmtInr(Number(p.price_inr))}${stock}`;
    });
    return head + `INDIA PRICE DATA — use these exact figures, do not calculate:\n${lines.join('\n')}`;
  }

  const { data: setRow } = await supabase
    .from('sets')
    .select('lego_mrp_inr, mrp_verified')
    .eq('set_number', setNumber)
    .maybeSingle();

  // mrp_verified=true means this figure was directly confirmed against a
  // live retailer-labeled MRP (see mrp-fix-apply-2026-07-09.mjs) -- safe to
  // present as the real MRP. mrp_verified=false (the default for every
  // pre-2026-07-09 populate-mrp.js row) means it's a currency-converted US
  // estimate that root-cause analysis found systemically wrong (476/646
  // cross-checked sets disagreed with real India MRP) -- do not feed it to
  // the model at all; fall through to the no-data branches below so the
  // article is honest about not knowing the India price, rather than
  // computing a verdict against a number already known to be suspect.
  if (setRow?.lego_mrp_inr && setRow.mrp_verified) {
    return head + `INDIA PRICE DATA: Confirmed India MRP ₹${fmtInr(Number(setRow.lego_mrp_inr))} (retailer-labeled, verified live). Use this exact figure.`;
  }

  // G19 + chat (1 Oct 2026): no US-price formula. The model states that Indian pricing isn't announced.
  return head + `INDIA PRICE DATA: no store prices or official India MRP in our database. Do NOT estimate an Indian price from a US, UK or EU price, an exchange rate or any formula, and give no ₹ figure for this set. In the India Paragraph write exactly: "Official Indian pricing hasn't been announced yet." Then name the stores to watch (Toycra and LEGO.in).`;

}

// ── Core generation ───────────────────────────────────────────────────────────

/** The set's facts from our tables, handed to the writer: number, name, pieces, India launch date (set_launches). */
export async function buildSetFacts(supabase: SupabaseClient, setNumber: string | null): Promise<string> {
  if (!setNumber) return '';
  const [{ data: set }, { data: launch }] = await Promise.all([
    supabase.from('sets').select('set_number, name, pieces').eq('set_number', setNumber).maybeSingle(),
    supabase.from('set_launches').select('launch_date, status').eq('set_number', setNumber).eq('region', 'IN').maybeSingle(),
  ]);
  if (!set) return '';
  const launchText = launch ? `${launch.launch_date} (${launch.status})` : 'not recorded';
  return `SET FACTS (from our tables; use these and no others): number ${set.set_number}; name "${set.name}"; pieces ${set.pieces ?? 'unknown'}; India launch date ${launchText}.`;
}

export async function generateBody(
  supabase: SupabaseClient,
  draft: DraftInput,
): Promise<GenerationResult> {
  if (draft.draft_format === null) throw new Error('Draft has no format — re-run RADAR-03');

  const format    = draft.draft_format || 'news';
  // Set identity (2026-09-26): see src/lib/set-identity.ts.
  const resolvedSet = await resolveSourceSet(supabase, draft.source_url, draft.source_title ?? null, draft.source_excerpt ?? null);
  const setNumber = resolvedSet?.setNumber ?? null;

  // A topic that is not news is refused before any model call.
  const refused = refuseTopic({ title: draft.source_title ?? '', setNumber: setNumber ?? undefined });
  if (refused) throw new Error(`topic refused before writing: ${refused}`);

  const [fullBody, indiaPriceContext] = await Promise.all([
    fetchFullBody(draft.source_url),
    buildIndiaPriceContext(supabase, setNumber, resolvedSet?.name)
      .catch(() => 'INDIA PRICE DATA: price lookup failed. Acknowledge price uncertainty; do not state a specific figure.'),
  ]);

  console.log(`[context] draft=${draft.id ?? '-'} set=${setNumber ?? 'none'} via=${resolvedSet?.via ?? '-'} name=${JSON.stringify(resolvedSet?.name ?? null)} price_context=${JSON.stringify(indiaPriceContext)}`);

  const setFacts = await buildSetFacts(supabase, setNumber);
  const contextForWriter = [setFacts, indiaPriceContext].filter(Boolean).join('\n\n');

  const systemPrompt = buildSystemPrompt();
  const userPrompt   = buildUserPrompt({
    format,
    sourceTitle:       draft.source_title,
    sourceUrl:         draft.source_url,
    sourcePublishedAt: draft.source_published_at,
    setNumber,
    fullBody,
    sourceExcerpt:     draft.source_excerpt,
    indiaPriceContext: contextForWriter,
  });

  const { GoogleGenerativeAI } = await import('@google/generative-ai');
  const genai  = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);
  const { guardedCall, runBudget } = await import('../../scripts/lib/ai-guard.mjs');
  const res = await guardedCall({
    site: 'draft', model: MODEL_CONFIG.model, system: systemPrompt, user: userPrompt, budget: runBudget({ scope: 'request' }),
    invoke: async () => {
      const result = await genai
        .getGenerativeModel({ model: MODEL_CONFIG.model, systemInstruction: systemPrompt })
        .generateContent({
          contents         : [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig : { temperature: MODEL_CONFIG.temperature, maxOutputTokens: MODEL_CONFIG.maxOutputTokens },
        });
      return { text: result.response.text(), inputTokens: result.response.usageMetadata?.promptTokenCount, outputTokens: result.response.usageMetadata?.candidatesTokenCount };
    },
  });

  const parsed = parseDraftResponse(res.text, format);
  const sourceText = writerSourceText({ body: fullBody ?? draft.source_excerpt ?? '' });
  const findings: WriterFinding[] = [
    ...foreignPriceFindings(parsed.body, sourceText),
    ...forecastFindings(parsed.body, sourceText),
  ];
  return { ...parsed, findings };
}
