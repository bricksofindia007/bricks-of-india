"""
notifier.py — VID-P4 immediate post-publish notification (Stage F).

Fires the moment a video auto-publishes (Thursday onward, when there is no
pre-publish human check) -- not folded into the next day's Morning Brief.
Contains both live post URLs, the QC-frame thumbnails, and the full script
text, so the operator can do a fast phone-based sanity check even while
traveling, without blocking the publish itself (this fires after publish
succeeds, it never gates it).

Reuses the existing Resend pattern (social-automation/notifier.py) rather
than a new email mechanism.
"""

import os
from pathlib import Path
from dotenv import load_dotenv

from secrets_util import get_secret

load_dotenv(Path(__file__).parent / '.env')
load_dotenv(Path(__file__).parent.parent.parent / 'social-automation' / '.env')

# Confirmed live 2026-07-06: the RESEND_API_KEY GitHub Secret carries a
# leading BOM, breaking the Bearer auth header ("'latin-1' codec can't
# encode character '﻿' in position 7" -- position 7 == right after
# "Bearer "). See secrets_util.py for the full pattern -- this recurred
# across 4 different secrets the same day, hence the shared helper.
RESEND_API_KEY = get_secret('RESEND_API_KEY')
FROM_ADDRESS = 'notifications@bricksofindia.com'
TO_ADDRESS = 'abhinav@bricksofindia.com'


def _send(subject: str, html_body: str) -> None:
    import resend
    resend.api_key = RESEND_API_KEY
    if not RESEND_API_KEY:
        print(f'[notifier] RESEND_API_KEY not set - skipping email: {subject}')
        return
    result = resend.Emails.send({
        'from': f'Bricks of India <{FROM_ADDRESS}>',
        'to': [TO_ADDRESS],
        'subject': subject,
        'html': html_body,
    })
    print(f'[notifier] Email sent. ID: {result.get("id")}')


def send_publish_notification(video_post: dict, ig_result: dict | None, yt_result: dict | None) -> None:
    """
    video_post: the video_posts row (set_title, script, qc_frame_urls, etc).
    ig_result / yt_result: whatever publish_video_post() returned for each
    platform, or None if that platform wasn't attempted/failed.

    set_title/script strip a leading BOM (\\ufeff) before use -- same bug
    class already fixed in social-automation/notifier.py's send_success()
    (2026-06-30): a BOM in scraped store/product data crashes Resend's send
    with "'latin-1' codec can't encode character '\\ufeff'". Confirmed live
    here too (2026-07-06, first real publish run) -- the video posted fine,
    but this notification silently failed to send without this fix.
    """
    set_title = video_post.get('set_title', 'Unknown set').replace('﻿', '')
    subject = f'🎬 VID-P4 auto-published — {set_title}'

    links_html = ''
    if ig_result:
        links_html += f'<p><strong>Instagram Reels:</strong> <a href="{ig_result["permalink"]}">{ig_result["permalink"]}</a></p>'
    else:
        links_html += '<p><strong>Instagram Reels:</strong> not posted (see logs)</p>'
    if yt_result:
        links_html += f'<p><strong>YouTube Shorts:</strong> <a href="{yt_result["url"]}">{yt_result["url"]}</a></p>'
    else:
        links_html += '<p><strong>YouTube Shorts:</strong> not posted (see logs)</p>'

    frames_html = ''
    for url in (video_post.get('qc_frame_urls') or []):
        frames_html += f'<img src="{url}" style="width:180px;margin:4px;border-radius:8px;" />'

    script_text = (video_post.get('script') or '').replace('﻿', '').replace('\n', '<br>')

    html = f"""
<h2>Video Auto-Published</h2>
<p><strong>Set:</strong> {set_title}</p>
{links_html}
<h3>QC Frames</h3>
<div>{frames_html or '<p>none captured</p>'}</div>
<h3>Script</h3>
<p style="background:#f5f5f5;padding:12px;border-radius:4px;">{script_text}</p>
<hr>
<p style="color:#888;font-size:12px;">Bricks of India — bricksofindia.com — VID-P4</p>
"""
    try:
        _send(subject, html)
    except Exception as exc:
        print(f'[notifier] Failed to send publish notification: {exc}')


def send_ready_for_review_notification(
    story_number: int, set_title: str, storage_url: str, qc_frame_urls: list[str] | None,
    escalation_note: dict | None = None,
) -> None:
    """
    Fires once per day, right after --cloud-generate lands a fresh candidate
    in status='pending_approval' -- closes the "how will I know a new one is
    ready" gap without a dashboard: the operator gets exactly the three
    things they were otherwise pulling from Supabase manually on request
    (story number, storage_url, qc_frame_urls). Same Resend path as
    send_publish_notification/send_skip_notification -- no new email
    mechanism.

    escalation_note added 2026-08-29 (Gate Remediation Architecture,
    engine.build_escalation_note()) -- None for a clean story (every gate
    passed, or a failure was fully auto-remediated), in which case this
    email renders exactly as it always did: a story with zero unresolved
    flags must look identical to one that passed every gate clean. When
    present, it renders FIRST, above the subject line's own visual weight
    (red banner, before the QC frames) -- this is the fix for the actual
    trigger incident (story #54): a failing gate must never require the
    reviewer to go query gate_results themselves to find out.
    """
    safe_title = (set_title or 'Unknown set').replace('﻿', '')
    subject_prefix = '🚩 ' if escalation_note else '📋 '
    subject = f'{subject_prefix}VID-P4 Story #{story_number} ready for review — {safe_title}'

    escalation_html = ''
    if escalation_note:
        gates_rows = ''
        for g in escalation_note.get('gates', []):
            gates_rows += f"""
<tr>
  <td style="padding:6px 10px;border-bottom:1px solid #f5c6c6;"><code>{g.get('gate', '')}</code></td>
  <td style="padding:6px 10px;border-bottom:1px solid #f5c6c6;">{g.get('what_it_caught', '')}</td>
  <td style="padding:6px 10px;border-bottom:1px solid #f5c6c6;color:#888;font-size:12px;">{g.get('technical_reason', '')}</td>
</tr>"""
        escalation_html = f"""
<div style="background:#fdecea;border:1px solid #f5c6c6;border-radius:6px;padding:14px 16px;margin-bottom:20px;">
  <p style="margin:0 0 8px;font-weight:bold;color:#a33;">⚠️ This story has an unresolved gate issue — remediation was attempted first, this is what's left.</p>
  <table style="border-collapse:collapse;width:100%;margin-bottom:8px;">
    <tr style="text-align:left;font-size:12px;color:#a33;">
      <th style="padding:4px 10px;">Gate</th><th style="padding:4px 10px;">What it caught</th><th style="padding:4px 10px;">Technical detail</th>
    </tr>
    {gates_rows}
  </table>
  <p style="margin:8px 0 4px;"><strong>Remediation attempted:</strong> {escalation_note.get('remediation_attempted', '')}</p>
  <p style="margin:0;"><strong>Decision needed:</strong> {escalation_note.get('decision_needed', '')}</p>
</div>"""

    frames_html = ''
    for url in (qc_frame_urls or []):
        frames_html += f'<img src="{url}" style="width:180px;margin:4px;border-radius:8px;" />'

    html = f"""
<h2>Story #{story_number} ready for review</h2>
{escalation_html}
<p><strong>Set:</strong> {safe_title}</p>
<p><strong>Video:</strong> <a href="{storage_url}">{storage_url}</a></p>
<h3>QC Frames</h3>
<div>{frames_html or '<p>none captured</p>'}</div>
<hr>
<p style="color:#888;font-size:12px;">Bricks of India — bricksofindia.com — VID-P4</p>
"""
    try:
        _send(subject, html)
    except Exception as exc:
        print(f'[notifier] Failed to send ready-for-review notification: {exc}')


def send_rejection_reminder(pending_rows: list[dict]) -> None:
    """
    Biweekly content_rejections review reminder -- fires from
    engine.check_and_send_rejection_reminder() only when both the 14-day
    timer is due and at least one row is genuinely review_status='pending'
    (caller's responsibility; this function just renders whatever list it's
    given). pending_rows: dicts with set_number, set_title, rejected_at,
    rejection_reason (rejection_reason may be None -- not every rejection
    has one recorded).
    """
    count = len(pending_rows)
    subject = f'🗂️ VID-P4 rejection review — {count} pending item{"s" if count != 1 else ""}'

    rows_html = ''
    for row in pending_rows:
        safe_title = (row.get('set_title') or 'Unknown set').replace('﻿', '')
        reason = row.get('rejection_reason') or '<em>no reason recorded</em>'
        rows_html += f"""
<tr>
  <td style="padding:6px 10px;border-bottom:1px solid #eee;">{row.get('set_number') or '—'}</td>
  <td style="padding:6px 10px;border-bottom:1px solid #eee;">{safe_title}</td>
  <td style="padding:6px 10px;border-bottom:1px solid #eee;">{row.get('rejected_at') or '—'}</td>
  <td style="padding:6px 10px;border-bottom:1px solid #eee;">{reason}</td>
</tr>"""

    html = f"""
<h2>Rejection Review — {count} pending item{'s' if count != 1 else ''}</h2>
<p>These sets are currently excluded from future daily candidates pending your review. Flip each row's <code>review_status</code> to <code>cleared_for_regeneration</code> to make it eligible again, or <code>permanently_excluded</code> to keep it out for good.</p>
<table style="border-collapse:collapse;width:100%;">
<tr style="background:#f5f5f5;text-align:left;">
  <th style="padding:6px 10px;">Set #</th>
  <th style="padding:6px 10px;">Title</th>
  <th style="padding:6px 10px;">Rejected At</th>
  <th style="padding:6px 10px;">Reason</th>
</tr>
{rows_html}
</table>
<hr>
<p style="color:#888;font-size:12px;">Bricks of India — bricksofindia.com — VID-P4</p>
"""
    try:
        _send(subject, html)
    except Exception as exc:
        print(f'[notifier] Failed to send rejection reminder: {exc}')


def send_pending_approval_digest(rows: list[dict]) -> None:
    """
    Issue #137, 2026-09-19: daily digest of everything sitting in
    pending_approval, across both video_posts and quiet_panic_posts --
    neither pipeline had any recurring reminder for this backlog before now
    (send_ready_for_review_notification fires once, at generation time,
    then never again). Caller's responsibility to only call this with a
    non-empty list -- this function just renders whatever it's given, same
    split-of-responsibility as send_rejection_reminder.

    rows: dicts with pipeline ('VID-P4' or 'VID-QP'), story_number
    (nullable -- quiet_panic_posts doesn't have one), set_title,
    created_at, days_pending (int, computed by the caller so this function
    doesn't need its own notion of "now").
    """
    count = len(rows)
    subject = f'📋 VID pending-approval digest — {count} item{"s" if count != 1 else ""} waiting'

    rows_html = ''
    for row in rows:
        safe_title = (row.get('set_title') or 'Unknown set').replace('﻿', '')
        story = row.get('story_number')
        story_label = f'#{story}' if story is not None else '—'
        rows_html += f"""
<tr>
  <td style="padding:6px 10px;border-bottom:1px solid #eee;">{row.get('pipeline', '?')}</td>
  <td style="padding:6px 10px;border-bottom:1px solid #eee;">{story_label}</td>
  <td style="padding:6px 10px;border-bottom:1px solid #eee;">{safe_title}</td>
  <td style="padding:6px 10px;border-bottom:1px solid #eee;">{row.get('days_pending', '?')}</td>
</tr>"""

    html = f"""
<h2>Pending Approval — {count} item{'s' if count != 1 else ''} waiting</h2>
<p>Everything below is sitting in status='pending_approval' across VID-P4 and VID-QP. Nothing here re-fires after its one-time ready-for-review email until now -- this is the recurring reminder.</p>
<table style="border-collapse:collapse;width:100%;">
<tr style="background:#f5f5f5;text-align:left;">
  <th style="padding:6px 10px;">Pipeline</th>
  <th style="padding:6px 10px;">Story #</th>
  <th style="padding:6px 10px;">Title</th>
  <th style="padding:6px 10px;">Days Pending</th>
</tr>
{rows_html}
</table>
<hr>
<p style="color:#888;font-size:12px;">Bricks of India — bricksofindia.com — VID-P4 / VID-QP</p>
"""
    try:
        _send(subject, html)
    except Exception as exc:
        print(f'[notifier] Failed to send pending-approval digest: {exc}')


def send_reserve_alert(pipeline_label: str, approved: int) -> None:
    """One alert when approved videos fall below 3. Sent through the same _send as the others."""
    needed = 3 - approved
    _send(
        f'{pipeline_label}: {approved} approved video(s) left',
        f'<p>{pipeline_label} has {approved} approved video(s) left. The alert starts below 3, and {needed} more are needed for the reserve.</p>'
        '<p>Videos waiting for your review are the next to approve.</p>',
    )


def send_skip_notification(reason: str, candidate_title: str | None = None, gate_failures: list[str] | None = None) -> None:
    """
    Stage E requirement: if a day is skipped (gates failed / candidate pool
    exhausted), notify immediately and explain exactly why -- a missed day
    must never be silent.
    """
    subject = '⚠️ VID-P4 skipped today — no video published'
    safe_title = (candidate_title or '').replace('﻿', '')
    detail = f'<p><strong>Candidate:</strong> {safe_title}</p>' if safe_title else ''
    gates_html = ''
    if gate_failures:
        gates_html = '<ul>' + ''.join(f'<li>{g}</li>' for g in gate_failures) + '</ul>'
    html = f"""
<h2>VID-P4 — No Video Published Today</h2>
<p><strong>Reason:</strong> {reason}</p>
{detail}
{gates_html}
<hr>
<p style="color:#888;font-size:12px;">Bricks of India — bricksofindia.com — VID-P4</p>
"""
    try:
        _send(subject, html)
    except Exception as exc:
        print(f'[notifier] Failed to send skip notification: {exc}')


def send_price_block_notice(row: dict, verdict: dict) -> None:
    """Order 1941 item 6: one email per newly held row (the caller sends it once per row, see price_check.hold)."""
    import html as _html
    title = _html.escape(str(row.get('set_title') or 'unknown set'))
    note = _html.escape(str(verdict.get('note') or ''))
    subject = f"Video held for a price check: story #{row.get('story_number')}"
    body = (
        f"<p><strong>Set:</strong> {title}</p>"
        f"<p>{note}</p>"
        "<p>The publish poller re-checks held rows on each tick and posts this one if the price check passes. "
        "No action is needed unless the price itself is wrong.</p>"
    )
    _send(subject, body)


def send_qp_blocked_notice(row_id, reason: str, set_title=None, set_number=None) -> None:
    """Order 1944 item 5: one owner email when a Quiet Panic row becomes publish_blocked, for any reason.
    Sent once per row by qp_blocked_notice.notify_blocked (key qp-blocked:<row id> in alert_state)."""
    import html as _html
    title = _html.escape(str(set_title or 'unknown set'))
    num = _html.escape(str(set_number or '?'))
    body = (
        f"<p><strong>Set:</strong> {title} (#{num})</p>"
        f"<p><strong>Row:</strong> {_html.escape(str(row_id))}</p>"
        f"<p><strong>Why it is held:</strong> {_html.escape(str(reason))}</p>"
        "<p>It is not published while it is held. Check the reason above and act on the row in the admin queue.</p>"
    )
    _send(f"Quiet Panic video held: {set_title or 'unknown set'} (#{num})", body)


def send_publish_error_alert(pipeline_label: str, row_number, set_title: str | None, reason: str) -> None:
    """
    Issue #178: one queued row failed at publish/retry time and the poller
    moved on to the next row -- the failure is surfaced, never swallowed.
    Callers dedupe to one email per row per IST day (cadence.alerted_today).
    """
    subject = f'⚠️ {pipeline_label} publish error — #{row_number} skipped this tick, queue moved on'
    safe_title = (set_title or '').replace('﻿', '')
    html = f"""
<h2>{pipeline_label} — publish error on a queued row</h2>
<p><strong>Row:</strong> #{row_number} {safe_title}</p>
<p><strong>Reason:</strong> {reason}</p>
<p>The poller moved on to the next approved row rather than blocking the queue. This row stays in its current status and is retried on the next tick.</p>
<hr>
<p style="color:#888;font-size:12px;">Bricks of India — bricksofindia.com — {pipeline_label}</p>
"""
    try:
        _send(subject, html)
    except Exception as exc:
        print(f'[notifier] Failed to send publish error alert: {exc}')


def send_missed_slot_alert(pipeline_label: str, slot_day: str, blocked_rows: list[dict]) -> None:
    """
    Issue #178 missed-slot watchdog: an approved row was waiting before the
    slot opened and nothing went live that slot day. Names every blocked row
    and the reason recorded in publish_attempts. No silent skips.
    """
    subject = f'🚨 {pipeline_label} missed slot {slot_day} — approved video(s) waiting, nothing posted'
    rows_html = ''.join(
        f"<tr><td>#{r.get('row_number')}</td><td>{(r.get('set_title') or '').replace(chr(0xFEFF), '')}</td>"
        f"<td>{r.get('status')}</td><td>{r.get('reason')}</td></tr>"
        for r in blocked_rows
    )
    html = f"""
<h2>{pipeline_label} — missed slot on {slot_day}</h2>
<p>At least one approved row was waiting before the slot opened, and nothing went live on either platform that day.</p>
<table border="1" cellpadding="6" style="border-collapse:collapse">
<tr><th>#</th><th>Set</th><th>Status now</th><th>Reason (last recorded attempt)</th></tr>
{rows_html}
</table>
<hr>
<p style="color:#888;font-size:12px;">Bricks of India — bricksofindia.com — missed-slot watchdog (video-missed-slot-watchdog.yml)</p>
"""
    try:
        _send(subject, html)
    except Exception as exc:
        print(f'[notifier] Failed to send missed-slot alert: {exc}')
        raise


def send_stuck_rendered_alert(pipeline_label: str, stuck_rows: list[dict]) -> None:
    """
    Stuck-'rendered' watchdog (2026-09-25, VID-P4 Story #73): a generation
    run inserted the row, then died before upload / pending_approval / the
    review email. The row never reaches the review digest on its own.
    """
    subject = f'🚨 {pipeline_label} — {len(stuck_rows)} video(s) stuck in rendered (never reached review)'
    rows_html = ''.join(
        f"<tr><td>#{r.get('row_number')}</td><td>{(r.get('set_title') or '').replace(chr(0xFEFF), '')}</td>"
        f"<td>{r.get('created_at')}</td><td>{r.get('hours')}h</td><td>{r.get('row_id')}</td></tr>"
        for r in stuck_rows
    )
    html = f"""
<h2>{pipeline_label} — video(s) stuck in status='rendered'</h2>
<p>These rows were inserted by a generation run that never finished: no video in storage, no review email, not in the pending-approval digest.</p>
<table border="1" cellpadding="6" style="border-collapse:collapse">
<tr><th>#</th><th>Set</th><th>Created</th><th>Age</th><th>Row id</th></tr>
{rows_html}
</table>
<p>Recover with a re-render: dispatch video-generate-daily.yml with <code>rerender_id</code> = the row id, then move the row to pending_approval and send its review email.</p>
<hr>
<p style="color:#888;font-size:12px;">Bricks of India — bricksofindia.com — missed-slot watchdog (video-missed-slot-watchdog.yml)</p>
"""
    try:
        _send(subject, html)
    except Exception as exc:
        print(f'[notifier] Failed to send stuck-rendered alert: {exc}')
        raise

def send_slot_no_post(alert) -> None:
    """Planned-slot alert (no post after the slot's wait). One email per slot. Text comes from slot_coverage.decide()."""
    import html as _html
    body = ''.join(f'<p>{_html.escape(line)}</p>' for line in alert.body_lines)
    page = (f'<h2>{_html.escape(alert.subject)}</h2>{body}<hr>'
            '<p style="color:#888;font-size:12px;">Bricks of India, bricksofindia.com, slot coverage</p>')
    try:
        _send(alert.subject, page)
    except Exception as exc:
        print(f'[notifier] Failed to send slot alert: {exc}')
        raise