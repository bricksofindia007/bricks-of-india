"""The weekly social slot stays quiet while posting is on hold (stdlib unittest, no network, no database)."""
import unittest
from datetime import datetime, timezone

import slot_coverage as sc

IST = sc.IST


class SocialPostingOn(unittest.TestCase):
    # Monday 28 Dec 2026, the social slot (12:00 IST); checked the next morning, well after the wait.
    slot = datetime(2026, 12, 28, 12, 0, tzinfo=IST)
    now = datetime(2026, 12, 29, 9, 0, tzinfo=IST).astimezone(timezone.utc)

    def test_on_hold_no_alert(self):
        self.assertIsNone(sc.decide('SOCIAL', self.slot, self.now, sc.Facts(posting_on=False)))

    def test_on_alerts_as_before(self):
        self.assertIsNotNone(sc.decide('SOCIAL', self.slot, self.now, sc.Facts(posting_on=True)))

    def test_not_read_alerts_as_before(self):
        self.assertIsNotNone(sc.decide('SOCIAL', self.slot, self.now, sc.Facts()))

    def test_on_hold_does_not_silence_video_slots(self):
        video_slot = datetime(2026, 12, 29, 19, 30, tzinfo=IST)  # VID-P4 on a Tuesday
        later = datetime(2026, 12, 30, 9, 0, tzinfo=IST).astimezone(timezone.utc)
        self.assertIsNotNone(sc.decide('VID-P4', video_slot, later, sc.Facts(posting_on=False)))


class PostingOnRule(unittest.TestCase):
    def test_active_is_on(self):
        self.assertTrue(sc.posting_on_from_workflow({'ok': True, 'state': 'active'}))

    def test_disabled_is_off(self):
        self.assertFalse(sc.posting_on_from_workflow({'ok': True, 'state': 'disabled_manually'}))

    def test_failed_read_is_on(self):
        self.assertTrue(sc.posting_on_from_workflow({'ok': False, 'error': 'URLError'}))

    def test_read_without_state_is_on(self):
        self.assertTrue(sc.posting_on_from_workflow({'ok': True}))
        self.assertTrue(sc.posting_on_from_workflow(None))


if __name__ == '__main__':
    unittest.main()
