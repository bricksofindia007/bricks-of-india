"""Reads one drafting file (the codex or a copy of it) for a job.

When the environment variable named by env_name is set, the file it names is read. When it is not set, the
public default path is read. A path that is set but cannot be read, or a file that is empty, stops the job
before any text is generated. Nothing read here is printed.
"""
import os
from pathlib import Path


def load_text(env_name, default_path):
    configured = os.environ.get(env_name, '').strip()
    if not configured:
        path = Path(default_path)
        if not path.is_file():
            raise FileNotFoundError(f'{path.name} not found; stopped')
        return path.read_text(encoding='utf-8')
    try:
        text = Path(configured).read_text(encoding='utf-8')
    except OSError:
        raise SystemExit(f'{env_name} file cannot be read; stopped')
    if not text.strip():
        raise SystemExit(f'{env_name} file is empty; stopped')
    return text
