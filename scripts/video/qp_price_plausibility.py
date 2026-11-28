"""qp_price_plausibility.py -- the Quiet Panic price-plausibility gate and its offer rule (order 1984 item 2b).

Moved unchanged from generate_quiet_panic_video.py so it can be tested without the video libraries.
Changes in this move: 'coffee' and 'latte' reference entries (a claim such as "one coffee" was never checked
before, so a Rs 1,596 four-pack passed), and qp_offer_status() (D-23: a video is offered for approval only
when every gate passed).
"""
import re

_QP_PRICE_CLAIM_RE = re.compile(
    r"\b(?:that'?s|that\s+is|or)\b\s+"
    r"(a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+"
    r"(?:full\s+|whole\s+|nearly\s+|almost\s+|roughly\s+|about\s+)?"
    r"(?:(week|month|year)'?s?\s*(?:of\s+)?)?"
    r"([a-zA-Z][a-zA-Z' -]*?)"
    r"(?=[.!?]|$)",
    re.IGNORECASE,
)
_QP_QTY_WORDS = {
    'a': 1, 'an': 1, 'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5,
    'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10,
}
# (substring key, low_inr, high_inr) -- evidence-based from 15 real
# published quiet_panic_posts scripts (2026-08-19 audit), not guessed.
# Ranges are generous (casual/hyperbolic comparisons, not price quotes) --
# real observed spread already includes "one Swiggy order" at both
# Rs 1549 and Rs 2999 across different scripts, and "one phone bill" at
# Rs 4499. The point is catching WILDLY wrong claims (the real Kakamora
# "two movie tickets" = Rs 4499 case), not nitpicking normal variance.
_QP_COMPARISON_REFERENCE = [
    ('swiggy deliveries', 4000, 12000),   # "a month of Swiggy deliveries"
    ('swiggy order', 300, 3500),
    ('movie ticket', 100, 1000),
    ('phone emi', 1500, 18000),
    ('phone bill', 300, 5000),
    ('return flight', 2500, 35000),
    ('coffee', 150, 500),                  # A7/2b: 'one coffee' was never checked before (Puss in Boots, 24 Nov)
    ('latte', 150, 500),
]
_QP_PRICE_CLAIM_RATIO_LOW, _QP_PRICE_CLAIM_RATIO_HIGH = 0.4, 2.0  # wider than VID-P4's 0.5-1.5 -- QP's style is more hyperbolic


def gate_price_plausibility(full_text: str, price_inr: float) -> dict:
    """Reference-table plausibility check for price comparisons ("That's
    one Swiggy order", "Or two movie tickets", etc.). Same mechanism/
    philosophy as VID-P4's gates.py gate_price_math() (no reference price
    for an unrecognized comparison item -> can't verify, don't fail it),
    adapted to VID-QP's actual comparison vocabulary -- single-instance
    items rather than VID-P4's subscription-style claims."""
    for m in _QP_PRICE_CLAIM_RE.finditer(full_text):
        qty_word, duration, item_phrase = m.groups()
        qty = int(qty_word) if qty_word.isdigit() else _QP_QTY_WORDS.get(qty_word.lower())
        if qty is None:
            continue
        low_item = item_phrase.lower().strip()
        ref_mid = None
        matched_key = None
        for key, ref_low, ref_high in _QP_COMPARISON_REFERENCE:
            if key in low_item:
                ref_mid = (ref_low + ref_high) / 2
                matched_key = key
                break
        if ref_mid is None:
            continue  # no reference for this comparison -- can't verify, don't fail it
        claimed_value = qty * ref_mid
        if not (_QP_PRICE_CLAIM_RATIO_LOW * price_inr <= claimed_value <= _QP_PRICE_CLAIM_RATIO_HIGH * price_inr):
            return {
                'pass': False,
                'detail': f"claim {m.group(0)!r} (matched reference {matched_key!r}) implies ~Rs {claimed_value:,.0f}, "
                          f"but set price is Rs {price_inr:,.0f} (outside "
                          f"{_QP_PRICE_CLAIM_RATIO_LOW}x-{_QP_PRICE_CLAIM_RATIO_HIGH}x tolerance)",
            }
    return {'pass': True, 'detail': 'no implausible comparisons found (or none recognized against the reference table)'}


def qp_offer_status(all_passed: bool) -> str:
    """D-23 (order 1984 item 2b): a Quiet Panic video is offered for approval only when every gate passed.
    A run with any gate failure, held or not, is publish_blocked. Never pending_approval."""
    return 'pending_approval' if all_passed is True else 'publish_blocked'
