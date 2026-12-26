"""Reads the article judge prompt from the private copy. There is no built-in text.

BOI_ARTICLE_PROMPT_PATH must name the private copy. Unset or empty stops the job: a judge with no instructions would
pass every review, and the public repository holds no copy of the text.
"""
import os


def load_prompt(env: dict | None = None) -> str:
    env = os.environ if env is None else env
    path = (env.get('BOI_ARTICLE_PROMPT_PATH') or '').strip()
    if not path:
        raise SystemExit('BOI_ARTICLE_PROMPT_PATH is not set: the private article judge text is needed; stopped')
    with open(path, encoding='utf8') as f:
        text = f.read()
    if not text.strip():
        raise SystemExit('BOI_ARTICLE_PROMPT_PATH file is empty; stopped')
    return text
