"""Quiet Panic banned patterns: the private copy named by BOI_QP_BANNED_PATTERNS_PATH.

Its own list (24 patterns), read from the private repository at its pinned commit. Not the general list (gates.py,
23 patterns), and no copy of the list is kept in this repository. Stops when the variable is not set, the file cannot
be read, or the file is empty (private_values.load_text).
"""
import json
from functools import lru_cache

from private_values import load_text


@lru_cache(maxsize=None)
def banned_patterns() -> tuple:
    return tuple(json.loads(load_text("BOI_QP_BANNED_PATTERNS_PATH")))
