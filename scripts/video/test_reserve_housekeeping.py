"""Video reserve for both pipelines (reserve acceptance tests 1 and 2).

No network, no database: an in-memory client with the query calls generation_bank uses.
"""
import unittest
from datetime import datetime, timedelta, timezone

import generation_bank as gb

NOW = datetime(2026, 11, 29, 6, 0, tzinfo=timezone.utc)


class _Res:
    def __init__(self, data, count):
        self.data = data
        self.count = count


class _Query:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.filters, self.op, self.payload, self.lim = [], 'select', None, None

    def select(self, _cols, count=None):
        self.op = 'select'
        return self

    def eq(self, col, val):
        self.filters.append(lambda r: r.get(col) == val)
        return self

    def in_(self, col, vals):
        self.filters.append(lambda r: r.get(col) in vals)
        return self

    def limit(self, n):
        self.lim = n
        return self

    def upsert(self, row):
        self.op, self.payload = 'upsert', row
        return self

    def update(self, vals):
        self.op, self.payload = 'update', vals
        return self

    def _rows(self):
        return [r for r in self.db.tables.get(self.name, []) if all(f(r) for f in self.filters)]

    def execute(self):
        if self.op == 'upsert':
            rows = self.db.tables.setdefault(self.name, [])
            for r in rows:
                if r.get('key') == self.payload['key']:
                    r.update(self.payload)
                    return _Res([self.payload], None)
            rows.append(dict(self.payload))
            return _Res([self.payload], None)
        if self.op == 'update':
            rows = self._rows()
            for r in rows:
                r.update(self.payload)
            return _Res(rows, None)
        rows = self._rows()
        if self.lim:
            rows = rows[:self.lim]
        return _Res(rows, len(rows))


class FakeDb:
    def __init__(self, tables=None):
        self.tables = tables or {}

    def table(self, name):
        return _Query(self, name)


def posts(status, n, start=0):
    return [{'id': f'{status}-{start + i}', 'status': status} for i in range(n)]


class QuietPanicReserve(unittest.TestCase):
    """Quiet Panic: reserve acceptance test 1."""

    def test_five_counted_quiet_panic_videos_make_no_call_and_log_reserve_full(self):
        db = FakeDb({'quiet_panic_posts': posts('approved', 3) + posts('pending_approval', 2)})
        generate, line = gb.bank_decision(db, NOW, 'vidqp')
        self.assertFalse(generate)
        self.assertIn('Quiet Panic reserve full (5)', line)
        self.assertIn('no AI call, no upload', line)

    def test_four_counted_quiet_panic_videos_make_exactly_one(self):
        db = FakeDb({'quiet_panic_posts': posts('approved', 2) + posts('pending_approval', 2)})
        generate, line = gb.bank_decision(db, NOW, 'vidqp')
        self.assertTrue(generate)
        self.assertIn('Quiet Panic reserve 4 of 5', line)

    def test_quiet_panic_count_ignores_posted_and_rejected_rows(self):
        rows = posts('approved', 1) + posts('posted_both', 3) + posts('rejected', 2)
        self.assertEqual(gb.count_reserve(FakeDb({'quiet_panic_posts': rows}), 'vidqp'), 1)


class QuietPanicAlert(unittest.TestCase):
    """Quiet Panic: reserve acceptance test 2."""

    def test_approved_falling_from_three_to_two_sends_one_alert_then_none(self):
        db = FakeDb({'quiet_panic_posts': posts('approved', 3), 'alert_state': []})
        sent = []
        send = lambda label, n: sent.append((label, n))
        gb.check_alert(db, 'vidqp', NOW, send)
        self.assertEqual(sent, [])  # 3 is not below the alert line
        db.tables['quiet_panic_posts'][0]['status'] = 'posted_both'
        gb.check_alert(db, 'vidqp', NOW, send)
        self.assertEqual(sent, [('Quiet Panic', 2)])
        gb.check_alert(db, 'vidqp', NOW, send)  # second run, no change
        self.assertEqual(sent, [('Quiet Panic', 2)])


class AlertState(unittest.TestCase):
    def test_alert_state_is_stored_per_pipeline_key(self):
        db = FakeDb({'video_posts': posts('approved', 2), 'quiet_panic_posts': posts('approved', 1), 'alert_state': []})
        gb.check_alert(db, 'vidp4', NOW, lambda *a: None)
        gb.check_alert(db, 'vidqp', NOW, lambda *a: None)
        keys = sorted(r['key'] for r in db.tables['alert_state'])
        self.assertEqual(keys, ['reserve:vidp4', 'reserve:vidqp'])
        self.assertEqual(gb.read_last_seen(db, 'vidp4'), 2)
        self.assertEqual(gb.read_last_seen(db, 'vidqp'), 1)

    def test_a_failed_send_is_not_recorded_so_the_next_run_retries(self):
        db = FakeDb({'video_posts': posts('approved', 2), 'alert_state': [{'key': 'reserve:vidp4', 'band': '3'}]})

        def broken(label, n):
            raise RuntimeError('mail down')

        lines = gb.housekeeping(db, 'vidp4', NOW, broken)
        self.assertTrue(any('alert check failed' in line for line in lines))
        self.assertEqual(gb.read_last_seen(db, 'vidp4'), 3)  # still 3, so the next run sends

    def test_first_run_with_no_stored_count_reads_none(self):
        self.assertIsNone(gb.read_last_seen(FakeDb({'alert_state': []}), 'vidp4'))


class HeldRowDiscard(unittest.TestCase):
    PRICE_NOTE = {'price_check': {'reason': 'price_differs', 'note': 'Price check: x'}}

    def test_a_price_hold_older_than_fourteen_days_is_discarded_with_a_note(self):
        old = (NOW - timedelta(days=15)).isoformat()
        db = FakeDb({'video_posts': [{'id': 'h1', 'status': 'publish_blocked', 'created_at': old,
                                      'escalation_note': self.PRICE_NOTE}]})
        lines = gb.discard_held(db, NOW)
        row = db.tables['video_posts'][0]
        self.assertEqual(row['status'], 'discarded')
        self.assertIn('discard', row['escalation_note'])
        self.assertEqual(len(lines), 1)
        self.assertIn('h1', lines[0])

    def test_a_price_hold_thirteen_days_old_is_kept(self):
        recent = (NOW - timedelta(days=13)).isoformat()
        db = FakeDb({'video_posts': [{'id': 'h2', 'status': 'publish_blocked', 'created_at': recent,
                                      'escalation_note': self.PRICE_NOTE}]})
        self.assertEqual(gb.discard_held(db, NOW), [])
        self.assertEqual(db.tables['video_posts'][0]['status'], 'publish_blocked')

    def test_a_blocked_row_without_a_price_hold_is_not_touched(self):
        old = (NOW - timedelta(days=40)).isoformat()
        db = FakeDb({'video_posts': [{'id': 'g1', 'status': 'publish_blocked', 'created_at': old,
                                      'escalation_note': {'gate': 'G3'}}]})
        self.assertEqual(gb.discard_held(db, NOW), [])
        self.assertEqual(db.tables['video_posts'][0]['status'], 'publish_blocked')

    def test_no_email_per_row_discard_is_logged_only(self):
        old = (NOW - timedelta(days=20)).isoformat()
        rows = [{'id': 'h3', 'status': 'publish_blocked', 'created_at': old, 'escalation_note': self.PRICE_NOTE}]
        rows += posts('approved', 3)  # three approved: the reserve alert does not fire
        db = FakeDb({'video_posts': rows, 'alert_state': []})
        sent = []
        lines = gb.housekeeping(db, 'vidp4', NOW, lambda *a: sent.append(a))
        self.assertEqual(sent, [])  # the discard is a log line only; no email per row
        self.assertTrue(any('discarded' in line for line in lines))


class BriefLine(unittest.TestCase):
    def test_reserve_line_names_both_pipelines_and_their_split(self):
        db = FakeDb({'video_posts': posts('approved', 3) + posts('pending_approval', 1),
                     'quiet_panic_posts': posts('approved', 1)})
        self.assertEqual(
            gb.reserve_line(db),
            'VID-P4 reserve 4 (3 approved, 1 waiting for review); '
            'Quiet Panic reserve 1 (1 approved, 0 waiting for review).',
        )


if __name__ == '__main__':
    unittest.main()
