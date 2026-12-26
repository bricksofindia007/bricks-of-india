"""
rework_quiet_panic.py -- poll-and-rework for the Quiet Panic format.
Consumes quiet_panic_posts rows the operator rejected WITH a specific
rejection_reason (status='rejected'), regenerates the script in revision
mode (same candidate data, plus the rejected script and the reason as
explicit context), re-renders through the full pipeline, and inserts the
result as a new pending_approval row pointing back at the original via
reworked_from. Never reprocesses a row twice: the original is marked
reworked=true whether the rework succeeds or gets escalated.

Escalation cap: if a set_number accumulates 2 rows that reach
status='rejected' (the original + a reworked version that was ALSO
rejected), automated rework stops for that set -- flagged to
a GitHub issue instead of a third automatic attempt (C2: the tracker moved to boi-ops).

Deliberately imports scripts/video/generate_quiet_panic_video.py's
get_supabase()/process_candidate() rather than duplicating them -- operator
decision 2026-07-31: the strict zero-import isolation precedent
(publish_quiet_panic.py vs engine.py/publish.py) is specifically about the
VID-P4-vs-Quiet-Panic boundary, not about splitting Quiet Panic's own
single generation pipeline into two copies. The only thing that differs
between a fresh candidate and a rework is what feeds INTO script-gen
(revision_context or not); TTS/gates/mix/assembly/upload downstream is one
shared code path. Imports nothing from publish_quiet_panic.py or engine.py.
"""

import argparse
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import generate_quiet_panic_video as gqpv

import sys as _sys_rq
_sys_rq.path.insert(0, str(Path(__file__).resolve().parent))
from private_values import load_number as _load_number_rq  # noqa: E402
ESCALATION_THRESHOLD = _load_number_rq('BOI_ESCALATION_THRESHOLD_PATH', 2, 1, 10, kind=int)  # 2 rejected rows for the same set_number -> stop automated rework


def send_review_email(result: dict, original: dict | None) -> bool:
    """
    Issue #179 (2026-09-24): the one-time "video ready for review" email for a
    REWORKED row. Before this, only video-generate-quiet-panic.yml sent that
    email (a workflow step reading $GITHUB_OUTPUT for its single candidate);
    video-rework-poller-quiet-panic.yml had no notification step at all, so
    reworked rows (QP #34/#35/#36, created 2026-09-22) reached
    pending_approval silently and only surfaced in the daily digest.

    Sends through the EXACT path the fresh-candidate email uses and that is
    confirmed to reach Abhinav: scripts/workflow-failure-notify.mjs in
    NOTIFY_TYPE=custom mode (from abhinav@bricksofindia.com, to the
    BRIEF_EMAIL secret, plain text). The first version of this fix used
    notifier._send (from notifications@, to the abhinav@bricksofindia.com
    mailbox); Resend reported that send "delivered" (to the receiving mail
    server) but it never reached Abhinav's inbox -- 2026-09-25 diagnosis.

    Called from Python rather than as a workflow step because one rework
    run can produce several rows -- a single-candidate $GITHUB_OUTPUT step
    can't represent that. Returns False (never raises) if the send failed,
    so the caller can fail the job visibly instead of silently.
    """
    import os
    import subprocess

    title = (result.get('set_title') or '').replace('\ufeff', '')
    reason = ((original or {}).get('rejection_reason') or '').replace('\ufeff', '')
    held = bool(result.get('held_for_review'))
    if held:  # #365: coherence judge gave no verdict (fail-closed); row is publish_blocked
        subject = f"Quiet Panic HELD for manual review (rework, coherence judge unavailable): {title} (#{result.get('set_number')})"
        first = ('A reworked Quiet Panic video passed every gate it could be checked on, but the coherence '
                 'judge gave no verdict, so it is HELD (status publish_blocked). Judge the script yourself; '
                 'to publish, approve it with gate_override=true and a gate_override_reason.')
    else:
        subject = f"Quiet Panic video ready for review (rework): {title} (#{result.get('set_number')})"
        first = 'A reworked Quiet Panic video passed all gates and is ready for your review.'
    body = '\n'.join([
        first,
        '',
        f"Set: {title} (#{result.get('set_number')})",
        f"Price: Rs.{result.get('price_inr')}",
        f"Row id: {result.get('post_id')}",
        f"Reworked from: {result.get('reworked_from')}",
        '',
        'Rejection reason this rework addresses:',
        reason or '(none recorded)',
        '',
        'Watch it here:',
        result.get('storage_url') or '',
        '',
        'Watch this, then tell Claude "approved" or "rejected: <reason>" in chat.',
    ])
    notify_script = Path(__file__).parent.parent / 'workflow-failure-notify.mjs'
    env = {**os.environ, 'NOTIFY_TYPE': 'custom', 'SUBJECT': subject, 'BODY': body}
    try:
        proc = subprocess.run(['node', str(notify_script)], env=env, capture_output=True, text=True, timeout=60)
    except Exception as exc:  # noqa: BLE001 -- node missing, timeout, etc.
        print(f'ERROR: ready-for-review email failed for {result.get("post_id")}: {exc}', file=sys.stderr)
        return False
    print(proc.stdout.strip())
    if proc.returncode != 0:
        print(f'ERROR: ready-for-review email failed for {result.get("post_id")}: {proc.stderr.strip()}', file=sys.stderr)
        return False
    return True


def _notify_if_pending(result: dict, original: dict) -> bool:
    """Email only for rows that actually entered pending_approval (a rework
    that fails gates lands publish_blocked -- no review email, same rule as
    the fresh-candidate path)."""
    if result.get('status') != 'pending_approval' and not result.get('held_for_review'):
        print(f"  No review email: new row status={result.get('status')} (only pending_approval or held-for-review is emailed).")
        return True
    ok = send_review_email(result, original)
    if ok:
        print(f"  Ready-for-review email sent for {result['post_id']}.")
    return ok


def fetch_rejected_queue(sb) -> list:
    """status='rejected' AND reworked=false, filtered further in Python for
    a non-null rejection_reason (a 'rejected' row is only actionable with
    one; a null-reason row would mean the DB write that set status=
    'rejected' forgot to also set rejection_reason -- treated as not-yet-
    actionable rather than guessed at)."""
    rows = (
        sb.table('quiet_panic_posts')
        .select('*')
        .eq('status', 'rejected')
        .eq('reworked', False)
        .not_.is_('rejection_reason', 'null')
        .order('created_at')
        .execute()
        .data
    )
    return [r for r in rows if r.get('rejection_reason')]


def count_rejected_for_set(sb, set_number: str) -> list:
    """All quiet_panic_posts row ids with status='rejected' for this
    set_number, regardless of reworked flag -- the escalation count is a
    historical fact about the set, not just about currently-queued rows."""
    res = (
        sb.table('quiet_panic_posts')
        .select('id')
        .eq('set_number', set_number)
        .eq('status', 'rejected')
        .execute()
    )
    return [r['id'] for r in res.data]


def append_tracker_escalation(set_number: str, set_title: str, rejected_ids: list) -> None:
    """C2 (P14 round 6): the tracker moved to the private boi-ops repo, and this job never
    committed its tracker edit anyway (contents: read), so escalations were lost. It now
    files a GitHub issue instead (issue-filing is binding, CLAUDE.md)."""
    import json as _json
    import urllib.request as _ur
    token = (os.environ.get('GITHUB_TOKEN') or '').lstrip('﻿').strip()
    repo = os.environ.get('GITHUB_REPOSITORY', 'bricksofindia007/bricks-of-india')
    if not token:
        raise RuntimeError('GITHUB_TOKEN not set; cannot file the escalation issue')
    date_str = datetime.now(timezone.utc).strftime('%Y-%m-%d')
    id_list = ', '.join(f'`{i}`' for i in rejected_ids)
    body = (f'{date_str}: set `{set_number}` ({set_title}) reached {len(rejected_ids)} rejected rows '
            f'({id_list}). Automated rework stopped after {ESCALATION_THRESHOLD} rejections '
            f"(rework_quiet_panic.py escalation cap). Needs operator's direct attention "
            f'(manual rework, or abandon this set). Not auto-retried further.')
    req = _ur.Request(f'https://api.github.com/repos/{repo}/issues', method='POST',
                      data=_json.dumps({'title': f'VID-QP rework escalated: set {set_number}', 'body': body}).encode(),
                      headers={'Authorization': f'Bearer {token}', 'Accept': 'application/vnd.github+json'})
    with _ur.urlopen(req, timeout=20) as r:
        if r.status >= 300:
            raise RuntimeError(f'issue create HTTP {r.status}')


def rework_one(sb, row: dict) -> dict:
    set_number = row['set_number']
    meta_res = (
        sb.table('sets')
        .select('theme,pieces,image_url')
        .eq('set_number', set_number)
        .limit(1)
        .execute()
    )
    meta = meta_res.data[0] if meta_res.data else {}

    candidate = {
        'set_number': set_number,
        'set_title': row['set_title'],
        'price_inr': row['price_inr'],
        'pieces': meta.get('pieces'),
        'theme': meta.get('theme'),
        'image_url': meta.get('image_url', ''),
    }
    revision_context = {
        'original_script': row['script'],
        'rejection_reason': row['rejection_reason'],
    }
    return gqpv.process_candidate(candidate, reworked_from=row['id'], revision_context=revision_context)


def poll_and_rework() -> int:
    sb = gqpv.get_supabase()

    queue = fetch_rejected_queue(sb)
    if not queue:
        print('[rework_quiet_panic] No rejected rows with a reason awaiting rework. Nothing to do.')
        return 0

    print(f'[rework_quiet_panic] Found {len(queue)} rejected row(s) awaiting rework.')
    exit_code = 0

    for row in queue:
        rid = row['id']
        set_number = row['set_number']
        print(f"\n--- {rid} ({row['set_title']}, set {set_number}) ---")

        rejected_ids = count_rejected_for_set(sb, set_number)
        if len(rejected_ids) >= ESCALATION_THRESHOLD:
            print(f'ESCALATION: set {set_number} has {len(rejected_ids)} rejected row(s) '
                  f'(>= {ESCALATION_THRESHOLD}) -- stopping automated rework, filing an issue.')
            try:
                append_tracker_escalation(set_number, row['set_title'], rejected_ids)
            except Exception as e:
                print(f'WARN: failed to file the escalation issue: {e}', file=sys.stderr)
                exit_code = 1
            sb.table('quiet_panic_posts').update({'reworked': True}).eq('id', rid).execute()
            continue

        try:
            result = rework_one(sb, row)
            print(f"  Reworked -> new row {result['post_id']} (status={result['status']})")
        except Exception as e:
            print(f'ERROR: rework failed for {rid}: {e}', file=sys.stderr)
            exit_code = 1
            continue

        sb.table('quiet_panic_posts').update({'reworked': True}).eq('id', rid).execute()
        if not _notify_if_pending(result, row):
            exit_code = 1

    return exit_code


def rework_one_by_id(sb, row_id: str) -> int:
    """Targeted rework for a single row, bypassing fetch_rejected_queue()'s
    escalation-gated queue fetch entirely -- calls the same real rework_one()
    every automated poll goes through, just without the "2 rejected rows for
    this set_number -> stop and escalate instead" check first.

    Added 2026-08-23 for a real, evidence-based case: Kakamora's rework row
    (26c3605e) is set_number 43293's SECOND rejected row (the original
    67245eff is also status='rejected'), so poll_and_rework()'s normal queue
    fetch would immediately hit ESCALATION_THRESHOLD=2 and refuse to
    generate anything -- correct default behavior (don't loop an automated
    rework a 3rd time without a human back in the loop), but this specific
    3rd attempt IS the human explicitly back in the loop, requesting it by
    id by name. Does not touch or bypass fetch_rejected_queue()/
    poll_and_rework()'s own escalation logic for any OTHER row -- the
    scheduled cron's normal runs are completely unaffected, since this
    function is only ever reached via the --row-id CLI flag, never via
    --poll-and-rework.

    Does not check or require status='rejected' on the target row (unlike
    the queue-based path) -- the caller is asserting this specific row is
    ready for rework by id, not asking this function to also re-derive
    that from status. Still requires a non-null rejection_reason, same
    substantive precondition the queue path enforces, just not gated on
    status specifically."""
    res = sb.table('quiet_panic_posts').select('*').eq('id', row_id).limit(1).execute()
    if not res.data:
        print(f'ERROR: no quiet_panic_posts row with id {row_id}', file=sys.stderr)
        return 1
    row = res.data[0]
    if not row.get('rejection_reason'):
        print(f'ERROR: row {row_id} has no rejection_reason set -- not actionable.', file=sys.stderr)
        return 1

    print(f"--- Targeted rework: {row_id} ({row['set_title']}, set {row['set_number']}) ---")
    try:
        result = rework_one(sb, row)
        print(f"  Reworked -> new row {result['post_id']} (status={result['status']})")
    except Exception as e:
        print(f'ERROR: rework failed for {row_id}: {e}', file=sys.stderr)
        return 1

    sb.table('quiet_panic_posts').update({'reworked': True}).eq('id', row_id).execute()
    return 0 if _notify_if_pending(result, row) else 1


# Default extra words for the literal mode. 0 keeps the spoken cap at its normal value (order 0400 item 3).
LITERAL_DEFAULT_EXTRA_WORDS = 0


def rework_literal_by_id(sb, row_id: str, segments_file: str, verdict_text: str, extra_words: int = LITERAL_DEFAULT_EXTRA_WORDS) -> int:
    """Literal rework for one row: the original spoken segments are kept word for word, and only the verdict text
    is replaced by the row's rejection reason. No script-generation model call. The word cap is the normal one plus
    extra_words (default 0). The verdict text is an explicit input (never the row's rejection reason). Marks the original
    row reworked only when the new row is made."""
    import rework_literal as rl
    if not (verdict_text or '').strip().lower().startswith('verdict:'):
        print('ERROR: literal mode needs a verdict text that starts with "Verdict:" (literal_verdict input).', file=sys.stderr)
        return 1
    res = sb.table('quiet_panic_posts').select('*').eq('id', row_id).limit(1).execute()
    if not res.data:
        print(f'ERROR: no quiet_panic_posts row with id {row_id}', file=sys.stderr)
        return 1
    row = res.data[0]
    try:
        segments = rl.replace_verdict(rl.load_segments(segments_file), verdict_text)
        rl.check_literal_budget(segments, row['price_inr'], extra_total_words=extra_words)
    except Exception as e:
        print(f'ERROR: literal check refused for {row_id}: {type(e).__name__}: {e}', file=sys.stderr)
        return 1

    meta_res = (
        sb.table('sets')
        .select('theme,pieces,image_url')
        .eq('set_number', row['set_number'])
        .limit(1)
        .execute()
    )
    meta = meta_res.data[0] if meta_res.data else {}
    candidate = {
        'set_number': row['set_number'],
        'set_title': row['set_title'],
        'price_inr': row['price_inr'],
        'pieces': meta.get('pieces'),
        'theme': meta.get('theme'),
        'image_url': meta.get('image_url', ''),
        'segments': segments,
    }
    print(f"--- Literal rework: {row_id} ({row['set_title']}, set {row['set_number']}); extra words allowed {extra_words} ---")
    try:
        result = gqpv.process_candidate(candidate, reworked_from=row['id'])
        print(f"  Literal rework -> new row {result['post_id']} (status={result['status']})")
    except Exception as e:
        print(f'ERROR: literal rework failed for {row_id}: {e}', file=sys.stderr)
        return 1

    sb.table('quiet_panic_posts').update({'reworked': True}).eq('id', row_id).execute()
    return 0 if _notify_if_pending(result, row) else 1


def send_review_email_for_existing(sb, row_id: str) -> int:
    """--send-review-email: (re)send the rework ready-for-review email for an
    EXISTING reworked row, from its stored data. Used to verify #179's email
    path against a real rework row without generating a new video, and to
    backfill a missed email if one ever fails."""
    res = sb.table('quiet_panic_posts').select('*').eq('id', row_id).limit(1).execute()
    if not res.data:
        print(f'ERROR: no quiet_panic_posts row with id {row_id}', file=sys.stderr)
        return 1
    row = res.data[0]
    if not row.get('reworked_from'):
        print(f'ERROR: row {row_id} is not a rework (reworked_from is null).', file=sys.stderr)
        return 1
    orig = sb.table('quiet_panic_posts').select('rejection_reason').eq('id', row['reworked_from']).limit(1).execute().data
    result = {
        'post_id': row['id'], 'set_title': row['set_title'], 'set_number': row['set_number'],
        'price_inr': row['price_inr'], 'storage_url': row.get('storage_url'),
        'reworked_from': row['reworked_from'], 'status': 'pending_approval',
    }
    return 0 if send_review_email(result, orig[0] if orig else None) else 1


def main():
    parser = argparse.ArgumentParser(description='Quiet Panic rejection-rework poller.')
    parser.add_argument('--poll-and-rework', action='store_true', help='Poll quiet_panic_posts for rejected rows with a reason and rework them.')
    parser.add_argument('--send-review-email', default=None, metavar='ROW_ID', help='(Re)send the rework ready-for-review email for an existing reworked row (issue #179 verification/backfill). Generates nothing.')
    parser.add_argument('--row-id', default=None, help='Targeted rework for one specific quiet_panic_posts row id, bypassing the escalation-gated queue fetch. Manual use only -- not called by the scheduled poller.')
    parser.add_argument('--literal-segments', default=None, metavar='FILE', help='With --row-id: literal rework from this segments file (original spoken segments, verdict replaced). No model call.')
    parser.add_argument('--literal-extra-words', type=int, default=LITERAL_DEFAULT_EXTRA_WORDS, help='Extra spoken words allowed for the literal run (0 to 3; default 0).')
    parser.add_argument('--literal-verdict', default='', help='With --literal-segments: the verdict line, starting with Verdict:. Required in literal mode.')
    args = parser.parse_args()

    if args.send_review_email:
        sys.exit(send_review_email_for_existing(gqpv.get_supabase(), args.send_review_email))
    if args.row_id and args.literal_segments:
        sb = gqpv.get_supabase()
        sys.exit(rework_literal_by_id(sb, args.row_id, args.literal_segments, args.literal_verdict, args.literal_extra_words))
    if args.row_id:
        sb = gqpv.get_supabase()
        sys.exit(rework_one_by_id(sb, args.row_id))
    elif args.poll_and_rework:
        sys.exit(poll_and_rework())
    else:
        parser.print_help()


if __name__ == '__main__':
    main()
