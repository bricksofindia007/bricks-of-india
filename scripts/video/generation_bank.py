"""generation_bank.py -- the video reserve for VID-P4 and Quiet Panic.

The reserve is the number of a pipeline's videos that are approved or waiting for the owner's review
(pending_approval). Generation makes at most one video a run, and only while the reserve is below RESERVE_LIMIT. When
the reserve is full the run logs "<label> reserve full (n)" before any AI call or upload.

Housekeeping after each reserve check (housekeeping()):
- The alert fires once when approved videos fall below ALERT_BELOW, and is silent until the count changes. The last
  count is kept in public.alert_state under the key reserve:<pipeline>, as the health check keeps its alert band.
- A VID-P4 row held for a price reason for more than HOLD_LIMIT_DAYS is set to 'discarded' with a note. No file is
  deleted here.
"""

from __future__ import annotations

from datetime import datetime, timedelta

import cadence

RESERVE_LIMIT = 5
ALERT_BELOW = 3
HOLD_LIMIT_DAYS = 14
REVIEW_STATUSES = ['approved', 'pending_approval']
PIPELINES = {'vidp4': ('VID-P4', 'video_posts'), 'vidqp': ('Quiet Panic', 'quiet_panic_posts')}


def _label(pipeline: str) -> str:
    return PIPELINES[pipeline][0]


def _table(pipeline: str) -> str:
    return PIPELINES[pipeline][1]


def decide(reserve: int, now_utc: datetime, pipeline: str = 'vidp4') -> tuple[bool, str]:
    """Pure decision. Returns (generate, one plain log line)."""
    day = cadence.ist_date(now_utc)
    label = _label(pipeline)
    if reserve >= RESERVE_LIMIT:
        return False, (
            f'{label} reserve full ({reserve}) on {day:%a %Y-%m-%d} (IST): no generation, no AI call, no upload. '
            f'Limit {RESERVE_LIMIT}.'
        )
    return True, f'{label} reserve {reserve} of {RESERVE_LIMIT}: generating one video.'


def alert_decision(last_seen, approved: int, pipeline: str = 'vidp4') -> tuple[bool, str]:
    """Pure decision. Alert once when approved videos are below ALERT_BELOW; silent until the count changes.

    last_seen is the approved count at the previous run, or None on the first run.
    """
    if approved >= ALERT_BELOW or last_seen == approved:
        return False, ''
    return True, (
        f'{_label(pipeline)}: {approved} approved video(s) left (alert below {ALERT_BELOW}). '
        f'{ALERT_BELOW - approved} more video(s) are needed for the reserve; check the review queue.'
    )


def _count(sb, pipeline: str, statuses: list) -> int:
    res = sb.table(_table(pipeline)).select('id', count='exact').in_('status', statuses).execute()
    count = getattr(res, 'count', None)
    if count is not None:
        return int(count)
    return len(res.data or [])


def count_reserve(sb, pipeline: str = 'vidp4') -> int:
    """Approved plus waiting-for-review videos (the reserve)."""
    return _count(sb, pipeline, REVIEW_STATUSES)


def count_approved(sb, pipeline: str = 'vidp4') -> int:
    """Approved, not yet posted videos."""
    return _count(sb, pipeline, ['approved'])


def count_waiting(sb, pipeline: str = 'vidp4') -> int:
    """Videos waiting for the owner's review."""
    return _count(sb, pipeline, ['pending_approval'])


def bank_decision(sb, now_utc: datetime, pipeline: str = 'vidp4') -> tuple[bool, str]:
    return decide(count_reserve(sb, pipeline), now_utc, pipeline)


def reserve_line(sb) -> str:
    """Read-only line for the morning brief, from the same counts."""
    parts = []
    for pipeline in PIPELINES:
        a, p = count_approved(sb, pipeline), count_waiting(sb, pipeline)
        parts.append(f'{_label(pipeline)} reserve {a + p} ({a} approved, {p} waiting for review)')
    return '; '.join(parts) + '.'


def _alert_key(pipeline: str) -> str:
    return f'reserve:{pipeline}'


def read_last_seen(sb, pipeline: str):
    res = sb.table('alert_state').select('band').eq('key', _alert_key(pipeline)).limit(1).execute()
    rows = res.data or []
    if not rows or rows[0].get('band') in (None, ''):
        return None
    try:
        return int(rows[0]['band'])
    except (TypeError, ValueError):
        return None


def write_last_seen(sb, pipeline: str, approved: int, now_utc: datetime) -> None:
    sb.table('alert_state').upsert({
        'key': _alert_key(pipeline), 'band': str(approved), 'updated_at': now_utc.isoformat(),
    }).execute()


def check_alert(sb, pipeline: str, now_utc: datetime, send) -> tuple[bool, str]:
    """Reads the approved count, decides, stores the count, and sends one email when the decision fires."""
    approved = count_approved(sb, pipeline)
    last = read_last_seen(sb, pipeline)
    fire, line = alert_decision(last, approved, pipeline)
    if fire:
        send(_label(pipeline), approved)
    write_last_seen(sb, pipeline, approved, now_utc)
    return fire, line


def discard_held(sb, now_utc: datetime, days: int = HOLD_LIMIT_DAYS) -> list[str]:
    """VID-P4 rows in publish_blocked with a price-check hold, created more than `days` ago, become 'discarded'.

    The hold time is not stored, so the row's creation time is used. Quiet Panic has no price hold in the code, so it
    is not checked here. Returns one plain log line per discarded row (no email per row).
    """
    cutoff = now_utc - timedelta(days=days)
    res = sb.table('video_posts').select('id, created_at, escalation_note').eq('status', 'publish_blocked').execute()
    lines = []
    for row in res.data or []:
        note = row.get('escalation_note')
        if not isinstance(note, dict) or not isinstance(note.get('price_check'), dict):
            continue
        created = row.get('created_at')
        if not created:
            continue
        created_dt = datetime.fromisoformat(str(created).replace('Z', '+00:00'))
        if created_dt.tzinfo is None:
            created_dt = created_dt.replace(tzinfo=now_utc.tzinfo)
        if created_dt >= cutoff:
            continue
        new_note = dict(note)
        new_note['discard'] = {'reason': f'held for a price reason for more than {days} days', 'discarded_at': now_utc.isoformat()}
        sb.table('video_posts').update({'status': 'discarded', 'escalation_note': new_note}).eq('id', row['id']).execute()
        lines.append(f"VID-P4 row {row['id']} held for a price reason more than {days} days: discarded (no file deleted).")
    return lines


def housekeeping(sb, pipeline: str, now_utc: datetime, send=None) -> list[str]:
    """Alert check, and for VID-P4 the 14-day discard. Best effort: a failure is logged and generation goes on."""
    if send is None:
        import notifier
        send = notifier.send_reserve_alert
    lines = []
    try:
        _, line = check_alert(sb, pipeline, now_utc, send)
        if line:
            lines.append(line)
    except Exception as exc:  # G14: never block generation on housekeeping
        lines.append(f'WARN: reserve alert check failed for {pipeline}: {exc}')
    if pipeline == 'vidp4':
        try:
            lines.extend(discard_held(sb, now_utc))
        except Exception as exc:
            lines.append(f'WARN: held-row discard failed: {exc}')
    return lines