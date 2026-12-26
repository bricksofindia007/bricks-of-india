"""
VID-QP coherence judge (#365, 27 Sep 2026): one Groq call that reads the
FINAL script text and replies COHERENT / INCOHERENT: <reason>.

FAILS CLOSED. Any failure to obtain a real verdict -- no GROQ_API_KEY, HTTP
error (dead model 404, quota 429, 5xx), timeout, malformed response, or an
empty/unrecognised reply -- returns pass=False with held=True. The row then
lands `publish_blocked` (publish_quiet_panic.py's assert_all_gates_passed()
refuses it unless an approver sets gate_override with a reason), and
generate_quiet_panic_video.py still uploads the render and emails a
"held for manual review" notice, so a human judges it instead.

Why: the previous in-file judge failed OPEN. When Groq shut down
qwen/qwen3.6-27b on 14 Sep 2026, every QP script after that passed the
coherence gate without being judged, and nothing surfaced it. The model
dying only exposed the real defect: "judge unavailable" was treated as
"judge approved".

Standalone on purpose: stdlib plus a lazily imported `requests`, so the unit
tests (test_coherence_judge.py) run with no third-party installs, and
generate_quiet_panic_video.py keeps its no-gates.py-import rule.
"""

from __future__ import annotations

import os

# Same model as gates.py's VID-P4 judge since 2026-09-17: Groq GA, not
# deprecated per console.groq.com/docs/deprecations (read 27 Sep 2026).
# gpt-oss needs a low reasoning setting or it can spend the whole output
# budget on hidden reasoning and return no visible verdict.
COHERENCE_JUDGE_MODEL = 'openai/gpt-oss-120b'
COHERENCE_JUDGE_REASONING_EFFORT = 'low'
GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions'

def judge_prompt() -> str:
    """The VID-QP judge instructions: the private copy named by BOI_COHERENCE_JUDGE_PATH. Stops when it is
    not set, cannot be read or is empty, so no built-in copy is ever used."""
    path = (os.environ.get('BOI_COHERENCE_JUDGE_PATH') or '').strip()
    if not path:
        raise SystemExit('BOI_COHERENCE_JUDGE_PATH is not set: the coherence judge text is needed; stopped')
    try:
        with open(path, encoding='utf-8') as f:
            text = f.read()
    except OSError:
        raise SystemExit('BOI_COHERENCE_JUDGE_PATH cannot be read; stopped')
    if not text.strip():
        raise SystemExit('BOI_COHERENCE_JUDGE_PATH is empty; stopped')
    return text


# QP rubric (P8 item 5, Abhinav, 28 Sep 2026). Quiet Panic scripts are deliberately terse, deadpan
# fragments; the generic prompt above called that style "disjointed" and failed 2 of 7 previously
# accepted scripts that had no factual errors. The QP rubric fails ONLY for the four listed reasons,
# judged against the set's facts. Still fail-closed: no real verdict = held (see judge_coherence).
QP_RUBRIC = (
    "You check a short 'Quiet Panic' LEGO video script that is read aloud. Its STYLE is deliberately "
    "terse: short fragments, deadpan one-liners, jokes, Indian cost comparisons ('That's a flight.') "
    "and a closing verdict. Terse or playful fragments are FINE and are never a reason to fail. "
    "Reply with exactly one line: 'COHERENT', or 'INCOHERENT: <rule number>: <quoted words>' if and "
    "only if one of these is true:\n"
    "1. UNEXPLAINED NUMBER: a number with no unit or referent in the script (a bare 'Seven hundred.' on "
    "its own FAILS, even if it happens to be close to a fact), or a number that is none of: the piece "
    "count, the price, the set number, a year, or something the script explains ('a thousand rupees is "
    "a flight' is explained).\n"
    "2. WRONG SET OR PRICE: the script names a different LEGO set, or states a piece count or price "
    "that contradicts the SET FACTS below. Rounded figures within 10% are fine ('one thousand pieces' "
    "for 1,034).\n"
    "3. NO IDENTIFIABLE SET: nothing in the script matches the set: not its subject or theme, piece "
    "count, price or name. (The set is shown on screen, so the name needn't be spoken.)\n"
    "4. CONTRADICTION: two statements in the script contradict each other.\n\n"
)


def qp_judge_prompt(set_title: str, set_number: str, price_inr=None, pieces=None) -> str:
    """QP rubric plus the set's facts, ready to pass as judge_coherence(prompt=...)."""
    facts = [f'LEGO set {set_number}, "{set_title}"']
    facts.append(f'{int(pieces):,} pieces' if pieces else 'piece count: not provided (a number followed by pieces/parts counts as explained)')
    facts.append(f'price Rs {int(round(float(price_inr))):,}' if price_inr else 'price: not provided')
    return QP_RUBRIC + 'SET FACTS: ' + '; '.join(facts) + '.\n\nSCRIPT:\n'


def _held(reason: str) -> dict:
    return {
        'pass': False,
        'held': True,
        'detail': f'HELD for manual review: no real coherence verdict ({reason}). '
                  f'Fail-closed since #365 -- a human must judge this script.',
    }


def _stop_inr():
    """The daily rupee stop from config/spend-limits.json (the same number the TypeScript guard uses)."""
    import json
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'config', 'spend-limits.json')
    with open(path, encoding='utf-8') as f:
        return float(json.load(f)['rupee_stop']['stop_inr'])


def _day_cap_refusal():
    """Option B (Chat, 23:50 IST): the workflow passes the day's AI total in as BOI_AI_DAY_RUPEES. At or past the
    stop the judge refuses without calling the model. A missing value is not refused here (see the workflow step
    and issue 147); the verdict itself still fails closed as before."""
    raw = os.environ.get('BOI_AI_DAY_RUPEES', '').strip()
    if not raw:
        return None
    try:
        total = float(raw)
    except ValueError:
        return _held('daily AI total is not a number')
    try:
        stop = _stop_inr()
    except Exception as e:  # unreadable config fails closed
        return _held(f'spend limit unreadable: {type(e).__name__}')
    if total >= stop:
        return _held(f'daily AI spend Rs {total:g} is at or past the Rs {stop:g} stop')
    return None


def judge_coherence(full_text: str, post=None, api_key: str | None = None, timeout: int = 30,
                    prompt: str | None = None, max_tokens: int = 200) -> dict:
    """Returns a gate dict: {'pass': bool, 'detail': str} plus 'held': True
    when no real verdict was obtained. `post` is injectable for tests
    (defaults to requests.post). `prompt` lets the article judge (Gate 14,
    scripts/article_coherence.py) reuse this exact fail-closed contract with
    its own instructions; the default is the VID-QP script prompt."""
    if prompt is None:
        prompt = judge_prompt()
    cap = _day_cap_refusal()
    if cap is not None:
        return cap
    key = (api_key if api_key is not None else os.environ.get('GROQ_API_KEY', '')).strip().lstrip('﻿')
    if not key:
        return _held('GROQ_API_KEY not set')
    if post is None:
        import requests  # lazy: keeps the unit tests dependency-free
        post = requests.post
    # Per-run call and token caps (config/ai-limits.json, perRun 'coherence_judge.py'), counted by the shared guard.
    # A refused call is held (fail closed), the same as any failed judge call.
    try:
        import sys as _sys
        _sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib'))
        from ai_guard import AiLimitError, guarded_call, run_budget  # noqa: E402
    except Exception as e:  # a guard that cannot load holds the post; it never breaks the job
        return _held(f'AI call guard could not load: {type(e).__name__}')
    def _invoke():
        resp = post(
            GROQ_CHAT_URL,
            headers={'Authorization': f'Bearer {key}', 'Content-Type': 'application/json'},
            json={
                'model': COHERENCE_JUDGE_MODEL,
                'messages': [{'role': 'user', 'content': prompt + full_text}],
                'max_tokens': max_tokens,
                'temperature': 0.0,
                'reasoning_effort': COHERENCE_JUDGE_REASONING_EFFORT,
            },
            timeout=timeout,
        )
        resp.raise_for_status()
        return {'text': (resp.json()['choices'][0]['message']['content'] or '').strip()}
    try:
        verdict = guarded_call(site='video-qp', model=COHERENCE_JUDGE_MODEL, system='', user=prompt + full_text,
                               invoke=_invoke, budget=run_budget(scope='video-qp', run_name='coherence_judge.py'))['text']
    except AiLimitError as e:
        return _held(f'judge call refused by the AI call limit: {str(e)[:200]}')
    except Exception as e:  # dead model, quota, timeout, malformed body: all mean "not judged"
        return _held(f'judge call failed: {type(e).__name__}: {str(e)[:200]}')
    upper = verdict.upper()
    if upper.startswith('COHERENT'):
        return {'pass': True, 'detail': verdict}
    if upper.startswith('INCOHERENT'):
        return {'pass': False, 'detail': verdict}
    return _held(f'unrecognised judge reply: {verdict[:120]!r}')


def only_held_failures(gate_results: dict) -> bool:
    """True when at least one gate failed and EVERY failing gate is a
    held (judge-unavailable) result -- i.e. the script failed nothing it was
    actually checked on, and needs a human verdict rather than a rejection."""
    failing = [r for k, r in gate_results.items()
               if not k.startswith('_') and isinstance(r, dict) and r.get('pass') is not True]
    return bool(failing) and all(r.get('held') is True for r in failing)
