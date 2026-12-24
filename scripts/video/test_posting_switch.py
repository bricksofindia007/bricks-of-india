"""Each slot reads its own workflow's posting state (24 Dec 2026). Stdlib unittest, no network, no database."""
import json
import os
import unittest
from unittest import mock

import slot_coverage_db as db


def fake_reader(states):
    """A read function: returns the given state for each workflow file, or a failed read when the value is None."""
    def read(workflow):
        s = states.get(workflow)
        if s is None:
            return {'ok': False, 'error': 'RuntimeError'}
        return {'ok': True, 'state': s}
    return read


class PostingPerSlot(unittest.TestCase):
    def test_vidp4_on_and_social_off(self):
        read = fake_reader({db.VIDP4_WORKFLOW: 'active', db.SOCIAL_WORKFLOW: 'disabled_manually'})
        self.assertTrue(db.posting_on_for(db.VIDP4_WORKFLOW, read))
        self.assertFalse(db.posting_on_for(db.SOCIAL_WORKFLOW, read))

    def test_vidp4_off_and_social_on(self):
        read = fake_reader({db.VIDP4_WORKFLOW: 'disabled_manually', db.SOCIAL_WORKFLOW: 'active'})
        self.assertFalse(db.posting_on_for(db.VIDP4_WORKFLOW, read))
        self.assertTrue(db.posting_on_for(db.SOCIAL_WORKFLOW, read))

    def test_a_failed_read_leaves_the_alert_on(self):
        read = fake_reader({db.VIDP4_WORKFLOW: None, db.SOCIAL_WORKFLOW: 'disabled_manually'})
        self.assertTrue(db.posting_on_for(db.VIDP4_WORKFLOW, read))
        self.assertFalse(db.posting_on_for(db.SOCIAL_WORKFLOW, read))

    def test_the_vidp4_slot_asks_for_its_own_workflow_file(self):
        self.assertEqual(db.VIDP4_WORKFLOW, 'video-publish-poller.yml')
        self.assertEqual(db.SOCIAL_WORKFLOW, 'social-automation.yml')


class ReadUsesTheNamedWorkflow(unittest.TestCase):
    def test_the_request_names_the_workflow_it_is_given(self):
        seen = {}

        class Resp:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                return json.dumps({'state': 'active'}).encode('utf-8')

        def fake_urlopen(req, timeout=None):
            seen['url'] = req.full_url
            return Resp()

        env = {'GITHUB_TOKEN': 'x', 'GITHUB_REPOSITORY': 'owner/repo'}
        with mock.patch.dict(os.environ, env), mock.patch('urllib.request.urlopen', side_effect=fake_urlopen):
            out = db.read_workflow_state(db.VIDP4_WORKFLOW)
        self.assertEqual(out, {'ok': True, 'state': 'active'})
        self.assertTrue(seen['url'].endswith('/actions/workflows/video-publish-poller.yml'), seen['url'])


if __name__ == '__main__':
    unittest.main()
