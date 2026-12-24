"""Reads one drafting file (the codex or a copy of it) for a job.

The environment variable named by env_name must be set and name a readable, non-empty file; otherwise the job stops
before any text is generated. No public copy is read. Nothing read here is printed.
"""
import os
from pathlib import Path


def load_text(env_name):
    configured = os.environ.get(env_name, '').strip()
    if not configured:
        raise SystemExit(f'{env_name} is not set; the job stops (no public text is used)')
    try:
        text = Path(configured).read_text(encoding='utf-8')
    except OSError:
        raise SystemExit(f'{env_name} file cannot be read; stopped')
    if not text.strip():
        raise SystemExit(f'{env_name} file is empty; stopped')
    return text
