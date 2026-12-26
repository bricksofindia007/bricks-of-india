#!/usr/bin/env python3
"""Proof that the private files load in the video, caption and youtube jobs (names and "ok" only, never text).

Usage: python scripts/ci/prove_private_files.py <dir holding the fetched private files>

For each private file: sets its environment variable to the fetched copy, loads it through the module's own
loader, and checks the loaded text equals the file (line endings and outer spaces ignored) and is not empty.
A file that did not load falls back to the public text and fails the check.
"""
import importlib
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
for p in ('', 'scripts/video', 'scripts/lib', 'social-automation'):
    sys.path.insert(0, str(ROOT / p) if p else str(ROOT))

# (file under the fetched dir, environment variable, module, attribute or function)
CHECKS = [
    ('prompts/video-system.txt', 'BOI_VIDEO_PROMPT_PATH', 'prompts', 'SYSTEM_PROMPT'),
    ('prompts/social-system.txt', 'BOI_SOCIAL_PROMPT_PATH', 'caption_writer', 'SYSTEM_PROMPT'),
    ('prompts/quiet-panic-system.txt', 'BOI_QUIET_PANIC_PROMPT_PATH', 'quiet_panic_script_gen', 'SYSTEM_PROMPT_TEMPLATE'),
    ('prompts/quiet-panic-persona.txt', 'BOI_QUIET_PANIC_PERSONA_PATH', 'quiet_panic_script_gen', 'PERSONA_RULES'),
    ('prompts/caption-scope-note.txt', 'BOI_SOCIAL_SCOPE_PATH', 'caption_writer', 'CAPTION_SCOPE_NOTE'),
    ('prompts/caption-disclaimer.txt', 'BOI_SOCIAL_DISCLAIMER_PATH', 'caption_writer', 'DISCLAIMER'),
    ('prompts/quiet-panic-reference-scripts.json', 'BOI_QP_REFERENCE_SCRIPTS_PATH', 'quiet_panic_script_gen', '_load_reference_scripts()'),
    ('codex/BOI_Codex_v2.md', 'BOI_CODEX_PATH', 'caption_writer', '_load_codex()'),
    ('codex/BOI_Codex_v2_qp_condensed.md', 'BOI_CODEX_QP_CONDENSED_PATH', 'quiet_panic_script_gen', '_load_codex()'),
    ('codex/BOI_Codex_v2_qp_trimmed.md', 'BOI_CODEX_QP_TRIMMED_PATH', 'quiet_panic_script_gen', '_load_trimmed_codex()'),
    ('prompts/coherence-judge.txt', 'BOI_COHERENCE_JUDGE_PATH', 'coherence_judge', 'judge_prompt()'),
    ('prompts/banned-patterns.json', 'BOI_BANNED_PATTERNS_PATH', 'gates', 'banned_patterns()'),
    ('prompts/quiet-panic-banned-patterns.json', 'BOI_QP_BANNED_PATTERNS_PATH', 'qp_banned_patterns', 'banned_patterns()'),
    ('prompts/g19-rule.txt', 'BOI_G19_RULE_PATH', 'config.g19', 'g19_rule()'),
]


def norm(text: str) -> str:
    return text.replace('\r\n', '\n').replace('\r', '\n').strip()


def main() -> int:
    if len(sys.argv) != 2:
        print('usage: prove_private_files.py <fetched dir>', file=sys.stderr)
        return 2
    base = Path(sys.argv[1])
    # The judge texts come from their own fetch folder (BOI_PROVE_JUDGE_DIR, set by the fetch action), not the main one.
    judge_base = Path(os.environ.get('BOI_PROVE_JUDGE_DIR') or base)
    def where(rel):
        return judge_base / rel if rel.startswith(('prompts/coherence-judge', 'prompts/banned-patterns', 'prompts/quiet-panic-banned-patterns', 'prompts/g19-rule')) else base / rel
    failures = 0
    # Set every variable first: the modules read them when imported.
    for rel, env, _, _ in CHECKS:
        path = where(rel)
        if not path.is_file() or path.stat().st_size == 0:
            print(f'{rel}: missing or empty')
            failures += 1
            continue
        os.environ[env] = str(path)
    if failures:
        print('FAILED: a private file is missing')
        return 1
    modules = {}
    for rel, env, mod, _ in CHECKS:
        if mod not in modules:
            try:
                modules[mod] = importlib.import_module(mod)
            except Exception as exc:  # report the module, never a text
                print(f'{mod}: import failed ({type(exc).__name__})')
                return 1
    for rel, env, mod, attr in CHECKS:
        expected = norm(where(rel).read_text(encoding='utf-8'))
        module = modules[mod]
        if attr.endswith('()'):
            loaded = getattr(module, attr[:-2])()
        else:
            loaded = getattr(module, attr)
        if isinstance(loaded, str):  # a text: compare the normalised text
            ok = bool(expected) and norm(loaded) == expected
        elif loaded and isinstance(loaded[0], tuple):  # a list of (label, text) pairs: compare the parsed JSON
            ok = bool(expected) and json.loads(expected) == [{'label': a, 'text': b} for a, b in loaded]
        else:  # a list of strings (the banned patterns): compare the parsed JSON
            ok = bool(expected) and json.loads(expected) == list(loaded)
        print(f'{rel} via {mod}.{attr.rstrip("()")}: {"ok" if ok else "FAILED"}')
        if not ok:
            failures += 1
    print('all private files loaded' if not failures else f'{failures} failed')
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
