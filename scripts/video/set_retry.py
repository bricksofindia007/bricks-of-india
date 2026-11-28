"""Next set within a run, with a rest for a failed set (order 1984 item 2c, D-23).

A set that fails is put aside for REST_PERIOD before it can be tried again; the run moves on to the next set now.
Pure: the caller passes the time, so the rule is testable without a clock or a database.
"""
from datetime import datetime, timedelta
from typing import Callable, Optional, Tuple

REST_PERIOD = timedelta(minutes=30)


class SetRestQueue:
    def __init__(self, rest: timedelta = REST_PERIOD):
        self.rest = rest
        self._failed_at: dict = {}

    def mark_failed(self, set_number, now: datetime) -> None:
        self._failed_at[str(set_number)] = now

    def is_resting(self, set_number, now: datetime) -> bool:
        failed = self._failed_at.get(str(set_number))
        return failed is not None and now < failed + self.rest

    def retry_at(self, set_number) -> Optional[datetime]:
        failed = self._failed_at.get(str(set_number))
        return None if failed is None else failed + self.rest

    def next_available(self, candidates: list, now: datetime,
                       key: Callable = lambda c: c['set_number']) -> Tuple[Optional[dict], Optional[datetime]]:
        """The first candidate, in the order given, that is not resting.

        Returns (candidate, None). If every candidate is resting, returns (None, earliest retry time) so the caller
        can wait for the rest to end. If there are no candidates, returns (None, None).
        """
        earliest: Optional[datetime] = None
        for c in candidates:
            s = key(c)
            if not self.is_resting(s, now):
                return c, None
            r = self.retry_at(s)
            if earliest is None or r < earliest:
                earliest = r
        return None, earliest
