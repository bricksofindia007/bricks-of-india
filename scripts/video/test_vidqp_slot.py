"""VID-QP slot opens at 19:30 IST on its posting days (order 1984 item 2e, owner decision for the 19:35 posting).

Checks the slot status and the missed-slot watchdog at 18:00 and 19:40 IST on a Quiet Panic day (Thursday 24 Sep 2026),
and the watchdog the morning after. No network, no database: the in-memory client from test_cadence is used.
Run: cd scripts/video && python -m unittest test_vidqp_slot -v
"""
import unittest

import cadence
from cadence import VIDQP
from test_cadence import FakeSB, utc

THU_1800 = utc('2026-09-24T12:30:00')  # Thu 18:00 IST, a Quiet Panic day
THU_1940 = utc('2026-09-24T14:10:00')  # Thu 19:40 IST
FRI_1800 = utc('2026-09-25T12:30:00')  # Fri 18:00 IST, the morning-after watchdog view of Thursday
FRI_1940 = utc('2026-09-25T14:10:00')


class SlotStatus(unittest.TestCase):
    def test_1800_on_a_qp_day_is_before_the_slot(self):
        open_, reason = cadence.slot_status(VIDQP, THU_1800)
        self.assertFalse(open_)
        self.assertIn('before slot (19:30 IST)', reason)

    def test_1940_on_a_qp_day_is_open(self):
        open_, reason = cadence.slot_status(VIDQP, THU_1940)
        self.assertTrue(open_)
        self.assertIn('slot open', reason)


class Watchdog(unittest.TestCase):
    def _run(self, now, sb):
        sent = []
        summary = cadence.check_missed_slot(sb, VIDQP, now, lambda p, d, rows: sent.append((p.key, d, rows)))
        return summary, sent

    def test_1800_on_a_qp_day_does_not_alert_about_that_day(self):
        # The watchdog judges yesterday (Wed, not a QP day): nothing about Thursday's open slot is judged at 18:00.
        sb = FakeSB(THU_1800, quiet_panic_posts=[
            {'id': 'q1', 'sequence_number': 9, 'set_title': 'Test Set', 'status': 'approved', 'approved_at': '2026-09-23T12:00:00+00:00'},
        ], publish_attempts=[])
        summary, sent = self._run(THU_1800, sb)
        self.assertEqual(summary['action'], 'not_a_slot_day')
        self.assertEqual(sent, [])

    def test_1940_on_a_qp_day_does_not_alert_about_that_day(self):
        sb = FakeSB(THU_1940, quiet_panic_posts=[
            {'id': 'q1', 'sequence_number': 9, 'set_title': 'Test Set', 'status': 'approved', 'approved_at': '2026-09-23T12:00:00+00:00'},
        ], publish_attempts=[])
        summary, sent = self._run(THU_1940, sb)
        self.assertEqual(summary['action'], 'not_a_slot_day')
        self.assertEqual(sent, [])

    def test_morning_after_judges_thursday_and_alerts_for_a_row_waiting_before_19_30(self):
        # Row approved 17:30 IST Thursday, nothing posted: waiting before the 19:30 slot, so it is missed.
        sb = FakeSB(FRI_1800, quiet_panic_posts=[
            {'id': 'q1', 'sequence_number': 9, 'set_title': 'Test Set', 'status': 'approved', 'approved_at': '2026-09-24T12:00:00+00:00'},
        ], publish_attempts=[])
        summary, sent = self._run(FRI_1800, sb)
        self.assertEqual(summary['day'], '2026-09-24')
        self.assertEqual(summary['action'], 'alerted')
        self.assertEqual(len(sent), 1)

    def test_morning_after_does_not_alert_for_a_row_approved_after_19_30(self):
        # Row approved 19:45 IST Thursday (after the slot opened): it was not waiting before the slot, so no miss.
        sb = FakeSB(FRI_1940, quiet_panic_posts=[
            {'id': 'q2', 'sequence_number': 10, 'set_title': 'Late Set', 'status': 'approved', 'approved_at': '2026-09-24T14:15:00+00:00'},
        ], publish_attempts=[])
        summary, sent = self._run(FRI_1940, sb)
        self.assertEqual(summary['day'], '2026-09-24')
        self.assertEqual(sent, [])


if __name__ == '__main__':
    unittest.main()
