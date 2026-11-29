"""Try the next set within a run when a set fails (order 1984 A14, D-23).

A set that fails its gates is put to rest for REST_PERIOD. A resting set is skipped until its rest ends. The run tries
at most MAX_SETS sets; after that it stops with one clear line and writes no row.

run_one(candidate) is the existing per-set body (run_gates_with_one_retry in engine.py), passed in unchanged. A failure
is a SystemExit with a non-zero code, which is how that body reports exhausted gates. Anything else propagates.
Pure apart from the log callable: the clock, the image check and the body are all injected, so the rule is tested
without the video libraries.
"""
from datetime import datetime, timedelta
from typing import Callable, Optional

REST_PERIOD = timedelta(minutes=30)
MAX_SETS = 3


class SetRest:
    def __init__(self, rest: timedelta = REST_PERIOD):
        self.rest = rest
        self._failed_at: dict = {}

    def mark_failed(self, set_number, now: datetime) -> None:
        self._failed_at[str(set_number)] = now

    def is_resting(self, set_number, now: datetime) -> bool:
        failed = self._failed_at.get(str(set_number))
        return failed is not None and now < failed + self.rest


def run_with_next_set(candidates: list, start_index: int, run_one: Callable, images_for: Callable,
                      min_images: int, now_fn: Callable[[], datetime], log: Callable[[str], None],
                      rest: Optional[SetRest] = None, max_sets: int = MAX_SETS):
    """Returns (candidate, image_paths, run_one result) for the first set that passes.

    images_for(c) -> list of image paths for candidate c (empty or short list means the set is skipped, as before).
    Raises SystemExit(1) after max_sets failed sets, or when no eligible set is left, with one clear log line first.
    """
    rest = rest or SetRest()
    tried = 0
    for idx in range(start_index, len(candidates)):
        c = candidates[idx]
        set_number = c.get('set_number')
        now = now_fn()
        if rest.is_resting(set_number, now):
            log(f"SKIP: set {set_number} is resting after a failed attempt; trying the next set.")
            continue
        images = images_for(c)
        if len(images) < min_images:
            log(f"SKIP: {c.get('title')} has only {len(images)} studio image(s) (need >={min_images}) -- trying next candidate.")
            continue
        if tried >= max_sets:
            break
        tried += 1
        try:
            result = run_one(c)
        except SystemExit as exc:
            if exc.code in (0, None):
                raise
            rest.mark_failed(set_number, now)
            log(f"SET FAILED: {set_number} ({c.get('title')}) failed its gates; resting for {int(rest.rest.total_seconds() // 60)} min. Attempt {tried} of {max_sets}.")
            continue
        return c, images, result

    if tried >= max_sets:
        log(f"STOP: {max_sets} sets failed in this run; no video row is written.")
    else:
        log("STOP: no eligible set is left in this run (all resting or without enough images); no video row is written.")
    raise SystemExit(1)
