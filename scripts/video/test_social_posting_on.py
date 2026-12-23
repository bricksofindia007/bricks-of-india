"""The weekly social slot stays quiet while posting is on hold (stdlib unittest, no network, no database)."""
import os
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


class WorkflowPassesTheToken(unittest.TestCase):
    """The watchdog job must pass the token to its social read, with read-only permissions (23 Dec 2026)."""
    path = os.path.join(os.path.dirname(__file__), '..', '..', '.github', 'workflows', 'video-missed-slot-watchdog.yml')

    def setUp(self):
        with open(self.path, encoding='utf-8') as f:
            self.text = f.read()

    def test_the_step_passes_the_github_token(self):
        self.assertIn('GITHUB_TOKEN: ${{ github.token }}', self.text)

    def test_the_job_is_read_only_for_contents_and_actions(self):
        self.assertIn('permissions:\n      contents: read\n      actions: read', self.text)


if __name__ == '__main__':
    unittest.main()
