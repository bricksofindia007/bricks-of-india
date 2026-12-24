"""
VID-P4 — the Codex-derived video voice system prompt.

This is a fixed voice contract, not a template to be lightly edited. Any
change here should be treated the same way the web pipeline treats
docs/codex/BOI_Codex_v2.md: intentional, reviewed, and recorded.

Amended 2026-07-05 (Abhinav, explicit): appended a self-count-and-compress
instruction after 6 live generations all came in over the 110-125 word
target.

Amended 2026-07-06 (Abhinav, explicit), three changes:
1. Target tightened 110-125 -> 90-110 words, and the Indianization
   instruction rewritten to pull directly from docs/codex/BOI_Codex_v2.md's
   actual established voice patterns (wallet-as-character vocabulary,
   the India Paragraph's relatable-comparison categories, cultural anchors)
   instead of the thinner bespoke phrasing used so far ("mangoes, EMIs,
   Spotify months" as a bare list, no real texture). One voice, not two --
   the video pipeline borrows the web pipeline's actual voice, it doesn't
   invent a separate one.
2. First attribution attempt ("frame the store as where to buy, never as
   maker") superseded same day: this is global content and Indian retailer
   names (Toycra, MyBrickHouse) mean nothing to a non-Indian viewer, so the
   simpler and more robust fix is to never give the model the store name at
   all -- build_task_prompt() no longer includes it, and the hard rule below
   forbids it outright rather than trying to frame it correctly.
3. store_name/store parameter removed from generate_script() and
   build_task_prompt() entirely -- not just "don't use it", the model
   literally never receives it as input.

Amended 2026-07-06 (Abhinav, explicit), later same day, two more changes:
4. Price-comparison reference table added -- prior scripts invented
   plausible-sounding but arithmetically wrong subscription comparisons
   (verified real examples: "two years of Spotify Premium" claimed for a
   ₹1,04,999 set, when 24 months x ₹139 = ₹3,336; "a full year of Netflix,
   Prime, Spotify... combined" for a ₹65,999 set, when the true combined
   total is ₹9,156). The set's own price is never touched -- always taken
   as-is from the retailer -- this table is only for the comparison math.
5. Vocabulary simplification -- ban a specific list of literary/academic
   words that had been showing up in real scripts (romanticism,
   architectural, grandeur, testament, etc.), matching a real generated
   line: "the king of French romanticism" for the Eiffel Tower.

Amended 2026-07-06 (Abhinav, explicit), later still: extended the banned
vocabulary with review-language phrases ("undeniable statement", "a
testament to", "makes a statement", "commands attention") -- matching a
real line from the Stage 7 E2E test's actual generated script: "it's an
undeniable statement" (Minas Tirith).
"""
import sys as _sys
from pathlib import Path as _Path
_sys.path.insert(0, str(_Path(__file__).resolve().parents[2]))

import sys as _sys_pv, os as _os_pv
_sys_pv.path.insert(0, _os_pv.path.dirname(_os_pv.path.abspath(__file__)))
from private_values import load_text as _load_text_pv
SYSTEM_PROMPT = _load_text_pv('BOI_VIDEO_PROMPT_PATH')


def build_task_prompt(title: str, price_inr: float, pieces: int | None, theme: str | None, set_number: str | None = None) -> str:
    """Assemble the per-video task input handed to the model alongside SYSTEM_PROMPT.

    Deliberately does not include the store/retailer name -- see the 2026-07-06
    amendment above. The store stays fine in video_posts DB records (internal
    tracking); it must never reach the model or the spoken script.

    Amended 2026-08-23 (qwen fallback diagnostic pass): set_number param added.
    The task prompt previously never told the model the real set number at
    all -- confirmed as the real cause of a live hallucinated-set-number
    failure (qwen invented "1919" for the real Ford Model T set 11376,
    caught by G5_factuality). "Invent nothing" already covered piece count/
    theme but had no anchor for set numbers since none was ever supplied.
    Optional (default None) so existing callers that don't have a confirmed
    number yet don't break -- but engine.py's real call site always has one
    by this point (resolve_catalog_match() confirms it before generation is
    ever attempted), so it's passed there.
    """
    lines = [
        f"Set: {title}",
        f"This LEGO set — '{title}' — is manufactured by LEGO.",
        f"Price: ₹{price_inr:,.0f}",
    ]
    if set_number:
        lines.append(f"Set number: {set_number}")
        lines.append(f"If you mention a set number in the script, it must be exactly {set_number} — never invent, guess, or restate a different number.")
    if pieces is not None:
        lines.append(f"Piece count: {pieces}")
    if theme:
        lines.append(f"Theme: {theme}")
    if pieces is None and not theme:
        lines.append("No catalog match found — do not state a piece count or theme; use a different true LEGO fact about the set or its likely theme from the title alone.")
    return "\n".join(lines)
