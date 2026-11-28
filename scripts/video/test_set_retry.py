"""Next-set rest queue (order 1984 item 2c, D-23). Pure; the clock is passed in."""
import unittest
from datetime import datetime, timedelta

from set_retry import SetRestQueue

T0 = datetime(2026, 11, 29, 2, 0)
CANDIDATES = [{'set_number': '1001'}, {'set_number': '1002'}, {'set_number': '1003'}]


class RestQueue(unittest.TestCase):
    def test_failed_set_is_skipped_and_the_next_set_is_taken(self):
        q = SetRestQueue()
        q.mark_failed('1001', T0)
        c, retry = q.next_available(CANDIDATES, T0)
        self.assertEqual(c['set_number'], '1002')
        self.assertIsNone(retry)

    def test_failed_set_rests_for_the_full_period(self):
        q = SetRestQueue(rest=timedelta(minutes=30))
        q.mark_failed('1001', T0)
        self.assertTrue(q.is_resting('1001', T0 + timedelta(minutes=29)))
        self.assertFalse(q.is_resting('1001', T0 + timedelta(minutes=30)))

    def test_rested_set_comes_back_in_its_original_place(self):
        q = SetRestQueue(rest=timedelta(minutes=30))
        q.mark_failed('1001', T0)
        c, _ = q.next_available(CANDIDATES, T0 + timedelta(minutes=30))
        self.assertEqual(c['set_number'], '1001')

    def test_all_resting_returns_the_earliest_retry_time(self):
        q = SetRestQueue(rest=timedelta(minutes=30))
        q.mark_failed('1001', T0)
        q.mark_failed('1002', T0 + timedelta(minutes=10))
        q.mark_failed('1003', T0 + timedelta(minutes=5))
        c, retry = q.next_available(CANDIDATES, T0 + timedelta(minutes=12))
        self.assertIsNone(c)
        self.assertEqual(retry, T0 + timedelta(minutes=30))  # 1001 is the earliest to come back

    def test_no_candidates_returns_nothing(self):
        c, retry = SetRestQueue().next_available([], T0)
        self.assertIsNone(c)
        self.assertIsNone(retry)

    def test_set_numbers_compare_as_text(self):
        q = SetRestQueue()
        q.mark_failed(1001, T0)
        self.assertTrue(q.is_resting('1001', T0))


if __name__ == '__main__':
    unittest.main()
