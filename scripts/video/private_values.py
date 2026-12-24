"""Reads a prompt or a threshold from a file named in an environment variable.

Unset variable: the job stops. No public copy of the text is kept in the code.
Variable set but the file cannot be read, is empty, or the number is out of range:
the module stops at import. There is no fallback to a different value.
"""
import os


def load_text(env_name):
    path = (os.environ.get(env_name) or '').strip()
    if not path:
        raise SystemExit(f'{env_name} is not set; the job stops (no public text is used)')
    try:
        with open(path, encoding='utf-8') as f:
            text = f.read()
    except OSError:
        raise SystemExit(f'{env_name} is set but its file cannot be read; stopped')
    if not text.strip():
        raise SystemExit(f'{env_name} file is empty; stopped')
    return text


def load_number(env_name, default, low, high, kind=float):
    path = (os.environ.get(env_name) or '').strip()
    if not path:
        return default
    try:
        with open(path, encoding='utf-8') as f:
            value = kind(f.read().strip())
    except (OSError, ValueError):
        raise SystemExit(f'{env_name} is set but its file is not a readable number; stopped')
    if not (low <= value <= high):
        raise SystemExit(f'{env_name} value is out of range; stopped')
    return value
