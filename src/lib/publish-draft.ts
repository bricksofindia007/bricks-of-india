import { lintDraft, extractSetNumberCandidates, type LintResult } from './lint';
import { isBricksetUrl } from '@/lib/visitor-pictures';
import { linkFirstSetMentions } from './link-set-mentions';
import { submitToIndexNow } from './indexnow';
import { resolveDisclaimerVariant, disclaimerTextFor, addUnlistedDisclaimerLine, STORE_DISPLAY_NAME, type SourceRetailer } from './review-disclaimer';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AFFILIATE_NOTE } from './affiliate-disclosure';
import { storeDisplayName } from './store-display-names';
import { requireEnabledStoreIdsFrom } from './store-list-read';

const TOYCRA = storeDisplayName('toycra');
const LEGO_IN = storeDisplayName('mybrickhouse');

/**
 * #387 (2026-09-27): the article-table insert failed. `code` is the Postgres
 * SQLSTATE from PostgREST. Class 23 (integrity constraint violation: not-null,
 * check, unique, foreign key) is PERMANENT for this draft -- retrying the same
 * row can never succeed -- so callers give the draft a terminal state instead
 * of leaving it 'approved' to fail again every run.
 */
export class PublishInsertError extends Error {
  constructor(public table: string, public dbMessage: string, public code?: string) {
    super(`Insert failed (${table}): ${dbMessage}${code ? ` [sqlstate ${code}]` : ''}`);
    this.name = 'PublishInsertError';
  }
  get permanent(): boolean {
    return typeof this.code === 'string' && this.code.startsWith('23');
  }
}

// ── Unified publish-a-draft logic (2026-06-28) ────────────────────────────────
//
// Extracted and merged from two independently-drifted implementations:
//   - scripts/publish-drafts.mjs (cron, 3x/day)
//   - src/app/admin/pending/actions.ts::publishOneDraft (manual "Publish" button)
//
// MEDIUM-38 (opinion path: /blog vs /opinion) was the first symptom found of
// these diverging; a closer read found more: publish-drafts.mjs had
// prePublishAutoFix(), cqsHardCheck(), EDITORIAL_CDN_BLOCKLIST, review-format
// verdict/set_number columns (feeds buildReviewSchema() JSON-LD), and a
// lint_result freshness cache that actions.ts lacked entirely. actions.ts had
// sendLintAlert() email alerting, a stricter Gate 4 hero-image check, and a
// more complete YouTube hero-image fallback chain (theme-keyword search +
// image-conflict re-resolution via sets.image_url) that publish-drafts.mjs
// lacked. Neither file was strictly more complete — each had gained real,
// independent improvements the other never received. This module merges both
// rather than picking one as canonical.
//
// Decisions made resolving the conflicts (confirmed with Abhinav):
//   - Hero image: NEVER block publish on a missing/broken image, and NEVER
//     publish with no image. The old Gate-4-hard-fail behavior (actions.ts)
//     and old silent-null behavior (publish-drafts.mjs) are both replaced:
//     every resolution path ends in applyHeroFallback(), which guarantees a
//     non-null hero_image (falling back to '/no-picture-yet.jpg', the same
//     asset already used as the universal fallback in ImageWithFallback.tsx
//     and the news/blog detail pages) before the row is ever inserted.
//   - Opinion path: '/opinion' (MEDIUM-38 fix), not '/blog' — see resolveTarget.
//   - Review verdict/set_number columns: always populated for review-format
//     drafts (publish-drafts.mjs's behavior — actions.ts was missing this).
//   - lint_result freshness cache: kept (publish-drafts.mjs's behavior) —
//     skip re-lint if a stored, passing lint_result is <24h old; avoids a
//     redundant live factuality DB query on every publish.
//   - sendLintAlert and revalidatePath are both OPTIONAL callbacks (not hard
//     dependencies of this module), since: (a) sendLintAlert uses Resend and
//     is only meaningful for a single manual publish, not a generation-loop
//     reject+delete (would spam email on every batch failure); (b)
//     revalidatePath only works inside a Next.js Server Action request
//     context — calling it from a standalone script throws. Callers that
//     have these available (actions.ts) pass them in; callers that don't
//     (publish-drafts.mjs, generate-approved-drafts.ts) omit them and get a
//     no-op.

export const UA = 'BricksOfIndia-RadarBot/1.0 (+https://bricksofindia.com)';

const YOUTUBE_SRC_RE = /youtube\.com|youtu\.be/i;
const YOUTUBE_IMG_RE = /ytimg\.com|yt3\.ggpht\.com|youtube\.com\/vi\//i;
const HERO_FALLBACK   = '/no-picture-yet.jpg';
// §7, Nav & Content Overhaul (2026-08-09) — News articles with no
// set_number (fan-MOC / community-repost content, ~253 of 286 rows,
// confirmed live) always end up here: they have no set to resolve a real
// product image from. The old behavior fell through to the same generic
// HERO_FALLBACK used for genuine resolution failures on a real set — this
// asset instead honestly signals "this is community/fan content", and is
// an original composition (mascots + brand assets), never a rehosted
// third-party photo. Scoped to news_articles only (see resolveHeroImage) —
// Guides/Reviews have different shapes and keep the generic fallback.
//
// Named lego-news-fallback.png, not community-spotlight-fallback.png
// (renamed 2026-08-09, Abhinav) — "Community Spotlight" is the actual
// /community section's own name/branding; reusing it on News cards made
// News look like it was Community content. This asset is also only
// reached after matchLocalSetByTitle() (see resolveYouTubeHeroImage) gets
// a chance at a real image first — it's the true last resort, not the
// first thing tried for a set_number-less article.
const NEWS_FALLBACK_ASSET = '/lego-news-fallback.png';

const EDITORIAL_CDN_BLOCKLIST = new Set([
  'static1.squarespace.com',       // New Elementary
  'media-cdn.brothers-brick.com',  // Brothers Brick
  'live.staticflickr.com',         // Flickr embeds
  'jaysbrickblog.com',             // Jay's Brick Blog
  'cdn.bricklink.com',             // BrickLink
  'i.imgur.com',                   // Imgur
  'external-preview.redd.it',      // Reddit preview
  'preview.redd.it',               // Reddit preview
  'blogger.googleusercontent.com', // Blogspot/Blogger-hosted images -- confirmed
                                    // real 2026-09-20: a Blogspot-sourced News
                                    // article's hero_image (this exact host)
                                    // was flagged image_render_broken
                                    // (naturalWidth=0) by the live visual
                                    // renderer; re-tested directly against a
                                    // real headless browser afterward and the
                                    // URL loaded fine, so the CDN itself is
                                    // intermittently unreliable rather than
                                    // permanently dead -- exactly the failure
                                    // mode this blocklist exists to route
                                    // around rather than gamble on again.
]);

const LEGO_THEME_KEYWORDS = [
  'Technic', 'City', 'Star Wars', 'Harry Potter', 'Ideas', 'Icons', 'Creator', 'Ninjago',
  'Friends', 'Marvel', 'DC', 'Disney', 'Minecraft', 'Speed Champions', 'Architecture',
  'Botanical', 'BrickHeadz', 'Duplo', 'Monkie Kid', 'Jurassic World', 'Super Mario',
  'Dreamzzz', 'Classic', 'Seasonal', 'DOTS', 'Dimensions', 'Hidden Side',
];

// ── Pre-publish auto-fix + CQS gate (from publish-drafts.mjs; actions.ts had neither) ──

const FORBIDDEN_SUBS: [RegExp, string][] = [
  [/\ba testament to\b/gi,         'proof of'],
  [/\ba testament\b/gi,            'a sign'],
  [/\btestament\b/gi,              'proof'],
  [/\bwhimsical\b/gi,              'playful'],
  [/\bpinnacle\b/gi,               'peak'],
  [/\baficionados\b/gi,            'fans'],
  [/\benthusiasts\b/gi,            'fans'],
  [/\bdelve\b/gi,                  'dig into'],
  [/\butilize\b/gi,                'use'],
  [/\bat the end of the day\b/gi,  'ultimately'],
  [/\bunadulterated\b/gi,          'pure'],
  [/\bsiren call\b/gi,             'pull'],
  [/\bfever dreams\b/gi,           'wild visions'],
  [/\bbloke\b/gi,                  'person'],
  [/\bcognoscenti\b/gi,            'experts'],
];

const JAIMAN_SUBS: [RegExp, string][] = [
  [/MyBrickHouse,\s*Toycra,\s*and\s*Jaiman\s*Toys/gi, 'LEGO.in and Toycra'],
  [/Toycra,\s*and\s*Jaiman\s*Toys/gi,                 'Toycra'],
  [/MyBrickHouse\s*and\s*Jaiman\s*Toys/gi,             'LEGO.in and Toycra'],
  [/,?\s*and\s*Jaiman\s*Toys/gi,                       ''],
  [/Jaiman\s*Toys/gi,                                  'Toycra'],
];

const SIGNOFF_TEXT = 'On that bombshell, bubyee.';

const BAD_OPENER_PATTERNS = [
  /^(Okay,\s*[^.!?]*[.!?])\s*/i,
  /^(Alright,\s*(LEGO\s*)?(fans?|everyone|Potterheads|fellow)[^.!?]*[.!?])\s*/i,
  /^(So,\s*[a-z][^.!?]*[.!?])\s*/i,
  /^(Hey\s+everyone[^.!?]*[.!?])\s*/i,
];

/**
 * The index just after the dot that ends the sentence holding `from`, or -1. A dot ends a sentence only when a space, a closing
 * quote or bracket, or the end of the text follows it. A dot inside LEGO.in, LEGO.com, a web address or a price such as ₹500.in is
 * not an end. A line break ends the search.
 */
export function sentenceEndFrom(text: string, from: number): number {
  for (let i = from; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') return -1;
    if (ch === '.') {
      const next = text[i + 1];
      if (next === undefined || /[\s"'”’)\]]/.test(next)) return i + 1;
    }
  }
  return -1;
}

/**
 * The shape of the broken code line in a published text: the code line joined to LEGO.in or LEGO.com (a dot that was taken for
 * the sentence end), or the store's price-and-domain split ("₹500.in"). The weekly audit and the tests use this check.
 */
export function looksLikeBrokenCodeLine(text: string): boolean {
  return /LEGO\. Code ABHINAV12 takes 12% off full-price sets at Toycra, minimum order ₹500\.(?:in|com)\b|₹500\.(?:in|com)\b/.test(text);
}

/** Inserts `insert` after the first sentence (in order) that the pattern appears in. The text is unchanged if no sentence ends. */
export function insertAfterSentence(text: string, pattern: RegExp, insert: string): string {
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const end = sentenceEndFrom(text, m.index);
    if (end > 0) return text.slice(0, end) + ' ' + insert + text.slice(end);
  }
  return text;
}

export function prePublishAutoFix(body: string, draft: { source_title?: string | null; draft_title?: string | null }, slug = ''): string {
  let c = body;

  c = c.replace(/\*\*([^*\n]{1,200})\*\*/g, '$1');
  c = c.replace(/(?<!\*)\*(?!\*)([^*\n]{1,200})(?<!\*)\*(?!\*)/g, '$1');
  c = c.replace(/^#{1,6}\s+(.+)$/gm, '$1');
  c = c.replace(/^(\s*)[-*]\s+/gm, '$1');

  while (c.includes('  ')) c = c.replace(/  /g, ' ');

  for (const [re, sub] of JAIMAN_SUBS) c = c.replace(re, sub);
  for (const [re, sub] of FORBIDDEN_SUBS) c = c.replace(re, sub);

  for (const pat of BAD_OPENER_PATTERNS) {
    if (pat.test(c)) {
      const title = draft?.source_title || draft?.draft_title || '';
      const setRef = title ? title.replace(/^LEGO\s*/i, '').replace(/[–—-].*$/, '').trim() : 'this set';
      const replacement = `The ${setRef} has landed — and your wallet already knows what's coming. `;
      c = c.replace(pat, replacement);
      break;
    }
  }

  if (/Toycra/i.test(c) && !/ABHINAV12/i.test(c)) {
    c = insertAfterSentence(c, /Toycra\b/i, AFFILIATE_NOTE);
  }

  const hasPrice = /₹[\d,]+/.test(c);
  const hasStore = /MyBrickHouse|lego\.in|Toycra/i.test(c);
  if (hasPrice && !hasStore) {
    c = insertAfterSentence(c, /₹[\d,]+/, `Available at ${LEGO_IN} and ${TOYCRA} (code ABHINAV12 takes 12% off full-price sets at ${TOYCRA}, minimum order ₹500).`);
  }

  const hasVerdict = /\b(BUY NOW|WAIT|IMPORT ONLY|AVOID)\b/.test(c);
  const hasSetNum = /\b\d{4,6}\b/.test(slug);
  if (hasPrice && !hasVerdict && hasSetNum) {
    c = c.replace(/\s+$/, '') + `\n\n**Verdict: WAIT** — check prices at ${LEGO_IN} and ${TOYCRA} before pulling the trigger.`;
  }

  if (!/on that bombshell/i.test(c)) c = c.replace(/\s+$/, '') + '\n\n' + SIGNOFF_TEXT;

  return c;
}

const CQS_HARD: { re: RegExp; msg: string }[] = [
  { re: /<script[\s>]|<iframe[\s>]/i, msg: 'script/iframe injection in body' },
  { re: /BOI_DRAFT_START|BOI_DRAFT_END/, msg: 'draft marker leaked into published body' },
];

export function cqsHardCheck(body: string): string | null {
  for (const { re, msg } of CQS_HARD) {
    if (re.test(body)) return msg;
  }
  return null;
}

// ── Slug + target resolution ──────────────────────────────────────────────────

/**
 * #446 (P12): rows are published immediately -- there is no scheduling. A future published_at would
 * be hidden from anon by the published-only read policy, so its page 404s and that 404 gets cached.
 * The database trigger reject_future_published_at enforces the same limit (5 minutes of clock skew).
 */
export const MAX_PUBLISHED_AT_SKEW_MS = 5 * 60_000;
export function assertPublishedAtNotFuture(publishedAt: string, nowMs = Date.now()): void {
  const t = Date.parse(publishedAt);
  if (!Number.isFinite(t)) throw new Error(`published_at is not a valid timestamp: ${publishedAt}`);
  if (t > nowMs + MAX_PUBLISHED_AT_SKEW_MS) throw new Error(`published_at ${publishedAt} is in the future; publishing is immediate (#446)`);
}

export function generateSlug(title: string): string {
  return (title || 'untitled')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

// Nav & Content Overhaul (2026-08-09): Blog/Opinion retired as standalone
// sections. Opinion now publishes straight into news_articles with
// category='Opinion' (fortnightly cadence, see scripts/radar's generation
// cron) — same table/route News already uses, tagged for inline display.
// blog_posts is now a dormant, no-longer-written-to table (rollback net for
// the migrated rows only) — nothing resolves to it anymore. Supersedes
// MEDIUM-38 (2026-06-28), which had fixed the opinion path to '/opinion' —
// that fix's own reasoning (don't publish somewhere unreachable/orphaned)
// is exactly why this table also had to change, not just the path.
export function resolveTarget(format: string): { table: string; path: string; category: string } {
  if (format === 'guide')   return { table: 'guides',   path: '/guides',  category: 'Guide'   };
  if (format === 'opinion') return { table: 'news_articles', path: '/news', category: 'Opinion' };
  // MEDIUM-13/AUDIT-NEW-3 (decided 2026-07-05): future review-format drafts
  // route to the dedicated `reviews` table + /reviews/[slug], not /news. The
  // 36 already-published /news reviews stay where they are — not migrated.
  if (format === 'review')  return { table: 'reviews',   path: '/reviews', category: 'Review'  };
  return                           { table: 'news_articles', path: '/news', category: 'News'    };
}

// Verdict -> star rating, decided 2026-07-05 alongside the reviews-routing
// change, and always acknowledged as an interim stopgap (see the original
// comment this replaces): a rating mechanically derived from price verdict
// misstates the thing a rating is supposed to measure. Confirmed live
// 2026-07-09 across all 18 published reviews: rating tracked verdict with
// essentially zero independent variation, regardless of piece count, build
// quality, or design merit. Superseded by an independent RATING field the
// model now produces directly (draft-prompt.ts RATING CRITERIA) — this map
// is kept ONLY as a fallback for drafts approved before this fix shipped
// (draft_rating absent), not as the primary path.
const VERDICT_TO_RATING: Record<string, number | null> = {
  'BUY NOW': 5,
  'WAIT': 3,
  'IMPORT ONLY': null,
  'AVOID': 1,
};

// ── Hero image resolution ─────────────────────────────────────────────────────

export function isEditorialCDN(url: string | null): boolean {
  if (!url) return false;
  try { return EDITORIAL_CDN_BLOCKLIST.has(new URL(url).hostname); }
  catch { return false; }
}

export async function fetchOgImage(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const html = await res.text();
    const ogMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
                 || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
    const twMatch = html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i)
                 || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i);
    const og = ogMatch?.[1] || twMatch?.[1];
    return (og && og.startsWith('http')) ? og : null;
  } catch { return null; }
}

// Non-model Rebrickable categories that pollute set-number and theme-search
// matches with plausible-looking-but-wrong images. Confirmed wrong-image
// incidents (2026-07-08): Stickers, a Technic pneumatic part, an Educational
// "Mosaic Set" (theme "Duplo and Explore"), an Alpha Pen Pack (Stationery),
// 4 Books-category ISBN hits, a Mindstorms hub component, and a Houseware
// lunch bag reached via a 9-digit non-set-number id. Rebrickable models
// every real LEGO product, not just building sets, so a numeric match
// against `sets` can land on any of these instead.
const DISALLOWED_REBRICKABLE_THEMES = [
  'gear', 'book', 'sticker', 'service pack', 'stationery',
  'duplo', 'explore', 'houseware', 'mindstorms', 'powered up',
];
const themeNameCache = new Map<number, string | null>();

async function isDisallowedRebrickableSet(
  setNum: string,
  themeId: number | undefined,
  numParts: number | undefined,
  rbHdrs: Record<string, string>,
): Promise<boolean> {
  // LEGO set numbers are never 13 digits — that pattern is Rebrickable's
  // ISBN-format id for Books-category entries.
  if (/^\d{13}$/.test(setNum.split('-')[0])) return true;

  // A real buildable set always has parts. Zero parts reliably flags
  // merchandise (lunch bags, apparel) and other non-model catalog entries
  // that a plain numeric or theme-keyword match can still surface —
  // preferring the honest fallback image over a confident-looking wrong one.
  if (numParts === 0) return true;

  if (themeId == null) return false;
  let themeName = themeNameCache.get(themeId);
  if (themeName === undefined) {
    try {
      const res = await fetch(
        `https://rebrickable.com/api/v3/lego/themes/${themeId}/`,
        { headers: rbHdrs, signal: AbortSignal.timeout(5000) },
      );
      themeName = res.ok ? ((await res.json() as { name?: string }).name ?? null) : null;
    } catch { themeName = null; }
    themeNameCache.set(themeId, themeName);
  }
  if (!themeName) return false;
  const lower = themeName.toLowerCase();
  return DISALLOWED_REBRICKABLE_THEMES.some(bad => lower.includes(bad));
}

// Resolves a Rebrickable theme_id to its name, walking one level up via
// parent_id if present (covers common subtheme cases, e.g. a UCS/Trains
// subtheme whose own name doesn't repeat the parent theme's name).
async function resolveThemeNames(themeId: number, rbHdrs: Record<string, string>): Promise<string[]> {
  const names: string[] = [];
  try {
    const res = await fetch(`https://rebrickable.com/api/v3/lego/themes/${themeId}/`, { headers: rbHdrs, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return names;
    const data = await res.json() as { name?: string; parent_id?: number | null };
    if (data.name) names.push(data.name);
    if (data.parent_id != null) {
      const pRes = await fetch(`https://rebrickable.com/api/v3/lego/themes/${data.parent_id}/`, { headers: rbHdrs, signal: AbortSignal.timeout(5000) });
      if (pRes.ok) {
        const pData = await pRes.json() as { name?: string };
        if (pData.name) names.push(pData.name);
      }
    }
  } catch { /* best-effort */ }
  return names;
}

// A theme-keyword search match is only accepted if the RESULT's own theme
// (or its immediate parent theme) actually corresponds to the keyword that
// was searched — not just because the search string happened to appear
// somewhere in the result's name. Confirmed live failure without this check
// (2026-07-08): searching theme keyword "City" (from "LEGO City") matched
// Rebrickable set 21064-1 "Paris – City of Love" — a real, correctly-
// categorized Architecture set with zero relation to the LEGO City theme,
// matched purely because the string "City" appears in its name. A
// well-formed, real, non-disallowed-category match is not sufficient on its
// own; it must also be topically the right thing.
async function themeVerifiedMatch(themeId: number | undefined, searchedKeyword: string, rbHdrs: Record<string, string>): Promise<boolean> {
  if (themeId == null) return false;
  const names = await resolveThemeNames(themeId, rbHdrs);
  const keywordLower = searchedKeyword.toLowerCase();
  return names.some(n => n.toLowerCase() === keywordLower || n.toLowerCase().includes(keywordLower));
}

// Third-tier fallback (2026-08-09, follow-up to §7 of the Nav & Content
// Overhaul): for articles with NO set_number candidate and NO
// LEGO_THEME_KEYWORDS hit, check whether a real, already-catalogued set's
// NAME appears in the title -- e.g. a fan-MOC article discussing a just-
// released official set by name ("LEGO X-Files Sets Land, But MOC
// Community Already Building More") rather than a formatted number.
// Uses our own `sets` table (already-verified image_url data), not a live
// Rebrickable/Brickset search -- confirmed live 2026-08-09 that the two
// examples which DID resolve a real image without a set_number did so
// because their own source_url was itself a Brickset page (the generic
// fetchOgImage() step succeeded before ever reaching this chain), not via
// any title-search mechanism -- this tier is a genuinely new capability,
// not a reproduction of an existing one.
//
// Deliberately conservative, same "don't guess" discipline as
// isDisallowedRebrickableSet/themeVerifiedMatch above:
//   - candidate names have a leading "The"/"A"/"An" stripped, then must
//     appear as a whole-word-bounded substring of the title (not fuzzy)
//   - excludes the same non-model categories as isDisallowedRebrickableSet,
//     plus 'Promotional' -- confirmed live 2026-08-09: a set literally
//     named "Building" (theme=Promotional) false-matched "...Already
//     Building More" before this exclusion was added
//   - the stripped name must be multi-word OR contain a non-letter
//     character (hyphen/digit) -- excludes generic single dictionary
//     words ("Building") while allowing genuine distinctive single-token
//     names ("X-Files")
//   - only used if it resolves to exactly ONE candidate; multiple matches
//     means don't guess, same as every other ambiguous case in this chain
// Substring-matched against the candidate's theme, same style as
// DISALLOWED_REBRICKABLE_THEMES/isDisallowedRebrickableSet above (a real
// Rebrickable/local theme string like "Gear & Accessories" needs substring
// matching, not exact-equality, to be caught).
const LOCAL_MATCH_DISALLOWED_THEMES = [...DISALLOWED_REBRICKABLE_THEMES, 'promotional'];

async function matchLocalSetByTitle(
  title: string | null,
  supabase: SupabaseClient,
): Promise<{ set_number: string; image_url: string } | null> {
  if (!title) return null;
  // Every set from 2024 on, a page at a time (a request returns at most 1,000 rows).
  type SetRow = { set_number: string; name: string; image_url: string; theme: string | null };
  const rows: SetRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data: page, error: pageError } = await supabase
      .from('sets')
      .select('set_number, name, image_url, theme')
      .not('image_url', 'is', null)
      .gte('year', 2024)
      .order('set_number', { ascending: true })
      .range(from, from + 999);
    if (pageError) throw new Error(pageError.message);
    rows.push(...((page ?? []) as SetRow[]));
    if (!page || page.length < 1000) break;
  }

  const matches: { set_number: string; image_url: string }[] = [];
  for (const row of rows) {
    const themeLower = (row.theme ?? '').toLowerCase();
    if (LOCAL_MATCH_DISALLOWED_THEMES.some(bad => themeLower.includes(bad))) continue;
    const stripped = row.name.replace(/^(The|A|An)\s+/i, '').trim();
    if (stripped.length < 6) continue;
    const wordCount = stripped.split(/\s+/).length;
    const isDistinctiveSingleToken = wordCount === 1 && /[^a-zA-Z ]/.test(stripped);
    if (wordCount < 2 && !isDistinctiveSingleToken) continue;
    const escaped = stripped.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(title)) {
      matches.push({ set_number: row.set_number, image_url: row.image_url });
    }
  }

  if (matches.length !== 1) return null; // 0 or >1 candidates -- don't guess
  return matches[0];
}

// Three valid paths, per the 2026-07-08 root-cause fix (tiers 1-2) plus the
// 2026-08-09 local-catalog addition (tier 3) — no image match is ever
// accepted on keyword overlap alone:
//   1. Article has a set_number (via extractSetNumberCandidates' precise
//      contextual patterns — "LEGO 1234", "#1234", "(1234)", etc. — NOT a
//      blind scan of every 4-6 digit number in free text, which picks up
//      piece counts, prices, and years). Only that exact set_number's own
//      page is tried; no fuzzy/closest-match searching, no theme fallback
//      if it doesn't resolve to a valid image.
//   2. Article has no set_number (MOC, roundup, editorial) → theme-keyword
//      search is allowed, but a hit is only accepted if its own Rebrickable
//      theme (themeVerifiedMatch) actually corresponds to the searched
//      keyword.
//   3. Neither of the above resolved → matchLocalSetByTitle() checks
//      whether a real, already-catalogued set's own name appears in the
//      title (word-bounded, conservative — see its own comment). If
//      nothing verifies at any tier, the honest fallback placeholder is
//      the correct outcome, not a failure state.
export async function resolveYouTubeHeroImage(
  title: string | null,
  body: string | null,
  supabase: SupabaseClient,
): Promise<string | null> {
  const rbKey  = process.env.REBRICKABLE_API_KEY;
  const rbHdrs: Record<string, string> = { 'User-Agent': UA, ...(rbKey ? { Authorization: `key ${rbKey}` } : {}) };
  const combined = `${title ?? ''} ${body ?? ''}`;

  const setNumberCandidates = extractSetNumberCandidates(combined);
  if (setNumberCandidates.length > 0) {
    for (const num of setNumberCandidates.slice(0, 3)) {
      try {
        const res = await fetch(
          `https://rebrickable.com/api/v3/lego/sets/${num}-1/`,
          { headers: rbHdrs, signal: AbortSignal.timeout(5000) },
        );
        if (res.ok) {
          const data = await res.json() as { set_num?: string; set_img_url?: string; theme_id?: number; num_parts?: number };
          if (data.set_img_url) {
            if (await isDisallowedRebrickableSet(data.set_num ?? `${num}-1`, data.theme_id, data.num_parts, rbHdrs)) {
              console.log(`[publish:hero] set ${num} rejected — disallowed category/ISBN match`);
              continue;
            }
            console.log(`[publish:hero] set ${num} (exact) → ${data.set_img_url.slice(0, 70)}`);
            return data.set_img_url;
          }
        }
      } catch { /* try next candidate */ }
    }
    // Article has a declared set_number but none resolved to a valid image —
    // per the fix, do NOT fall through to a broader theme search.
    console.log('[publish:hero] article has set_number candidates but none resolved — no theme-search fallback');
    return null;
  }

  const titleLower = (title ?? '').toLowerCase();
  const theme = LEGO_THEME_KEYWORDS.find(t => titleLower.includes(t.toLowerCase()));
  if (theme) {
    try {
      const res = await fetch(
        `https://rebrickable.com/api/v3/lego/sets/?search=${encodeURIComponent(theme)}&ordering=-year&page_size=5`,
        { headers: rbHdrs, signal: AbortSignal.timeout(5000) },
      );
      if (res.ok) {
        const data = await res.json() as { results?: Array<{ set_num?: string; set_img_url?: string; theme_id?: number; num_parts?: number }> };
        for (const hit of data.results ?? []) {
          if (!hit.set_img_url) continue;
          if (await isDisallowedRebrickableSet(hit.set_num ?? '', hit.theme_id, hit.num_parts, rbHdrs)) continue;
          if (!(await themeVerifiedMatch(hit.theme_id, theme, rbHdrs))) {
            console.log(`[publish:hero] theme "${theme}" candidate rejected — result's own theme doesn't verify (set ${hit.set_num})`);
            continue;
          }
          console.log(`[publish:hero] theme "${theme}" (verified) → ${hit.set_img_url.slice(0, 70)}`);
          return hit.set_img_url;
        }
      }
    } catch { /* fall through */ }
  }

  const localMatch = await matchLocalSetByTitle(title, supabase);
  if (localMatch) {
    console.log(`[publish:hero] local catalog title match → set ${localMatch.set_number} → ${localMatch.image_url.slice(0, 70)}`);
    return localMatch.image_url;
  }

  console.log('[publish:hero] no image resolved via Rebrickable chain or local catalog title match');
  return null;
}

// Resolves a hero image through the full chain (OG → YouTube/CDN-block →
// Rebrickable set/theme lookup → image-conflict re-resolution) and GUARANTEES
// a non-null result. Policy locked 2026-06-28 (Abhinav): "if there is no
// publishing image available at source, use the default LEGO hero image,
// everything has to publish with an image" — no exceptions, no early-return
// path skips this. This replaces both the old hard-fail-on-broken-image
// behavior (actions.ts Gate 4) and the old silent-omit-from-insert behavior
// (both files, when heroImage ended up null/falsy at insert time).
// "About one set" for a news article (23 Dec 2026): exactly one set number in the TITLES (the draft's title and
// the source title), years (1900s, 2000s) and NCC-1701 ignored. Two set numbers, or a number only in the text, means no set.
const NON_SET_TITLE_NUMBERS = new Set(['1701']);
export function singleTitleSetNumber(draftTitle: string | null, sourceTitle: string | null): string | null {
  const found = new Set<string>();
  for (const t of [draftTitle ?? '', sourceTitle ?? '']) {
    for (const m of t.matchAll(/(?<![0-9])([0-9]{4,6})(?![0-9])/g)) {
      const n = m[1];
      if (/^(19|20)[0-9]{2}$/.test(n) || NON_SET_TITLE_NUMBERS.has(n)) continue;
      found.add(n);
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

export async function resolveHeroImage(
  sourceUrl: string,
  draftTitle: string | null,
  sourceTitle: string | null,
  draftBody: string | null,
  table: string,
  supabase: SupabaseClient,
): Promise<string> {
  // Guide-format drafts (§5) use a synthetic same-site source_url
  // (https://bricksofindia.com/guides#topic-<slug>) since there's no real
  // external article to fetch an image from. Confirmed live 2026-08-09:
  // the #fragment is never sent to the server, so this "succeeds" by
  // fetching our own live /guides page and scraping ITS og:image (the
  // site-wide default, /assets/share-default.jpg) -- a bland but technically-
  // valid-looking result, not the honest "no image at source" this chain
  // is supposed to detect. Never attempt fetchOgImage() against our own
  // domain; go straight to the Rebrickable/local-catalog chain instead.
  const isOwnDomainUrl = (() => {
    try { return new URL(sourceUrl).hostname.replace(/^www\./, '') === 'bricksofindia.com'; }
    catch { return false; }
  })();

  let heroImage = isOwnDomainUrl ? null : await fetchOgImage(sourceUrl);
  if (isOwnDomainUrl) {
    console.log('[publish:hero] source_url is our own site (synthetic guide topic marker) — skipping OG fetch, running Rebrickable/local-catalog chain');
    heroImage = await resolveYouTubeHeroImage(draftTitle, draftBody ?? sourceTitle, supabase);
  } else if (YOUTUBE_SRC_RE.test(sourceUrl) || (heroImage !== null && YOUTUBE_IMG_RE.test(heroImage))) {
    console.log('[publish:hero] YouTube source — running Rebrickable fallback chain');
    heroImage = await resolveYouTubeHeroImage(draftTitle, draftBody ?? sourceTitle, supabase);
  } else if (isEditorialCDN(heroImage)) {
    console.log(`[publish:hero] editorial CDN blocked (${heroImage ? new URL(heroImage).hostname : 'unknown'}) — running Rebrickable fallback chain`);
    heroImage = await resolveYouTubeHeroImage(draftTitle, draftBody ?? sourceTitle, supabase);
  }

  // (23 Dec 2026) no brickset.com picture is ever stored; a visitor's browser cannot load it.
  if (isBricksetUrl(heroImage)) {
    console.log('[publish:hero] brickset.com picture refused');
    heroImage = null;
  }

  // HTTP check on whatever we have (skip for already-local paths like a
  // prior fallback). Never hard-fails the publish — a broken image just
  // continues toward the final fallback below.
  if (heroImage && !heroImage.startsWith('/')) {
    try {
      const imgRes = await fetch(heroImage, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
      if (!imgRes.ok) {
        console.log(`[publish:hero] HTTP ${imgRes.status} on resolved image — discarding, will fall back`);
        heroImage = null;
      }
    } catch {
      heroImage = null;
    }
  }

  // Image-conflict re-resolution: if the resolved image is already used by
  // another row in the same table, try the catalogue's own set image before
  // giving up (merged from actions.ts's more complete chain).
  if (heroImage && !heroImage.startsWith('/')) {
    const { data: imgConflict } = await supabase.from(table).select('id').eq('hero_image', heroImage).maybeSingle();
    if (imgConflict) {
      heroImage = null;
      const setNum = singleTitleSetNumber(draftTitle, sourceTitle);
      if (setNum) {
        const { data: setRow } = await supabase.from('sets').select('image_url').eq('set_number', setNum).maybeSingle();
        const candidate = (setRow as { image_url?: string } | null)?.image_url ?? null;
        if (candidate) {
          const { data: fallbackConflict } = await supabase.from(table).select('id').eq('hero_image', candidate).maybeSingle();
          if (!fallbackConflict) {
            try {
              const fbRes = await fetch(candidate, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
              if (fbRes.ok) heroImage = candidate;
            } catch { /* drop to final fallback */ }
          }
        }
      }
    }
  }

  if (heroImage) return heroImage;

  // Final, unconditional floor: every published row gets an image. News
  // articles with no set_number (fan-MOC/community content, confirmed the
  // dominant root cause of News fallback cases 2026-08-09) get the honest
  // Community Spotlight asset instead of the generic fallback — everything
  // else (a real set whose image resolution genuinely failed, or any other
  // table) keeps the generic HERO_FALLBACK exactly as before.
  // An article about one set (see singleTitleSetNumber) takes that set's catalogue picture (never brickset.com); otherwise the news picture.
  if (table === 'news_articles') {
    const setNum = singleTitleSetNumber(draftTitle, sourceTitle);
    if (setNum) {
      const { data: setRow } = await supabase.from('sets').select('image_url').eq('set_number', setNum).maybeSingle();
      const catalogue = (setRow as { image_url?: string | null } | null)?.image_url ?? null;
      if (catalogue && !isBricksetUrl(catalogue)) return catalogue;
    }
    return NEWS_FALLBACK_ASSET;
  }
  return HERO_FALLBACK;
}

// ── Lint summary (for alerts / logs) ──────────────────────────────────────────

export function summarizeFailReasons(lint: LintResult): string {
  return [
    lint.gates.wordCount,
    lint.gates.indiaParagraph,
    lint.gates.verdict,
    lint.gates.factuality,
    lint.gates.sourceFidelity,
    lint.gates.openerUniqueness,
    lint.gates.duplicateContent,
  ]
    .filter((g): g is NonNullable<typeof g> => g !== null && g.severity === 'fail')
    .map(g => g.reason ?? 'gate failure')
    .join('; ') || 'lint failed';
}

// ── Reviews source pipeline (2026-07-30) ──────────────────────────────────────
//
// Deterministic India Paragraph + disclaimer splice for reviews sourced from
// the MyBrickHouse/Toycra retailer pipeline. src/lib/lint.ts's Gate 2
// (indiaParagraphGate) already ran against the model's ORIGINAL draft_body
// earlier in publishOneDraft, before any of this runs — that gate requires a
// ₹ price + store mention from the marker onward, which the model satisfies
// on its own (draft-prompt.ts's buildRetailerSourcePriceContext tells it to
// write the usual paragraph shape using the confirmed figures). What follows
// unconditionally REPLACES that entire marker block with deterministic text
// built from the same source_* values, regardless of what the model wrote —
// the model's own price/store prose never reaches the published page; it
// only existed to satisfy the pre-publish lint gate.

// No .toLocaleString('en-IN')/.toLocaleDateString('en-IN') anywhere in this
// file — this module is also called from the Netlify-hosted admin Server
// Action (src/app/admin/pending/actions.ts), and Netlify's minimal ICU
// build throws RangeError on the 'en-IN' locale (see CLAUDE.md).
const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function fmtInrLocal(n: number): string {
  const s     = Math.round(n).toString();
  const last3 = s.slice(-3);
  const rest  = s.slice(0, -3);
  if (!rest) return last3;
  return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
}

const INDIA_MARKER_RE = /<!--\s*INDIA_PARAGRAPH\s*-->[\s\S]*?<!--\s*\/INDIAN?_PARAGRAPH\s*-->/;

// Matches the deterministic block's own first line once it's live in a
// published review's `content` (no HTML markers survive publish — this is
// what scripts/reviews-source-refresh.mjs's weekly re-verification pass
// matches against to update price/timestamp in place on an already-
// published review, without disturbing the surrounding article prose).
// Round 11 (4 Oct 2026): the store part may hold a bracketed second price with a comma
// ("Toycra (₹41,199 on LEGO.in)"), so it is matched lazily up to ", confirmed in stock".
const PUBLISHED_PRICE_LINE_RE = /(?:Priced at ₹[\d,]+ on .+?, confirmed in stock as of [^.]+|At review, it was priced at ₹[\d,]+ on .+?)\./;

export type RetailerReviewSourceFields = {
  source_retailer:     SourceRetailer;
  source_price_inr:    number;
  source_stock_status: 'in_stock' | 'out_of_stock';
  source_checked_at:   string;
  // Round 11 (chat, 4 Oct 2026): when source_retailer is 'both', which store has the shown price
  // and what the other store charges. Without them a 'both' line can't say which store is which.
  featured_store?:     'mybrickhouse' | 'toycra';
  other_price_inr?:    number;
  other_in_stock?:     boolean;
};

/**
 * Where the shown price is. Round 11 (chat, 4 Oct 2026): a 'both' line used to print the LOWER
 * price "on LEGO.in and Toycra" even when the two stores differed (97 reviews). Now:
 *   one store                 -> "Toycra"
 *   both, same price          -> "LEGO.in and Toycra"
 *   both, different prices    -> "Toycra (₹41,199 on LEGO.in)"   shown (cheaper) store first
 *   both, other out of stock  -> "Toycra (₹41,199 on LEGO.in, out of stock)"
 * A 'both' source without the other store's details never claims both stores: it names the
 * featured store, or "the cheaper of LEGO.in and Toycra" if even that isn't known.
 */
export function priceLineStores(source: RetailerReviewSourceFields): string {
  if (source.source_retailer !== 'both') return STORE_DISPLAY_NAME[source.source_retailer] ?? source.source_retailer;
  const f = source.featured_store;
  if (!f) return `the cheaper of ${LEGO_IN} and ${TOYCRA}`;
  const other: 'mybrickhouse' | 'toycra' = f === 'toycra' ? 'mybrickhouse' : 'toycra';
  if (source.other_price_inr == null) return STORE_DISPLAY_NAME[f];
  if (source.other_price_inr === source.source_price_inr && source.other_in_stock !== false) return STORE_DISPLAY_NAME.both;
  return `${STORE_DISPLAY_NAME[f]} (₹${fmtInrLocal(source.other_price_inr)} on ${STORE_DISPLAY_NAME[other]}${source.other_in_stock === false ? ', out of stock' : ''})`;
}

function buildDeterministicBlock(verdict: string, source: RetailerReviewSourceFields): { block: string; disclaimerVariant: string } {
  const disclaimerVariant = resolveDisclaimerVariant(verdict, source.source_retailer);
  const retailerDisplay   = priceLineStores(source);

  const block = [
    `At review, it was priced at ₹${fmtInrLocal(source.source_price_inr)} on ${retailerDisplay}.`,
    `Verdict: ${verdict}.`,
    '',
    disclaimerTextFor(disclaimerVariant as Parameters<typeof disclaimerTextFor>[0]),
  ].join('\n');

  return { block, disclaimerVariant };
}

/**
 * Replaces the entire <!-- INDIA_PARAGRAPH --> ... <!-- /INDIA_PARAGRAPH -->
 * span in `body` with the Section-5 deterministic template. Throws (does not
 * silently fall back) if the marker is missing — Gate 2 should have already
 * guaranteed its presence, so a missing marker here means something upstream
 * skipped that gate, and this must not publish unverified content.
 */
export function spliceRetailerIndiaParagraph(
  body: string,
  verdict: string,
  source: RetailerReviewSourceFields,
): { body: string; disclaimerVariant: string } {
  if (!INDIA_MARKER_RE.test(body)) {
    throw new Error('[reviews-source] INDIA_PARAGRAPH marker missing at publish time — Gate 2 should have rejected this draft already');
  }
  const { block, disclaimerVariant } = buildDeterministicBlock(verdict, source);
  return { body: body.replace(INDIA_MARKER_RE, block), disclaimerVariant };
}

// The published block is exactly: price line \n Verdict line \n \n disclaimer.
// This whole span (price line through the disclaimer paragraph) is what gets
// replaced wholesale on a re-splice — the disclaimer paragraph itself always
// starts with "Standard disclaimer:" (every variant in review-disclaimer.ts's
// DISCLAIMER_TEXT table begins with that exact phrase), which anchors the
// end of the span. Also used read-only by extractIndiaParagraphBlock() below,
// for the weekly job's flip-freeze self-verifying assertion (snapshot this
// exact text before Pass 1 runs, compare after for any row flagged as a
// verdict-flip candidate — it must be byte-identical, since a flip candidate
// must never actually change).
const FULL_BLOCK_RE = /(?:Priced at ₹[\d,]+ on .+?, confirmed in stock as of [^.]+|At review, it was priced at ₹[\d,]+ on .+?)\.\nVerdict: [^.]+\.\n\nStandard disclaimer:[^\n]+/;

/**
 * Re-splices the deterministic block into an ALREADY-PUBLISHED review's
 * `content` — used by the weekly re-verification pass when a price/stock
 * change doesn't flip the verdict (Section 4 Pass 1, point 3): only the
 * price/retailer/timestamp (and, mechanically, the disclaimer text if the
 * featured retailer changed) update; the verdict passed in must be the
 * SAME verdict already on the row — this function never changes verdict,
 * callers that detect a possible flip must route through the
 * content_quality_issues flag instead of calling this.
 */
export function resplicePublishedIndiaParagraph(
  content: string,
  verdict: string,
  source: RetailerReviewSourceFields,
): { content: string; disclaimerVariant: string } {
  if (!PUBLISHED_PRICE_LINE_RE.test(content)) {
    throw new Error('[reviews-source] deterministic price line not found in published content — refusing to guess where to splice');
  }
  const { block, disclaimerVariant } = buildDeterministicBlock(verdict, source);
  if (!FULL_BLOCK_RE.test(content)) {
    throw new Error('[reviews-source] full deterministic block not found in published content — refusing to guess where to splice');
  }
  return { content: content.replace(FULL_BLOCK_RE, block), disclaimerVariant };
}

/**
 * Extracts just the deterministic India-Paragraph block's current text from
 * a published review's `content` (price/retailer/checked-at line through the
 * disclaimer paragraph) — not the whole article body. Returns null if the
 * block isn't found (should not happen for a row with source_retailer set;
 * callers should treat null as its own anomaly, not assume "no change").
 */
export function extractIndiaParagraphBlock(content: string): string | null {
  const match = content.match(FULL_BLOCK_RE);
  return match ? match[0] : null;
}

// ── Core orchestration ────────────────────────────────────────────────────────

export type PublishableDraft = {
  id: string;
  draft_title: string | null;
  draft_body: string | null;
  draft_verdict: string | null;
  draft_rating?: number | null;
  draft_format: string | null;
  word_count: number | null;
  source_url: string;
  source_title: string | null;
  source_excerpt: string | null;
  lint_result?: LintResult | null;
  updated_at?: string | null;
  // Guide-format category override (§5, Nav & Content Overhaul, 2026-08-09)
  // — see the category-resolution comment in publishOneDraft. Undefined for
  // every other format.
  draft_category?: string | null;
  // Retailer source pipeline (2026-07-30) — present only for review-format
  // drafts sourced from scripts/reviews-source-refresh.mjs, undefined for
  // every other draft (RADAR news/opinion/guide, and legacy RADAR reviews).
  source_retailer?: SourceRetailer | null;
  source_price_inr?: number | null;
  source_stock_status?: 'in_stock' | 'out_of_stock' | null;
  source_checked_at?: string | null;
};

export type PublishOneDraftOptions = {
  /** Skip a fresh re-lint if a stored, passing lint_result is younger than this. Default 24h, matches publish-drafts.mjs's prior behavior. Pass 0 to always re-lint. */
  lintFreshnessMs?: number;
  /** Called once if lint fails, before throwing. Optional — omit in batch/generation contexts to avoid spamming alerts per-failure. */
  onLintFail?: (draftTitle: string, gateMessage: string) => Promise<void>;
  /** Called once after a successful publish, with the published path. Optional — only meaningful inside a Next.js Server Action request context. */
  onPublished?: (path: string) => void | Promise<void>;
};

export class LintFailedError extends Error {
  constructor(public readonly gateMessage: string) {
    super(gateMessage);
    this.name = 'LintFailedError';
  }
}

const DEFAULT_LINT_FRESHNESS_MS = 24 * 60 * 60 * 1000;

// Shared core, called by the cron (publish-drafts.mjs), the admin manual-publish
// button (actions.ts), and generate-approved-drafts.ts's news auto-publish path.
// Throws LintFailedError on a genuine lint failure (caller decides what that
// means for its own draft: failed_lint status, reject+delete, etc.) — never
// silently skips a draft.
/**
 * Round 11 (4 Oct 2026): for a 'both' review, which store has the shown price (the draft's
 * source_url is that store's product page) and the other store's price/stock, from store_prices.
 * Lookup failure -> {} (the price line then names neither store wrongly; see priceLineStores).
 */
async function bothStoresDetail(supabase: SupabaseClient, productUrl: string): Promise<Partial<RetailerReviewSourceFields>> {
  try {
    const { data: hit } = await supabase.from('store_prices').select('set_id, store_id').eq('product_url', productUrl).limit(1);
    const row = hit?.[0] as { set_id: string; store_id: string } | undefined;
    if (!row || (row.store_id !== 'toycra' && row.store_id !== 'mybrickhouse')) return {};
    const enabledStores = await requireEnabledStoreIdsFrom(supabase);
    if (!enabledStores.includes(row.store_id)) return {};
    const featured = row.store_id as 'toycra' | 'mybrickhouse';
    const other = featured === 'toycra' ? 'mybrickhouse' : 'toycra';
    const { data: o } = enabledStores.includes(other)
      ? await supabase.from('store_prices').select('price_inr, in_stock').eq('set_id', row.set_id).eq('store_id', other).limit(1)
      : { data: null };
    const op = o?.[0] as { price_inr: number | null; in_stock: boolean | null } | undefined;
    return { featured_store: featured, ...(op?.price_inr ? { other_price_inr: Number(op.price_inr), other_in_stock: op.in_stock !== false } : {}) };
  } catch {
    return {};
  }
}

/** A review with no retailer source is never published. The draft is left as it is. */
export class UnsourcedReviewRefused extends Error {
  constructor(public readonly draftId: string) {
    super(`review ${draftId} has no source_retailer; not published`);
    this.name = 'UnsourcedReviewRefused';
  }
}

export async function publishOneDraft(
  draft: PublishableDraft,
  supabase: SupabaseClient,
  options: PublishOneDraftOptions = {},
): Promise<{ path: string; slug: string; table: string; reviewVerdict: string | null; reviewSetNumber: string | null }> {
  if (!draft.draft_body) throw new Error('Draft has no generated body');
  if (draft.draft_format === 'review' && !draft.source_retailer) {
    console.warn(`[review-guard] refused to publish draft ${draft.id}: no source_retailer`);
    throw new UnsourcedReviewRefused(draft.id);
  }

  const freshnessMs = options.lintFreshnessMs ?? DEFAULT_LINT_FRESHNESS_MS;
  const storedFresh = freshnessMs > 0
    && draft.lint_result?.overallPass === true
    && draft.updated_at
    && (Date.now() - new Date(draft.updated_at).getTime()) < freshnessMs;

  const lint: LintResult = storedFresh
    ? draft.lint_result!
    : await lintDraft(
        {
          format:     draft.draft_format || 'news',
          body:       draft.draft_body || '',
          word_count: draft.word_count,
          verdict:    draft.draft_verdict,
          title:      draft.draft_title,
          source: {
            source_url:     draft.source_url,
            source_title:   draft.source_title,
            source_excerpt: draft.source_excerpt,
          },
        },
        { supabase },
      );

  if (lint.warnings.length > 0) console.warn('[publish lint]', lint.warnings.join(' | '));

  if (!lint.overallPass) {
    const gateMsg = summarizeFailReasons(lint);
    if (options.onLintFail) await options.onLintFail(draft.draft_title || draft.source_title || 'Untitled', gateMsg);
    throw new LintFailedError(gateMsg);
  }

  const format = draft.draft_format || 'news';
  const { table, path, category: defaultCategory } = resolveTarget(format);
  // Guide-format category comes from the topic backlog (queue-weekly-
  // guide.js writes pending_drafts.draft_category) — resolveTarget's fixed
  // 'Guide' alone would collapse every guide into a bucket that matches
  // none of /guides' 5 real filter chips (lego-101/Buying Guides/How-To/
  // Gift Guides/Value Picks, see §2). News/Opinion/Review never populate
  // this column, so they fall straight through to resolveTarget's fixed
  // category exactly as before -- unaffected by this.
  const category = draft.draft_category || defaultCategory;
  const title    = draft.draft_title || draft.source_title || 'Untitled';
  const baseSlug = generateSlug(title);

  // Issue #128, 2026-09-18: this loop only ever checked `table` (the format's
  // OWN target), so a review and a news_articles row could independently
  // land on the identical slug without either publish attempt ever seeing
  // the other table -- confirmed live: reviews/lego-the-endurance-10335-
  // worth-22899 and news/lego-the-endurance-10335-worth-22899 both served
  // real, self-canonicalizing 200s for the same set. /reviews/[slug] and
  // /news/[slug] don't literally clash as URLs (different prefixes), but an
  // identical slug string across them means two same-topic pages competing
  // for the same search real estate -- also checking the sibling table
  // forces a `-2`/`-3` suffix instead, a visible signal something's
  // duplicated rather than two clean, identically-slugged pages.
  const SIBLING_TABLES: Record<string, string> = { reviews: 'news_articles', news_articles: 'reviews' };
  const siblingTable = SIBLING_TABLES[table];

  let slug = baseSlug, attempt = 2;
  while (true) {
    const { data: existing } = await supabase.from(table).select('id').eq('slug', slug).maybeSingle();
    const { data: siblingExisting } = siblingTable
      ? await supabase.from(siblingTable).select('id').eq('slug', slug).maybeSingle()
      : { data: null };
    if (!existing && !siblingExisting) break;
    slug = `${baseSlug.slice(0, 57)}-${attempt++}`;
  }

  const heroImage = await resolveHeroImage(
    draft.source_url, draft.draft_title, draft.source_title, draft.draft_body, table, supabase,
  );

  const verdictUpper = (draft.draft_verdict || '').trim().toUpperCase() || null;
  const isRetailerSourcedReview = format === 'review' && !!draft.source_retailer;

  let rawBody: string;
  let retailerDisclaimerVariant: string | null = null;
  if (isRetailerSourcedReview) {
    if (verdictUpper === 'IMPORT ONLY' || !verdictUpper) {
      throw new Error(`[reviews-source] verdict "${draft.draft_verdict ?? 'none'}" is not valid for a retailer-sourced review — listing on ${draft.source_retailer} is the entry condition, IMPORT ONLY can never legitimately apply here`);
    }
    const spliced = spliceRetailerIndiaParagraph(draft.draft_body, verdictUpper, {
      source_retailer:     draft.source_retailer as SourceRetailer,
      source_price_inr:    draft.source_price_inr as number,
      source_stock_status: draft.source_stock_status as 'in_stock' | 'out_of_stock',
      source_checked_at:   draft.source_checked_at as string,
      ...(draft.source_retailer === 'both' ? await bothStoresDetail(supabase, draft.source_url as string) : {}),
    });
    rawBody = spliced.body;
    retailerDisclaimerVariant = spliced.disclaimerVariant;
  } else {
    rawBody = draft.draft_body
      .replace(/<!--\s*INDIA_PARAGRAPH\s*-->\n?/g, '')
      .replace(/<!--\s*\/INDIAN?_PARAGRAPH\s*-->\n?/g, '');  // /INDIAN_PARAGRAPH is a known model typo
    // A review with no store recorded skips the splice above, so nothing
    // ever added its standard closing line. Add it here for BUY NOW, WAIT and
    // AVOID. A body that already has the line is left alone. If its verdict
    // line can't be found exactly once, the review still publishes as before,
    // and the warning says so.
    if (format === 'review' && (verdictUpper === 'BUY NOW' || verdictUpper === 'WAIT' || verdictUpper === 'AVOID')) {
      const withLine = addUnlistedDisclaimerLine(rawBody, verdictUpper);
      if (withLine.status === 'added') rawBody = withLine.content;
      else if (withLine.status === 'no_verdict_line') console.warn(`[reviews] draft ${draft.id}: no single "Verdict: ${verdictUpper}." line, published without the standard line`);
    }
  }
  const cleanBody = prePublishAutoFix(rawBody, draft, slug);

  const cqsErr = cqsHardCheck(cleanBody);
  if (cqsErr) throw new Error(`[CQS REJECT] ${cqsErr}`);

  // Gate 10 (GEO-05b): auto-link the first mention of each distinct set
  // number to its /sets/[slug] page. Never blocks publish -- a mention
  // with no matching sets row is silently skipped (logged, not thrown).
  // Runs on cleanBody, not the excerpt -- excerptRaw below is derived from
  // cleanBody (pre-link) on purpose, so the meta description never shows
  // raw markdown link syntax.
  const { content: linkedBody, skipped: unresolvedSetMentions } = await linkFirstSetMentions(cleanBody, supabase);
  if (unresolvedSetMentions.length > 0) {
    console.log(`[Gate 10] ${unresolvedSetMentions.length} set mention(s) with no matching sets row, skipped: ${unresolvedSetMentions.join(', ')}`);
  }

  // Word-boundary truncation — the old hard .slice(0, 160) cut mid-word
  // ("…vehicle can p") in live meta descriptions (2026-07-02 audit).
  const excerptRaw = cleanBody.replace(/#{1,6}\s/g, '').replace(/\*+([^*]+)\*+/g, '$1').replace(/\s+/g, ' ').trim();
  const excerpt = excerptRaw.length <= 160
    ? excerptRaw
    : `${excerptRaw.slice(0, 156).replace(/\s+\S*$/, '')}…`;
  const now     = new Date().toISOString();
  assertPublishedAtNotFuture(now);

  // Review-format articles carry verdict + a matched set reference for
  // Review/Product JSON-LD (buildReviewSchema()) and, as of 2026-07-05, for
  // the dedicated `reviews` table itself (set_id, a uuid FK — distinct from
  // the set_number text column news_articles carries for the same purpose).
  let reviewVerdict: string | null = null, reviewSetNumber: string | null = null, reviewSetId: string | null = null;
  if (format === 'review') {
    reviewVerdict = verdictUpper;
    const candidates = extractSetNumberCandidates(cleanBody);
    if (candidates.length > 0) {
      const { data: matchedSet } = await supabase.from('sets').select('id, set_number').in('set_number', candidates).limit(1).maybeSingle();
      const matched = matchedSet as { id?: string; set_number?: string } | null;
      reviewSetNumber = matched?.set_number ?? null;
      reviewSetId     = matched?.id ?? null;
    }
  }

  // `reviews` has a distinct schema from news_articles/blog_posts/guides — no
  // `category` column, but `verdict` (NOT NULL), `rating`, and `set_id` (uuid,
  // not the text `set_number` the other tables use) that they don't have.
  const row = table === 'reviews'
    ? {
        title, slug, content: linkedBody, excerpt,
        published_at: now, seo_title: title, seo_description: excerpt,
        hero_image: heroImage,
        verdict: reviewVerdict,
        rating: draft.draft_rating ?? (reviewVerdict ? VERDICT_TO_RATING[reviewVerdict] ?? null : null),
        ...(reviewSetId ? { set_id: reviewSetId } : {}),
        ...(isRetailerSourcedReview ? {
          source_retailer:            draft.source_retailer,
          source_price_inr:           draft.source_price_inr,
          source_stock_status:        draft.source_stock_status,
          source_checked_at:          draft.source_checked_at,
          verdict_disclaimer_variant: retailerDisclaimerVariant,
        } : {}),
      }
    : {
        title, slug, content: linkedBody, category, excerpt,
        published_at: now, seo_title: title, seo_description: excerpt,
        hero_image: heroImage,
        // guides reads featured_image_url exclusively (see src/app/guides/
        // page.tsx and [slug]/page.tsx) -- hero_image exists on that table
        // too but nothing displays it. Writing both keeps them in sync,
        // same pattern the blog_posts->guides migration itself uses.
        // Harmless no-op column for news_articles (no featured_image_url
        // there to insert into).
        ...(table === 'guides' ? { featured_image_url: heroImage } : {}),
        ...(reviewVerdict ? { verdict: reviewVerdict } : {}),
        ...(reviewSetNumber ? { set_number: reviewSetNumber } : {}),
      };

  const { error: insertErr } = await supabase.from(table).insert(row);
  if (insertErr) {
    throw new PublishInsertError(table, insertErr.message, insertErr.code);
  }

  // Recrawl acceleration (replaces the dead Google sitemap ping): submit
  // this one new/updated article URL immediately. Never blocks publish --
  // submitToIndexNow() itself never throws, and any unexpected error here
  // is caught by publishOneDraft's own caller-level error handling like
  // any other post-insert step.
  await submitToIndexNow([`https://bricksofindia.com${path}/${slug}`]);

  const { error: markErr } = await supabase.from('pending_drafts').update({
    status: 'published', published_url: `${path}/${slug}`, published_at: now, lint_result: lint,
  }).eq('id', draft.id);
  if (markErr) {
    // Article already inserted — don't throw, but the draft row will be stale.
    console.error('[supabase-write] table=pending_drafts op=update(publishOneDraft) error:', markErr);
  }

  if (options.onPublished) await options.onPublished(path);

  return { path, slug, table, reviewVerdict, reviewSetNumber };
}
