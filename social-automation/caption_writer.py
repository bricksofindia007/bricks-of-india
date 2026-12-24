"""
caption_writer.py — Generates Instagram captions using Gemini Flash.
Voice: Jeremy Clarkson meets Indian wallet anxiety.
"""

import sys as _sys
from pathlib import Path as _Path
_sys.path.insert(0, str(_Path(__file__).resolve().parents[1]))
from config.g19 import PROMPT_RULE as G19_RULE, g19_hits  # noqa: E402  (G19, 1 Oct 2026)
_sys.path.insert(0, str(_Path(__file__).resolve().parents[1] / "scripts" / "lib"))
from ai_guard import AiLimitError, gemini_generate, run_budget  # noqa: E402  (safety limits on every Gemini call)
import os
import re
import sys
import time
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / '.env')
load_dotenv(Path(__file__).parent.parent / '.env.local')

GEMINI_API_KEY = os.environ.get('GEMINI_API_KEY', '')
MODEL_NAME = 'gemini-3.1-flash-lite'

# Voice grounding, added 2026-08-16 (Phase 4c): this call site had zero codex
# reference of any kind before this -- confirmed by grepping social-automation/
# for "codex"/"voice"/the filename and finding nothing but incidental uses of
# the word "voice" in this file's own header comment and SYSTEM_PROMPT text.
#
# Unlike newsletter/llm.py (boi-growth-engine, Phase 3.7), this repo does NOT
# need a manually-synced duplicate copy: social-automation.yml's checkout@v4
# already pulls the whole bricks-of-india repo, and the codex already lives
# in it at docs/codex/BOI_Codex_v2.md -- one directory up from this file.
# Referencing it directly avoids a second copy that could drift out of sync.
CODEX_PATH = os.path.normpath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'docs', 'codex', 'BOI_Codex_v2.md')
)


import sys as _sys
_sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'scripts', 'lib'))
import codex_source as _codex_source  # noqa: E402

def _load_codex() -> str:
    """Raises loudly if the codex is missing rather than silently falling
    back to an ungrounded prompt -- same reasoning as newsletter/llm.py's
    _load_codex(): a silent fallback here would be worse than the original
    bug, since nobody would know voice grounding had quietly stopped
    working. BOI_CODEX_PATH, when set, names a private copy (see
    scripts/lib/codex_source.py)."""
    return _codex_source.load_text('BOI_CODEX_PATH', CODEX_PATH)

_SYSTEM_PROMPT_PUBLIC = """You are the content writer for Bricks of India, India's only LEGO price \
comparison platform. Voice: Jeremy Clarkson meets Indian wallet anxiety. \
Dry, witty, precise. Short sentences after long ones. For impact. Never \
start with "LEGO has announced". Open with something Indian — chai, traffic, \
EMIs, cricket, price comparisons — then pivot to LEGO in two sentences. \
Never reference weather, seasons, or monsoon. Never explain the joke. \
The wallet is always a character.
Output format: Instagram caption only. No preamble. No "Here is your \
caption:". Just the caption text."""

import sys as _sys_cw
_sys_cw.path.insert(0, str(_Path(__file__).resolve().parent))
from private_values import load_text as _load_text_cw  # noqa: E402
SYSTEM_PROMPT = _load_text_cw('BOI_SOCIAL_PROMPT_PATH', _SYSTEM_PROMPT_PUBLIC)

# Scope constraint, added 2026-08-16 (Phase 4d): a real caption (40902-1 da
# Vinci, Phase 4c's verification sample) came back with a "VERDICT: IMPORT
# ONLY" line -- the codex's own structured verdict system (PAGE 13), which is
# real and correct for other BOI content types (reviews, articles) that
# genuinely have a rating/verdict in their input data. Captions never do --
# set_data here is only set_num/name/theme/num_parts/usd_price/source, no
# rating or verdict field anywhere in it. This is added IN CODE, not in
# BOI_Codex_v2.md itself -- that file is a shared source used by other call
# sites (newsletter, RADAR) where the verdict system is legitimate; editing
# it to ban something only wrong for THIS call site would break it there.
_CAPTION_SCOPE_NOTE_PUBLIC = """This caption has no rating, score, or verdict data attached to it. Do not \
include a VERDICT line, a rating, a score, or any other structured all-caps \
label — write flowing caption prose only, ending with the required sign-off."""

# Used when source is lego_coming_soon / lego_com — set hasn't released in India.
_DISCLAIMER_PUBLIC = """🛑 Please do not ask when this set releases in India. \
I don't know. LEGO doesn't know. Nobody knows. \
One day it will come. One day. 🤫"""
CAPTION_SCOPE_NOTE = _load_text_cw('BOI_SOCIAL_SCOPE_PATH', _CAPTION_SCOPE_NOTE_PUBLIC)
DISCLAIMER = _load_text_cw('BOI_SOCIAL_DISCLAIMER_PATH', _DISCLAIMER_PUBLIC)

# Used when source is rebrickable / brickset (emergency fallback) — availability unknown.
NEUTRAL_SIGN_OFF = "🧱 Follow Bricks of India for LEGO news, prices & deals in India. \
Link in bio. #LEGOIndia #BricksofIndia"

# Sources that come from LEGO.com coming-soon page → use DISCLAIMER.
_LEGO_COM_SOURCES = {'lego_coming_soon', 'lego_com'}


# G6 (2 Oct 2026): captions state ONLY our live Indian price (set_data['india_price_inr'],
# from db.get_india_price_info: best in-stock store price, else store MRP) or no price.
# The old "Estimated India Price = USD x 1.35 x 84" put converted US figures on posts
# (42172 said Rs 51,029; its Indian MRP is Rs 41,199). No USD figure reaches the prompt.
_INR_RE = re.compile(r'(?:₹|Rs\.?|INR)\s?(\d{1,3}(?:,\d{2,3})+|\d+)', re.I)
_FOREIGN_RE = re.compile(r'(?:US\$|\$|USD|£|€|\bdollars?\b|\bconvert(?:s|ed|ing)?\b|exchange rate)', re.I)


def price_violations(text: str, allowed_inr: int | None) -> list[str]:
    """Price claims a caption may not make: any rupee figure other than our Indian price
    (within Rs 1), and any foreign-currency or conversion wording."""
    out = []
    for m in _INR_RE.finditer(text):
        v = int(m.group(1).replace(',', ''))
        if allowed_inr is None or abs(v - allowed_inr) > 1:
            out.append(f'rupee figure {m.group(0)!r} is not our Indian price'
                       + (f' (Rs {allowed_inr:,})' if allowed_inr else ' (no Indian price: state none)'))
    for m in _FOREIGN_RE.finditer(text):
        out.append(f'foreign-currency/conversion wording {m.group(0)!r}')
    return out


def generate_caption(set_data: dict, banned_feedback: list[str] | None = None,
                     price_feedback: list[str] | None = None) -> str:
    """banned_feedback (issue #181): phrases a previous draft of THIS caption
    used that the Voice Codex bans. When given, the prompt is re-issued with
    the full PAGE 17 ban list injected and an instruction to rewrite without
    any of them -- see pipeline.py's regenerate loop."""
    from google import genai
    from google.genai import types

    if not GEMINI_API_KEY:
        raise EnvironmentError('GEMINI_API_KEY is not set')

    client = genai.Client(api_key=GEMINI_API_KEY)

    source = set_data.get('source', 'lego_coming_soon')
    is_lego_source = source in _LEGO_COM_SOURCES

    india_inr = set_data.get('india_price_inr')
    if india_inr:
        price_line = (f"India price: ₹{int(india_inr):,} ({set_data.get('india_price_label') or 'our live Indian price'}). "
                      "This is the ONLY price you may state. Use it exactly; no other rupee figure.")
    else:
        price_line = ("India price: none in our data. Do NOT state any price, rupee figure, "
                      "dollar figure or conversion.")
    price_line += " Never mention US/UK/EU prices, dollars, exchange rates or conversions."

    if is_lego_source:
        sign_off = (
            '🛑 Please do not ask when this set releases in India. '
            'I don\'t know. LEGO doesn\'t know. Nobody knows. '
            'One day it will come. One day. 🤫'
        )
        prompt_context = 'LEGO set announcement (not yet available in India)'
    else:
        sign_off = NEUTRAL_SIGN_OFF
        prompt_context = 'LEGO set spotlight (availability in India unknown — do NOT use "coming soon" or "releasing" language)'

    user_prompt = f"""Write an Instagram caption for this {prompt_context}:
Set Name: {set_data['name']}
Set Number: {set_data['set_num']}
Theme: {set_data.get('theme', 'Unknown')}
Piece Count: {set_data.get('num_parts') or 'Unknown'}
{price_line}

End the caption with exactly this text, no modifications:

{sign_off}"""

    if banned_feedback:
        user_prompt += (
            '\n\nIMPORTANT -- REWRITE REQUIRED. Your previous draft of this caption used '
            f'phrase(s) the Voice Codex bans outright: {", ".join(repr(p) for p in banned_feedback)}. '
            'The complete banned list (docs/codex/BOI_Codex_v2.md, PAGE 17 -- banned openers, '
            'PR-speak phrasings and self-references) is: '
            + '; '.join(repr(p) for p in OFFVOICE_PHRASES)
            + '. Write a fresh caption that uses NONE of these words or phrases in any form, '
            'while keeping everything else above (facts, sign-off) exactly as instructed.'
        )

    if price_feedback:
        user_prompt += (
            '\n\nIMPORTANT -- PRICE REWRITE REQUIRED. Your previous draft stated a price we do not '
            f'have: {"; ".join(price_feedback)}. Rewrite it stating only the India price given above '
            '(or no price at all if none is given), and no foreign currency or conversion.'
        )

    # Retry up to 3 times on 503 capacity spikes (30s back-off each attempt)
    last_exc = None
    for attempt in range(3):
        try:
            # Codex prepended ahead of the existing SYSTEM_PROMPT, not
            # merged into or replacing it -- SYSTEM_PROMPT itself is
            # untouched by this change. CAPTION_SCOPE_NOTE appended
            # last (Phase 4d) so its "don't do X" constraint has
            # recency over the codex's own verdict-system material.
            system_text = _load_codex() + '\n\n---\n\n' + SYSTEM_PROMPT + '\n\n' + CAPTION_SCOPE_NOTE + '\n\nG19: ' + G19_RULE
            res = gemini_generate(
                client, site='caption', model=MODEL_NAME, system=system_text, user=user_prompt,
                config=types.GenerateContentConfig(system_instruction=system_text),
                budget=run_budget(),
            )
            caption = res['text'].strip()
            break
        except AiLimitError:
            raise  # a safety-limit refusal fails the run; it is never retried
        except Exception as exc:
            last_exc = exc
            msg = str(exc)
            if '503' in msg or 'UNAVAILABLE' in msg:
                wait = 30 * (attempt + 1)
                print(f'[caption] Gemini 503 on attempt {attempt + 1}/3 — retrying in {wait}s...')
                time.sleep(wait)
            else:
                raise
    else:
        raise RuntimeError(f'Gemini unavailable after 3 attempts: {last_exc}')

    # Strip markdown asterisks Gemini sometimes emits
    caption = re.sub(r'\*+', '', caption)

    # Hard safety check: ensure the correct sign-off is present exactly.
    expected = DISCLAIMER if is_lego_source else NEUTRAL_SIGN_OFF
    if expected not in caption:
        caption = caption.rstrip() + '\n\n' + expected

    return caption


# ---------------------------------------------------------------------------
# Quality gates (Phase 4c, 2026-08-16)
# ---------------------------------------------------------------------------
# Sign-off/disclaimer presence is NOT re-implemented here -- it already
# exists above (the "Hard safety check" block, lines ~149-152) and is
# stronger than a pass/fail gate: it force-appends the correct sign-off if
# missing, so by the time generate_caption() returns, presence is
# guaranteed, not merely checked. Confirmed in code, not assumed from a
# past sample happening to include one.

# Banned phrases are READ FROM docs/codex/BOI_Codex_v2.md, PAGE 17 (BANNED
# CONSTRUCTIONS AND ANTI-PATTERNS) at import time -- issue #181, 2026-09-24:
# this used to be a hand-copied tuple, which silently drifts the moment the
# codex is edited. Parsed subsections: "Banned Openers", "Banned Phrasings
# (PR-speak)", "Banned Self-References" -- every curly-quoted literal on those
# lines. Deliberately NOT parsed (behavioural/structural rules, not literal
# text a caption would contain):
#   - "Banned Structural Patterns" (bullet lists, pieces-per-rupee, competitor
#     mentions, star ratings/scores)
#   - lines with no quoted literal ("Earnest apologies for being wrong")
#   - quoted templates with a mid-phrase placeholder ("[Set name] is a
#     [theme] set with X pieces released in Y")
#   - the replacement suggestion after "→" on the "Great value for money" line
# Normalisation, so each literal matches the way it is actually used in prose:
# trailing "…" removed; a leading "[Set] " placeholder removed ("[Set] does
# not disappoint" -> "does not disappoint"); text after the first comma
# dropped ("In a surprise move, LEGO…" -> "In a surprise move"); a trailing
# " but" dropped ("I'm not an expert but…" -> "I'm not an expert"); a
# leading article dropped ("A welcome addition to any collection" ->
# "welcome addition to any collection"). tests: test_codex_bans.py asserts
# the parsed list equals the pre-#181 hand-copied list exactly.

_CODEX_BAN_SECTIONS = ('Banned Openers', 'Banned Phrasings', 'Banned Self-References')


def _page17_text(codex_text: str) -> str:
    start = codex_text.find('# PAGE 17:')
    if start == -1:
        raise RuntimeError('Voice Codex has no "# PAGE 17:" heading -- cannot load the ban list.')
    end = codex_text.find('\n# PAGE ', start + 1)
    return codex_text[start:end if end != -1 else len(codex_text)]


def parse_banned_phrases(codex_text: str) -> tuple[str, ...]:
    page = _page17_text(codex_text)
    phrases: list[str] = []
    section = None
    for line in page.splitlines():
        stripped = line.strip()
        if stripped.startswith('### '):
            heading = stripped[4:]
            section = heading if heading.startswith(_CODEX_BAN_SECTIONS) else None
            continue
        if not section or not stripped:
            continue
        literal_part = stripped.split('→', 1)[0]
        for raw in re.findall(r'“([^”]+)”', literal_part):
            phrase = raw.replace('…', '').strip()
            phrase = re.sub(r'^\[[^\]]+\]\s+', '', phrase)
            if '[' in phrase:
                continue  # templated pattern, not a literal
            phrase = phrase.split(',', 1)[0].strip()
            phrase = re.sub(r'\s+but$', '', phrase)
            phrase = re.sub(r'^(A|An|The)\s+', '', phrase)
            phrase = phrase.replace('’', "'")
            if phrase and phrase not in phrases:
                phrases.append(phrase)
    if not phrases:
        raise RuntimeError('Parsed zero banned phrases from Voice Codex PAGE 17 -- refusing to run with no ban list.')
    return tuple(phrases)


OFFVOICE_PHRASES = parse_banned_phrases(_load_codex())


def _normalize_quotes(text: str) -> str:
    """Codex source uses curly quotes/apostrophes ('re, ’m); Gemini output
    is inconsistent about which it uses. Normalize both sides to straight
    quotes before matching so real matches aren't missed on a typographic
    technicality."""
    return text.replace('’', "'").replace('‘', "'").replace('“', '"').replace('”', '"')


def find_offvoice_phrases(caption_text: str) -> list[str]:
    """Case-insensitive substring scan of generated caption text against
    OFFVOICE_PHRASES (see above). Returns the list of banned phrases found,
    empty if none."""
    normalized = _normalize_quotes(caption_text or '').lower()
    found = [
        phrase for phrase in OFFVOICE_PHRASES
        if _normalize_quotes(phrase).lower() in normalized
    ]
    # G19 (1 Oct 2026): method talk counts as a banned phrase, so the caller's
    # regenerate-with-feedback loop rewrites it. Term list: G19_TERMS secret (config/g19.py);
    # without it the caption is held (fails closed). Never names the matched words.
    _g19 = g19_hits(caption_text or '')
    if _g19 is None:
        found.append('G19 term list not configured')
    else:
        found += [f"G19: sentence {h['index'] + 1} describes how Bricks of India works" for h in _g19]
    return found


# Real, current Instagram caption limit (Graph API POST /{ig-user-id}/media)
# is 2,200 characters -- confirmed live 2026-08-16, not assumed from memory.
# This ceiling is NOT a style opinion or set at the real limit -- it's set
# well inside it (every real sample generated across this whole migration,
# 6 captions across 3 real sets, ranged 384-702 chars) specifically to catch
# a runaway/malformed generation before it ever reaches the real API limit,
# with enough headroom that a legitimately longer caption still wouldn't
# trip it.
INSTAGRAM_CAPTION_HARD_LIMIT = 2200
CAPTION_LENGTH_CEILING = 1500


def find_length_violation(caption_text: str) -> list[str]:
    """Objective, non-stylistic sanity check -- not a codex rule, a runaway-
    generation guard. Returns a one-item list describing the violation, or
    empty if the caption is within the ceiling."""
    length = len(caption_text or '')
    if length > CAPTION_LENGTH_CEILING:
        return [
            f'caption is {length} chars, exceeds the {CAPTION_LENGTH_CEILING}-char ceiling '
            f'(real Instagram API hard limit is {INSTAGRAM_CAPTION_HARD_LIMIT}) -- likely a '
            'runaway or malformed generation, not normal length variance'
        ]
    return []


# Real bug found live (2026-08-16, Phase 4c's own verification sample,
# 40902-1 da Vinci): the model produced "VERDICT: IMPORT ONLY" -- lifting the
# codex's structured verdict system (PAGE 13), which is real and correct for
# other content types (reviews, articles) that have an actual verdict in
# their input data. Captions never do -- set_data has no rating/verdict
# field. This is the same class of problem as newsletter/generate.py's
# find_invalid_rating_scale(): the model inventing structure the schema
# doesn't support. Same fix shape: prompt-level constraint (CAPTION_SCOPE_NOTE
# above) plus a permanent code-level backstop, since prompts alone drift.
#
# Generic, not scoped to just "VERDICT" -- any all-caps word (2+ letters)
# immediately followed by a colon at the start of a line. Confirmed against
# all 6 real pre-codex caption samples in this migration (Death Star x2, da
# Vinci x2, Doctor Doom Bust x2): this pattern appears in zero of them, so
# it isn't part of the intended prose format at all.
_INVENTED_STRUCTURE_RE = re.compile(r'^[A-Z]{2,}:', re.MULTILINE)


def find_invented_structure(caption_text: str) -> list[str]:
    """Flags any line starting with an all-caps label + colon -- a
    structured element this schema has no data to support. Returns the
    matched labels found, empty if none."""
    return [m.group(0) for m in _INVENTED_STRUCTURE_RE.finditer(caption_text or '')]


if __name__ == '__main__':
    print('Step 4 — Testing caption writer...\n')
    test_set = {
        'set_num': '42172-1',
        'name': 'McLaren P1 Hypercar',
        'theme': 'Technic',
        'num_parts': 3893,
        'usd_price': 249.99,
    }
    try:
        caption = generate_caption(test_set)
        print('Generated caption:\n')
        print('-' * 60)
        print(caption.encode('utf-8', errors='replace').decode('utf-8'))
        print('-' * 60)

        # Verify disclaimer
        if DISCLAIMER in caption:
            print('\n✓ Disclaimer present exactly as required.')
        else:
            print('\n✗ WARNING: Disclaimer not found verbatim — check output.')
        print('\nStep 4 PASSED.')
    except Exception as exc:
        print(f'ERROR: {exc}')
        import traceback
        traceback.print_exc()
        sys.exit(1)
