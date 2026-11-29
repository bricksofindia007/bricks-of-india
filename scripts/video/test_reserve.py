"""VID-P4 video reserve (reserve acceptance tests 1 and 2). Pure; no network, no database.

Test 1: with 5 counted videos a run makes no AI call and logs "reserve full"; with 4 it makes exactly one.
Test 2: approved videos falling from 3 to 2 send one alert; a second run with no change sends none.
"""
import unittest
from datetime import datetime, timezone

import generation_bank as gb

NOW = datetime(2026, 11, 29, 6, 0, tzinfo=timezone.utc)


class ReserveRule(unittest.TestCase):
    def test_five_counted_videos_make_no_ai_call_and_log_reserve_full(self):
        generate, line = gb.decide(5, NOW)
        self.assertFalse(generate)
        self.assertIn('reserve full (5)', line)
        self.assertNotIn('generating', line)

    def test_four_counted_videos_make_one_video(self):
        generate, line = gb.decide(4, NOW)
        self.assertTrue(generate)
        self.assertIn('reserve 4 of 5', line)
        self.assertIn('generating one video', line)

    def test_above_the_limit_is_still_full(self):
        generate, line = gb.decide(6, NOW)
        self.assertFalse(generate)
        self.assertIn('reserve full (6)', line)

    def test_empty_reserve_generates(self):
        generate, _ = gb.decide(0, NOW)
        self.assertTrue(generate)


class FakeQuery:
    def __init__(self, rows):
        self.rows = rows
        self.statuses = None

    def select(self, *_a, **_k):
        return self

    def eq(self, column, value):
        self.statuses = [value]
        return self

    def in_(self, column, values):
        self.statuses = list(values)
        return self

    def execute(self):
        count = sum(1 for r in self.rows if self.statuses is None or r['status'] in self.statuses)
        return type('Res', (), {'count': count, 'data': []})()


class FakeSb:
    def __init__(self, rows):
        self.rows = rows

    def table(self, name):
        assert name == 'video_posts'
        return FakeQuery(self.rows)


class ReserveCount(unittest.TestCase):
    def test_reserve_counts_approved_and_waiting_for_review(self):
        rows = [{'status': 'approved'}, {'status': 'approved'}, {'status': 'pending_approval'},
                {'status': 'posted_both'}, {'status': 'rejected'}]
        self.assertEqual(gb.count_reserve(FakeSb(rows)), 3)

    def test_bank_decision_uses_the_reserve_count(self):
        rows = [{'status': 'pending_approval'}] * 5 + [{'status': 'posted_both'}]
        generate, line = gb.bank_decision(FakeSb(rows), NOW)
        self.assertFalse(generate)
        self.assertIn('reserve full (5)', line)


class AlertRule(unittest.TestCase):
    def test_falling_from_three_to_two_sends_one_alert(self):
        send, line = gb.alert_decision(3, 2)
        self.assertTrue(send)
        self.assertIn('2 approved video(s) left', line)

    def test_a_second_run_with_no_change_sends_none(self):
        send, line = gb.alert_decision(2, 2)
        self.assertFalse(send)
        self.assertEqual(line, '')

    def test_first_run_below_three_sends_one(self):
        send, _ = gb.alert_decision(None, 2)
        self.assertTrue(send)

    def test_at_or_above_three_sends_none(self):
        self.assertFalse(gb.alert_decision(4, 3)[0])
        self.assertFalse(gb.alert_decision(3, 4)[0])

    def test_a_further_change_below_three_alerts_again(self):
        self.assertTrue(gb.alert_decision(2, 1)[0])


if __name__ == '__main__':
    unittest.main()
