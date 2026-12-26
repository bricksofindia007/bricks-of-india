"""G19 (CLAUDE.md, 1 Oct 2026): nothing public may reveal how Bricks of India works.

Python side of src/lib/g19.ts, used by the video script prompts/gates and the Instagram
caption writer. The term list is NOT in the repo (A3, 1 Oct 2026): it is the G19_TERMS
secret (JSON {"terms": {category: [regex]}, "allow": [regex], "prompt_rule": str}), read at
run time. Hits never carry the matched words, so logs don't rebuild the list.
"""
import json
import os
import re

def _load():
    raw = (os.environ.get('G19_TERMS') or '').lstrip('﻿').strip()
    if not raw:
        return None
    try:
        cfg = json.loads(raw)
        terms = [(cat, re.compile(p, re.IGNORECASE)) for cat, pats in cfg['terms'].items() for p in pats]
        allow = [re.compile(p, re.IGNORECASE) for p in cfg.get('allow', [])]
        return {'terms': terms, 'allow': allow, 'rule': cfg.get('prompt_rule')}
    except (ValueError, KeyError, TypeError, re.error):
        return None


_CFG = _load()


def g19_rule() -> str:
    """The G19 prompt rule: the G19_TERMS secret's prompt_rule, else the private copy (BOI_G19_RULE_PATH).
    Stops when neither is set, so no public copy of the rule is ever used."""
    rule = (_CFG or {}).get('rule')
    if rule:
        return rule
    path = (os.environ.get('BOI_G19_RULE_PATH') or '').strip()
    if not path:
        raise SystemExit('G19 rule text is not set (G19_TERMS prompt_rule or BOI_G19_RULE_PATH); stopped')
    try:
        with open(path, encoding='utf-8') as f:
            text = f.read()
    except OSError:
        raise SystemExit('BOI_G19_RULE_PATH cannot be read; stopped')
    if not text.strip():
        raise SystemExit('BOI_G19_RULE_PATH is empty; stopped')
    return text


def g19_configured() -> bool:
    return _CFG is not None


def g19_hits(text: str):
    """Indexes of sentences in `text` that describe how the site works, or None when the
    term list isn't configured (callers fail closed)."""
    if _CFG is None:
        return None
    hits = []
    sentences = [s.strip() for s in re.split(r'(?<=[.!?])\s+|\n+', text or '') if s.strip()]
    for i, raw in enumerate(sentences):
        s = raw
        for allow in _CFG['allow']:
            s = allow.sub(' ', s)
        if any(rx.search(s) for _, rx in _CFG['terms']):
            hits.append({'index': i})
    return hits
