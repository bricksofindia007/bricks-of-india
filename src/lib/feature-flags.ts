/**
 * TypeScript mirror of config/feature_flags.py -- see that file's docstring
 * for the full rationale (commit 7fc986d incident, 2026-08-16/17). Kept as
 * a separate file rather than a shared JSON config to avoid adding a
 * cross-language build/import dependency for a two-flag object; keep the
 * two files' values in sync by hand when either changes.
 *
 * Usage:
 *   import { FEATURE_FLAGS } from '@/lib/feature-flags';
 *   if (FEATURE_FLAGS.cerebrasFallbackEnabled) { ... }
 */

export const FEATURE_FLAGS = {
  // "Lowest in 90 days" on a shop's price (src/lib/lowest-90.ts). Off: not shown anywhere. Added 25 Dec 2026.
  lowestIn90Days: false,
  // Short links /v/<n> and /q/<n> (video captions): on, they go to the set page with the UTM tags. Off (an emergency brake only):
  // both send the visitor to the home page with the same tags and do no lookup. A click writes no row either way. Added 25 Dec 2026.
  shortLinksEnabled: true,

  // Accounts (wishlist, sign-in, legal pages). Off until the accounts launch; the legal pages
  // and footer links stay hidden while this is false. Mirrors config/feature_flags.py
  // ("accounts_enabled"); keep both in sync by hand. Added 17 Oct 2026.
  accountsEnabled: false,

  // Cerebras fallback (article pipeline's generate-with-failover.ts; see
  // also config/feature_flags.py's 'cerebras_fallback_enabled' for the
  // Python-side video pipelines). Added 2026-08-19: Cerebras has been
  // payment-blocked (402 "Payment required") since at least 2026-08-18 and
  // Abhinav cannot add a payment method to that account. Fallback order is
  // now Gemini -> Groq (free tier, 429 on limit rather than a permanent
  // 402). The Cerebras integration code is kept intact, not deleted,
  // behind this flag -- so it can be re-enabled with a one-line diff if
  // billing is ever resolved. Leave false until Abhinav confirms Cerebras
  // billing is fixed.
  cerebrasFallbackEnabled: false,

  // Article-pipeline Groq fallback (groq.ts / generate-with-failover.ts).
  // Added 2026-08-22 (qwen rollout evidence pass): Groq previously fired
  // unconditionally whenever Gemini failed and a Groq key was configured,
  // targeting the now-decommissioned llama-3.3-70b-versatile (confirmed
  // dead, live 404) -- meaning every retryable Gemini failure fell through
  // to a Groq call that always 404'd, then (since cerebrasFallbackEnabled
  // is also false) threw BothProvidersFailedError, which per the 2026-06-28
  // recycle policy gets the draft DELETED, not retried. Swapping to a
  // working model behind the SAME unconditional call would put live qwen
  // output into production with zero review the moment this merges. This
  // flag stops that: Groq fallback is skipped entirely until Abhinav
  // explicitly enables it after reviewing the rollout's evidence (real TPM
  // probe + 3-sample sanity check against src/lib/hard-rules.ts).
  //
  // Flipped true 2026-08-22 (FINAL ARCHITECTURE PASS) per explicit
  // instruction, evidence reviewed -- this also restores a working
  // fallback for the silent-delete bug described above. IMPORTANT CAVEAT,
  // confirmed live via `gh secret list`: GROQ_API_KEY is NOT currently a
  // GitHub repo secret -- it only exists in a local scripts/test/.env
  // (explicitly marked "local/test credential only" when first provided).
  // Flipping this flag is therefore currently a functional no-op in
  // production: GroqProvider's fetch will still be attempted, but every
  // real scheduled workflow run has an empty apiKey, so Groq will 401
  // immediately and generateWithFailover() falls through to
  // BothProvidersFailedError exactly as before. Real Groq calls (and the
  // silent-delete fix) will not take effect until Abhinav adds
  // GROQ_API_KEY as an actual repo secret -- deliberately not done here,
  // per the earlier explicit instruction not to add it without a
  // dedicated decision. scripts/canary/model_canary.py's daily run
  // reports this exact condition ("SECRET NOT CONFIGURED") until resolved.
  articleGroqFallbackEnabled: true,

  // Which model groq.ts's GroqProvider targets, once
  // articleGroqFallbackEnabled above is true. Swapped 2026-09-17: qwen/
  // qwen3.6-27b (chosen 2026-08-22) was itself decommissioned without a
  // formal deprecations-page entry -- Groq rotates its Preview-tier Qwen
  // point releases (3-32b -> 3.6-27b -> 3.8-27b) without the same notice
  // as GA models, so pinning to one is exactly what killed this fallback
  // twice now (first llama-3.3-70b-versatile, then qwen3.6-27b). Moved to
  // openai/gpt-oss-120b -- Groq's own recommended replacement for BOTH
  // prior deprecations (console.groq.com/docs/deprecations) and a GA
  // production model, not Preview. Confirmed live via a real Groq API
  // call before this change shipped (model_canary.py workflow_dispatch
  // run, not just docs). Kept as its own flag value, not hardcoded in
  // groq.ts, so a future model swap or rollback is a one-line config
  // change.
  articleGroqFallbackModel: 'openai/gpt-oss-120b',

  // Gate 14 review fact check (#398). false = SHADOW: new review drafts get
  // their catalogue facts resolved and Gate 14 findings logged
  // ("[gate14] shadow"), with nothing else changing. true = step 1d
  // (Abhinav's enable decision):
  //   - facts are injected into the prompt;
  //   - findings join the Gates 11-13 regeneration;
  //   - a draft still failing is rejected, or held if every finding is
  //     "unverifiable";
  //   - a looked-up piece count is written back to a sets row whose pieces is 0.
  // ENABLED 2 Oct 2026 (chat, round 8): hold-for-review mode, never discard
  // (scripts/generate-approved-drafts.ts holds a Gate-14-only failure).
  gate14ReviewEnforce: true,

  // Round 11 (4 Oct 2026, chat): Gate 14 also checks NEWS drafts. gate14News = resolve facts and
  // log findings; gate14NewsEnforce = same hold-for-review mode as reviews (a draft whose only
  // failing gate is Gate 14 goes back to /admin/pending; never discarded). A news draft without a
  // catalogued set runs only the rules that need no facts (foreign/estimate prices, narrated source).
  gate14News: true,
  gate14NewsEnforce: true,

  // P10 item 4: gift-with-purchase sets no Indian store lists get a "no price, not sold
  // separately" price context in EVERY format's prompt (news too), instead of the
  // "USD x 1.35" estimate that turned spend thresholds into invented import prices.
  // ON 29 Sep 2026 (P11 item 2, Abhinav, Tier 2): this is the cause of invented import prices.
  gwpNoPriceContext: true,
  // Daily AI caps (decided by the owner, 24 Oct; on from the release that carries it). Gemini, Groq and Cerebras calls are
  // counted per UTC day and refused at the stop line; the warn and stop mails come from the hourly job (ai-day-alert).
  aiSpendGuardPilot: true,

  // My Collection (Bundle 2): hearts on set cards and set pages, and the My Collection page.
  // Both off until launch. Mirrored in config/feature_flags.py; keep in sync.
  myCollectionHearts: true,
  myCollectionPage: true,
  // "Today in LEGO India" homepage strip (release 6, D-2026-12-18-01). Off: shown only when switched on.
  todayStripHomepage: true,
  // The Minifigures tab on My Collection. Off at launch (owner decision D-2026-10-29-04: sets only). The code is kept.
  myCollectionFigures: false,

  // Link tags for YouTube and Instagram links (placements list, 23 Oct 2026). On (release 4, owner 29 Nov 2026): the tags send click_youtube and click_instagram;
  // the links are unchanged. Mirrored in config/feature_flags.py; keep in sync.
  keyEvents: true,

  // Sign-in by email code (owner Option A, 23 Oct 2026). Off: no code is issued, counted or sent.
  // Mirrored in config/feature_flags.py; keep in sync.
  signInByEmail: false,

  // Review policy page (queue item 14; wording approved by the owner, D-2026-12-22-15). On: the page is indexed and in the sitemap.
  // Mirrored in config/feature_flags.py; keep in sync.
  reviewPolicyPage: true,

  // Data deletion and age-rule page structure (queue item 4, 22 Oct 2026). Off: the routes are 404. Flow, copy and
  // wording wait for the accounts launch (H2), owner review and Chat. Mirrored in config/feature_flags.py; keep in sync.
  dataDeletionPage: false,
  ageRulePage: false,

  // Contact form: "Privacy request" tick sends the message to the privacy mailbox (23 Oct 2026). Off: the tick is not shown
  // and every message goes to the general address. Mirrored in config/feature_flags.py; keep in sync.
  privacyRequestOption: false,
  // Share control on Lab tools and Minifig HQ (share plan, 23 Oct 2026). Off: no control is shown and nothing is sent.
  // Mirrored in config/feature_flags.py (share_enabled); keep both in sync by hand.
  shareEnabled: true,
  // Guest wishlist view at /wishlist (order 1560). Off: the page is not found and the guest view's price read is not served.
  // Shows the sets the visitor hearted in this browser only; no account, nothing stored on our side. Mirrored in config/feature_flags.py (guest_wishlist_page); keep in sync.
  guestWishlistPage: true,

  // Human check (Turnstile) on the admin sign-in form (owner, 24 Oct 2026). Off: no widget, no check. Mirrored in config/feature_flags.py (admin_turnstile); keep in sync.
  adminTurnstile: false,

  // Theme pages with no priced set: noindex, follow, and left out of the sitemap (25 Oct 2026, order 1142). Off: every
  // theme page is unchanged. Mirrored in config/feature_flags.py (thin_theme_noindex); keep in sync.
  thinThemeNoindex: false,

  // Owner-only daily visit totals (order 0050, issue 822). Off: the owner page is a 404 and nothing is written.
  // Never shown publicly. Mirrored in config/feature_flags.py (visitor_counter); keep in sync.
  visitorCounter: false,
  // One switch for "unpriced sets hidden from search" (orders 0840, 0870): the sitemap lists only sets with a store price,
  // and set pages without a price are noindex. Off = the live site. Mirrored in config/feature_flags.py (unpriced_sets_hidden).
  unpricedSetsHidden: true,
  // The share card image (wishlist and collection, option A). Off until the owner has seen it on staging. Off = no card.
  // Mirrored in config/feature_flags.py (share_card_image); keep in sync.
  shareCardImage: true,
  // The set card on the set page, through the share control (replaces the single WhatsApp button there when on). Off until the owner says. Added 25 Dec 2026.
  setShareCard: false,
  // The Brick-Mas Bash page (/brickmas-bash, lego.in's 23 to 27 Dec sale, real prices only; D-2026-12-20-05). Off = the route
  // is not found and it is left out of the sitemap. Built behind this switch; the owner approved the copy in staging (D-2026-12-20-10).
  brickmasBashPage: true,
  // The Brick Stories section (/brick-stories). Off = not found, no menu or footer link, not in the sitemap.
  // Mirrored in config/feature_flags.py (brick_stories); keep in sync.
  brickStories: true,
} as const;
