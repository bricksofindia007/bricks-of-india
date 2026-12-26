"""
Feature flags for staged/experimental code that has been merged to main but
is not yet meant to be active. A plain dict, checked explicitly at the call
site -- not a comment, not a commit-message date, not a docstring promise.

Why this exists: commit 7fc986d ("Staged: ... VID-QP fixes (hold for
08-22) (#40)", merged 2026-08-16) added a shadow-mode diagnostic to
generate_quiet_panic_video.py's run_all_gates() gated only by a comment
("SHADOW MODE (2026-08-16)... hold for 08-22"). Comments are not enforced
by CI and go live on merge regardless of wording -- the very next scheduled
run (Monday 2026-08-17) crashed on it. See CLAUDE.md's "Staged/experimental
code" rule.

Usage:
    from config.feature_flags import FEATURE_FLAGS
    if FEATURE_FLAGS.get("some_flag", False):
        ...

Flags default False. Flipping one to True is a deliberate, reviewable,
one-line diff -- not a side effect of an unrelated merge.
"""

FEATURE_FLAGS = {
    # Accounts (wishlist, sign-in, legal pages). Off until the accounts launch. Mirrors
    # src/lib/feature-flags.ts (accountsEnabled); keep both in sync by hand. Added 17 Oct 2026.
    "accounts_enabled": False,
    # Review policy page structure (queue item 14, 22 Oct 2026). Mirrors src/lib/feature-flags.ts (reviewPolicyPage).
    "review_policy_page": True,
    # Data deletion and age-rule page structure (queue item 4, 22 Oct 2026). Mirrors src/lib/feature-flags.ts.
    "data_deletion_page": False,
    "age_rule_page": False,
    # Contact form: "Privacy request" tick sends to the privacy mailbox (23 Oct 2026). Mirrors src/lib/feature-flags.ts.
    "privacy_request_option": False,
    # VID-QP pre-TTS caption-length shadow-mode estimate (added 2026-08-16,
    # crashed 2026-08-17, shape bug fixed 2026-08-18 in
    # scripts/video/generate_quiet_panic_video.py's run_all_gates()).
    # Currently unused by that fix -- the shadow check itself always runs
    # and is always non-blocking by construction (see run_all_gates()'s
    # '_pre_tts_estimate' entry, which hardcodes 'pass': True regardless of
    # this flag). This flag is reserved for a future decision on whether to
    # promote the shadow check into a REAL blocking gate. Leave False until
    # that product decision is made explicitly.
    "qp_shadow_mode_estimate": False,

    # Cerebras fallback (VID-P4 engine.py, VID-QP quiet_panic_script_gen.py).
    # Added 2026-08-19: Cerebras has been payment-blocked (402 "Payment
    # required") since at least 2026-08-18 and Abhinav cannot add a payment
    # method to that account (see CLAUDE.md). Fallback order is now
    # Gemini -> Groq (free tier, 429 on limit rather than a permanent 402).
    # The Cerebras integration code is kept intact, not deleted, behind this
    # flag -- so it can be re-enabled with a one-line diff if billing is
    # ever resolved, without a rewrite. Leave False until Abhinav confirms
    # Cerebras billing is fixed.
    "cerebras_fallback_enabled": False,

    # VID-QP Groq fallback (quiet_panic_script_gen.py's _call_groq() --
    # VID-P4's own engine.py Groq fallback has its own separate flag pair
    # below, p4_groq_fallback_enabled/p4_groq_fallback_model, added in the
    # FINAL ARCHITECTURE PASS). Added 2026-08-22 (qwen rollout evidence
    # pass): Groq previously fired unconditionally the moment Gemini
    # failed, targeting the now-decommissioned llama-3.3-70b-versatile
    # (confirmed dead, live 404) -- effectively a silent no-op. Swapping to
    # a model that actually works (qwen/qwen3.6-27b, see the flag below)
    # behind the SAME unconditional call would put live qwen output into
    # production with zero review the moment this merges. This flag stops
    # that: Groq fallback is now skipped entirely (falls through to the
    # Cerebras check, or raises) until Abhinav explicitly enables it after
    # reviewing the rollout's evidence (5-set P4 comparison + QP voice
    # test).
    #
    # Flipped True 2026-08-22 (FINAL ARCHITECTURE PASS) per explicit
    # instruction, evidence reviewed.
    #
    # UPDATE 2026-09-17: the caveat originally written here (GROQ_API_KEY
    # not a real repo secret, flag a functional no-op) is stale and wrong
    # as of `gh secret list` run this session -- GROQ_API_KEY has been a
    # real repo secret since 2026-08-22. Real Groq calls have been firing
    # in production; they were failing on a dead model (qwen/qwen3.6-27b,
    # see the flag below), not a missing secret. Left uncorrected before
    # now, this caveat would have wrongly suggested the model swap below
    # doesn't matter in production -- it does.
    "qp_groq_fallback_enabled": True,

    # Which model quiet_panic_script_gen.py's _call_groq() targets, once
    # qp_groq_fallback_enabled above is True. qwen/qwen3.6-27b (chosen
    # 2026-08-22 over the dead llama-3.3-70b-versatile) was itself
    # decommissioned by 2026-09-17 (live 404, model_not_found, confirmed
    # via model_canary.py's real daily run three days straight) -- Groq
    # rotates its Preview-tier Qwen point releases without a formal
    # deprecations-page entry, unlike GA model removals. Moved to
    # openai/gpt-oss-120b, Groq's own repeated recommended replacement and
    # a GA production model, not Preview. reasoning_effort='low' required
    # for gpt-oss (different convention than qwen's 'none') -- see
    # _call_groq()'s docstring. Kept as its own flag value (not hardcoded
    # in _call_groq()) so a future model swap or rollback is a one-line
    # config change, not a code change.
    "qp_groq_fallback_model": "openai/gpt-oss-120b",

    # VID-P4 Groq fallback (engine.py's _try_groq()). Added 2026-08-22 as
    # part of the FINAL ARCHITECTURE PASS -- same reasoning as
    # qp_groq_fallback_enabled/qp_groq_fallback_model above, brought to
    # parity: _try_groq() previously fired unconditionally on Gemini
    # failure, targeting the dead llama-3.3-70b-versatile. Separate from
    # QP's flags because Phase A's evidence showed materially worse qwen
    # results against VID-P4's prompt (word-count overruns on 4/5 test
    # sets, bad price math on 2/5) -- P4 and QP must be independently
    # enable-able, not coupled to the same switch, so a decision on one
    # pipeline never silently drags the other along.
    #
    # Stays False (Phase 2 re-test, FINAL ARCHITECTURE PASS): re-ran the
    # same 5 real P4 candidates through the REAL self-correcting retry loop
    # this time (_word_count_retry_note()/GENERIC_RETRY_NOTE, 3 attempts
    # each, capped below production's MAX_GENERATION_ATTEMPTS=6 for test
    # cost) -- 0 of 5 converged to a full gate pass. Word counts trended
    # down with feedback (e.g. 198->136->136) but never landed inside
    # 90-110 within 3 attempts, and new failure modes appeared on later
    # attempts (a hallucinated, nonexistent set number "1919" on one
    # candidate's first draw). Per the explicit instruction governing this
    # decision: enable only if the re-test showed real improvement: it did
    # not. Leave False until P4-specific prompt/model iteration produces
    # real evidence of convergence.
    # Model string updated 2026-09-17 alongside qp_groq_fallback_model
    # (qwen/qwen3.6-27b decommissioned -> openai/gpt-oss-120b) purely so no
    # production code path references a dead model, even a disabled one --
    # this does NOT address the content-quality gap (word-count overruns,
    # bad price math) documented above that's the actual reason this stays
    # False. Re-enabling still requires new P4-specific evidence against
    # whichever model is configured here, not just a live-model check.
    "p4_groq_fallback_enabled": False,
    "p4_groq_fallback_model": "openai/gpt-oss-120b",

    # Daily AI caps (owner decision, 24 Oct). On: Gemini, Groq and Cerebras calls are counted per UTC day and refused at the
    # stop line; warn and stop mails come from the job that runs every three hours. Mirrored in src/lib/feature-flags.ts; keep in sync.
    "ai_spend_guard_pilot": True,
    # My Collection (Bundle 2). Hearts on set cards and set pages; the My Collection page
    # itself. Both off until the launch. Mirrored in src/lib/feature-flags.ts; keep in sync.
    "my_collection_hearts": True,
    "my_collection_page": True,
    "my_collection_figures": False,
    # Link tags for YouTube and Instagram links (placements list, 23 Oct 2026). Off: the tags send
    # nothing; the links are unchanged. Mirrored in src/lib/feature-flags.ts; keep in sync.
    "key_events": True,
    # Sign-in by email code (owner Option A, 23 Oct 2026). Off: no code is issued, counted or sent.
    # Mirrored in src/lib/feature-flags.ts; keep in sync.
    "sign_in_by_email": False,
    # Share control on Lab tools and Minifig HQ (share plan, 23 Oct 2026). Off: no control, nothing sent.
    # Mirrored in src/lib/feature-flags.ts (shareEnabled); keep both in sync by hand.
    "share_enabled": True,
    # Guest wishlist view at /wishlist (order 1560). Off: not found. Mirrored in src/lib/feature-flags.ts (guestWishlistPage); keep in sync.
    "guest_wishlist_page": True,
    # Human check (Turnstile) on the admin sign-in form. Off. Mirrored in src/lib/feature-flags.ts (adminTurnstile); keep in sync.
    "admin_turnstile": False,
    # Theme pages with no priced set: noindex, follow, left out of the sitemap (25 Oct 2026). Off: unchanged.
    # Mirrored in src/lib/feature-flags.ts (thinThemeNoindex); keep in sync.
    "thin_theme_noindex": False,
    # Owner-only daily visit totals (order 0050, issue 822). Off: owner page is 404 and nothing is written.
    # Never shown publicly. Mirrored in src/lib/feature-flags.ts (visitorCounter); keep in sync.
    "visitor_counter": False,
    # One switch for "unpriced sets hidden from search" (orders 0840, 0870): the sitemap lists only sets with a store price,
    # and set pages without a price are noindex. Off = the live site. Mirrored in src/lib/feature-flags.ts (unpricedSetsHidden).
    "unpriced_sets_hidden": True,
    # The share card image (wishlist and collection, option A). Off until the owner has seen it on staging. Off = no card.
    # Mirrored in src/lib/feature-flags.ts (shareCardImage); keep in sync.
    "share_card_image": True,
    # Brick-Mas Bash page (D-2026-12-20-05): /brickmas-bash is live and listed in the sitemap while on; not found and left out when off.
    # Mirrored in src/lib/feature-flags.ts (brickmasBashPage); keep in sync.
    "brickmas_bash_page": True,
    # The Brick Stories section (/brick-stories). Off = not found, no menu or footer link, not in the sitemap.
    # Mirrored in src/lib/feature-flags.ts (brickStories); keep in sync.
    "brick_stories": True,
    # "Today in LEGO India" homepage strip (release 6, D-2026-12-18-01). Off: no strip. Mirrored in src/lib/feature-flags.ts (todayStripHomepage); keep in sync.
    "today_strip_homepage": True,
    # The two duplicate-review redirects are switched in config/review-redirect-switch.json (next.config.mjs reads it).
}
