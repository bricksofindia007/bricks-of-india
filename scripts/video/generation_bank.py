"""generation_bank.py -- the VID-P4 video reserve (design §2).

The reserve is the number of VID-P4 videos that are approved or waiting for the owner's review (pending_approval).
Generation makes at most one video per run, and only while the reserve is below RESERVE_LIMIT. When the reserve is
full the run logs "reserve full (n)" before any AI call or upload, so a full reserve costs nothing.

Posting is not changed here. The alert is a pure decision: it fires once when approved videos fall below ALERT_BELOW,
and stays silent until the count changes. Storing the last count between runs is not built yet.
"""

from __future__ import annotations

from datetime import datetime

import cadence

RESERVE_LIMIT = 5
ALERT_BELOW = 3
REVIEW_STATUSES = ['approved', 'pending_approval']


def decide(reserve: int, now_utc: datetime) -> tuple[bool, str]:
    """Pure decision. Returns (generate, one plain log line)."""
    day = cadence.ist_date(now_utc)
    if reserve >= RESERVE_LIMIT:
        return False, (
            f'VID-P4 reserve full ({reserve}) on {day:%a %Y-%m-%d} (IST): no generation, no AI call, no upload. '
            f'Limit {RESERVE_LIMIT}.'
        )
    return True, f'VID-P4 reserve {reserve} of {RESERVE_LIMIT}: generating one video.'


def alert_decision(last_seen, approved: int) -> tuple[bool, str]:
    """Pure decision. Alert once when approved videos are below ALERT_BELOW; silent until the count changes.

    last_seen is the approved count at the previous run, or None on the first run.
    """
    if approved >= ALERT_BELOW or last_seen == approved:
        return False, ''
    return True, (
        f'VID-P4: {approved} approved video(s) left (alert below {ALERT_BELOW}). '
        f'{ALERT_BELOW - approved} more video(s) are needed for the reserve; check the review queue.'
    )


def count_reserve(sb) -> int:
    """Approved plus waiting-for-review VID-P4 videos (the reserve)."""
    res = sb.table('video_posts').select('id', count='exact').in_('status', REVIEW_STATUSES).execute()
    count = getattr(res, 'count', None)
    if count is not None:
        return int(count)
    return len(res.data or [])


def count_approved(sb) -> int:
    """Approved, not yet posted VID-P4 videos."""
    res = sb.table('video_posts').select('id', count='exact').eq('status', 'approved').execute()
    count = getattr(res, 'count', None)
    if count is not None:
        return int(count)
    return len(res.data or [])


def bank_decision(sb, now_utc: datetime) -> tuple[bool, str]:
    return decide(count_reserve(sb), now_utc)
