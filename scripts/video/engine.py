#!/usr/bin/env python3
"""
VID-P4 — Daily video pipeline engine.

Sandwich video: operator's recorded intro clip + AI middle (Ken Burns over
product images + Gemini script read by an ElevenLabs voice clone) +
operator's recorded outro. Daily, manual upload to IG Reels + YT Shorts.

Usage:
  python engine.py --suggest                 # show top 3 candidates
  python engine.py --pick 1                  # generate + assemble candidate #1
  python engine.py --pick 1 --no-tts         # dry run: silent placeholder audio, no ElevenLabs call
  python engine.py --url <product_url>       # manual override instead of --pick
  python engine.py --posted <video_posts.id> ig|yt|both   # mark posted
"""

from __future__ import annotations

import argparse
import io
import json
import math
import os
import random
import sys
sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parents[1] / "lib"))
from ai_guard import AiLimitError, gemini_generate, run_budget  # noqa: E402  (safety limits on every Gemini call)
import time
import unicodedata
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import NamedTuple

import numpy as np
import requests
from dotenv import load_dotenv

from secrets_util import get_secret

# config/feature_flags.py lives at repo root (this file is at
# <root>/scripts/video/), not on sys.path when this script runs with
# working-directory: scripts/video (see video-generate-daily.yml).
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from config.feature_flags import FEATURE_FLAGS  # noqa: E402
from config.quota_guard import QuotaBlockedError  # noqa: E402  (FP6.4)

load_dotenv()

# moviepy 1.x calls PIL.Image.ANTIALIAS, removed in Pillow >=10. Verified
# live 2026-07-05: moviepy 1.0.3 + Pillow 10.3.0 raises
# `AttributeError: module 'PIL.Image' has no attribute 'ANTIALIAS'` on any
# .resize() call without this patch. LANCZOS is the same algorithm under the
# old name (Pillow renamed it in 9.1, removed the alias in 10.0).
from PIL import Image, ImageEnhance, ImageFilter
if not hasattr(Image, "ANTIALIAS"):
    Image.ANTIALIAS = Image.LANCZOS

from moviepy.editor import (  # noqa: E402
    AudioFileClip,
    ImageClip,
    VideoClip,
    VideoFileClip,
    concatenate_videoclips,
)

from supabase import create_client  # noqa: E402

import gates  # noqa: E402
import script_captions  # noqa: E402  (subtitles from the script text; F-N36)
import prompts  # noqa: E402
from price_baseline import pick_baselines  # noqa: E402  (#383)

BASE_DIR = Path(__file__).parent
MASTER_ASSETS = BASE_DIR / "master_assets"
TEMP_DOWNLOAD = BASE_DIR / "temp_download"
OUTPUT_DIR = BASE_DIR / "output"
for d in (MASTER_ASSETS, TEMP_DOWNLOAD, OUTPUT_DIR):
    d.mkdir(exist_ok=True)

# MyBrickHouse is the source for RETAIL DATA -- price, title, availability
# -- with Toycra as fallback, joined by set number. NEVER used for images
# as of 2026-07-06 (see below): retailer photos kept producing composite/
# lifestyle/off-center shots the classifiers had to work increasingly hard
# to filter out.
MBH_URL = "https://lego.mybrickhouse.com/collections/lego-sets/products.json"
MBH_DOMAIN = "lego.mybrickhouse.com"
TOYCRA_URL = "https://www.toycra.com/collections/lego/products.json"
TOYCRA_DOMAIN = "www.toycra.com"

_toycra_products_cache: list[dict] | None = None


def get_toycra_products() -> list[dict]:
    global _toycra_products_cache
    if _toycra_products_cache is None:
        _toycra_products_cache = fetch_shopify_products(TOYCRA_URL)
    return _toycra_products_cache


def find_toycra_fallback(set_number: str | None) -> dict | None:
    """Retail-data fallback only (price/title/availability) -- same set on
    Toycra, matched by set number only (never fuzzy title matching)."""
    if not set_number:
        return None
    for p in get_toycra_products():
        if extract_set_number(p.get("title"), p.get("handle")) == set_number:
            return p
    return None


# Images: 2026-07-06 (operator directive, corrected same day after live
# verification) -- Brickset API getAdditionalImages PRIMARY, Rebrickable
# single main image FALLBACK. This matches social-automation/scraper.py's
# actual, production-proven pattern exactly (same call sequence, same
# endpoints) -- NOT the initially-assumed "LEGO.com primary" spec, which
# was verified live to 403 on both the coming-soon page and a product page
# (Cloudflare-protected, matching that file's own documented reasoning).
# Reused directly rather than reimplemented.
def brickset_gallery_images(set_number: str) -> list[str]:
    brickset_key = get_secret("BRICKSET_API_KEY")
    if not brickset_key:
        return []
    try:
        r = requests.get(
            "https://brickset.com/api/v3.asmx/getSets",
            params={
                "apiKey": brickset_key,
                "userHash": "",
                "params": json.dumps({"setNumber": f"{set_number}-1", "pageSize": 1}),
            },
            timeout=15,
        )
        if r.status_code != 200:
            return []
        found = r.json().get("sets", [])
        if not found:
            return []
        set_id = found[0].get("setID")
        main_img = (found[0].get("image") or {}).get("imageURL", "")
    except Exception as e:
        print(f"WARN: Brickset getSets lookup failed for {set_number}: {e}", file=sys.stderr)
        return []
    if not set_id:
        return []

    images: list[str] = []
    try:
        r2 = requests.get(
            "https://brickset.com/api/v3.asmx/getAdditionalImages",
            params={"apiKey": brickset_key, "setID": set_id},
            timeout=15,
        )
        if r2.status_code == 200:
            for item in r2.json().get("additionalImages", []):
                url = item.get("imageURL", "")
                if url:
                    images.append(url)
    except Exception as e:
        print(f"WARN: Brickset getAdditionalImages failed for {set_number}: {e}", file=sys.stderr)

    if main_img and main_img not in images:
        images = [main_img] + images
    return images


def rebrickable_main_image(set_number: str) -> str | None:
    rb_key = get_secret("REBRICKABLE_API_KEY")
    if not rb_key:
        return None
    try:
        r = requests.get(
            f"https://rebrickable.com/api/v3/lego/sets/{set_number}-1/",
            headers={"Authorization": f"key {rb_key}"},
            timeout=15,
        )
        if r.status_code == 200:
            return r.json().get("set_img_url")
    except Exception as e:
        print(f"WARN: Rebrickable lookup failed for {set_number}: {e}", file=sys.stderr)
    return None

TARGET_W, TARGET_H = 1080, 1920
KEN_BURNS_ZOOM = 0.04
FPS = 30

GEMINI_MIN_GAP_S = 4.0
GEMINI_MAX_GAP_S = 6.0
_last_gemini_call_at = 0.0

# Recomputed 2026-07-05 from real ElevenLabs rate + observed chars/word ratio
# -- see commit for the fix that introduced this. Do not reset without
# recomputing.
#
# Rate: eleven_flash_v2_5 costs 0.5 credits/char (confirmed against
# ElevenLabs' own pricing docs -- Flash/Turbo models get the discounted
# 0.5x rate, vs 1 credit/char for Multilingual v2).
# Observed chars/word this session (two real gate-passing scripts, before
# this fix): 827 chars / 131 words = 6.31 chars/word; 810 chars / 128 words
# = 6.33 chars/word. Using 6.5 chars/word (above both real samples) at
# G1's 135-word ceiling: 135 * 6.5 = 877.5 chars, +15% safety margin for
# word-length variance on scripts not yet seen = 1009 -> round to 1000.
# Cost check, worst case (every script hits exactly 1000 chars, 30
# scripts/month = one per day): 1000 * 0.5 credits/char = 500 credits/script
# * 30 = 15,000 credits/month, vs the Starter plan's 30,000 credits/month
# allowance -- 50% utilization, 2x headroom even in the absolute worst case.
# (Old 800-char guard was never derived from this arithmetic -- it was a
# guess, and it collided with G1's own 105-135 word range: two real scripts
# this session passed G1 cleanly at 131 and 128 words and still got refused
# at the char guard, which is the bug this recompute fixes.)
ELEVENLABS_MAX_SCRIPT_CHARS = 1000

# Voice config -- operator-confirmed 2026-07-06 after a real A/B/C listening
# test (Test A: default settings: eleven_flash_v2_5, default similarity;
# Test B: eleven_flash_v2_5, similarity_boost 0.9; Test C:
# eleven_multilingual_v2, similarity_boost 0.85, bills at 2x Flash's rate).
# Test B won. Standing default for ALL TTS calls, not a one-off setting.
#
# Bug found 2026-07-06: the Minas Tirith render (the render this A/B/C test
# was validated against) actually ran BEFORE this lock landed in code --
# that call had no voice_settings at all, so it used whatever ElevenLabs'
# per-voice dashboard default happened to be. Confirmed (operator, via the
# ElevenLabs dashboard) that account's similarity_boost default is currently
# 90% -- meaning the render that "confirmed" Test B matched it by pure
# timing coincidence, not because the code enforced it. All 5 fields
# VoiceSettings supports (confirmed against the installed SDK's
# elevenlabs.types.voice_settings.VoiceSettings Pydantic model, cross-
# checked against ElevenLabs' own current API docs for documented defaults)
# are now set explicitly here so nothing is ever left to an account-level
# default that can drift silently with no record in this repo.
# Documented API defaults for reference: stability=0.5, similarity_boost=0.75,
# style=0, use_speaker_boost=true, speed=1.0 -- we deliberately override only
# similarity_boost (0.9, the Test B result); the rest match the platform
# default but are pinned explicitly rather than omitted, including speed
# (not previously set at all, same silent-drift risk as similarity_boost was).
TTS_MODEL_ID = "eleven_flash_v2_5"
TTS_VOICE_SETTINGS = {
    "stability": 0.5,
    "similarity_boost": 0.9,
    "use_speaker_boost": True,
    "style": 0.0,
    "speed": 1.0,
}


# ── Env / clients ─────────────────────────────────────────────────────────────

def get_supabase():
    url = get_secret("SUPABASE_URL")
    key = get_secret("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        print("ERROR: SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set in .env", file=sys.stderr)
        sys.exit(1)
    return create_client(url, key)


MASTER_ASSETS_BUCKET = "video-master-assets"


def download_master_assets_if_missing(sb) -> None:
    """
    A fresh GitHub Actions checkout never has master_assets/*.mp4 -- they're
    gitignored (the operator's actual face/voice recordings, not repo
    content). Downloads them from a private Supabase Storage bucket
    (uploaded once, out of band) if not already present locally. No-op on a
    local dev machine that already has the real files.
    """
    for filename in ("intro_hook.mp4", "outro_signoff.mp4"):
        local_path = MASTER_ASSETS / filename
        if local_path.exists():
            continue
        print(f"{local_path} missing -- downloading from {MASTER_ASSETS_BUCKET}...")
        data = sb.storage.from_(MASTER_ASSETS_BUCKET).download(filename)
        local_path.write_bytes(data)
        print(f"Downloaded {filename} ({len(data)} bytes)")


def _download_master_assets_or_notify(sb, candidate_title: str | None) -> None:
    """Issue #98 fix (2026-08-30): download_master_assets_if_missing() has
    zero error handling around its Storage .download() call, and neither
    real call site (main()'s --cloud-generate branch, rerender_video_post())
    wrapped it either -- a genuine failure (network error, bucket permission
    change, missing object) propagated as an uncaught traceback: a crash,
    not even a clean sys.exit(1), and completely invisible to the notifier.

    assemble_video()'s own missing-assets guard is deliberately NOT the fix
    target: by the time either call site reaches assemble_video(), this
    function has already run and either succeeded (files exist) or raised --
    that guard is effectively unreachable through the real failure mode and
    stays untouched. download_master_assets_if_missing() itself has `sb` but
    no story/candidate context to build a useful notification from, so the
    wrapping happens here, one level up, where each call site's own context
    (or lack of it -- main()'s branch calls this before a candidate is even
    selected) is available.
    """
    try:
        download_master_assets_if_missing(sb)
    except Exception as e:
        print(f"ERROR: failed to download master assets: {e}", file=sys.stderr)
        try:
            import notifier as notifier_mod
            notifier_mod.send_skip_notification(
                reason=f"Could not download master assets (intro/outro clips) from Supabase Storage -- {e}",
                candidate_title=candidate_title,
                gate_failures=None,
            )
        except Exception as exc:
            print(f"WARN: failed to send skip notification for master-asset download failure: {exc}", file=sys.stderr)
        sys.exit(1)


# ── STEP 3: candidate selection ────────────────────────────────────────────────

import re  # noqa: E402

_SET_NUMBER_RE = re.compile(r"(?<!\d)(\d{4,6})(?!\d)")


def extract_set_number_candidates(title: str | None, handle: str | None) -> list[str]:
    """Returns ALL plausible 4-6 digit candidates, in order found (handle
    first, then title) -- does not pick one. A bare digit regex can match
    incidental numbers that aren't set numbers at all (real bug, 2026-07-06:
    "Star Trek: U.S.S. Enterprise NCC-1701-D... 10356" matched both '1701'
    -- the ship's fictional registry number -- and '10356' -- the real
    LEGO set). Confidence-checked disambiguation happens in
    resolve_catalog_match(), which needs the full candidate list, not just
    the first regex hit."""
    from_handle = _SET_NUMBER_RE.findall(handle or "")
    from_title = _SET_NUMBER_RE.findall(title or "")
    seen = []
    for n in from_handle + from_title:
        if n not in seen:
            seen.append(n)
    return seen


def extract_set_number(title: str | None, handle: str | None) -> str | None:
    """Same 4-6 digit convention as scripts/scrape-now.mjs::extractSetNumber
    (verified 2026-07-05 against a real catalog set, 853653, a 6-digit
    number -- the brief said 4-5 digits, but that would miss real sets).

    Best-guess only (first candidate found) -- used for Brickset image
    lookup and DB tracking, where an occasional wrong guess is lower-stakes
    (caught by the studio/lifestyle/composite classifier and operator QC
    review). Catalog fact enrichment (pieces/theme) must NEVER use this
    unvalidated guess -- see resolve_catalog_match()."""
    candidates = extract_set_number_candidates(title, handle)
    return candidates[0] if candidates else None


# Generic words that appear in almost every LEGO product title/name and
# carry no identifying signal -- excluded from the title-vs-catalog-name
# overlap check below.
_GENERIC_TITLE_WORDS = {
    "lego", "icons", "building", "kit", "set", "sets", "for", "adults",
    "pieces", "gift", "collectible", "model", "the", "and", "of", "a",
    "an", "in", "with", "to", "r",
}


def _meaningful_words(text: str) -> set[str]:
    # Accent-fold before the ASCII-only regex -- found 2026-08-22 via a
    # broader retailer audit: catalog name "French Café" vs retailer title
    # "French Cafe" shared zero meaningful words without this, since
    # [a-z0-9]+ can't match "é" at all (the regex just silently drops it,
    # leaving "caf" instead of "cafe"). NFKD decomposes "é" into "e" +a
    # combining accent mark; stripping combining marks (unicode category
    # Mn) leaves plain "e" for comparison, without touching how the
    # ORIGINAL text is displayed anywhere else -- this function only ever
    # feeds the overlap set, never a stored/displayed string.
    folded = unicodedata.normalize("NFKD", text)
    folded = "".join(c for c in folded if not unicodedata.combining(c))
    words = re.findall(r"[a-z0-9]+", folded.lower())
    return {w for w in words if w not in _GENERIC_TITLE_WORDS and len(w) > 1}


def resolve_catalog_match(sb, title: str, candidates: list[str]) -> tuple[str | None, str | None, int | None, str | None]:
    """Cross-checks each candidate set-number against our catalog, requiring
    real keyword overlap between the candidate's title and the catalog's
    own name for that set -- not just a numeric coincidence.

    Verified against the real bug case: candidate '1701' matches catalog
    set 1701 = "Basic Building Set Trial Size" (theme "Basic") -- zero
    meaningful overlap with "Star Trek: U.S.S. Enterprise NCC-1701-D".
    Candidate '10356' matches catalog set 10356 = "Star Trek: U.S.S.
    Enterprise NCC-1701-D" (theme "Icons") -- near-total overlap. Theme
    alone isn't the discriminator here -- LEGO's own "Icons" theme is a
    broad, legitimate umbrella for exactly this kind of adult licensed set
    (also covers Minas Tirith, the Eiffel Tower, etc. this session) -- the
    catalog NAME field is the reliable signal, not theme.

    Returns (None, None, None, None) if no candidate validates -- the
    caller must not fall back to an unconfirmed guess for set_number,
    title, pieces, or theme (see 2026-08-22 title/set_number mismatch
    incident, stories #40/#46: silently trusting an unconfirmed
    set_number_candidates[0] guess is exactly what let a title for one
    physical set reach production paired with the set_number/price/URL of
    a completely different one -- see get_candidates()'s caller).

    2026-08-22: now also returns the catalog's own `name`, so a confirmed
    match's title comes from ONE source of truth (this function) rather
    than being carried as an independently-set string from
    build_candidate() onward.

    2026-08-22, same day, second fix: making a failed match REJECT the
    candidate outright (get_candidates()'s caller) turned this function's
    fixed ">= 2 words" threshold into a real regression, not just caught in
    review -- it went live (PR #45) and was only caught by a live full-pool
    scan afterward. The threshold was calibrated for its ORIGINAL, softer
    consequence (skip pieces/theme enrichment, still use the candidate) and
    was never re-examined against the new, harder consequence (drop the
    candidate entirely). It fails systematically whenever either side has
    only 1 meaningful word after stopword filtering -- structurally
    impossible to reach 2-word overlap even for a correct match. Confirmed
    live: catalog name "Grond" (set 40893) vs retailer title "LEGO Icons
    The Lord of the Rings: Grond Decor Model 40893" -- 1-word overlap
    ("grond"), a real match, rejected. Same pattern for "The Darksaber"
    (40917), "Flower Wall" (11503) vs "LEGO Botanicals Flower", "Douglas
    DC-3 PAN AM Airliner" (11378) vs the terse-but-legitimate retailer
    title "LEGO Icons Douglas" (terse titles are explicitly fine per this
    ticket's own Section 0 -- "LEGO Icons Ford" for "Ford Model T" is not a
    mismatch, just terse) -- 54 of 454 real MyBrickHouse candidates
    rejected in one live scan, most on inspection genuinely correct
    matches caught by this exact edge case, not real mismatches.

    Fixed: required overlap is now min(2, the SMALLER side's word count) --
    a 1-meaningful-word catalog name or title only ever needs that 1 word
    to be present (still a real, specific signal: "grond"/"darksaber" are
    not generic), while both-sides-2+-words candidates keep the original
    >=2 threshold that guards against the real "1701" numeric-coincidence
    case (catalog name "Basic Building Set Trial Size" has 3 meaningful
    words, well above 1, so that guard is unaffected). A 0-meaningful-word
    side never confirms -- there's no real signal to require at all in
    that case, unlike the 1-word case.

    Re-verified against both the original false-positive guard case and
    the real #40/#46 mismatch cases after this second fix -- see the PR
    that ships it for the live re-run.
    """
    title_words = _meaningful_words(title)
    for n in candidates:
        res = sb.table("sets").select("set_number, name, pieces, theme").eq("set_number", n).limit(1).execute()
        if not res.data:
            continue
        row = res.data[0]
        name_words = _meaningful_words(row.get("name") or "")
        if not title_words or not name_words:
            continue  # no meaningful words on one side at all -- no real signal to require
        overlap = title_words & name_words
        required_overlap = min(2, len(title_words), len(name_words))
        if len(overlap) >= required_overlap:
            return n, row.get("name"), row.get("pieces"), row.get("theme")
    return None, None, None, None


# Bug found 2026-07-06/07, in two stages:
#
# Stage 1 (0ef480a): retailer product titles (MyBrickHouse, Toycra)
# sometimes carry their own piece-count text -- e.g. "...75419 (9023
# Pieces)" -- which can diverge from the catalog's stored value (9031 for
# that exact set at the time). G5's factuality gate already catches a
# script that misstates piece count against the catalog, but it only ever
# reads the SCRIPT text -- it never touches video_posts.set_title, which is
# stored verbatim from the retailer and flows straight into
# build_yt_metadata()'s YouTube title. Fixed by making the catalog's pieces
# value the single source of truth for both the script and the title.
#
# Stage 2 (this fix): 0ef480a's fix assumed the catalog always wins. Wrong,
# confirmed live for this exact set (75419) the following day -- the
# retailer's number (9023) matched LEGO's own printed box art, and the
# catalog's stored value (9031) was the one actually wrong. "Catalog beats
# retailer" is a reasonable prior, not a law, and silently auto-resolving
# in one fixed direction risks a confidently wrong number reaching a live
# video either way -- only the direction of the mistake changed, not the
# underlying risk.
#
# Correct behavior: when catalog and retailer-title piece counts diverge
# beyond a small tolerance (a few pieces -- spares/alternates counted
# differently between sources -- is normal noise; more than that is a real
# conflict, not noise, regardless of how small the absolute number looks),
# do NOT auto-resolve either way. Leave the title untouched, don't state a
# piece count in the script at all (safer than guessing), and record the
# conflict for the operator to resolve manually during review.
_TITLE_PIECE_COUNT_RE = re.compile(r"(\d[\d,]*)(\s*(?:pieces?|pcs\.?))", re.IGNORECASE)
_PIECE_COUNT_TRIVIAL_TOLERANCE = 2


def _extract_title_piece_count(title: str) -> int | None:
    m = _TITLE_PIECE_COUNT_RE.search(title)
    return int(m.group(1).replace(",", "")) if m else None


def resolve_title_and_pieces(title: str, catalog_pieces: int | None) -> tuple[str, int | None, dict | None]:
    """Returns (title, pieces_for_script, discrepancy).

    discrepancy is None unless catalog and title-stated piece counts
    diverge beyond _PIECE_COUNT_TRIVIAL_TOLERANCE -- in that case title is
    returned UNCHANGED, pieces_for_script is None (script states no piece
    count at all), and discrepancy carries both values for the operator.
    """
    if catalog_pieces is None:
        return title, None, None

    title_pieces = _extract_title_piece_count(title)
    if title_pieces is None:
        return title, catalog_pieces, None

    if abs(title_pieces - catalog_pieces) <= _PIECE_COUNT_TRIVIAL_TOLERANCE:
        corrected = _TITLE_PIECE_COUNT_RE.sub(lambda m: f"{catalog_pieces:,}{m.group(2)}", title, count=1)
        return corrected, catalog_pieces, None

    return title, None, {"catalog": catalog_pieces, "retailer_title": title_pieces}


def fetch_shopify_products(base_url: str, page_size: int = 250, max_pages: int = 2) -> list[dict]:
    """Paginate a Shopify /products.json endpoint. Verified 2026-07-05: this
    endpoint ignores sort_by entirely (identical order with/without it) --
    sorting must happen client-side, never trust a URL sort param here."""
    all_products: list[dict] = []
    for page in range(1, max_pages + 1):
        resp = requests.get(base_url, params={"limit": page_size, "page": page}, timeout=20)
        resp.raise_for_status()
        products = resp.json().get("products", [])
        if not products:
            break
        all_products.extend(products)
        if len(products) < page_size:
            break
    return all_products


def cheapest_variant(product: dict) -> dict | None:
    variants = product.get("variants") or []
    if not variants:
        return None
    in_stock = [v for v in variants if v.get("available")]
    pool = in_stock if in_stock else variants
    priced = [v for v in pool if v.get("price") is not None]
    if not priced:
        return None
    return min(priced, key=lambda v: float(v["price"]))


def build_candidate(product: dict, store_id: str, store_name: str, domain: str) -> dict | None:
    # The >=5 retailer-image filter is gone 2026-07-06 -- images no longer
    # come from the retailer at all (Brickset/Rebrickable now), so a thin
    # retailer gallery is irrelevant. A set_number IS required, since that's
    # the only way to look up Brickset images at all.
    title = product.get("title") or ""
    set_number_candidates = extract_set_number_candidates(title, product.get("handle"))
    if not set_number_candidates:
        return None
    variant = cheapest_variant(product)
    if variant is None:
        return None
    return {
        "title": title,
        "store": store_id,
        "store_name": store_name,
        "product_url": f"https://{domain}/products/{product.get('handle')}",
        "price_inr": float(variant["price"]),
        "set_number": set_number_candidates[0],  # best guess -- images/tracking only, see extract_set_number()
        "set_number_candidates": set_number_candidates,  # full list -- resolve_catalog_match() needs these for enrichment
        "published_at": product.get("published_at") or "",
    }


# Reversible rejection exclusion, added 2026-07-07 alongside content_rejections.
# Two independent exclusion sources now, deliberately NOT collapsed into one
# "any video_posts row exists" check like before:
#
# 1. Any NON-discarded video_posts row for the same set/URL -- covers a
#    real published post (permanent, unchanged), and every other in-flight
#    status (pending_approval, approved, rendered, publish_blocked) so the
#    same candidate is never suggested twice while it's still actively
#    somewhere in the pipeline. 'discarded' is deliberately excluded from
#    this check -- its exclusion is now governed by content_rejections
#    instead, which is the whole point of making rejection reversible.
# 2. A content_rejections row with review_status in ('pending',
#    'permanently_excluded') -- the set stays excluded until an operator
#    explicitly flips it to 'cleared_for_regeneration'.
#
# 'publish_blocked' is deliberately covered ONLY by check 1 (permanent,
# like before this change) -- it is the separate automated gate-failure
# path, not an operator rejection, and is NOT tracked in content_rejections
# at all (flagged back to the operator rather than merged into this table).
_ACTIVE_EXCLUSION_STATUSES = ["rendered", "pending_approval", "approved",
                              "posted_ig", "posted_yt", "posted_both", "publish_blocked"]
_UNRESOLVED_REJECTION_STATUSES = ["pending", "permanently_excluded"]


def already_used(sb, product_url: str, set_number: str | None) -> bool:
    if set_number:
        active = (
            sb.table("video_posts")
            .select("id")
            .eq("set_number", set_number)
            .in_("status", _ACTIVE_EXCLUSION_STATUSES)
            .limit(1)
            .execute()
        )
        if active.data:
            return True
        rejected = (
            sb.table("content_rejections")
            .select("id")
            .eq("set_number", set_number)
            .in_("review_status", _UNRESOLVED_REJECTION_STATUSES)
            .limit(1)
            .execute()
        )
        if rejected.data:
            return True
    by_url = (
        sb.table("video_posts")
        .select("id")
        .eq("product_url", product_url)
        .in_("status", _ACTIVE_EXCLUSION_STATUSES)
        .limit(1)
        .execute()
    )
    return bool(by_url.data)


# enrich_with_catalog() removed 2026-07-06 -- it trusted extract_set_number()'s
# single best-guess number directly, which is exactly what let the "1701"
# bug poison a candidate's pieces/theme facts. Replaced by
# resolve_catalog_match(), which checks every extracted candidate against
# the catalog and requires real title-vs-name overlap before trusting one.


# Price-drop detection: same query pattern and threshold as the real web
# pipeline's src/app/lab/price-drops/page.tsx (drop_inr >= 200 OR
# drop_pct >= 5, baseline = the price 30 days ago: latest price_history row
# at or before the window start, #383),
# reused rather than re-derived. store_prices/price_history.set_id is the
# plain set-number string, not a UUID FK -- verified live against the
# actual table before assuming the join key.
def get_price_drops(sb, set_numbers: list[str], store_id: str = "mybrickhouse") -> dict[str, dict]:
    if not set_numbers:
        return {}
    since = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()

    current: dict[str, dict] = {}
    cur_res = sb.table("store_prices").select("set_id, price_inr, scraped_at").eq("store_id", store_id).in_("set_id", set_numbers).execute()
    for r in cur_res.data or []:
        if r.get("price_inr") is not None:
            current[r["set_id"]] = {"price": float(r["price_inr"]), "scraped_at": r["scraped_at"]}

    # #383: baseline = the price AT the window start (latest row at or before
    # `since`), since price_history is change-only from FP5.7 -- the oldest row
    # inside the window is the first change (e.g. the already-dropped price).
    # See price_baseline.py; in-window rows are only the fallback for listings
    # first observed inside the window.
    pre_res = (
        sb.table("price_history").select("set_id, price_inr, recorded_at")
        .eq("store_id", store_id).in_("set_id", set_numbers).lte("recorded_at", since)
        .order("recorded_at", desc=True).execute()
    )
    hist_res = (
        sb.table("price_history").select("set_id, price_inr, recorded_at")
        .eq("store_id", store_id).in_("set_id", set_numbers).gt("recorded_at", since)
        .order("recorded_at", desc=False).execute()
    )
    baseline: dict[str, float] = pick_baselines(pre_res.data or [], hist_res.data or [])

    drops: dict[str, dict] = {}
    for set_num, cur in current.items():
        base = baseline.get(set_num)
        if base is None or cur["price"] >= base:
            continue
        drop_inr = base - cur["price"]
        drop_pct = (drop_inr / base) * 100
        if drop_inr < 200 and drop_pct < 5:
            continue
        drops[set_num] = {"old_price": base, "new_price": cur["price"], "drop_inr": drop_inr, "drop_pct": drop_pct}
    return drops


# Priority requeue (added 2026-07-26, alongside the rejection-exception
# workflow migration): a set explicitly cleared_for_regeneration after a
# real root-cause fix (e.g. a corrected MRP) must be the very next thing
# generated, not just eventually-eligible again via the normal price/
# recency pool -- which could take days, or never surface it at all if it
# doesn't rank in the top pool_size by price. review_status=
# 'cleared_for_regeneration' AND regeneration_priority=true together is the
# gate (see migration's comment on why no trigger sets this at clear-time).
def get_priority_regeneration_rows(sb) -> list[dict]:
    res = (
        sb.table("content_rejections")
        .select("set_number, rejection_reason, rejected_at")
        .eq("review_status", "cleared_for_regeneration")
        .eq("regeneration_priority", True)
        .order("rejected_at")  # oldest-cleared first -- fair queue order
        .execute()
    )
    return [r for r in (res.data or []) if r.get("set_number")]


def get_candidates(sb, limit: int = 10, pool_size: int = 30) -> list[dict]:
    mbh_products = fetch_shopify_products(MBH_URL)

    def mbh_price_key(p: dict) -> float:
        v = cheapest_variant(p)
        return float(v["price"]) if v else -1.0

    # Client-side sort, per STEP 0 verification: sort_by is ignored server-side.
    mbh_sorted = sorted(mbh_products, key=mbh_price_key, reverse=True)

    priority_rows = get_priority_regeneration_rows(sb)
    priority_set_numbers = {r["set_number"] for r in priority_rows}
    priority_reasons = {r["set_number"]: r["rejection_reason"] for r in priority_rows}
    priority_order = {r["set_number"]: i for i, r in enumerate(priority_rows)}

    # Build the normal price-ranked pool as before, but keep scanning past
    # pool_size for as long as a priority-cleared set hasn't been found yet --
    # its position in the live MyBrickHouse price ranking is irrelevant to
    # whether it must be included.
    pool: list[dict] = []
    found_priority_numbers: set[str] = set()
    for p in mbh_sorted:
        c = build_candidate(p, "mybrickhouse", "MyBrickHouse", MBH_DOMAIN)
        if not c:
            continue
        is_priority = c.get("set_number") in priority_set_numbers
        if is_priority:
            found_priority_numbers.add(c["set_number"])
        if len(pool) < pool_size or is_priority:
            pool.append(c)
        if len(pool) >= pool_size and found_priority_numbers >= priority_set_numbers:
            break

    # Filter: not already used. A cleared_for_regeneration row is NOT one of
    # the review_status values already_used() excludes on (see its own
    # docstring), so a priority set naturally passes this filter already.
    fresh = [c for c in pool if not already_used(sb, c["product_url"], c["set_number"])]

    priority_items = [c for c in fresh if c.get("set_number") in priority_set_numbers]
    normal_items = [c for c in fresh if c.get("set_number") not in priority_set_numbers]
    priority_items.sort(key=lambda c: priority_order.get(c.get("set_number"), 999_999))

    # Rank (normal items only): newest-arrival + price-drop signals. A real
    # price-drop (reusing the web pipeline's own detector) is a strong
    # "worth talking about today" signal, so it outranks plain recency;
    # otherwise sort by newest-published first (previous behaviour).
    drops = get_price_drops(sb, [c["set_number"] for c in normal_items])

    def rank_key(c: dict) -> tuple:
        drop = drops.get(c["set_number"])
        has_drop = 1 if drop else 0
        drop_pct = drop["drop_pct"] if drop else 0.0
        return (has_drop, drop_pct, c.get("published_at") or "")

    normal_items.sort(key=rank_key, reverse=True)

    # Priority-cleared sets always come first, ahead of every normal
    # candidate, regardless of price/recency rank.
    fresh = priority_items + normal_items

    # Attach catalog enrichment (confidence-checked, see resolve_catalog_match)
    # + a one-line reason.
    #
    # 2026-08-22 -- title/set_number mismatch incident (stories #40, #46):
    # a candidate whose set_number couldn't be confirmed against its own
    # title used to fall through silently, keeping the unvalidated
    # set_number_candidates[0] guess paired with the (real, correct) title
    # -- no consistency check between them at that point. That guess then
    # flowed into Brickset image lookup, video_posts storage, and
    # already_used tracking as if it were trustworthy, while the title
    # stayed accurate for a DIFFERENT physical set. Script generation wrote
    # an accurate script for the title; image sourcing correctly fetched
    # real photos for the set_number; nothing downstream cross-checks the
    # two, so nothing caught it -- one instance (#40) reached
    # status='approved' before a manual audit found it.
    #
    # Fix: a candidate that resolve_catalog_match() cannot confirm is
    # rejected here, not carried forward with an unconfirmed guess. This is
    # the single fix for both the root cause (title/set_number desync can
    # no longer happen -- a confirmed match's title now comes from
    # resolve_catalog_match()'s own canonical `name`, not an independently
    # carried string) and the "stop the spend before it happens" goal a
    # separate pre-generation gate would otherwise exist for: an unconfirmed
    # candidate never leaves this function, so no LLM/TTS call is ever made
    # against one.
    confirmed_candidates = []
    for c in fresh:
        if len(confirmed_candidates) >= limit:
            break
        confirmed_number, canonical_name, pieces, theme = resolve_catalog_match(sb, c["title"], c["set_number_candidates"])
        if not confirmed_number:
            print(f"REJECTED (no confirmed catalog match): {c['title']!r} -- candidates tried: {c['set_number_candidates']}", file=sys.stderr)
            continue

        # Use the CONFIRMED number everywhere downstream (Brickset image
        # lookup, video_posts storage, already_used tracking) -- not just
        # for the enrichment facts. Keeping the unvalidated best-guess here
        # would still send the wrong number to Brickset even after fixing
        # the pieces/theme data.
        c["set_number"] = confirmed_number

        # Piece-count cross-check still runs against the RETAILER's own
        # title text first (a genuine, separate signal -- e.g. a box
        # printed "3599 pieces" that disagrees with the catalog's stored
        # value) -- see resolve_title_and_pieces()'s docstring. Its
        # returned title is discarded below in favor of the catalog's own
        # canonical name; only pieces/discrepancy from this call are kept.
        _retailer_title_with_pieces, pieces, discrepancy = resolve_title_and_pieces(c["title"], pieces)

        # Single source of truth for the title itself: the catalog's own
        # name for the CONFIRMED set_number, not the retailer's title
        # string (which is what desynced from set_number in the first
        # place) and not resolve_title_and_pieces()'s piece-count-patched
        # variant of it.
        c["title"] = canonical_name

        c["pieces"] = pieces
        c["theme"] = theme
        c["piece_count_discrepancy"] = discrepancy
        drop = drops.get(c["set_number"])
        if c.get("set_number") in priority_set_numbers:
            # Overrides the normal price-drop/recency reason entirely -- this
            # candidate isn't here because of price or recency, it's here
            # because it was explicitly cleared for regeneration.
            prior_reason = priority_reasons.get(c["set_number"]) or "no reason recorded"
            reason = f"[PRIORITY REGEN] cleared_for_regeneration after rejection: \"{prior_reason}\""
        elif drop:
            reason = f"price drop on MyBrickHouse: ₹{drop['old_price']:,.0f} -> ₹{drop['new_price']:,.0f} ({drop['drop_pct']:.0f}% off)"
        else:
            reason = f"newest arrival on MyBrickHouse (₹{c['price_inr']:,.0f})"
        if discrepancy:
            reason += (
                f", catalog match: {theme} theme, BUT piece count DISPUTED -- "
                f"catalog says {discrepancy['catalog']}, retailer title says {discrepancy['retailer_title']} "
                f"-- needs manual resolution, no piece count will be stated"
            )
        else:
            reason += f", catalog match: {theme} theme, {pieces} pieces"
        c["reason"] = reason
        confirmed_candidates.append(c)

    fresh = confirmed_candidates

    return fresh[:limit]


def print_suggestions(candidates: list[dict]) -> None:
    top3 = candidates[:3]
    if not top3:
        print("No eligible candidates found (all filtered by image count, price, or already used).")
        return
    for i, c in enumerate(top3, 1):
        print(f"[{i}] {c['title']} — {c['store_name']} — ₹{c['price_inr']:,.0f}")
        print(f"    {c['reason']}")
        print(f"    {c['product_url']}")


# ── STEP 4: script generation ──────────────────────────────────────────────────

def _gemini_pace() -> None:
    """4-6s randomized minimum gap between Gemini calls, same rationale as
    the web pipeline's 2026-07-05 pacing fix (scripts/generate-approved-drafts.ts) --
    a bursty rate limiter still reads as a QPS spike server-side."""
    global _last_gemini_call_at
    target_gap = random.uniform(GEMINI_MIN_GAP_S, GEMINI_MAX_GAP_S)
    since_last = time.time() - _last_gemini_call_at
    if _last_gemini_call_at > 0 and since_last < target_gap:
        time.sleep(target_gap - since_last)
    _last_gemini_call_at = time.time()


class BothProvidersFailedError(Exception):
    """Raised by generate_script() when both Gemini and Cerebras fail (or
    Cerebras is unavailable/empty) for a single attempt. Added 2026-08-19 --
    replaces the previous print+sys.exit(1), which killed the whole process
    instantly instead of letting run_gates_with_one_retry()'s loop catch it,
    back off, and retry (see that function's except clause)."""


class ScriptGenResult(NamedTuple):
    """Added 2026-08-19 alongside video_posts' new provider/input_tokens/
    output_tokens columns (migration 20260819000000_video_provider_tracking)
    -- generate_script() previously returned only the raw text, so which
    provider actually served a given generation (and at what token cost)
    was never persisted anywhere, which is why the 2026-08-05/06 Cerebras
    token spike couldn't be fully reconciled from video_posts alone."""
    text: str
    provider: str  # 'gemini' | 'groq' | 'cerebras'
    input_tokens: int | None
    output_tokens: int | None


def _try_groq(system_prompt: str, task_prompt: str) -> ScriptGenResult | None:
    """Returns None (never raises) on any failure -- unavailable key, rate
    limit, empty response -- so callers fall through to the next provider
    the same way a Gemini failure already does. Added 2026-08-19 as the new
    default Gemini fallback; see config/feature_flags.py's
    'cerebras_fallback_enabled' for why Cerebras moved to opt-in (payment-
    blocked, 402, since 2026-08-18). Groq's free tier fails with 429 on
    rate-limit, not a permanent-until-paid 402 -- existing retry/backoff
    logic already handles 429s from other providers the same way.

    2026-08-22 (qwen rollout, FINAL ARCHITECTURE PASS): this call was
    previously unconditional (any caller reaching generate_script()'s
    fallback chain always tried Groq) and targeted the now-decommissioned
    llama-3.3-70b-versatile (confirmed dead, live 404) -- harmless in
    practice only because it always failed and fell through to Cerebras/
    raised. Brought in line with VID-QP's and the article pipeline's same
    fix: model/reasoning_effort now read from config/feature_flags.py's
    'p4_groq_fallback_model', and the whole call is gated by the caller
    (generate_script()) behind 'p4_groq_fallback_enabled' (default False)
    so a model that actually works can't reach production output
    unreviewed. One bounded 429 retry honoring Retry-After, matching the
    same pattern added to quiet_panic_script_gen.py's _call_groq() and
    groq.ts's GroqProvider earlier this rollout."""
    groq_key = get_secret("GROQ_API_KEY")
    if not groq_key:
        print("WARN: GROQ_API_KEY not set, skipping Groq.", file=sys.stderr)
        return None
    model = FEATURE_FLAGS.get("p4_groq_fallback_model", "llama-3.3-70b-versatile")
    body = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": task_prompt},
        ],
        "max_tokens": 2048,
        "temperature": 0.7,
    }
    if model.startswith("qwen/"):
        body["reasoning_effort"] = "none"
    elif model.startswith("openai/gpt-oss"):
        body["reasoning_effort"] = "low"
    try:
        for attempt in (1, 2):
            resp = requests.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={"Authorization": f"Bearer {groq_key}", "Content-Type": "application/json"},
                json=body,
                timeout=60,
            )
            if resp.status_code == 429:
                if attempt == 2:
                    print("WARN: Groq rate-limited (429) after one retry, falling back.", file=sys.stderr)
                    return None
                retry_after = resp.headers.get("Retry-After")
                delay = float(retry_after) + 1.0 if retry_after else 20.0
                print(f"WARN: Groq 429, retrying once after {delay:.1f}s...", file=sys.stderr)
                time.sleep(delay)
                continue
            resp.raise_for_status()
            data = resp.json()
            content = data["choices"][0]["message"]["content"]
            if not content or not content.strip():
                print("WARN: Groq returned empty content, falling back.", file=sys.stderr)
                return None
            usage = data.get("usage", {})
            return ScriptGenResult(content.strip(), "groq", usage.get("prompt_tokens"), usage.get("completion_tokens"))
    except Exception as e:
        print(f"WARN: Groq failed ({e}), falling back.", file=sys.stderr)
        return None


def generate_script(title: str, price_inr: float, pieces: int | None, theme: str | None, retry_note: str | None = None, set_number: str | None = None) -> ScriptGenResult:
    task_prompt = prompts.build_task_prompt(title, price_inr, pieces, theme, set_number=set_number)
    if retry_note:
        task_prompt = f"{task_prompt}\n\n{retry_note}"

    gemini_key = get_secret("GEMINI_SOCIAL_API_KEY")
    if gemini_key:
        try:
            _gemini_pace()
            from google import genai
            from google.genai import types
            # The system instruction is rejected on the SDK's default API version (order 0760): use v1beta.
            client = genai.Client(api_key=gemini_key, http_options=types.HttpOptions(api_version='v1beta'))
            res = gemini_generate(
                client, site="video", model="gemini-3.5-flash-lite", system=prompts.SYSTEM_PROMPT, user=task_prompt,
                config=types.GenerateContentConfig(system_instruction=prompts.SYSTEM_PROMPT),
                budget=run_budget(),
            )
            if res["text"] and res["text"].strip():
                return ScriptGenResult(res["text"].strip(), "gemini", res["inputTokens"], res["outputTokens"])
            print("WARN: Gemini returned empty text, falling back.", file=sys.stderr)
        except AiLimitError:
            raise  # a safety-limit refusal fails the run; it is never retried or sent to a fallback
        except Exception as e:
            print(f"WARN: Gemini failed ({e}), falling back.", file=sys.stderr)
    else:
        print("WARN: GEMINI_SOCIAL_API_KEY not set, going straight to fallback.", file=sys.stderr)

    # 2026-08-22 (qwen rollout, FINAL ARCHITECTURE PASS): gated behind
    # 'p4_groq_fallback_enabled', same reasoning as VID-QP's
    # 'qp_groq_fallback_enabled' and the article pipeline's
    # 'articleGroqFallbackEnabled' -- this call used to fire unconditionally,
    # harmless only because the model it targeted was already dead. Default
    # False until Abhinav reviews this rollout's P4-specific evidence.
    if FEATURE_FLAGS.get("p4_groq_fallback_enabled", False):
        groq_result = _try_groq(prompts.SYSTEM_PROMPT, task_prompt)
        if groq_result is not None:
            return groq_result

    if not FEATURE_FLAGS.get("cerebras_fallback_enabled", False):
        raise BothProvidersFailedError(
            "Gemini and Groq both unavailable/failed, and Cerebras fallback is disabled "
            "(config/feature_flags.py 'cerebras_fallback_enabled' is False -- Cerebras is "
            "payment-blocked as of 2026-08-18, see CLAUDE.md)."
        )

    cerebras_key = get_secret("CEREBRAS_API_KEY")
    if not cerebras_key:
        raise BothProvidersFailedError("Gemini, Groq, and Cerebras all unavailable (no CEREBRAS_API_KEY).")

    try:
        from cerebras.cloud.sdk import Cerebras
        client = Cerebras(api_key=cerebras_key)
        # Model verified live 2026-07-05: the brief said "llama3.1-8b", which
        # returns 404 model_not_found on this account. client.models.list()
        # showed only gemma-4-31b / zai-glm-4.7 / gpt-oss-120b -- gpt-oss-120b
        # matches the main site's already-proven Cerebras failover model
        # (see CLAUDE.md's RADAR pipeline rules), so used that instead.
        resp = client.chat.completions.create(
            model="gpt-oss-120b",
            messages=[
                {"role": "system", "content": prompts.SYSTEM_PROMPT},
                {"role": "user", "content": task_prompt},
            ],
            max_tokens=8192,  # reasoning model burns tokens on chain-of-thought before content
        )
        content = resp.choices[0].message.content
        if content and content.strip():
            usage = getattr(resp, "usage", None)
            in_tok = getattr(usage, "prompt_tokens", None) if usage else None
            out_tok = getattr(usage, "completion_tokens", None) if usage else None
            return ScriptGenResult(content.strip(), "cerebras", in_tok, out_tok)
    except Exception as e:
        # Added 2026-08-19: this used to be print+sys.exit(1) -- a hard
        # process exit, not even a catchable exception, so a double-provider
        # failure killed the whole run instantly on whichever attempt hit it
        # (confirmed live 2026-08-18, run 32159269849: Gemini 503 "high
        # demand" then Cerebras 402 "payment required", attempt 3/6 --
        # attempts 4-6 never got a chance to run). Raising instead lets
        # run_gates_with_one_retry()'s loop catch it, back off, and actually
        # retry up to MAX_GENERATION_ATTEMPTS, giving a transient issue like
        # that 503 a real chance to clear.
        raise BothProvidersFailedError(f"Cerebras also failed: {e}") from e

    raise BothProvidersFailedError("Both providers returned empty content.")


def get_recent_scripts(sb, n: int = 30) -> list[str]:
    res = sb.table("video_posts").select("script").order("created_at", desc=True).limit(n).execute()
    return [row["script"] for row in res.data if row.get("script")]


def get_recent_scripts_excluding(sb, exclude_id: str, n: int = 30) -> list[str]:
    """Same as get_recent_scripts, but drops one row by id first. Needed by
    rerender_video_post: G7 opener-uniqueness compares the candidate against
    "recent scripts", and a re-render's candidate IS one of those recent
    rows (its own prior script) -- left in, it would always compare against
    itself and spuriously fail at ~100% similarity."""
    res = sb.table("video_posts").select("id, script").order("created_at", desc=True).limit(n + 1).execute()
    return [row["script"] for row in res.data if row.get("script") and row["id"] != exclude_id][:n]


# Widened 2026-07-09 (Abhinav, explicit) from 4 (initial + 3 retries) to 6
# (initial + 5 retries), alongside the RETRY_NOTE fix below. The old value
# was set 2026-07-05 for the then-current 105-135 word gate; the gate was
# tightened to 90-110 on 2026-07-06 but this budget was never revisited.
# Extra margin while the fixed retry note proves itself in production.
MAX_GENERATION_ATTEMPTS = 6
# A provider outage stops the run. Only gate exhaustion (exit 1) moves on to another set.
EXIT_PROVIDER_OUTAGE = 3

# Root-cause fix, 2026-07-09 (Abhinav, explicit): this used to be a single
# static RETRY_NOTE -- "must be under 125 words" -- written 2026-07-05 for
# the gate that existed THAT DAY (105-135 words). The very next day
# (2026-07-06) the gate was tightened to 90-110, but this note was never
# updated. Result: every regeneration was told to hit a target ("under
# 125") that itself still fails the real gate, so the retry loop could
# never converge. Confirmed live: 3 consecutive daily runs (2026-07-08/09)
# failed after exactly 4 attempts, 10 of 11 logged attempts landing outside
# 90-110 (up to 157 words), because the model was faithfully complying with
# the wrong instruction it was given. Fixed by computing the note from the
# actual failed attempt's word count and the real 90-110 band, every time.
#
# GENERIC_RETRY_NOTE removed 2026-08-23 -- it was the fallback for any
# non-word-count gate failure and never described what actually failed
# (see _build_retry_note()'s docstring for the real regression this
# caused). Superseded by _build_retry_note(), which covers every failing
# gate by name and reason, not just word count.


def _retry_backoff_sleep(attempt: int, provider_failure: bool = False) -> None:
    """Exponential backoff with jitter between generation retry attempts.

    Added 2026-08-19: MAX_GENERATION_ATTEMPTS's retry loop previously had
    zero delay between attempts -- confirmed live 2026-08-18 (run
    32159269849): a sustained Gemini "high demand" 503 meant every attempt
    immediately re-triggered the Gemini->Cerebras fallback chain back to
    back, with no chance for the transient issue to clear. provider_failure
    =True (both Gemini and Cerebras failed this attempt, not just a
    content-gate miss) gets a longer base delay -- a real provider outage
    deserves more time to clear than a quality-gate retry, which just needs
    a fresh model draw. Doubling each attempt; jitter avoids every
    concurrent run retrying in lockstep.
    """
    base = (8 if provider_failure else 4) * (2 ** (attempt - 1))
    base = min(base, 90 if provider_failure else 60)
    delay = max(1.0, base + base * random.uniform(-0.3, 0.3))
    print(f"  Backing off {delay:.1f}s before retry...", file=sys.stderr)
    time.sleep(delay)


def _word_count_retry_note(n: int) -> str:
    if n > 110:
        return (
            f"word count {n} -- FAILS the 90-110 word hard rule (too long by {n - 110}). "
            f"Cut it down to land inside 90-110: remove qualifying phrases and shorten "
            f"the story section first, never cut the punchline or the price."
        )
    return (
        f"word count {n} -- FAILS the 90-110 word hard rule (too short by {90 - n}). "
        f"Add real content to land inside 90-110 -- more story detail, the LEGO fact, "
        f"or INDIANIZATION texture -- never pad with filler."
    )


def _build_retry_note(report: "gates.GateReport") -> str:
    """Builds retry feedback covering EVERY failing gate from the previous
    attempt, not just word count.

    Added 2026-08-23 -- real, confirmed bug found via the qwen fallback
    diagnostic pass: the retry loop only ever branched on G1_word_count.
    Any other gate failure (price math, banned patterns, a hallucinated
    fact) fell through to a generic, word-count-flavored note
    (GENERIC_RETRY_NOTE, now removed) that never told the model what
    actually went wrong. Live evidence this caused real regressions, not
    just theoretical: a 3-attempt qwen retry sequence on Ford Model T
    passed word count on attempt 1 but hallucinated a nonexistent set
    number ("1919") -- the retry note said nothing about that failure at
    all, so attempt 2 regenerated blind and introduced a DIFFERENT new
    problem (missing rupee symbol) instead of converging. Each attempt's
    feedback must name every real failure from the attempt it's
    responding to, so the model fixes what's actually wrong instead of
    guessing.
    """
    lines = ["Your last attempt failed the following quality gate(s):"]
    for r in report.results:
        if not r.passed:
            if r.gate == "G1_word_count":
                n = len(report.sanitized_script.split())
                lines.append(f"- {_word_count_retry_note(n)}")
            elif r.gate == "G3_contains_rupee":
                lines.append("- Write every price with the rupee sign, for example ₹12,999. Never write \"Rs\" or the word \"rupees\".")
            else:
                lines.append(f"- {r.gate}: {r.reason}")
    lines.append("Fix ALL of the above in this attempt -- do not regenerate blind and risk introducing a new problem elsewhere in the script.")
    return "\n".join(lines)


def _try_tier1_pre_tts_remediation(
    raw_script_text: str, pieces: int | None, sets_lookup, recent: list[str], price_inr: float,
) -> gates.GateReport | None:
    """Gate Remediation Architecture (2026-08-29), Tier 1 for pre-TTS gates:
    a deterministic, durable, in-place fix, tried BEFORE a real regeneration
    attempt is spent. Currently one case (see gates.GATE_REMEDIATION_TIER's
    G2 entry): a whole-script quote wrap, safe to strip because it changes
    zero words. Returns a freshly re-verified GateReport if the fix resolved
    EVERY currently-failing gate, else None -- the caller falls through to
    the existing regenerate-and-retry path exactly as before, so a partial
    fix (quote-wrap plus something else) never silently ships.
    """
    fixed_raw = gates.strip_wrapping_quotes(raw_script_text)
    if fixed_raw == raw_script_text.strip():
        return None  # not quote-wrapped -- nothing for this fix to do
    new_report = gates.run_all_gates(fixed_raw, pieces, sets_lookup, recent, price_inr)
    return new_report if new_report.passed_or_held else None


def held_escalation_text(report: gates.GateReport) -> str:
    """#378: reviewer-facing sentence for held (judge-unavailable) gates, or ''."""
    held = [r.gate for r in report.results if not r.passed and r.held]
    if not held:
        return ""
    return (f" The coherence judge could not run ({', '.join(held)} held, fail-closed since #378), "
            "so no regeneration was tried: a person must judge whether the script reads as coherent "
            "English, then approve with a gate override reason, or reject.")


def build_escalation_note(report: gates.GateReport, remediation_attempted: str) -> dict:
    """Gate Remediation Architecture (2026-08-29), Tier 3: the structured
    note attached to a story whenever it reaches a human with a gate
    failure that survived every remediation attempt. This is meant to be
    the FIRST thing a reviewer sees -- not raw data pulled from
    gate_results on request (the exact gap story #54 exposed). One entry
    per still-failing gate; `decision_needed` is deliberately generic
    (approve/reject/manually fix) rather than gate-specific -- the actual
    judgment call always belongs to the reviewer, this note's job is only
    to make sure they don't have to go digging for what happened first.
    """
    failing = [r for r in report.results if not r.passed]
    return {
        "gates": [
            {
                "gate": r.gate,
                "what_it_caught": gates.GATE_PLAIN_LANGUAGE.get(r.gate, r.gate),
                "technical_reason": r.reason,
            }
            for r in failing
        ],
        "remediation_attempted": remediation_attempted,
        "decision_needed": "approve with the known issue below, reject, or manually fix and re-render",
    }


def run_gates_with_one_retry(sb, candidate: dict, max_attempts: int = MAX_GENERATION_ATTEMPTS, send_skip_email: bool = True) -> tuple[str, gates.GateReport, str, int | None, int | None]:
    """Returns (sanitized_script, gate_report, provider, input_tokens,
    output_tokens) -- provider/token fields added 2026-08-19, see
    ScriptGenResult's docstring."""
    recent = get_recent_scripts(sb)

    def sets_lookup(set_number: str) -> dict | None:
        res = sb.table("sets").select("pieces, theme").eq("set_number", set_number).limit(1).execute()
        return res.data[0] if res.data else None

    retry_note = None
    report = None
    provider_error: BothProvidersFailedError | None = None
    for attempt in range(1, max_attempts + 1):
        try:
            raw_script = generate_script(candidate["title"], candidate["price_inr"], candidate.get("pieces"), candidate.get("theme"), retry_note=retry_note, set_number=candidate.get("set_number"))
        except BothProvidersFailedError as e:
            # Added 2026-08-19: BothProvidersFailedError used to be an
            # instant sys.exit(1) inside generate_script() -- confirmed live
            # 2026-08-18 (run 32159269849), a transient Gemini 503 combined
            # with Cerebras's 402 killed the whole run on attempt 3/6, never
            # giving attempts 4-6 a chance. Caught here now: back off
            # (longer than a content-gate retry -- this is a real provider
            # outage) and retry, same as any other gate failure, still
            # bounded by MAX_GENERATION_ATTEMPTS.
            provider_error = e
            print(f"Both providers failed on attempt {attempt}/{max_attempts}: {e}", file=sys.stderr)
            if attempt < max_attempts:
                _retry_backoff_sleep(attempt, provider_failure=True)
                print(f"Regenerating (attempt {attempt + 1}/{max_attempts})...", file=sys.stderr)
                continue
            # Final attempt, still a provider outage: break instead of the
            # old sys.exit(1) here (issue #97) -- that used to skip the
            # escalation_note/notifier block below entirely, since it fired
            # inline before the loop ever exited normally. Confirmed live
            # 2026-08-30 (run 33295285576): a fully silent run, no email,
            # no escalation_note, no video_posts row -- visible only as a
            # red Actions run, the exact gap this whole architecture exists
            # to close, just re-opened on a branch PR #92 didn't cover.
            print(f"ERROR: both providers failed {MAX_GENERATION_ATTEMPTS} times. Aborting, not publishing.", file=sys.stderr)
            break
        # Reset on any successful generate_script() call -- essential, or a
        # provider failure on an earlier attempt (e.g. attempt 1) would still
        # be blamed below even though a later attempt (e.g. attempt 2) went
        # on to fail on content gates instead, a genuinely different reason.
        provider_error = None
        report = gates.run_all_gates(raw_script.text, candidate.get("pieces"), sets_lookup, recent, candidate["price_inr"])
        # #378: held-only failures (judge unavailable) are not regenerated --
        # a new script can't fix a judge outage. The story continues to human
        # review carrying an escalation note (see held_escalation_text()).
        if report.passed_or_held:
            # Sanitized text, not raw -- this is what actually reaches TTS
            # and gets stored as the canonical script (see gates.sanitize_script).
            return report.sanitized_script, report, raw_script.provider, raw_script.input_tokens, raw_script.output_tokens

        tier1_report = _try_tier1_pre_tts_remediation(raw_script.text, candidate.get("pieces"), sets_lookup, recent, candidate["price_inr"])
        if tier1_report is not None:
            print(f"Tier-1 auto-fix (quote-wrap strip) resolved the gate failure on attempt {attempt} -- no regeneration spent.", file=sys.stderr)
            return tier1_report.sanitized_script, tier1_report, raw_script.provider, raw_script.input_tokens, raw_script.output_tokens

        print(f"Gate failure on attempt {attempt}:", file=sys.stderr)
        for r in report.results:
            if not r.passed:
                print(f"  {r.gate}: {r.reason}", file=sys.stderr)
        if attempt < max_attempts:
            retry_note = _build_retry_note(report)
            _retry_backoff_sleep(attempt)
            print(f"Regenerating (attempt {attempt + 1}/{max_attempts})...", file=sys.stderr)

    if provider_error is not None:
        # Issue #97 fix (2026-08-30): the loop ended via break on a final-
        # attempt provider outage, not content-gate exhaustion -- `report`
        # here is either None or stale from an earlier attempt, so this
        # can't reuse the gate-exhaustion tail block below (that block
        # assumes `report` reflects the actual reason generation stopped).
        # Same send_skip_notification() call, gate_failures=None since
        # there's no gate list to show -- the reason string carries the
        # actual cause instead.
        try:
            import notifier as notifier_mod
            candidate_title = candidate.get("title") or "today's candidate"
            notifier_mod.send_skip_notification(
                reason=f"Script for {candidate_title!r} could not be generated -- both providers "
                       f"(Gemini and Groq/Cerebras) were unavailable on attempt {max_attempts}/{max_attempts}: {provider_error}",
                candidate_title=candidate.get("title"),
                gate_failures=None,
            )
        except Exception as exc:
            print(f"WARN: failed to send skip notification for provider outage: {exc}", file=sys.stderr)
        sys.exit(EXIT_PROVIDER_OUTAGE)

    print(f"ERROR: script failed gates {max_attempts} times. Aborting, not publishing.", file=sys.stderr)
    for r in report.results:
        status = "PASS" if r.passed else "FAIL"
        print(f"  [{status}] {r.gate}: {r.reason}", file=sys.stderr)

    # Gate Remediation Architecture (2026-08-29), Tier 3 for the case where
    # no video_posts row ever gets created at all: previously this was a
    # bare sys.exit(1) -- visible only as a red GitHub Actions run, with no
    # escalation_note and no notification, the same "reaches Abhinav as a
    # bare flag" gap story #54 exposed one layer downstream. send_skip_
    # notification() already existed for a different failure class (a
    # publish-time hard-guard trip) and already accepts a gate_failures
    # list -- reused here rather than inventing a second email path.
    try:
        import notifier as notifier_mod
        note = build_escalation_note(
            report,
            remediation_attempted=f"Regenerated {MAX_GENERATION_ATTEMPTS} time(s) with gate-specific feedback each attempt "
                                   "(see _build_retry_note); tier-1 deterministic auto-fix also attempted where applicable. "
                                   "No video was rendered -- TTS is never called against a script that hasn't passed every pre-TTS gate.",
        )
        gate_failures = [f"{g['gate']}: {g['what_it_caught']} ({g['technical_reason']})" for g in note["gates"]]
        candidate_title = candidate.get("title") or "today's candidate"
        if send_skip_email:
            notifier_mod.send_skip_notification(
            reason=f"Script for {candidate_title!r} failed quality gates {MAX_GENERATION_ATTEMPTS} times in a row -- no video produced today.",
            candidate_title=candidate.get("title"),
            gate_failures=gate_failures,
        )
    except Exception as exc:
        print(f"WARN: failed to send skip notification for exhausted gate retries: {exc}", file=sys.stderr)

    # The failed gates travel with the exit, so the next-set loop can name them in its one summary email.
    _exhausted = SystemExit(1)
    _exhausted.gate_report = report
    raise _exhausted


# ── STEP 6: TTS ─────────────────────────────────────────────────────────────────

# 2026-08-22: made explicit, not fixed by guesswork. The elevenlabs SDK's
# ElevenLabs() constructor already defaults `timeout` to 240 -- that value
# was silently in effect the whole time, just invisible in this file and
# one SDK upgrade away from changing without anyone noticing. No real
# ElevenLabs call-duration history exists to size a tighter number with
# the same evidence this codebase uses for other timeouts (e.g. the GH
# Actions timeout-minutes audit, sized off `gh run list`) -- so this keeps
# the SDK's own considered default rather than inventing an unverified
# shorter one.
TTS_TIMEOUT_S = 240.0
TTS_MAX_ATTEMPTS = 3


class TTSGenerationError(Exception):
    """Raised by generate_tts() when every ElevenLabs attempt fails.
    Added 2026-08-22 -- same failure class as the original VID-P4 6-hour
    hang incident (unbounded external call, no retry): generate_tts() had
    no explicit timeout and no retry/backoff at all, just a bare SDK call
    with nothing catching a timeout, a transient 5xx, or a network drop.
    Any single ElevenLabs hiccup would propagate as a raw, uncaught SDK
    exception straight out of generate_tts() and kill the whole run --
    same shape as the pre-fix script-generation path (see
    BothProvidersFailedError's docstring, engine.py:824)."""


def generate_tts(script: str, output_path: Path) -> None:
    # Currency AND piece-count spoken-word expansion happen here, at the TTS
    # boundary only -- the stored script (video_posts.script, captions) keeps
    # numeral form for both (₹26,999 / 9,031 pieces); humans read digits
    # instantly, only the audio layer needs words. The char guard must check
    # the EXPANDED text, since that's what's actually sent to (and billed by)
    # ElevenLabs -- expansion makes the payload longer than the stored script.
    tts_text = gates.normalize_currency_for_tts(script)
    tts_text = gates.normalize_piece_count_for_tts(tts_text)
    if len(tts_text) > ELEVENLABS_MAX_SCRIPT_CHARS:
        print(f"ERROR: TTS text is {len(tts_text)} chars after currency expansion, over the {ELEVENLABS_MAX_SCRIPT_CHARS}-char hard guard. Refusing to call ElevenLabs.", file=sys.stderr)
        sys.exit(1)

    api_key = get_secret("ELEVENLABS_API_KEY")
    voice_id = get_secret("ELEVENLABS_VOICE_ID")
    if not api_key or not voice_id:
        print("ERROR: ELEVENLABS_API_KEY / ELEVENLABS_VOICE_ID not set.", file=sys.stderr)
        sys.exit(1)

    from elevenlabs.client import ElevenLabs

    last_error: Exception | None = None
    for attempt in range(1, TTS_MAX_ATTEMPTS + 1):
        try:
            client = ElevenLabs(api_key=api_key, timeout=TTS_TIMEOUT_S)
            audio_chunks = client.text_to_speech.convert(
                voice_id,
                text=tts_text,
                # Verified live 2026-07-05: the brief's "eleven_flash_v2.5" (period)
                # 400s with "invalid_uid" -- ElevenLabs' real model ID uses an
                # underscore, confirmed against their own docs.
                model_id=TTS_MODEL_ID,
                output_format="mp3_44100_128",
                # Voice A/B/C test, operator-confirmed 2026-07-06: Test B (this
                # model + similarity_boost 0.9) over Test C (eleven_multilingual_v2,
                # 2x the cost per char). Locked as the standing default, not just
                # that one test's settings -- do not revert without a new test.
                voice_settings=TTS_VOICE_SETTINGS,
            )
            with open(output_path, "wb") as f:
                for chunk in audio_chunks:
                    f.write(chunk)
            return
        except Exception as e:
            last_error = e
            print(f"WARN: ElevenLabs TTS call failed on attempt {attempt}/{TTS_MAX_ATTEMPTS}: {e}", file=sys.stderr)
            if attempt < TTS_MAX_ATTEMPTS:
                # provider_failure=True -- same longer backoff class as a
                # real script-gen provider outage, not a content-gate miss.
                _retry_backoff_sleep(attempt, provider_failure=True)

    raise TTSGenerationError(f"ElevenLabs TTS failed {TTS_MAX_ATTEMPTS} attempt(s): {last_error}")


def generate_silent_placeholder_audio(output_path: Path, duration_s: float) -> None:
    """--no-tts path: a silent audio track of the estimated voiceover length,
    so assembly can be verified end-to-end without spending ElevenLabs credits."""
    import subprocess
    subprocess.run(
        [
            "ffmpeg", "-y", "-f", "lavfi", "-i", f"anullsrc=r=44100:cl=mono",
            "-t", str(duration_s), "-q:a", "9", str(output_path),
        ],
        check=True, capture_output=True,
    )


def estimate_voiceover_duration_s(script: str) -> float:
    """~150 wpm conversational speaking rate -- used only for --no-tts
    placeholder audio length; the real pipeline reads the actual ElevenLabs
    output's duration via ffprobe once TTS is live."""
    words = len(script.split())
    return (words / 150.0) * 60.0


# ── STEP 7: assembly ────────────────────────────────────────────────────────────

def get_clip_duration(path: Path) -> float:
    with VideoFileClip(str(path)) as clip:
        return clip.duration


# Visual assembly rewrite, 2026-07-06 (operator directive): the previous
# cover-crop-and-fill approach is what caused the composite/lifestyle/
# off-center-crop bugs this session -- cover-cropping assumes the subject
# is centered and fills the frame, which retailer photos often don't do.
# Replaced with SOC-AUTO-01's proven pattern instead of building smarter
# classifiers around a fundamentally fragile approach: contained-fit
# foreground (the product image scaled to FIT within a bounded box,
# centered, never cropped -- safe regardless of the source image's aspect
# ratio or subject position) + a blurred cover-crop of the SAME image as
# full-frame background fill. Ported directly from
# social-automation/media_processor.py's _scale_to_fill + GaussianBlur(20)
# + Brightness(0.40) + _scale_to_contain combination. Zoom applies only to
# the sharp foreground; the blurred background stays static per clip.
FG_SIZE = TARGET_W  # 1080 -- foreground box is a square matching frame width
FG_Y = (TARGET_H - FG_SIZE) // 2  # vertically centered, matches SOC-AUTO-01's FG_Y


def _scale_to_fill_pil(image: Image.Image, target_w: int, target_h: int) -> Image.Image:
    """Cover-crop to exact target size. Ported from social-automation/
    media_processor.py::_scale_to_fill -- used ONLY for the blurred
    background layer here, never the sharp product image."""
    img_w, img_h = image.size
    scale = max(target_w / img_w, target_h / img_h)
    new_w, new_h = int(img_w * scale), int(img_h * scale)
    resized = image.resize((new_w, new_h), Image.LANCZOS)
    left = (new_w - target_w) // 2
    top = (new_h - target_h) // 2
    return resized.crop((left, top, left + target_w, top + target_h))


def make_ken_burns_clip(image_path: Path, duration_s: float, zoom: float = KEN_BURNS_ZOOM):
    raw = Image.open(image_path).convert("RGB")

    bg_img = _scale_to_fill_pil(raw.copy(), TARGET_W, TARGET_H)
    bg_img = bg_img.filter(ImageFilter.GaussianBlur(radius=20))
    bg_img = ImageEnhance.Brightness(bg_img).enhance(0.40)
    bg_arr = np.array(bg_img)

    fg_img = raw.copy()
    fg_img.thumbnail((FG_SIZE, FG_SIZE), Image.LANCZOS)
    fg_canvas = Image.new("RGB", (FG_SIZE, FG_SIZE), (255, 255, 255))
    fg_canvas.paste(fg_img, ((FG_SIZE - fg_img.width) // 2, (FG_SIZE - fg_img.height) // 2))
    fg_arr = np.array(fg_canvas)

    def make_frame(t):
        frame = bg_arr.copy()
        scale = 1.0 + zoom * (t / duration_s)
        new_size = max(FG_SIZE, int(FG_SIZE * scale))
        zoomed = np.array(Image.fromarray(fg_arr).resize((new_size, new_size), Image.LANCZOS))
        left = (new_size - FG_SIZE) // 2
        zoomed = zoomed[left:left + FG_SIZE, left:left + FG_SIZE]
        frame[FG_Y:FG_Y + FG_SIZE, :] = zoomed
        return frame

    return VideoClip(make_frame, duration=duration_s)


def download_images(urls: list[str], max_images: int = 6, prefix: str = "product") -> list[Path]:
    # Verified 2026-07-05 on a real run: Shopify serves some product images as
    # transparent cutout PNGs (this candidate: 5 of 6, ~52% transparent
    # pixels), despite the file being saved with a ".jpg" extension here.
    # moviepy's ImageClip drops the alpha channel and reads the raw RGB
    # values underneath -- PNGs conventionally store RGB=(0,0,0) in fully
    # transparent regions, so those areas rendered as solid black in the
    # final video. Flatten onto white here, once, at download time, so every
    # downstream consumer (Ken Burns, gates, everything) always sees a plain
    # opaque JPEG regardless of what format the source actually was.
    paths = []
    for i, url in enumerate(urls[:max_images]):
        resp = requests.get(url, timeout=20)
        resp.raise_for_status()
        path = TEMP_DOWNLOAD / f"{prefix}_{i}.jpg"
        img = Image.open(io.BytesIO(resp.content))
        if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
            img = img.convert("RGBA")
            flattened = Image.new("RGB", img.size, (255, 255, 255))
            flattened.paste(img, mask=img.split()[3])
            img = flattened
        else:
            img = img.convert("RGB")
        img.save(path, "JPEG", quality=95)
        paths.append(path)
    return paths


# Real bug found on operator visual review, 2026-07-06: official LEGO
# "lifestyle" photos (product staged in a room, often off-center in the
# source frame) get center-cropped through the middle of the room, cutting
# off the actual product -- the cover-resize+center-crop math is correct
# for a centered product, but lifestyle shots were never centered to begin
# with. Fix is filtering, not smarter cropping: only use STUDIO shots
# (plain white/neutral background, product centered and filling the frame)
# for Ken Burns, since those are safe to center-crop by construction.
#
# Heuristic verified against 6 real MyBrickHouse images for one candidate:
# true studio shots (product_0/1/2) had all 4 corner patches at pure white,
# (255,255,255), zero variance across corners. The 3 real lifestyle photos
# (product_3/4/5) had corner values as low as 32-224 with high variance
# (17-60) from visible room/furniture/prop color. A tight per-channel
# whiteness floor plus a cross-corner uniformity check cleanly separated
# both classes on this real data with no ambiguous cases.
_STUDIO_WHITE_FLOOR = 235
_STUDIO_UNIFORMITY_MAX_STD = 15
_STUDIO_CORNER_PATCH = 25
MIN_STUDIO_IMAGES = 3


def is_studio_image(path: Path) -> bool:
    img = Image.open(path).convert("RGB")
    w, h = img.size
    patch = _STUDIO_CORNER_PATCH
    corners = [
        np.array(img.crop((0, 0, patch, patch))).mean(axis=(0, 1)),
        np.array(img.crop((w - patch, 0, w, patch))).mean(axis=(0, 1)),
        np.array(img.crop((0, h - patch, patch, h))).mean(axis=(0, 1)),
        np.array(img.crop((w - patch, h - patch, w, h))).mean(axis=(0, 1)),
    ]
    means = np.array(corners)  # shape (4, 3)
    if means.min() < _STUDIO_WHITE_FLOOR:
        return False
    if means.std(axis=0).max() > _STUDIO_UNIFORMITY_MAX_STD:
        return False
    return True


# Second real bug found on closer operator review of the qc_frames the
# studio/lifestyle filter above produced, 2026-07-06: some images pass the
# corner check (their outer edges/margins are genuinely white) but are
# actually TWO images side by side -- e.g. a box-cover photo abutting a
# separate built-model shot, each with its own local background, meeting at
# a seam well inside the corners. Center-cropping one of these shows a
# partial sliver of the other element bleeding in at the frame edge.
#
# Third bug, same day: the first fix used a FIXED absolute content-fraction
# threshold (0.45), calibrated against a side-by-side composite where each
# half filled most of the frame (peaks ~0.73-0.75). It completely missed a
# real vertically-stacked exploded/modular diagram (a tower shown as 4
# separate segments stacked with white gaps) because that image is a THIN
# subject on a WIDE canvas -- its row-wise content fraction never exceeds
# ~0.16 anywhere, so it never crossed the fixed 0.45 threshold at all.
#
# Fourth bug, same day: the first attempted fix (a threshold relative to
# the profile's GLOBAL peak) traded one failure for another -- it fixed the
# exploded-diagram case but then missed the ORIGINAL side-by-side composite,
# because a global-peak-relative floor can't tell "a real gap between two
# similar-height peaks" from "a shallower but still-separate band elsewhere
# in the same profile" (verified by testing both fixture images together,
# not one at a time, after the first "fix" silently regressed the other
# case -- exactly the mistake being corrected here).
#
# Final approach: real peak/valley prominence, evaluated LOCALLY per pair of
# neighboring peaks, not against one global number. Find local maxima in the
# profile, then for each adjacent pair, check whether the valley between
# them drops to less than half of the SMALLER of the two peaks -- if so
# they're genuinely separate regions; if not, they're one region with minor
# internal wobble (e.g. box-art texture). This self-calibrates per-peak
# rather than needing one constant to work across wildly different content
# densities.
#
# Verified against 6 real fixture images together in one test (not
# sequentially, to catch exactly the kind of regression above): 2 confirmed
# composites (Eiffel side-by-side box+product, Barad-dur vertical exploded
# stack) and 4 confirmed single-subject studio shots, all classified
# correctly with no cross-regressions.
_COMPOSITE_ACTIVE_FLOOR = 0.02
_COMPOSITE_VALLEY_DROP_RATIO = 0.5


def _count_content_regions(profile: np.ndarray) -> int:
    active = profile >= _COMPOSITE_ACTIVE_FLOOR
    idx = np.where(active)[0]
    if len(idx) == 0:
        return 0
    start, end = idx[0], idx[-1] + 1
    span = profile[start:end]
    m = len(span)
    if m < 3:
        return 1
    peaks = [i for i in range(1, m - 1) if span[i] >= span[i - 1] and span[i] >= span[i + 1] and span[i] > _COMPOSITE_ACTIVE_FLOOR]
    if not peaks:
        return 1
    regions = [[peaks[0]]]
    for p in peaks[1:]:
        prev_peak_idx = regions[-1][-1]
        valley = span[prev_peak_idx:p + 1].min()
        peak_left, peak_right = span[prev_peak_idx], span[p]
        if valley <= _COMPOSITE_VALLEY_DROP_RATIO * min(peak_left, peak_right):
            regions.append([p])
        else:
            regions[-1].append(p)
    return len(regions)


def has_composite_seam(path: Path) -> bool:
    img = Image.open(path).convert("RGB")
    arr = np.array(img)
    is_content = np.any(arr < _STUDIO_WHITE_FLOOR, axis=-1)
    col_frac = is_content.mean(axis=0)
    row_frac = is_content.mean(axis=1)
    col_kernel = np.ones(max(15, len(col_frac) // 100))
    col_kernel /= col_kernel.sum()
    row_kernel = np.ones(max(15, len(row_frac) // 100))
    row_kernel /= row_kernel.sum()
    col_smoothed = np.convolve(col_frac, col_kernel, mode="same")
    row_smoothed = np.convolve(row_frac, row_kernel, mode="same")
    return _count_content_regions(col_smoothed) >= 2 or _count_content_regions(row_smoothed) >= 2


def classify_image(path: Path) -> str:
    """Returns 'studio', 'lifestyle', or 'composite'."""
    if not is_studio_image(path):
        return "lifestyle"
    if has_composite_seam(path):
        return "composite"
    return "studio"


def filter_studio_images(paths: list[Path]) -> list[Path]:
    kept = []
    for p in paths:
        cls = classify_image(p)
        print(f"  {p.name}: {cls}", file=sys.stderr)
        if cls == "studio":
            kept.append(p)
    return kept


# [IMG-DIAG] instrumentation (diagnostic only, no filtering behavior change):
# the image-count question ("how many images does Brickset/Rebrickable
# actually return, how many survive the composite/off-center filters, how
# many end up in the middle section") has so far only ever been answered by
# re-reading this code on demand -- never measured. Logs one structured line
# per candidate so real numbers can be collected across several live
# generations instead of guessed from architecture. Every count is the
# number BEFORE any subsequent cap/filter is applied, so the four fields
# form a strict funnel (api_returned >= downloaded >= studio_kept, then
# final_middle_count includes any Rebrickable top-up).
def _log_image_diag(set_number: str, api_returned: int, downloaded: int,
                    studio_kept: int, rebrickable_used: bool, final_middle_count: int) -> None:
    print(
        f"[IMG-DIAG] set={set_number} brickset_api_returned={api_returned} "
        f"downloaded(capped)={downloaded} studio_kept={studio_kept} "
        f"rebrickable_fallback_used={rebrickable_used} final_middle_count={final_middle_count}",
        file=sys.stderr,
    )


def resolve_candidate_images(candidate: dict) -> list[Path]:
    """Images: Brickset getAdditionalImages PRIMARY, Rebrickable single main
    image FALLBACK (2026-07-06, matches social-automation/scraper.py's
    proven pattern) -- never retailer photos. Studio/lifestyle/composite
    classification still runs as defense-in-depth, not the primary filter,
    since Brickset images are expected to be clean by construction (same
    assumption SOC-AUTO-01 relies on)."""
    set_number = candidate.get("set_number")
    if not set_number:
        print(f"  [no set number extracted for {candidate['title']} -- cannot fetch Brickset images]", file=sys.stderr)
        return []

    print(f"  [Brickset images for {candidate['title']} (set {set_number})]", file=sys.stderr)
    brickset_urls = brickset_gallery_images(set_number)
    # Every official photo Brickset returns (9 to 28 in practice), bounded at 40, is downloaded before
    # the studio and composite tests pick the clean ones; the tests themselves are unchanged.
    downloaded = download_images(brickset_urls, prefix="brickset", max_images=40)
    studio = filter_studio_images(downloaded)
    if len(studio) >= MIN_STUDIO_IMAGES:
        _log_image_diag(set_number, len(brickset_urls), len(downloaded), len(studio), False, len(studio))
        return studio

    rb_url = rebrickable_main_image(set_number)
    if not rb_url:
        print("  [Rebrickable fallback: no main image found]", file=sys.stderr)
        _log_image_diag(set_number, len(brickset_urls), len(downloaded), len(studio), False, len(studio))
        return studio
    print(f"  [Rebrickable fallback image for {candidate['title']}]", file=sys.stderr)
    rb_downloaded = download_images([rb_url], prefix="rebrickable")
    rb_studio = filter_studio_images(rb_downloaded)
    final = studio + rb_studio
    _log_image_diag(set_number, len(brickset_urls), len(downloaded), len(studio), True, len(final))
    return final


def slugify(title: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    return s[:60]


# ── STEP 6b: captions (v1, approved style) ──────────────────────────────────────
#
# Transcribes the ACTUAL rendered audio (not the intended script text) --
# this is deliberate: it catches real TTS mispronunciation the same way the
# earlier "rupees" vs "RS" bug was caught by transcription, not by trusting
# the input. openai-whisper's default segmentation is already sentence/
# phrase-level, not word-level, matching the approved style directly.
#
# 2026-08-21 addition, real incident (story #43, video_posts id
# cc843a50-d5ee-467f-ae05-d328e2582c49): the "base" model (cheapest/least
# accurate tier) mis-heard "For the die-hard Andy Weir fan" as "...for the
# diehard" / "and the rear fan..." -- a segment-boundary split that
# corrupted the two-word author name into "rear", burned onto the actual
# video. The transcribe-the-real-audio design stays (still the only thing
# catching genuine TTS mispronunciation) -- the fix is making Whisper's
# recognition smarter about known vocabulary, via `initial_prompt`, plus a
# guardrail gate for when the bias still isn't enough (see
# gates.gate_caption_fidelity). initial_prompt nudges recognition toward
# the correct word only when the audio is genuinely ambiguous -- it does
# not override a clearly, consistently mispronounced word, since that's
# still the thing this whole design exists to catch.

_MULTIWORD_PROPER_NOUN_RE = re.compile(r"[A-Z][a-zA-Z']*(?:\s+[A-Z][a-zA-Z']*)+")


def extract_caption_glossary(sanitized_script: str, set_title: str) -> list[str]:
    """Pulls likely named entities out of a script + set title, for biasing
    Whisper's transcription (initial_prompt below) and for
    gates.gate_caption_fidelity's post-transcription fuzzy-match check.

    Two sources:
      1. sanitized_script -- multi-word runs of Title-Case tokens (catches
         "Andy Weir", "Ryland Grace", etc). Deliberately does NOT exclude
         a run that happens to start a sentence (e.g. "Ryland Grace,
         saving Earth..." -- "Ryland Grace" is literally this sentence's
         first two words) -- the regex already requires 2+ consecutive
         Title-Case words to match at all, which is itself a strong enough
         signal; a same-sentence *single* capitalized word being ambiguous
         (ordinary sentence-initial capitalization) doesn't carry over to
         a genuine multi-word run, and excluding position-0 runs would
         have silently dropped "Ryland Grace" from this exact real script.
      2. set_title -- video_posts has no separate franchise/IP column
         (checked 2026-08-21); set_title is the only title-like field
         available. Only keeps a title-derived term if it also appears
         verbatim (case-insensitive) somewhere in sanitized_script --
         titles are Title-Case for their entire length (e.g. "LEGO Star
         Wars The Razor Crest" is one unbroken 5-word capitalized run), so
         without this filter, title-derived terms are frequently compound
         phrases nobody ever actually says as a unit (that script says
         "This is The Razor Crest" and, separately, "a Star Wars fan" --
         never the two together). Verified live: without this filter,
         "Star Wars The Razor Crest" false-positived at 72% similarity
         against real, correct captions for a real published story (#28).
    """
    terms: list[str] = []

    for sentence in re.split(r"(?<=[.!?])\s+", sanitized_script.strip()):
        for match in _MULTIWORD_PROPER_NOUN_RE.finditer(sentence.strip()):
            terms.append(match.group().strip())

    script_norm = re.sub(r"[^\w\s]", " ", sanitized_script.lower())
    script_norm = re.sub(r"\s+", " ", script_norm)
    for match in _MULTIWORD_PROPER_NOUN_RE.finditer(set_title):
        candidate = match.group().strip()
        candidate_norm = re.sub(r"[^\w\s]", " ", candidate.lower()).strip()
        if f" {candidate_norm} " in f" {script_norm} ":
            terms.append(candidate)

    seen: set[str] = set()
    deduped: list[str] = []
    for t in terms:
        key = t.lower()
        if key not in seen:
            seen.add(key)
            deduped.append(t)
    return deduped


_NUMERAL_RE = re.compile(r"\b[\d,]+\b")


def extract_caption_numerals(sanitized_script: str) -> list[str]:
    """Pulls multi-digit numbers out of a script -- a separate, adjacent
    check to extract_caption_glossary()'s word-based terms, for the same
    reason: Whisper doesn't just mishear names, it can mishear numbers too.
    Added 2026-08-22, real incident: story #48's "LEGO Technic Porsche 911
    GT3 R..." was transcribed as "...Porsche 9, whatever GT3R...", "911"
    replaced by "whatever" -- G11 didn't catch it because bare numbers
    were never in scope for extract_caption_glossary() (its regex only
    matches Title-Case WORD runs).

    Returns normalized (comma-stripped) digit strings, e.g. "1,313" ->
    "1313" -- caption text is normalized the same way before comparison,
    so formatting differences (Whisper's comma placement, if any) don't
    matter. Deliberately excludes single-digit numbers ("8-speed
    gearbox") -- low specificity, a single-digit ASR slip is a much lower-
    stakes and much noisier thing to gate on than a multi-digit identifier
    like a model number, piece count, or price.

    Unlike glossary terms (checked with a fuzzy-match fallback -- a real
    near-miss spelling is still meaningful signal), numerals are checked
    for EXACT presence only in gates.gate_caption_fidelity(). A "70%
    similar" digit string isn't a meaningful category the way a close
    spelling variant is -- either the number is there or it was replaced
    by something else entirely (as "911" was, by "whatever").
    """
    numerals: list[str] = []
    seen: set[str] = set()
    for match in _NUMERAL_RE.finditer(sanitized_script):
        digits = match.group().replace(",", "")
        if len(digits) < 2 or not digits.isdigit():
            continue
        if digits not in seen:
            seen.add(digits)
            numerals.append(digits)
    return numerals


_CAPTION_FONT_CANDIDATES = [
    "C:/Windows/Fonts/arialbd.ttf",
    "C:/Windows/Fonts/arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/System/Library/Fonts/Helvetica.ttc",
]


def _caption_font(size: int):
    from PIL import ImageFont
    for path in _CAPTION_FONT_CANDIDATES:
        try:
            return ImageFont.truetype(path, size)
        except (IOError, OSError):
            continue
    return ImageFont.load_default()


_MAX_CAPTION_SEGMENT_SECONDS = 12.0


def _cap_caption_segment_duration(segments: list[dict], max_seconds: float = _MAX_CAPTION_SEGMENT_SECONDS) -> list[dict]:
    """Splits any segment longer than max_seconds into shorter, evenly-timed
    sub-segments by word count. Whisper's segmentation is normally already
    phrase-level (this is a no-op almost always) -- added 2026-08-21
    because `initial_prompt` (see transcribe_for_captions) can unpredictably
    suppress segmentation on the "base" model in a way that does NOT
    reliably correlate with prompt length or which specific terms it
    contains: verified on the same audio, same-length prompts --
    "Andy Weir, Ryland Grace." produced 10 normal phrase-level segments,
    while "Ryland Grace, Netflix Premium." collapsed to 3 segments (one a
    single 30-second block covering nearly half the video). Not something
    that can be reliably engineered around by curating prompt wording --
    this is a structural safety net against ANY cause of an oversized
    segment, not a fix for one specific prompt-wording quirk. No word-level
    timestamps exist to split on precisely (that would need
    word_timestamps=True, a bigger change than this bug needs) -- an even
    word-count split across the segment's original time span is an
    approximation, not exact per-word timing, but keeps every on-screen
    caption card within a readable duration."""
    capped: list[dict] = []
    for seg in segments:
        duration = seg["end"] - seg["start"]
        words = seg["text"].split()
        if duration <= max_seconds or len(words) <= 1:
            capped.append(seg)
            continue
        n_chunks = max(2, math.ceil(duration / max_seconds))
        chunk_size = math.ceil(len(words) / n_chunks)
        for i in range(0, len(words), chunk_size):
            chunk_words = words[i:i + chunk_size]
            if not chunk_words:
                continue
            frac_start = i / len(words)
            frac_end = min(1.0, (i + chunk_size) / len(words))
            capped.append({
                "start": seg["start"] + frac_start * duration,
                "end": seg["start"] + frac_end * duration,
                "text": " ".join(chunk_words),
            })
    return capped


def transcribe_for_captions(audio_path: Path, initial_prompt: str | None = None) -> list[dict]:
    import whisper
    model = whisper.load_model("base")
    result = model.transcribe(str(audio_path), initial_prompt=initial_prompt)
    segments = [
        {"start": s["start"], "end": s["end"], "text": s["text"].strip()}
        for s in result["segments"] if s["text"].strip()
    ]
    return _cap_caption_segment_duration(segments)


def transcribe_words(audio_path: Path, initial_prompt: str | None = None) -> list[dict]:
    """Word timestamps of the rendered audio. Used for TIMING only: the on-screen words come from the script
    (script_captions.caption_segments), so a mis-heard word can no longer reach the screen (F-N36)."""
    import whisper
    model = whisper.load_model("base")
    result = model.transcribe(str(audio_path), initial_prompt=initial_prompt, word_timestamps=True)
    words = []
    for s in result["segments"]:
        words.extend(s.get("words") or [])
    return script_captions.timing_words(words)


def _wrap_caption_text(draw, text: str, font, max_width: int) -> list[str]:
    words = text.split()
    lines, line = [], ""
    for word in words:
        test = (line + " " + word).strip()
        if draw.textbbox((0, 0), test, font=font)[2] > max_width and line:
            lines.append(line)
            line = word
        else:
            line = test
    if line:
        lines.append(line)
    return lines


def burn_captions(video_path: Path, segments: list[dict], output_path: Path) -> None:
    """Bottom-third, white text, dark outline, full-sentence -- approved v1
    style. Renders via PIL per-segment (not moviepy TextClip, which needs
    ImageMagick) for consistency with the rest of this pipeline's manual
    frame compositing."""
    from PIL import ImageDraw
    from moviepy.editor import CompositeVideoClip

    base = VideoFileClip(str(video_path))
    font = _caption_font(56)
    max_width = int(TARGET_W * 0.85)
    caption_y = int(TARGET_H * 0.78)  # bottom-third

    def make_frame(t):
        frame = np.zeros((TARGET_H, TARGET_W, 4), dtype=np.uint8)  # transparent
        seg = next((s for s in segments if s["start"] <= t <= s["end"]), None)
        if seg is None:
            return frame
        img = Image.fromarray(frame, "RGBA")
        draw = ImageDraw.Draw(img)
        lines = _wrap_caption_text(draw, seg["text"], font, max_width)
        line_height = int(font.size * 1.3)
        total_h = line_height * len(lines)
        y = caption_y - total_h // 2
        for line in lines:
            w = draw.textbbox((0, 0), line, font=font)[2]
            x = (TARGET_W - w) // 2
            # dark outline: draw offset copies behind the white fill
            for dx, dy in ((-2, -2), (-2, 2), (2, -2), (2, 2), (-2, 0), (2, 0), (0, -2), (0, 2)):
                draw.text((x + dx, y + dy), line, font=font, fill=(0, 0, 0, 255))
            draw.text((x, y), line, font=font, fill=(255, 255, 255, 255))
            y += line_height
        return np.array(img)

    caption_clip = VideoClip(lambda t: make_frame(t)[:, :, :3], duration=base.duration)
    mask_clip = VideoClip(lambda t: make_frame(t)[:, :, 3] / 255.0, duration=base.duration, ismask=True)
    caption_clip = caption_clip.set_mask(mask_clip)

    final = CompositeVideoClip([base, caption_clip]).set_audio(base.audio)
    final.write_videofile(str(output_path), fps=FPS, codec="libx264", audio_codec="aac", logger=None)


# ── Gate Remediation Architecture (2026-08-29), Tier 2 for G11 ─────────────
#
# One automatic re-render on a G11 (caption-fidelity) failure, before it
# ever reaches a human. Unlike G1-G10 (a script problem, fixed by
# regenerating the SCRIPT), G11 is a rendering/ASR-layer problem -- the
# script already passed every pre-TTS gate, including G5 factuality, so the
# TEXT is not in question. What's resolvable by regeneration here is the
# render itself: ElevenLabs' TTS output and Whisper's transcription of it
# are each not fully deterministic run-to-run, so a second independent
# take is a genuine remediation attempt, not theater -- the same
# "resolvable by regeneration" logic Tier 2 already uses for a bad script,
# one layer further down the pipeline.
MAX_CAPTION_ATTEMPTS = 2  # 1 real render + 1 automatic retry on G11 failure


def render_with_caption_gate(
    script: str,
    image_paths: list[Path],
    output_path: Path,
    set_title: str,
    placeholder_anchors: bool = False,
    no_tts: bool = False,
    phase_mark=None,
) -> tuple[float, list[dict], gates.GateResult, bool]:
    """phase_mark (issue #200): optional callable(name) recording a wall-clock
    mark after each sub-step (tts / assemble / whisper / burn), per attempt.

    Generates TTS, assembles the video, transcribes it, burns captions,
    and checks G11 -- retrying the WHOLE sequence once (fresh TTS call,
    fresh Whisper pass) if G11 fails, before accepting a final result.
    Shared by both the daily generation path (main()) and --rerender, so
    this remediation isn't something only fresh stories get.

    Returns (total_duration, caption_segments, g11_result, retried).
    `retried` lets the caller build an accurate escalation_note distinguishing
    "failed once, fixed itself" from "failed twice, needs a human."

    Never retries a --no-tts dry run: there's no real audio divergence to
    retry against a silent placeholder track, and it would spend real
    Whisper compute re-transcribing silence for no reason.

    On exit, output_path holds exactly one file: the captioned render.
    Same single-artifact rule as the rest of this pipeline (see the
    pre-caption/captioned collapse this replaces) -- no second file left on
    disk that could be mistakenly referenced as "the" video for this run.
    """
    caption_glossary = extract_caption_glossary(script, set_title)
    caption_numerals = extract_caption_numerals(script)
    caption_initial_prompt = ", ".join(caption_glossary + caption_numerals) + "." if (caption_glossary or caption_numerals) else None
    print(f"Caption glossary ({len(caption_glossary)} term(s)): {caption_glossary}")
    print(f"Caption numerals ({len(caption_numerals)}): {caption_numerals}")

    retried = False
    for attempt in range(1, MAX_CAPTION_ATTEMPTS + 1):
        audio_path = TEMP_DOWNLOAD / "voiceover.mp3"
        if no_tts:
            est_duration = estimate_voiceover_duration_s(script)
            audio_path = TEMP_DOWNLOAD / "voiceover_silent.wav"
            generate_silent_placeholder_audio(audio_path, est_duration)
            print(f"--no-tts: silent placeholder audio, estimated duration {est_duration:.1f}s")
        else:
            generate_tts(script, audio_path)
        if phase_mark:
            phase_mark(f"tts_attempt{attempt}")

        total_duration = assemble_video(image_paths, audio_path, output_path, placeholder_anchors=placeholder_anchors)
        print(f"\nRendered: {output_path}")
        print(f"Total duration: {total_duration:.1f}s")
        if phase_mark:
            phase_mark(f"assemble_attempt{attempt}")
        if total_duration > 90:
            print("WARNING: video exceeds 90s — IG Reels/YT Shorts may reject or truncate.")

        print("Transcribing rendered audio for timing only (Whisper word times; the on-screen words are the script's)...")
        timing = transcribe_words(output_path, initial_prompt=caption_initial_prompt)
        if phase_mark:
            phase_mark(f"whisper_attempt{attempt}")
        try:
            segments = script_captions.caption_segments(script, timing)
            timing_problem = None
        except ValueError as e:
            # No speech timing (e.g. a silent dry run): nothing can be timed, so the gate fails below.
            segments, timing_problem = [], str(e)
        captioned_path = output_path.with_name(output_path.stem + "_captioned.mp4")
        burn_captions(output_path, segments, captioned_path)
        if phase_mark:
            phase_mark(f"burn_captions_attempt{attempt}")

        # F-N36: the on-screen text must equal the approved script word for word. An exact check; a mismatch
        # fails the video and it is never approved, not even as an exception.
        gate = script_captions.gate_script_caption(script, segments)
        reason = gate.reason if timing_problem is None else f"{gate.reason}; {timing_problem}"
        g11_result = gates.GateResult(gate.gate, gate.passed, reason)
        print(f"  [{'PASS' if g11_result.passed else 'FAIL'}] {g11_result.gate}: {g11_result.reason}")

        # Bug found 2026-07-06, confirmed via SHA256 (not just file size):
        # the pre-caption render and the captioned render used to coexist
        # as two files, and video_posts.video_path pointed at the WRONG
        # one. Collapse to exactly one artifact per attempt, every attempt.
        output_path.unlink()
        captioned_path.rename(output_path)

        if g11_result.passed or no_tts or attempt == MAX_CAPTION_ATTEMPTS:
            if retried:
                print(f"Captioned (after {attempt} attempt(s), sole output for this run): {output_path}")
            else:
                print(f"Captioned (sole output for this run): {output_path}")
            return total_duration, segments, g11_result, retried

        retried = True
        print(f"G11 failed on attempt {attempt}/{MAX_CAPTION_ATTEMPTS} -- re-rendering once (fresh TTS + Whisper pass) before escalating.", file=sys.stderr)

    raise AssertionError("unreachable -- loop always returns on its final attempt")


# ── STEP 6c: story badge ────────────────────────────────────────────────────
#
# "Story #N" pill, matching src/components/ui/Taglines.tsx::TaglineChip's
# exact brand style: Fredoka SemiBold text, Brick Yellow (#FFC72C) on Navy
# (#1a2332), fully rounded pill (TaglineChip uses border-radius: 999px).
# TaglineChip is a small web chip (CSS px on a browser viewport); scaled up
# here for a 1080x1920 video frame, not a literal 1:1 unit copy.
#
# Fredoka is loaded via next/font/google on the web side -- no local font
# file exists anywhere in this repo for Python/PIL to use. Fetched the
# actual static TTF from Google Fonts' public CSS2 API (not guessed or
# substituted) to scripts/video/fonts/Fredoka-SemiBold.ttf.
STORY_BADGE_FONT_PATH = BASE_DIR / "fonts" / "Fredoka-SemiBold.ttf"
_BOI_YELLOW = (255, 199, 44)   # #FFC72C
_BOI_NAVY = (26, 35, 50)       # #1a2332
_BADGE_FONT_SIZE = 44
_BADGE_PAD_X, _BADGE_PAD_Y = 36, 16
_BADGE_MARGIN = 40  # top-left offset from frame edge


def render_story_badge(story_number: int) -> "Image.Image":
    """Renders a standalone RGBA 'Story #N' pill badge, transparent
    background, sized to fit the text exactly (plus padding)."""
    from PIL import ImageDraw, ImageFont

    text = f"Story #{story_number}"
    font = ImageFont.truetype(str(STORY_BADGE_FONT_PATH), _BADGE_FONT_SIZE)

    probe = Image.new("RGBA", (10, 10))
    draw = ImageDraw.Draw(probe)
    bbox = draw.textbbox((0, 0), text, font=font)
    text_w, text_h = bbox[2] - bbox[0], bbox[3] - bbox[1]

    pill_w = text_w + _BADGE_PAD_X * 2
    pill_h = text_h + _BADGE_PAD_Y * 2

    badge = Image.new("RGBA", (pill_w, pill_h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(badge)
    draw.rounded_rectangle([0, 0, pill_w, pill_h], radius=pill_h // 2, fill=(*_BOI_NAVY, 255))
    draw.text((_BADGE_PAD_X - bbox[0], _BADGE_PAD_Y - bbox[1]), text, font=font, fill=(*_BOI_YELLOW, 255))
    return badge


def apply_story_badge(video_path: Path, story_number: int, output_path: Path) -> None:
    """Composites a persistent 'Story #N' badge, top-left corner, for the
    FULL video duration (intro + middle + outro) -- unlike captions, this
    is static content, not per-segment, so a single ImageClip suffices
    rather than a per-frame make_frame() function. Positioned well clear of
    the bottom-third caption band, so the two never overlap by
    construction."""
    from moviepy.editor import CompositeVideoClip, ImageClip

    badge_img = render_story_badge(story_number)
    badge_arr = np.array(badge_img)

    base = VideoFileClip(str(video_path))
    badge_clip = (
        ImageClip(badge_arr)
        .set_duration(base.duration)
        .set_position((_BADGE_MARGIN, _BADGE_MARGIN))
    )
    final = CompositeVideoClip([base, badge_clip]).set_audio(base.audio)
    final.write_videofile(str(output_path), fps=FPS, codec="libx264", audio_codec="aac", logger=None)
    base.close()
    base.close()


def assemble_video(image_paths: list[Path], audio_path: Path, output_path: Path, placeholder_anchors: bool) -> float:
    intro_path = MASTER_ASSETS / "intro_hook.mp4"
    outro_path = MASTER_ASSETS / "outro_signoff.mp4"

    if not intro_path.exists() or not outro_path.exists():
        if not placeholder_anchors:
            print(f"ERROR: {intro_path} and/or {outro_path} missing, and placeholder anchors not requested.", file=sys.stderr)
            sys.exit(1)
        print("WARN: master_assets clips absent — generating 2 solid-color 5s placeholder anchors for this dry run only.", file=sys.stderr)
        _make_placeholder_anchor(intro_path, (30, 60, 120), "INTRO PLACEHOLDER")
        _make_placeholder_anchor(outro_path, (120, 60, 30), "OUTRO PLACEHOLDER")

    intro_duration = get_clip_duration(intro_path)
    outro_duration = get_clip_duration(outro_path)
    print(f"Intro actual duration: {intro_duration:.2f}s | Outro actual duration: {outro_duration:.2f}s")

    with AudioFileClip(str(audio_path)) as audio:
        voiceover_duration = audio.duration
        per_image = voiceover_duration / len(image_paths)
        middle_clips = [make_ken_burns_clip(p, per_image) for p in image_paths]
        middle = concatenate_videoclips(middle_clips, method="compose").set_audio(audio.set_duration(voiceover_duration))
        middle = middle.set_duration(voiceover_duration)

        intro = VideoFileClip(str(intro_path)).resize(height=TARGET_H)
        outro = VideoFileClip(str(outro_path)).resize(height=TARGET_H)

        final = concatenate_videoclips([intro, middle, outro], method="compose")
        final.write_videofile(
            str(output_path),
            fps=FPS,
            codec="libx264",
            audio_codec="aac",
            logger=None,
        )
        total_duration = final.duration
        intro.close()
        outro.close()

    return total_duration


def _make_placeholder_anchor(path: Path, color: tuple[int, int, int], label: str) -> None:
    from PIL import ImageDraw
    img = Image.new("RGB", (TARGET_W, TARGET_H), color=color)
    draw = ImageDraw.Draw(img)
    draw.text((TARGET_W // 2 - 150, TARGET_H // 2), label, fill=(255, 255, 255))
    img_path = path.with_suffix(".png")
    img.save(img_path)
    clip = ImageClip(str(img_path)).set_duration(5).set_fps(FPS)
    clip.write_videofile(str(path), fps=FPS, codec="libx264", audio=False, logger=None)


# ── DB write ────────────────────────────────────────────────────────────────────

def insert_video_post(
    sb, candidate: dict, script: str, gate_report: gates.GateReport, video_path: Path,
    provider: str | None = None, input_tokens: int | None = None, output_tokens: int | None = None,
    escalation_note: dict | None = None,
    video_id: str | None = None, story_number: int | None = None, status: str = "rendered",
    storage_url: str | None = None, qc_frame_urls: list | None = None,
    gate_results: dict | None = None,
) -> tuple[str, int]:
    """Returns (video_id, story_number).

    Issue #201 (2026-09-26): the cloud path reserves story_number up front
    (reserve_story_number()) and passes it here together with its own
    pre-generated video_id, status='pending_approval', storage_url and
    qc_frame_urls -- the row is written only after the upload succeeded.
    When story_number is None (local/manual paths) the
    video_posts_story_number_trigger assigns one from the same sequence.

    provider/input_tokens/output_tokens added 2026-08-19 (migration
    20260819000000_video_provider_tracking) -- see ScriptGenResult's
    docstring for why.

    escalation_note added 2026-08-29 (Gate Remediation Architecture,
    migration 20260829000000_video_posts_escalation_note): None for a
    clean story -- see engine.build_escalation_note()."""
    row = {
        "set_title": candidate["title"],
        "set_number": candidate.get("set_number"),
        "store": candidate["store"],
        "product_url": candidate["product_url"],
        "price_inr": candidate["price_inr"],
        "script": script,
        "script_chars": len(script),
        "gate_results": gate_results if gate_results is not None else gate_report.as_dict(),
        "video_path": str(video_path),
        "status": status,
        "piece_count_discrepancy": candidate.get("piece_count_discrepancy"),
        "provider": provider,
        "input_tokens": input_tokens,
        "output_tokens": output_tokens,
        "escalation_note": escalation_note,
    }
    if video_id is not None:
        row["id"] = video_id
    if story_number is not None:
        row["story_number"] = story_number
    if storage_url is not None:
        row["storage_url"] = storage_url
    if qc_frame_urls is not None:
        row["qc_frame_urls"] = qc_frame_urls
    res = sb.table("video_posts").insert(row).execute()
    video_id, story_number = res.data[0]["id"], res.data[0]["story_number"]

    # Priority requeue consumption (added 2026-07-26): a set is now actually
    # regenerated, so stop force-picking it every day forever. Scoped by the
    # exact same WHERE conditions get_candidates() selects on, so this only
    # ever touches the row(s) that made this candidate a priority pick in the
    # first place -- a no-op for an ordinary (non-priority) candidate.
    set_number = candidate.get("set_number")
    if set_number:
        sb.table("content_rejections").update({
            "regeneration_priority": False,
            "requeued_at": datetime.now(timezone.utc).isoformat(),
        }).eq("set_number", set_number).eq("review_status", "cleared_for_regeneration").eq("regeneration_priority", True).execute()

    return video_id, story_number


def reserve_story_number(sb) -> int:
    """Issue #201: take the next story number from
    public.video_posts_story_number_seq WITHOUT creating a row, so the Story
    badge can be burned in before anything is written. A run killed after
    this leaves only a gap in the numbering -- never a half-finished row."""
    res = sb.rpc("reserve_story_number", {}).execute()
    n = res.data
    if isinstance(n, list):
        n = n[0] if n else None
    if isinstance(n, dict):
        n = next(iter(n.values()))
    if not isinstance(n, int):
        raise RuntimeError(f"reserve_story_number returned {res.data!r}, expected an integer")
    return n


def mark_posted(sb, video_id: str, platform: str) -> None:
    status_map = {"ig": "posted_ig", "yt": "posted_yt", "both": "posted_both"}
    if platform not in status_map:
        print(f"ERROR: platform must be one of ig|yt|both, got {platform!r}", file=sys.stderr)
        sys.exit(1)
    sb.table("video_posts").update({
        "status": status_map[platform],
        "posted_at": datetime.now(timezone.utc).isoformat(),
    }).eq("id", video_id).execute()
    print(f"Marked {video_id} as {status_map[platform]}.")


IST_OFFSET = timedelta(hours=5, minutes=30)


# Daily cap + 19:30 IST publish window: moved to cadence.py (issue #178,
# 2026-09-24) -- now per platform, shared with VID-QP's posting-day slots and
# the missed-slot watchdog. History: the day cap was root-caused 2026-07-07
# (two posts on 2026-07-06; nothing had ever checked it), and the fixed
# evening window was added the same day so a publish lands at a predictable
# 19:30 IST rather than the first tick after midnight. The poller keeps its
# */15 tick so a missed 19:30 tick is recovered at 19:45/20:00 the same
# evening.


# Biweekly rejection-review reminder, added 2026-07-07 (operator, explicit).
# Cron cannot cleanly express "every 14 days" -- rather than fight it, this
# runs on a plain WEEKLY cron and self-gates on a durably-stored
# last_reminder_sent_at instead of relying on cron cadence for the 14-day
# interval. `now_utc` is an explicit parameter on the pure-logic function
# (not read internally) so it's directly testable, same pattern as
# already_published_today_ist_at().
REJECTION_REMINDER_INTERVAL_DAYS = 14


def should_send_rejection_reminder_at(last_sent_at: datetime | None, now_utc: datetime) -> bool:
    """True if a reminder has never been sent, or >=14 days have passed
    since the last one. Does not look at whether anything is actually
    pending -- that's a separate check in check_and_send_rejection_reminder,
    kept apart so this function is a pure timer with nothing else to get
    wrong."""
    if last_sent_at is None:
        return True
    return (now_utc - last_sent_at) >= timedelta(days=REJECTION_REMINDER_INTERVAL_DAYS)


def check_and_send_rejection_reminder(sb) -> None:
    """--check-rejection-reminder entry point, run weekly by
    video-rejection-reminder.yml. Silent no-op (no email, no state change)
    unless BOTH: (a) >=14 days since the last reminder (or none ever sent),
    AND (b) at least one content_rejections row is still review_status=
    'pending'. If (a) holds but (b) doesn't, deliberately does NOT update
    last_reminder_sent_at -- the 14-day timer keeps counting from the last
    REAL send, not from an empty check, so the first genuinely-pending
    rejection after a long quiet stretch still gets flagged promptly rather
    than waiting out a reset window."""
    import notifier as notifier_mod

    state = sb.table("content_rejection_reminders").select("last_reminder_sent_at").eq("id", 1).single().execute().data
    last_sent_raw = (state or {}).get("last_reminder_sent_at")
    last_sent_at = datetime.fromisoformat(last_sent_raw) if last_sent_raw else None

    now_utc = datetime.now(timezone.utc)
    if not should_send_rejection_reminder_at(last_sent_at, now_utc):
        days_since = (now_utc - last_sent_at).days if last_sent_at else None
        print(f"Rejection reminder not due yet (last sent {days_since} day(s) ago, need >={REJECTION_REMINDER_INTERVAL_DAYS}). No-op.")
        return

    pending_res = (
        sb.table("content_rejections")
        .select("set_number, set_title, rejected_at, rejection_reason")
        .eq("review_status", "pending")
        .order("rejected_at")
        .execute()
    )
    pending_rows = pending_res.data

    if not pending_rows:
        print("Rejection reminder due, but zero pending rows -- staying silent, timer not reset.")
        return

    print(f"Sending rejection reminder: {len(pending_rows)} pending row(s).")
    notifier_mod.send_rejection_reminder(pending_rows)
    sb.table("content_rejection_reminders").update({"last_reminder_sent_at": now_utc.isoformat()}).eq("id", 1).execute()
    print(f"last_reminder_sent_at updated to {now_utc.isoformat()}.")


def check_and_send_pending_approval_digest(sb) -> None:
    """
    Issue #137, 2026-09-19: --check-pending-approval-digest entry point, run
    DAILY by video-pending-approval-digest.yml -- no interval-state table
    needed here unlike check_and_send_rejection_reminder above, since the
    schedule itself is already the interval (daily cron, daily digest).
    Silent no-op when both video_posts and quiet_panic_posts have zero
    pending_approval rows -- this is what #49/#55/#62/#66 needed: nothing
    ever resurfaced an unreviewed candidate after its one-time
    ready-for-review email, so this exists to close that gap.
    """
    import notifier as notifier_mod

    now_utc = datetime.now(timezone.utc)

    vidp4_res = (
        sb.table("video_posts")
        .select("story_number, set_title, created_at")
        .eq("status", "pending_approval")
        .order("created_at")
        .execute()
    )
    qp_res = (
        sb.table("quiet_panic_posts")
        .select("set_title, created_at")
        .eq("status", "pending_approval")
        .order("created_at")
        .execute()
    )

    rows = []
    for r in vidp4_res.data or []:
        created = datetime.fromisoformat(r["created_at"])
        rows.append({
            "pipeline": "VID-P4",
            "story_number": r.get("story_number"),
            "set_title": r.get("set_title"),
            "days_pending": (now_utc - created).days,
        })
    for r in qp_res.data or []:
        created = datetime.fromisoformat(r["created_at"])
        rows.append({
            "pipeline": "VID-QP",
            "story_number": None,
            "set_title": r.get("set_title"),
            "days_pending": (now_utc - created).days,
        })

    if not rows:
        print("Pending-approval digest: zero pending rows across both pipelines. No-op.")
        return

    rows.sort(key=lambda r: r["days_pending"], reverse=True)
    print(f"Sending pending-approval digest: {len(rows)} row(s) ({len(vidp4_res.data or [])} VID-P4, {len(qp_res.data or [])} VID-QP).")
    notifier_mod.send_pending_approval_digest(rows)


# Most rows one retry run will look at (P23). The queue of rows waiting for a
# retry is normally empty; the cap only bounds a backlog.
RETRY_ROW_LIMIT = 50


def retry_missing_platforms_all(sb) -> bool:
    """
    --retry-missing-platform entry point (issue #137, 2026-09-19). Finds every
    video_posts row stuck at status='posted_ig' or 'posted_yt' and retries
    the missing platform via publish.retry_missing_platform().

    Issue #178 (2026-09-24, Abhinav's decision on the question #137 left
    open): a retry COUNTS toward that platform's daily cap. It only runs
    inside an open VID-P4 slot (from 19:30 IST), and if the missing platform
    already went live today (a new post, or an earlier retry) it is deferred
    to the next slot -- never a second post on one platform in one day.
    Every deferral/outcome is recorded in publish_attempts.

    Return value drives the job exit code: False if any attempted retry is
    still failing (deferrals are not failures). Processes every stuck row
    regardless of earlier failures -- one platform's outage must not block
    retrying a different row.
    """
    import publish as publish_mod
    import cadence

    now_utc = datetime.now(timezone.utc)
    today = cadence.ist_date(now_utc)

    # Only the fields the retry reads (retry_missing_platform, cadence.record_attempt,
    # the log lines below), capped per run so a large backlog cannot grow each read.
    stuck_res = (
        sb.table("video_posts")
        .select("id, story_number, set_title, set_number, status, script, video_path, storage_url")
        .in_("status", ["posted_ig", "posted_yt"])
        .order("story_number")
        .limit(RETRY_ROW_LIMIT)
        .execute()
    )
    stuck_rows = stuck_res.data

    if not stuck_rows:
        print("retry_missing_platforms_all: zero posted_ig/posted_yt rows. No-op.")
        return True

    slot_open, slot_reason = cadence.slot_status(cadence.VIDP4, now_utc)
    if not slot_open:
        print(f"retry_missing_platforms_all: {len(stuck_rows)} row(s) waiting, deferred -- {slot_reason}.")
        for video_post in stuck_rows:  # P12 (c): no silent skips
            missing = "yt" if video_post["status"] == "posted_ig" else "ig"
            cadence.record_attempt(sb, cadence.VIDP4, video_post, "retry", "deferred", platform=missing, detail=slot_reason)
        return True

    print(f"retry_missing_platforms_all: {len(stuck_rows)} row(s) with a missing platform.")
    any_failed = False
    for video_post in stuck_rows:
        vid = video_post["id"]
        missing = "yt" if video_post["status"] == "posted_ig" else "ig"
        already = cadence.platform_posted_on(sb, cadence.VIDP4, missing, today)
        if already:
            msg = f"{missing} already posted today (video_posts {already}) -- deferred to next slot"
            print(f"\n--- Story #{video_post.get('story_number')} {vid}: {msg} ---")
            cadence.record_attempt(sb, cadence.VIDP4, video_post, "retry", "deferred", platform=missing, detail=msg)
            continue
        print(f"\n--- Retrying {missing} for {vid} ({video_post['set_title']}, story #{video_post.get('story_number')}) ---")
        result = publish_mod.retry_missing_platform(sb, video_post)
        if "error" in result:
            print(f"Retry still failing for {vid} ({result['platform']}): {result['error']}", file=sys.stderr)
            cadence.record_attempt(sb, cadence.VIDP4, video_post, "retry", "failed", platform=missing, detail=result["error"])
            any_failed = True
        else:
            print(f"Retry succeeded for {vid} ({result['platform']}).")
            cadence.record_attempt(sb, cadence.VIDP4, video_post, "retry", "posted", platform=missing)

    return not any_failed


# ── Re-render (full pipeline re-run against an EXISTING row) ────────────────────
#
# Process rule going forward: any post-hoc script/data correction always
# triggers a full re-render (audio + captions + badge), never a DB-only
# field edit -- that gap is exactly what left Story #4 (McLaren) and #5
# (Shopping Street) badge-less despite their underlying data being correct.
# This reuses the EXISTING approved script text (re-sanitized, never
# regenerated via Gemini/Cerebras -- the wording was already approved, only
# the piece-count digit formatting and downstream audio/captions/badge need
# to catch up to it) and re-runs every subsequent pipeline stage for real:
# new TTS (now includes piece-count word-spelling), new image resolution
# (current contained-fit + blurred-bg pipeline), new Whisper captions, new
# badge composite -- then re-uploads to the SAME storage_url filename
# (upsert overwrites in place, so the public URL a reviewer already has
# keeps working). Never touches `status`, `story_number`, or `id` -- this is
# a content refresh of an existing row, not a new post.
def rerender_video_post(sb, video_id: str, no_tts: bool = False) -> dict:
    row_res = sb.table("video_posts").select("*").eq("id", video_id).single().execute()
    row = row_res.data
    if not row:
        print(f"ERROR: no video_posts row found for id {video_id}", file=sys.stderr)
        sys.exit(1)

    print(f"\n=== Re-rendering Story #{row['story_number']}: {row['set_title']} (id {video_id}) ===")

    def sets_lookup(set_number: str) -> dict | None:
        res = sb.table("sets").select("pieces, theme").eq("set_number", set_number).limit(1).execute()
        return res.data[0] if res.data else None

    pieces = None
    if row.get("set_number"):
        catalog_row = sets_lookup(row["set_number"])
        pieces = catalog_row.get("pieces") if catalog_row else None

    # Excludes this row's own (previous) script from the opener-uniqueness
    # comparison set -- otherwise the candidate would compare against
    # itself and always fail at ~100% similarity.
    recent = get_recent_scripts_excluding(sb, video_id)

    # Re-runs sanitize_script (hence _format_piece_counts) on the EXISTING
    # stored script -- not a new generation. report.raw_script preserves
    # the pre-fix text as the audit trail; report.sanitized_script is the
    # corrected, TTS-ready canonical script.
    report = gates.run_all_gates(row["script"], pieces, sets_lookup, recent, row["price_inr"])
    if not report.passed_or_held:
        print("ERROR: existing script no longer passes gates after re-sanitization -- aborting, not re-rendering.", file=sys.stderr)
        for r in report.results:
            status = "PASS" if r.passed else "FAIL"
            print(f"  [{status}] {r.gate}: {r.reason}", file=sys.stderr)
        # Issue #99 fix (2026-08-30): this used to be a bare sys.exit(1).
        # The "manual, human-attended" assumption behind that didn't hold --
        # --rerender runs exclusively via video-generate-daily.yml (cron or
        # workflow_dispatch) on an ephemeral GitHub Actions runner (VID-P4
        # has had no local execution path since the Stage 2 cloud pivot,
        # 2026-07-06), so this failure was exactly as silent as #97's, just
        # on a different call site. A real `report` already exists here,
        # unlike #97's provider-outage branch, so this reuses the existing
        # gate-exhaustion notification shape directly.
        try:
            import notifier as notifier_mod
            note = build_escalation_note(
                report,
                remediation_attempted="existing script re-validated against current gates after a rerender request; "
                                       "no regeneration attempted -- this is a manual rerender path, not a fresh generation retry.",
            )
            gate_failures = [f"{g['gate']}: {g['what_it_caught']} ({g['technical_reason']})" for g in note["gates"]]
            notifier_mod.send_skip_notification(
                reason=f"Re-render requested for {row['set_title']!r} (id {video_id}), but the existing script no "
                       f"longer passes gates after re-sanitization -- aborting, not re-rendering.",
                candidate_title=row.get("set_title"),
                gate_failures=gate_failures,
            )
        except Exception as exc:
            print(f"WARN: failed to send skip notification for rerender gate failure: {exc}", file=sys.stderr)
        sys.exit(1)
    script = report.sanitized_script
    print("--- SCRIPT (post-fix) ---")
    print(script)
    print("--- END SCRIPT ---")

    _download_master_assets_or_notify(sb, candidate_title=row.get("set_title"))

    image_candidate = {"title": row["set_title"], "set_number": row.get("set_number")}
    image_paths = resolve_candidate_images(image_candidate)
    if len(image_paths) < MIN_STUDIO_IMAGES:
        print(f"ERROR: only {len(image_paths)} usable studio image(s) for {row['set_title']} (need >={MIN_STUDIO_IMAGES}). No substitution on a re-render.", file=sys.stderr)
        sys.exit(1)
    print(f"Using {len(image_paths)} studio image(s) for this re-render.")

    slug = slugify(row["set_title"])
    date_str = datetime.now().strftime("%Y-%m-%d")
    output_path = OUTPUT_DIR / f"{date_str}_{slug}_rerender.mp4"

    # Gate Remediation Architecture (2026-08-29): shared with main()'s
    # generation path -- one automatic re-render if G11 fails, before this
    # ever needs a second manual --rerender invocation. See
    # render_with_caption_gate()'s docstring.
    total_duration, segments, caption_fidelity_result, g11_retried = render_with_caption_gate(
        script, image_paths, output_path, row["set_title"], placeholder_anchors=False, no_tts=no_tts,
    )
    report.results.append(caption_fidelity_result)

    escalation_note = None
    if not caption_fidelity_result.passed:
        # g11_retried is only False here under --no-tts (dry run -- the
        # automatic re-render is deliberately skipped, see
        # render_with_caption_gate's docstring); any real run that still
        # fails at this point already went through the 1 automatic retry.
        retry_note = (
            "1 automatic re-render (fresh TTS + Whisper pass) was also attempted and still failed"
            if g11_retried else
            "--no-tts dry run: the automatic re-render is skipped by design (no real audio to retry against)"
        )
        escalation_note = build_escalation_note(
            report,
            remediation_attempted=f"Manual --rerender requested by operator; {retry_note}.{held_escalation_text(report)}",
        )
    elif not report.all_passed:
        escalation_note = build_escalation_note(report, remediation_attempted=held_escalation_text(report).strip())

    print(f"Applying Story #{row['story_number']} badge...")
    badged_path = output_path.with_name(output_path.stem + "_badged.mp4")
    apply_story_badge(output_path, row["story_number"], badged_path)
    output_path.unlink()
    badged_path.rename(output_path)
    print(f"Final re-rendered artifact: {output_path}")

    import publish as publish_mod

    print("Uploading to storage (same filename -- overwrites existing storage_url in place)...")
    # Overwrite in place under the row's EXISTING file name: rows created
    # after #201 use story0075_<id>.mp4, older rows <id>.mp4 (or none, e.g.
    # Story #73). Uploading to a different name would orphan the original.
    existing = (row.get("storage_url") or "").rsplit("/", 1)[-1].split("?", 1)[0]
    file_stem = existing[:-4] if existing.endswith(".mp4") else video_id
    storage_url = publish_mod.upload_video_to_storage(sb, str(output_path), f"{file_stem}.mp4")
    qc_urls = publish_mod.extract_and_upload_qc_frames(sb, str(output_path), file_stem)

    # status/story_number/id deliberately absent from this update -- a
    # re-render refreshes content, it never changes a row's identity or
    # workflow state. escalation_note IS explicitly included, both ways --
    # a re-render that fixes the problem must clear a stale note the same
    # way a re-render that doesn't must write a fresh one (never leave the
    # OLD note sitting there implying nothing was tried).
    sb.table("video_posts").update({
        "script": script,
        "script_chars": len(script),
        "gate_results": report.as_dict(),
        "video_path": str(output_path),
        "storage_url": storage_url,
        "qc_frame_urls": qc_urls,
        "escalation_note": escalation_note,
    }).eq("id", video_id).execute()
    print(f"video_posts {video_id} updated in place (status untouched). storage_url: {storage_url}")
    if escalation_note:
        print(f"  escalation_note written -- G11 still failing after remediation, see gate_results/escalation_note.", file=sys.stderr)

    return {
        "video_id": video_id,
        "story_number": row["story_number"],
        "output_path": output_path,
        "script": script,
        "storage_url": storage_url,
    }


# ── CLI ──────────────────────────────────────────────────────────────────────────

def main() -> None:
    # Generation-to-ready timing (2026-07-07, operator request: measure, don't
    # estimate). This is the earliest moment this Python process can observe
    # -- it is NOT the same instant the 6 AM cron fires. GitHub Actions
    # scheduled triggers queue a runner, then run actions/checkout + pip
    # install (observed ~40s+ for this dependency list) before this script's
    # first line ever executes, and schedule triggers themselves can lag
    # their nominal time by minutes to hours (confirmed live this session --
    # a run landed 2.5 hours behind its */15 cadence). To get the FULL
    # cron-fire-to-pending-approval span including that provisioning/queueing
    # gap, cross-reference this run's `gh run view --json createdAt` against
    # the `_timing.pending_approval_at` value stored below in gate_results --
    # engine.py alone cannot see the cron-fire instant, only its own start.
    generation_started_at = datetime.now(timezone.utc)

    parser = argparse.ArgumentParser(description="VID-P4 daily video pipeline")
    parser.add_argument("--suggest", action="store_true", help="show top 3 candidates")
    parser.add_argument("--pick", type=int, help="select candidate N (1-indexed) from --suggest order")
    parser.add_argument("--cloud-generate", action="store_true", help="Stage 2 cloud workflow: auto-pick the top candidate, download master assets from storage if missing, and leave the row in status='pending_approval' with storage_url/qc_frame_urls populated instead of 'rendered'")
    parser.add_argument("--url", type=str, help="manual override: use this product URL instead of --pick")
    parser.add_argument("--no-tts", action="store_true", help="dry run: silent placeholder audio, no ElevenLabs call")
    parser.add_argument("--placeholder-anchors", action="store_true", help="generate solid-color test anchors if master_assets clips are absent (dry-run only)")
    parser.add_argument("--posted", type=str, help="video_posts.id to mark as posted")
    parser.add_argument("--platform", type=str, choices=["ig", "yt", "both"], help="platform for --posted")
    parser.add_argument("--publish", type=str, help="video_posts.id to actually post live to IG Reels + YouTube Shorts")
    parser.add_argument("--poll-and-publish", action="store_true", help="Stage 4: find every status='approved' row and publish it (used by the scheduled poller workflow)")
    parser.add_argument("--resend-notification", type=str, help="video_posts.id to re-send the Stage F publish notification for, using its already-stored results (does not re-post)")
    parser.add_argument("--rerender", type=str, help="video_posts.id to fully re-render (re-sanitized script, new TTS, new images, new Whisper captions, new badge) and re-upload to its existing storage_url. Never touches status/story_number/id.")
    parser.add_argument("--check-rejection-reminder", action="store_true", help="weekly cron entry point: send the biweekly content_rejections review reminder if 14+ days have passed since the last one AND at least one row is still review_status='pending'. Silent no-op otherwise.")
    parser.add_argument("--check-pending-approval-digest", action="store_true", help="daily cron entry point: send a digest of every pending_approval row across video_posts and quiet_panic_posts. Silent no-op if both are empty.")
    parser.add_argument("--retry-missing-platform", action="store_true", help="find every status='posted_ig'/'posted_yt' row and retry the platform that's missing. Counts toward that platform's daily cap (issue #178): only inside an open VID-P4 slot, deferred if the platform already posted today.")
    args = parser.parse_args()

    sb = get_supabase()

    if args.check_rejection_reminder:
        check_and_send_rejection_reminder(sb)
        return

    if args.check_pending_approval_digest:
        check_and_send_pending_approval_digest(sb)
        return

    if args.retry_missing_platform:
        all_succeeded = retry_missing_platforms_all(sb)
        sys.exit(0 if all_succeeded else 1)

    if args.rerender:
        result = rerender_video_post(sb, args.rerender, no_tts=args.no_tts)
        print(f"\nRe-render complete for Story #{result['story_number']} ({args.rerender}).")
        print(f"  Local file: {result['output_path']}")
        print(f"  storage_url: {result['storage_url']}")
        return

    if args.resend_notification:
        import notifier as notifier_mod

        row_res = sb.table("video_posts").select("*").eq("id", args.resend_notification).single().execute()
        video_post = row_res.data
        if not video_post:
            print(f"ERROR: no video_posts row found for id {args.resend_notification}", file=sys.stderr)
            sys.exit(1)
        ig_result = {"permalink": video_post["ig_permalink"]} if video_post.get("ig_permalink") else None
        yt_result = {"url": video_post["yt_url"]} if video_post.get("yt_url") else None
        notifier_mod.send_publish_notification(video_post, ig_result, yt_result)
        print(f"Notification re-sent for {args.resend_notification}.")
        return

    if args.poll_and_publish:
        import publish as publish_mod
        import notifier as notifier_mod

        # Daily publish cap -- root-caused 2026-07-07: Minas Tirith (13:51 UTC)
        # and N-1 Starfighter (17:52 UTC) both went out on 2026-07-06 because
        # NOTHING anywhere ever checked this. The only "daily" throttle that
        # existed was on the GENERATION side (video-generate-daily.yml, one
        # new candidate/day) -- approval is an ungated, out-of-band Supabase
        # UPDATE (chat-Claude or the operator, any time), and this poller
        # unconditionally published every status='approved' row it found on
        # every 15-minute tick, with no grouping by day and no cap on rows
        # processed per run. Both 2026-07-06 posts were legitimate, deliberate
        # chat-approvals (the second one was the operator validating the
        # brand-new Stage 3/4 approval flow the same night it was built) --
        # there was no bug to bypass, no wrong date field, no wrong timezone:
        # the check simply never existed. Two-part fix: (1) skip this run
        # entirely if anything already posted today (IST, matching the
        # operator's real day and generate-daily's 6 AM IST cadence), (2)
        # even on a run that does publish, stop after the first row that
        # actually goes live on at least one platform -- a backlog of
        # multiple approved rows must drain one per day, not all at once.
        import cadence
        import price_check

        # Issue #178 (2026-09-24): cadence rules moved to cadence.py. The day
        # cap is now per platform (ig_posted_at / yt_posted_at, plus legacy
        # posted_at) so a missing-platform retry that went out earlier today
        # also holds this slot. Slot = VID-P4 daily from 19:30 IST.
        now_utc = datetime.now(timezone.utc)
        today = cadence.ist_date(now_utc)
        # Explicit, tested sort key: story_number, not created_at. They
        # currently always agree (story_number is assigned by a BEFORE
        # INSERT trigger off row-creation order -- see
        # 20260707050000_video_posts_story_number.sql), but that's an
        # incidental correlation, not a guarantee for every future insert
        # path -- publish order must be pinned to the field that actually
        # defines "Story #N" ordering.
        # Order 1941 item 6: rows held for a price reason go back to 'approved' once their check passes.
        # A failure here leaves the held rows as they are; it never blocks the normal queue.
        try:
            requeued = price_check.requeue_passing(sb)
            if requeued:
                print(f"PRICE CHECK: requeued {len(requeued)} held row(s) whose price check now passes: {requeued}")
        except Exception as exc:
            print(f"PRICE CHECK: requeue skipped, held rows unchanged: {exc}", file=sys.stderr)
        approved_res = sb.table("video_posts").select("*").eq("status", "approved").order("story_number").execute()
        approved_rows = approved_res.data
        head = approved_rows[0] if approved_rows else None

        # P12 (c): every exit below that doesn't post records why
        # (publish_attempts kind='skipped'), so the missed-slot alert can
        # quote it. No silent skips.
        def skip(reason: str) -> None:
            print(f"{reason}. Nothing to do this tick.")
            cadence.record_skip(sb, cadence.VIDP4, head, reason)

        already_posted_id = cadence.anything_posted_on(sb, cadence.VIDP4, today)
        if already_posted_id:
            skip(f"VID-P4: already published today (IST): video_posts {already_posted_id}; "
                 f"{len(approved_rows)} approved row(s) held for the next slot -- at most one publish per calendar day")
            return

        if not approved_rows:
            skip("VID-P4: no approved rows queued")
            return

        # Fixed evening window, not a single once-a-day trigger -- the poller
        # ticks every 15 minutes on paper, but GitHub fires only 4-8 of those
        # a day (P12). If yesterday's slot was missed, today's opens at
        # 07:00 IST instead of 19:30 so a daytime tick recovers it.
        catchup = cadence.catchup_due(sb, cadence.VIDP4, now_utc, head)
        slot_open, slot_reason = cadence.slot_status(cadence.VIDP4, now_utc, catchup=catchup)
        if not slot_open:
            skip(f"{slot_reason}; {len(approved_rows)} approved row(s) waiting, next is story #{head.get('story_number')}")
            return
        print(slot_reason)

        print(f"Found {len(approved_rows)} approved row(s) queued; publishing at most one this run (daily cap).")
        exit_code = 0

        for i, video_post in enumerate(approved_rows):
            vid = video_post["id"]
            print(f"\n--- Publishing {vid} (story #{video_post.get('story_number')}, {video_post['set_title']}) ---")

            # P23 (order 0960): the stored price must match the price at its store
            # OR the set's MRP. Stock status never blocks a post. The row is held
            # only when the stored price matches neither, or nothing can be compared
            # (publish_blocked + a plain note naming the stored, store and MRP
            # prices). Nothing else is changed, and nothing is posted.
            mrp = price_check.fetch_mrp(sb, video_post.get("set_number"))
            verdict = price_check.check_row(sb, video_post, mrp)
            if verdict["decision"] == "block":
                print(f"PRICE CHECK: {vid} not posted: {verdict['note']}")
                price_check.hold(sb, video_post, verdict)
                cadence.record_attempt(sb, cadence.VIDP4, video_post, "publish", "blocked", detail=f"price_check: {verdict['reason']}")
                continue

            try:
                results = publish_mod.publish_video_post(sb, video_post)
            except QuotaBlockedError as exc:
                # FP6.4: storage guard closed. Already alerted + cleanup dispatched;
                # the row stays 'approved' so it retries once storage is under the line.
                print(f"QUOTA: {vid} not published this run: {exc}", file=sys.stderr)
                cadence.record_attempt(sb, cadence.VIDP4, video_post, "publish", "blocked", detail=str(exc))
                continue
            except (publish_mod.GateFailureError, publish_mod.CaptionsMissingError, publish_mod.StoryBadgeMissingError) as exc:
                # An already-approved row failing a hard guard at publish time
                # is unexpected (approval implies the gates already passed at
                # generation time) -- move it OUT of status='approved' so the
                # poller doesn't retry the same deterministic failure every
                # tick, but keep it clearly distinct from an operator's own
                # 'discarded' action. StoryBadgeMissingError added #178: it
                # was raised by publish_video_post but never caught here, so
                # it would have crashed every tick with the same row at the
                # head of the queue -- blocking the queue indefinitely.
                print(f"ERROR: hard guard blocked {vid}: {exc}", file=sys.stderr)
                sb.table("video_posts").update({"status": "publish_blocked"}).eq("id", vid).execute()
                cadence.record_attempt(sb, cadence.VIDP4, video_post, "publish", "blocked", detail=f"{type(exc).__name__}: {exc}")
                notifier_mod.send_skip_notification(
                    reason=f"Approved video (story #{video_post.get('story_number')}) failed a hard guard at publish time "
                           f"and was moved to publish_blocked: {exc}. The next queued row is tried this same run.",
                    candidate_title=video_post.get("set_title"),
                )
                exit_code = 1
                continue  # doesn't count as today's publish -- try the next queued row this same run
            except Exception as exc:  # noqa: BLE001 -- any other failure: alert, move on, never block the queue
                # Non-guard failure (storage download, network, API outage).
                # Possibly transient, so the row stays 'approved' and is
                # retried next tick -- but this run moves on to the next row,
                # and the operator hears about it (once per row per IST day).
                print(f"ERROR: publish attempt for {vid} raised {type(exc).__name__}: {exc}", file=sys.stderr)
                cadence.record_attempt(sb, cadence.VIDP4, video_post, "publish", "failed", detail=f"{type(exc).__name__}: {exc}")
                if not cadence.alerted_today(sb, cadence.VIDP4, "error_alert", vid, today):
                    notifier_mod.send_publish_error_alert("VID-P4", video_post.get("story_number"), video_post.get("set_title"), f"{type(exc).__name__}: {exc}")
                    cadence.record_attempt(sb, cadence.VIDP4, video_post, "error_alert", "alerted", detail=str(exc))
                exit_code = 1
                continue

            refreshed = sb.table("video_posts").select("*").eq("id", vid).single().execute().data
            notifier_mod.send_publish_notification(refreshed, results.get("ig"), results.get("yt"))

            # Report both platforms' outcomes separately whenever they
            # diverge -- never collapse a partial success into a single
            # "posted" line.
            if "ig" in results and "yt" in results:
                print(f"{vid}: posted_both -- IG {results['ig']['permalink']} | YT {results['yt']['url']}")
                cadence.record_attempt(sb, cadence.VIDP4, video_post, "publish", "posted")
            elif "ig" in results:
                print(f"{vid}: posted_ig only -- IG {results['ig']['permalink']} live; YouTube FAILED: {results['errors']}", file=sys.stderr)
                cadence.record_attempt(sb, cadence.VIDP4, video_post, "publish", "partial", platform="yt", detail="; ".join(results["errors"]))
                exit_code = 1
            elif "yt" in results:
                print(f"{vid}: posted_yt only -- YT {results['yt']['url']} live; Instagram FAILED: {results['errors']}", file=sys.stderr)
                cadence.record_attempt(sb, cadence.VIDP4, video_post, "publish", "partial", platform="ig", detail="; ".join(results["errors"]))
                exit_code = 1
            else:
                print(f"{vid}: BOTH platforms failed: {results['errors']}", file=sys.stderr)
                cadence.record_attempt(sb, cadence.VIDP4, video_post, "publish", "failed", detail="; ".join(results["errors"]))
                exit_code = 1

            if "ig" in results or "yt" in results:
                # At least one platform actually went live -- today's publish
                # is used up. Remaining approved rows stay queued for tomorrow.
                remaining = len(approved_rows) - i - 1
                if remaining:
                    print(f"Daily cap reached -- {remaining} remaining approved row(s) held for tomorrow.")
                break
            # else: both platforms failed, nothing actually went out -- fall
            # through and try the next approved row in this same run.

        sys.exit(exit_code)

    if args.publish:
        import publish as publish_mod
        import notifier as notifier_mod

        row_res = sb.table("video_posts").select("*").eq("id", args.publish).single().execute()
        video_post = row_res.data
        if not video_post:
            print(f"ERROR: no video_posts row found for id {args.publish}", file=sys.stderr)
            sys.exit(1)

        try:
            results = publish_mod.publish_video_post(sb, video_post)
        except (publish_mod.GateFailureError, publish_mod.CaptionsMissingError) as exc:
            # The two cases where nothing was attempted at all -- no partial
            # results exist, no notification to send (there's nothing to show).
            print(f"ERROR: {exc}", file=sys.stderr)
            sys.exit(1)

        # Re-fetch so the notification reflects what was actually written
        # (qc_frame_urls, storage_url) even if a platform call failed partway.
        refreshed = sb.table("video_posts").select("*").eq("id", args.publish).single().execute().data
        notifier_mod.send_publish_notification(refreshed, results.get("ig"), results.get("yt"))

        print(f"\nPublish attempt complete for {args.publish}:")
        if "ig" in results:
            print(f"  IG Reels: {results['ig']['permalink']}")
        else:
            print("  IG Reels: FAILED (see errors above)")
        if "yt" in results:
            print(f"  YouTube Shorts: {results['yt']['url']}")
        else:
            print("  YouTube Shorts: FAILED (see errors above)")

        if results["errors"]:
            print(f"\nERRORS: {'; '.join(results['errors'])}", file=sys.stderr)
            sys.exit(1)
        return

    if args.posted:
        if not args.platform:
            print("ERROR: --posted requires --platform ig|yt|both", file=sys.stderr)
            sys.exit(1)
        mark_posted(sb, args.posted, args.platform)
        return

    if args.suggest:
        candidates = get_candidates(sb)
        print_suggestions(candidates)
        return

    if args.pick or args.url or args.cloud_generate:
        if args.cloud_generate:
            # FP6.4: storage guard closed -> skip before any candidate, render,
            # TTS spend or story-number reservation.
            from quota import preflight_or_exit
            preflight_or_exit(sb, 'VID-P4')
            # P23b: the bank of approved, unposted videos is full -> skip generation.
            import generation_bank
            _now = datetime.now(timezone.utc)
            generate_ok, bank_line = generation_bank.bank_decision(sb, _now)
            print(bank_line)
            for _line in generation_bank.housekeeping(sb, 'vidp4', _now):
                print(_line)
            if not generate_ok:
                return
        if args.cloud_generate and not args.pick:
            args.pick = 1  # cloud generation always takes the top-ranked candidate

        if not args.placeholder_anchors:
            # No candidate has been selected yet at this point (see below) --
            # nothing more specific than None to pass as candidate_title.
            _download_master_assets_or_notify(sb, candidate_title=None)

        candidate = None
        image_paths: list[Path] = []

        if args.url:
            candidates = get_candidates(sb)
            match = next((c for c in candidates if c["product_url"] == args.url), None)
            if not match:
                print(f"ERROR: {args.url} not found among current eligible candidates.", file=sys.stderr)
                sys.exit(1)
            # Manual override: check the one requested product (with Toycra
            # fallback), no candidate substitution -- the operator asked for
            # this specific set, don't silently swap it for a different one.
            studio = resolve_candidate_images(match)
            if len(studio) < MIN_STUDIO_IMAGES:
                print(f"ERROR: {match['title']} has only {len(studio)} studio image(s) combined across MyBrickHouse + Toycra (need >={MIN_STUDIO_IMAGES}). No substitution for --url.", file=sys.stderr)
                sys.exit(1)
            candidate, image_paths = match, studio
        else:
            candidates = get_candidates(sb, limit=25, pool_size=100)
            if args.pick < 1 or args.pick > len(candidates):
                print(f"ERROR: --pick {args.pick} out of range (1-{len(candidates)} available).", file=sys.stderr)
                sys.exit(1)
            # Skip forward through the ranked list only if a candidate still
            # doesn't have enough usable images after the Toycra fallback.
            for idx in range(args.pick - 1, len(candidates)):
                c = candidates[idx]
                studio = resolve_candidate_images(c)
                if len(studio) >= MIN_STUDIO_IMAGES:
                    candidate, image_paths = c, studio
                    break
                print(f"SKIP: {c['title']} has only {len(studio)} studio image(s) combined across MyBrickHouse + Toycra (need >={MIN_STUDIO_IMAGES}) -- trying next candidate.", file=sys.stderr)
            if candidate is None:
                print("ERROR: no candidate from --pick onward has enough studio images, even with Toycra fallback.", file=sys.stderr)
                sys.exit(1)

        # Issue #200 (2026-09-26): per-phase wall-clock timings, stored in
        # gate_results._timing.phases_seconds, so slow runs can be compared
        # against fast ones phase by phase before anything is optimised.
        phase_marks = [("candidate_selection", datetime.now(timezone.utc))]

        def _mark(phase: str) -> None:
            phase_marks.append((phase, datetime.now(timezone.utc)))

        def _phase_seconds() -> dict:
            out, prev = {}, generation_started_at
            for name, ts in phase_marks:
                out[name] = round((ts - prev).total_seconds(), 1)
                prev = ts
            return out

        print(f"Selected: {candidate['title']} ({candidate['product_url']})")
        print(f"Using {len(image_paths)} studio image(s) for this render.")

        if args.url:
            script, report, script_provider, script_input_tokens, script_output_tokens = run_gates_with_one_retry(sb, candidate)
        else:
            # A set that fails its gates rests for 30 minutes and the run tries the next set, within the run's AI call limit.
            # A provider outage stops the run.
            import next_set
            import notifier as notifier_mod
            _budget = run_budget()
            first = candidate
            candidate, image_paths, (script, report, script_provider, script_input_tokens, script_output_tokens) = next_set.run_with_next_set(
                candidates, idx,
                lambda c, max_attempts, send_skip_email: run_gates_with_one_retry(sb, c, max_attempts=max_attempts, send_skip_email=send_skip_email),
                lambda c: image_paths if c is first else resolve_candidate_images(c),
                MIN_STUDIO_IMAGES,
                lambda: datetime.now(timezone.utc),
                print,
                calls_left=lambda: _budget["maxCalls"] - _budget["calls"],
                notify=lambda reason, gate_failures: notifier_mod.send_skip_notification(reason=reason, candidate_title=None, gate_failures=gate_failures),
                max_attempts=MAX_GENERATION_ATTEMPTS,
            )
        _mark("script_generation_and_gates")
        print("\n--- SCRIPT ---")
        print(script)
        print("--- END SCRIPT ---\n")
        print("Gate results:")
        for r in report.results:
            print(f"  [{'PASS' if r.passed else 'FAIL'}] {r.gate}: {r.reason}")

        slug = slugify(candidate["title"])
        date_str = datetime.now().strftime("%Y-%m-%d")
        output_path = OUTPUT_DIR / f"{date_str}_{slug}.mp4"

        # Gate Remediation Architecture (2026-08-29), Tier 2 for G11: one
        # automatic re-render on failure before this ever reaches a human --
        # see render_with_caption_gate()'s docstring. G11 runs inside this
        # call (not part of run_all_gates() above -- it needs the actual
        # rendered captions, which don't exist yet at pre-TTS gate time).
        total_duration, segments, caption_fidelity_result, g11_retried = render_with_caption_gate(
            script, image_paths, output_path, candidate["title"], placeholder_anchors=args.placeholder_anchors, no_tts=args.no_tts,
            phase_mark=_mark,
        )
        report.results.append(caption_fidelity_result)

        escalation_note = None
        if not caption_fidelity_result.passed:
            retry_note = (
                "1 automatic re-render (fresh TTS + Whisper pass) was also attempted and still failed"
                if g11_retried else
                "--no-tts dry run: the automatic re-render is skipped by design (no real audio to retry against)"
            )
            escalation_note = build_escalation_note(
                report,
                remediation_attempted=f"{retry_note}.{held_escalation_text(report)}",
            )
        elif not report.all_passed:
            escalation_note = build_escalation_note(report, remediation_attempted=held_escalation_text(report).strip())

        insert_kwargs = dict(
            provider=script_provider, input_tokens=script_input_tokens, output_tokens=script_output_tokens,
            escalation_note=escalation_note,
        )

        def _badge(n: int) -> None:
            print(f"Applying Story #{n} badge...")
            badged_path = output_path.with_name(output_path.stem + "_badged.mp4")
            apply_story_badge(output_path, n, badged_path)
            # Same single-artifact rule as the caption-burn collapse above --
            # exactly one file per run, no second path anything could
            # mistakenly reference.
            output_path.unlink()
            badged_path.rename(output_path)
            print(f"Badged (sole output): {output_path}")

        if not args.cloud_generate:
            # Local/manual path: unchanged -- insert as 'rendered' (trigger
            # assigns the number from the shared sequence), then badge.
            video_id, story_number = insert_video_post(sb, candidate, script, report, output_path, **insert_kwargs)
            print(f"video_posts row inserted: {video_id} (Story #{story_number})")
            if escalation_note:
                print(f"  escalation_note written -- G11 still failing after remediation, see gate_results/escalation_note.", file=sys.stderr)
            _badge(story_number)
            return

        # Cloud path (issue #201, 2026-09-26): reserve the number, badge,
        # upload, and only THEN write the row -- already complete, in
        # 'pending_approval'. A run killed at any point before the insert
        # leaves no row at all, only a gap in the story numbering. Before
        # this, the row was inserted as 'rendered' first and a kill before
        # upload stranded it with no video (Story #73, 2026-09-24).
        import publish as publish_mod
        import notifier as notifier_mod

        story_number = reserve_story_number(sb)
        video_id = str(uuid.uuid4())
        print(f"Reserved Story #{story_number} (row id {video_id} -- not written until upload succeeds)")
        _badge(story_number)
        _mark("badge")

        # Files are named with the reserved number (Abhinav, 2026-09-26), so a
        # run killed AFTER upload but before the insert leaves an orphan that
        # is identifiable by name (story0075_<id>.mp4) even though no row
        # references it. Such orphans are never touched by the deny-by-default
        # storage cleanup (it only deletes paths a terminal row references) --
        # tracked in #201's follow-up scope.
        file_stem = f"story{story_number:04d}_{video_id}"
        print("Stage 2: uploading captioned video + QC frames to storage...")
        storage_url = publish_mod.upload_video_to_storage(sb, str(output_path), f"{file_stem}.mp4")
        qc_urls = publish_mod.qc_frames_or_none(sb, str(output_path), file_stem)  # A7: a QC failure no longer stops the row
        _mark("upload_video_and_qc_frames")

        # Generation-to-ready timing: real measurement, stored under the
        # same "_"-prefixed metadata convention gate_results already uses
        # (see assert_all_gates_passed()'s "_" = metadata, not a gate rule).
        pending_approval_at = datetime.now(timezone.utc)
        gate_results_with_timing = report.as_dict()
        gate_results_with_timing["_timing"] = {
            "generation_started_at": generation_started_at.isoformat(),
            "pending_approval_at": pending_approval_at.isoformat(),
            "duration_seconds": (pending_approval_at - generation_started_at).total_seconds(),
            "phases_seconds": _phase_seconds(),
            "g11_retried": g11_retried,
            "note": "generation_started_at is this script's own start, not the cron-fire instant -- see main()'s opening comment. phases_seconds: wall-clock per phase, in order (issue #200).",
        }

        video_id, story_number = insert_video_post(
            sb, candidate, script, report, output_path, **insert_kwargs,
            video_id=video_id, story_number=story_number, status="pending_approval",
            storage_url=storage_url, qc_frame_urls=qc_urls, gate_results=gate_results_with_timing,
        )
        if escalation_note:
            print(f"  escalation_note written -- G11 still failing after remediation, see gate_results/escalation_note.", file=sys.stderr)
        duration_s = gate_results_with_timing["_timing"]["duration_seconds"]
        print(f"video_posts {video_id} inserted as Story #{story_number}, status='pending_approval'. storage_url: {storage_url}")
        print(f"[TIMING] generation_started_at={generation_started_at.isoformat()} "
              f"pending_approval_at={pending_approval_at.isoformat()} duration={duration_s:.1f}s "
              f"phases={json.dumps(gate_results_with_timing['_timing']['phases_seconds'])}")

        notifier_mod.send_ready_for_review_notification(
            story_number=story_number,
            set_title=candidate["title"],
            storage_url=storage_url,
            qc_frame_urls=qc_urls,
            escalation_note=escalation_note,
        )

        return

    parser.print_help()


if __name__ == "__main__":
    main()
