"""Database side of the planned-slot alert. Reads facts, asks slot_coverage for the alerts, sends once per slot.

NOT RUN AGAINST THE DATABASE in this change. The queries follow the columns the existing
watchdog already reads (cadence.py). The draft PR must not ship until a read-only run has
checked each query against live data (see the PR checklist).

Reads, per pipeline:
  * posted rows: [slot start, next slot start or now] (video: ig_posted_at / yt_posted_at; social: posted_sets.posted_at);
  * waiting rows: status approved, publish_blocked or pending_approval (no time window, as before);
  * publish attempts: the whole lookback, for the reason of each waiting row;
  * alerts already sent: the whole lookback, for the dedupe keys.
"""
from __future__ import annotations

import json
import os
import urllib.request
from datetime import datetime, timedelta

import slot_coverage as sc

SOCIAL_WORKFLOW = 'social-automation.yml'
VIDP4_WORKFLOW = 'video-publish-poller.yml'


def read_workflow_state(workflow: str = SOCIAL_WORKFLOW) -> dict:
    """One read of a scheduled workflow's state in GitHub (read only). Never raises: a failed read is {ok: False}.

    Each slot reads its own workflow: the weekly social slot reads social-automation.yml, the VID-P4 slot reads
    video-publish-poller.yml (24 Dec 2026).
    """
    token = os.environ.get('GITHUB_TOKEN') or os.environ.get('GH_TOKEN')
    repo = os.environ.get('GITHUB_REPOSITORY')
    if not token or not repo:
        return {'ok': False, 'error': 'no token or repository in the environment'}
    try:
        req = urllib.request.Request(
            f'https://api.github.com/repos/{repo}/actions/workflows/{workflow}',
            headers={'Authorization': f'Bearer {token}', 'Accept': 'application/vnd.github+json'})
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode('utf-8'))
        return {'ok': True, 'state': data.get('state')}
    except Exception as e:  # any failure: posting stays on, so the alert still fires
        return {'ok': False, 'error': type(e).__name__}

def posting_on_for(workflow: str, read=None) -> bool:
    """Posting is on for a slot unless its own workflow's read worked and says it is not active (24 Dec 2026)."""
    reader = read if read is not None else read_workflow_state
    return sc.posting_on_from_workflow(reader(workflow))


# Every value below is one the publish_attempts table accepts (checked by Chat, order 1906):
#   pipeline in (vidp4, vidqp); kind in (publish, retry, missed_slot_alert, error_alert, skipped);
#   outcome in (posted, partial, failed, blocked, deferred, alerted); platform NULL or ig/yt.
ALERT_KIND = 'missed_slot_alert'
ALERT_OUTCOME = 'alerted'
MARKER_KIND = 'missed_slot_alert'
MARKER_OUTCOME = 'deferred'
MARKER_PIPELINE = 'vidp4'
MARKER_DETAIL = 'slot-watch-start'
ROW_PLATFORM = None  # empty platform
# Slot key -> the pipeline value written on its alert row. The table accepts only vidp4 and vidqp,
# so the social slot is recorded under vidp4; its detail names the social slot (order 1907).
RECORDABLE = {'VID-P4': 'vidp4', 'VID-QP': 'vidqp', 'SOCIAL': 'vidp4'}


def _tables(key):
    import cadence  # imported lazily so the pure module needs no database client
    if key == 'VID-P4':
        return cadence.VIDP4
    if key == 'VID-QP':
        return cadence.VIDQP
    return None


def load_facts(sb, key: str, slot_start: datetime, end: datetime, lookback_start: datetime,
               now: datetime) -> sc.Facts:
    """Read what the database shows for one slot: posts in [slot_start, end], reasons from the lookback."""
    start_iso, end_iso = slot_start.isoformat(), end.isoformat()
    if key == 'SOCIAL':
        posted = (sb.table('posted_sets').select('id, posted_at')
                  .gte('posted_at', start_iso).lte('posted_at', end_iso).limit(1).execute().data or [])
        return sc.Facts(posted=posted)

    p = _tables(key)
    posted = []
    for col in ('ig_posted_at', 'yt_posted_at'):
        posted += (sb.table(p.table).select('id').gte(col, start_iso).lte(col, end_iso)
                   .limit(1).execute().data or [])

    rows = (sb.table(p.table).select(f'id, {p.order_column}, set_title, status, approved_at')
            .in_('status', ['approved', 'publish_blocked', 'pending_approval']).limit(200).execute().data or [])
    attempts = (sb.table('publish_attempts').select('row_id, outcome, detail, attempted_at')
                .eq('pipeline', p.key).gte('attempted_at', lookback_start.isoformat())
                .lte('attempted_at', now.isoformat())
                .order('attempted_at').limit(500).execute().data or [])
    last_reason = {}
    for a in attempts:
        if a.get('row_id'):
            last_reason[a['row_id']] = f"{a.get('outcome')}: {a.get('detail') or 'no detail'}"

    blocked, pending = [], []
    for r in rows:
        item = {'row_number': r.get(p.order_column), 'set_title': r.get('set_title'), 'status': r.get('status'),
                'reason': last_reason.get(r['id']), 'approved_at': r.get('approved_at')}
        if r.get('status') == 'pending_approval':
            pending.append(item)
        else:  # approved (waiting, not posted) or publish_blocked
            blocked.append(item)
    return sc.Facts(posted=posted, blocked=blocked, pending=pending)


def already_alerted_keys(sb, lookback_start: datetime) -> set:
    """Dedupe keys of every slot alert sent inside the lookback."""
    rows = (sb.table('publish_attempts').select('detail').eq('kind', ALERT_KIND).eq('outcome', ALERT_OUTCOME)
            .gte('attempted_at', lookback_start.isoformat()).limit(500).execute().data or [])
    return {r['detail'] for r in rows if r.get('detail')}


def first_run_marker(sb, now_utc: datetime, dry_run: bool = False) -> datetime:
    """When the watchdog first ran for real. Slots due before it never alert (order 1898).

    The marker is one publish_attempts row (pipeline vidp4, kind missed_slot_alert, outcome deferred,
    detail slot-watch-start, platform empty, row_id empty, row_number empty), written by the first real run.
    A dry run never writes it: with no marker yet, a dry run judges slots from its own time."""
    rows = (sb.table('publish_attempts').select('attempted_at').eq('pipeline', MARKER_PIPELINE)
            .eq('kind', MARKER_KIND).eq('outcome', MARKER_OUTCOME).eq('detail', MARKER_DETAIL)
            .order('attempted_at').limit(1).execute().data or [])
    if rows:
        return sc._parse_ts(rows[0]['attempted_at'])
    if not dry_run:
        sb.table('publish_attempts').insert({
            'pipeline': MARKER_PIPELINE, 'kind': MARKER_KIND, 'outcome': MARKER_OUTCOME,
            'detail': MARKER_DETAIL, 'platform': ROW_PLATFORM, 'row_id': None, 'row_number': None,
            'attempted_at': now_utc.isoformat(),
        }).execute()
    return now_utc


def check_and_send(sb, key: str, now_utc: datetime, send, dry_run: bool = False) -> list:
    """Judge every missed slot in the lookback for `key`. Calls send(alert) once per slot not yet alerted.

    dry_run: send() is called with each alert, but nothing is recorded (no dedupe row).
    Returns one summary dict per alert (printed by the CLI; never silent).
    """
    lookback_start = now_utc - timedelta(days=sc.LOOKBACK_DAYS)
    already = already_alerted_keys(sb, lookback_start)
    watch_from = first_run_marker(sb, now_utc, dry_run)

    # One read per run, for the social slot only (23 Dec 2026).
    social_on = posting_on_for(SOCIAL_WORKFLOW) if key == 'SOCIAL' else None
    if key == 'SOCIAL' and social_on is False:
        return [{'pipeline': key, 'action': 'on hold: weekly social posting is switched off (social-automation.yml is not active), so no social alert is sent'}]

    def facts_for(slot, end):
        facts = load_facts(sb, key, slot, end, lookback_start, now_utc)
        if key == 'SOCIAL':
            facts.posting_on = social_on
        return facts

    results = []
    for alert in sc.pending_alerts(key, now_utc, facts_for, already, watch_from):
        send(alert)
        if dry_run:
            results.append({'pipeline': key, 'key': alert.key,
                            'action': 'would_alert (dry-run, nothing recorded)', 'kind': alert.kind})
            continue
        sb.table('publish_attempts').insert({
            'pipeline': RECORDABLE[key], 'kind': ALERT_KIND, 'outcome': ALERT_OUTCOME, 'detail': alert.key,
            'platform': ROW_PLATFORM, 'row_id': None, 'row_number': None,
            'attempted_at': now_utc.isoformat(),
        }).execute()
        results.append({'pipeline': key, 'key': alert.key, 'action': 'alerted', 'kind': alert.kind})
    if not results:
        results.append({'pipeline': key, 'action': 'nothing_to_send'})
    return results
