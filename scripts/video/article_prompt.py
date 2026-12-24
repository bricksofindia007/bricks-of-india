"""Reads the article judge prompt: the private copy when its path is set, otherwise the built-in text.

An empty private copy stops the job: an empty prompt would judge every review with no instructions.
"""
import os


def load_prompt(built_in: str, env: dict | None = None) -> str:
    env = os.environ if env is None else env
    path = (env.get('BOI_ARTICLE_PROMPT_PATH') or '').strip()
    if not path:
        return built_in
    with open(path, encoding='utf8') as f:
        text = f.read()
    if not text.strip():
        raise SystemExit('BOI_ARTICLE_PROMPT_PATH file is empty; stopped')
    return text
