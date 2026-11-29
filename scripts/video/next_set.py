"""Try the next set within a run when a set fails its gates.

A set that fails its gates rests for REST_PERIOD, and a resting set is skipped until its rest ends. The run tries at
most MAX_SETS sets. A later set is tried only while at least MIN_CALLS_FOR_NEXT_SET calls are left in the run's call
cap, and gets no more calls than are left.

Exit codes from the per-set body (run_gates_with_one_retry in engine.py): 1 means gate exhaustion, and only that moves
on to the next set. Any other code (for example EXIT_PROVIDER_OUTAGE = 3) propagates unchanged and stops the run.

Email: the body sends no skip email while this loop can still try another set. When the run ends with no video, one
skip email lists every set tried and its failed gates. A run that succeeds after a failure sends none, and logs one line
naming the sets tried first.

Rest lasts for this run only; carrying it across runs comes with the video reserve.

Pure apart from the injected callables: the clock, the image check, the call budget, the body, the log and the email
are all passed in, so the rules are tested without the video libraries.
"""
from datetime import datetime, timedelta
from typing import Callable, Optional

REST_PERIOD = timedelta(minutes=30)
MAX_SETS = 3
MIN_CALLS_FOR_NEXT_SET = 2
EXIT_GATES_EXHAUSTED = 1


class SetRest:
    def __init__(self, rest: timedelta = REST_PERIOD):
        self.rest = rest
        self._failed_at: dict = {}

    def mark_failed(self, set_number, now: datetime) -> None:
        self._failed_at[str(set_number)] = now

    def is_resting(self, set_number, now: datetime) -> bool:
        failed = self._failed_at.get(str(set_number))
        return failed is not None and now < failed + self.rest


def _failed_gate_lines(exc: SystemExit) -> list:
    report = getattr(exc, 'gate_report', None)
    if report is None:
        return []
    return [f"{r.gate}: {r.reason}" for r in report.results if not r.passed]


def _give_up(tried: list, reason: str, notify: Callable, log: Callable[[str], None]):
    log(reason)
    lines = [f"{s} ({title}): " + ('; '.join(failed) if failed else 'no gate detail') for s, title, failed in tried]
    try:
        notify(f"No video produced in this run: {len(tried)} set(s) failed their gates. {reason}", lines)
    except Exception as exc:  # the email is best effort; the run's exit is what matters
        log(f"WARN: skip email failed: {exc}")
    raise SystemExit(1)


def run_with_next_set(candidates: list, start_index: int, run_one: Callable, images_for: Callable,
                      min_images: int, now_fn: Callable[[], datetime], log: Callable[[str], None], *,
                      calls_left: Callable[[], int], notify: Callable, max_attempts: int,
                      rest: Optional[SetRest] = None, max_sets: int = MAX_SETS):
    """Returns (candidate, image_paths, run_one result) for the first set that passes.

    run_one(candidate, attempts, send_skip_email) is the per-set body. images_for(c) returns the candidate's studio
    images. calls_left() is the run's remaining call budget. notify(reason, gate_lines) sends the one summary email.
    """
    rest = rest or SetRest()
    tried: list = []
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
        if len(tried) >= max_sets:
            break
        left = calls_left()
        needed = MIN_CALLS_FOR_NEXT_SET if tried else 1
        if left < needed:
            _give_up(tried, f"STOP: call cap reached: {left} call(s) left in this run, {needed} needed for another set.",
                     notify, log)
        attempts = min(max_attempts, left)
        try:
            result = run_one(c, attempts, False)
        except SystemExit as exc:
            if exc.code != EXIT_GATES_EXHAUSTED:
                raise
            failed = _failed_gate_lines(exc)
            rest.mark_failed(set_number, now)
            tried.append((set_number, c.get('title'), failed))
            log(f"SET FAILED: {set_number} ({c.get('title')}) failed its gates; resting for {int(rest.rest.total_seconds() // 60)} min. Attempt {len(tried)} of {max_sets}.")
            continue
        if tried:
            log("Sets tried first in this run: " + ", ".join(str(s) for s, _, _ in tried) + f"; set {set_number} passed. No skip email sent.")
        return c, images, result

    if len(tried) >= max_sets:
        reason = f"STOP: {max_sets} sets failed in this run; no video row is written."
    else:
        reason = "STOP: no eligible set is left in this run (all resting or without enough images); no video row is written."
    _give_up(tried, reason, notify, log)
