"""
script_captions.py: on-screen subtitles written from the approved script text, word for word
(spec: docs/specs/social-content-spec.md, Process item 8; F-N36, F-N16).

The speech transcription is used only for timing. The words on screen are the script's own words, in
order, with the script's spelling, names and numbers. The caption gate then compares the on-screen text
with the script exactly. Any difference fails the video: there is no fuzzy match and no exception.

Pure functions only: no Whisper, no moviepy, so the tests run without them.
"""
import re
from dataclasses import dataclass

# Caption card limits (match the existing burn step: at most 12 seconds, a readable number of words).
MAX_CARD_SECONDS = 12.0
MAX_CARD_WORDS = 12


# Same name as the gate it replaces, so the plain-language report and the held/retry logic still apply.
GATE_NAME = 'G11_caption_fidelity'


@dataclass
class Gate:
    gate: str
    passed: bool
    reason: str


def _norm(token: str) -> str:
    """Comparison form of one word: lower case, letters and digits only, thousands commas removed."""
    return re.sub(r'[^0-9a-zÀ-ɏऀ-ॿ]', '', token.lower())


def script_tokens(script: str) -> list:
    """The script's words as written (case, punctuation and numbers kept), split on whitespace."""
    return [t for t in re.split(r'\s+', script.strip()) if t]


def timing_words(whisper_words: list) -> list:
    """Whisper word timestamps as [{'word', 'start', 'end'}], dropping empty entries."""
    out = []
    for w in whisper_words:
        text = (w.get('word') or '').strip()
        if text and w.get('start') is not None and w.get('end') is not None:
            out.append({'word': text, 'start': float(w['start']), 'end': float(w['end'])})
    return out


def caption_segments(script: str, timing: list) -> list:
    """Caption cards: the script's words, timed from the transcription.

    Script word i is given the timing of the transcribed word at the same proportional position, so the
    text never depends on what the speech recogniser heard. Cards are cut at most MAX_CARD_WORDS words
    or MAX_CARD_SECONDS seconds. Each card is {'start', 'end', 'text'}.
    """
    tokens = script_tokens(script)
    if not tokens:
        raise ValueError('script is empty: no subtitles to write')
    if not timing:
        raise ValueError('no timing from the transcription: cannot time the subtitles')
    first, last = timing[0]['start'], timing[-1]['end']
    n_t = len(timing)
    starts = []
    for i in range(len(tokens)):
        j = 0 if len(tokens) == 1 else round(i * (n_t - 1) / (len(tokens) - 1))
        starts.append(timing[j]['start'])
    starts[0] = first

    cards = []
    cur_idx, cur_start = [], None
    for i, tok in enumerate(tokens):
        if cur_start is None:
            cur_start = starts[i]
        cur_idx.append(i)
        next_start = starts[i + 1] if i + 1 < len(tokens) else last
        too_long = (next_start - cur_start) > MAX_CARD_SECONDS or len(cur_idx) >= MAX_CARD_WORDS
        if too_long or i + 1 == len(tokens):
            text = ' '.join(tokens[k] for k in cur_idx)
            end = next_start if i + 1 < len(tokens) else last
            cards.append({'start': round(cur_start, 3), 'end': round(max(end, cur_start), 3), 'text': text})
            cur_idx, cur_start = [], None
    return cards


def gate_script_caption(script: str, screen_segments: list) -> Gate:
    """Exact check: the text on screen, read back in order, must equal the script word for word.

    A mismatch fails. Nothing here is fuzzy, and no exception can pass it.
    """
    want = [_norm(t) for t in script_tokens(script)]
    want = [w for w in want if w]
    got_tokens = []
    for seg in screen_segments:
        got_tokens.extend(_norm(t) for t in str(seg.get('text', '')).split())
    got = [g for g in got_tokens if g]
    if got == want:
        return Gate(GATE_NAME, True, f'on-screen text matches the script ({len(want)} words)')
    diff = next((i for i in range(min(len(got), len(want))) if got[i] != want[i]), min(len(got), len(want)))
    where = f'word {diff + 1}: script {want[diff] if diff < len(want) else "(end)"!r}, screen {got[diff] if diff < len(got) else "(end)"!r}'
    return Gate(GATE_NAME, False,
                f'on-screen text differs from the script ({len(got)} words on screen, {len(want)} in the script; {where})')
