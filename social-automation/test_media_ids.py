"""BOI Social posts keep their Instagram media ids (posted_sets). No network, no database."""
import sys
import types
import unittest
from unittest import mock

if 'supabase' not in sys.modules:
    _stub = types.ModuleType('supabase')
    _stub.create_client = lambda *a, **k: None
    _stub.Client = object
    sys.modules['supabase'] = _stub

import db  # noqa: E402


class _Exec:
    def __init__(self, data):
        self.data = data


class _Table:
    def __init__(self, sink):
        self.sink = sink

    def insert(self, row):
        self.sink.append(row)
        return types.SimpleNamespace(execute=lambda: _Exec([{'id': 7}]))


class _Client:
    def __init__(self):
        self.rows = []

    def table(self, name):
        assert name == 'posted_sets', name
        return _Table(self.rows)


class MediaIdsOnPostedRow(unittest.TestCase):
    def _mark(self, media_ids=None):
        client = _Client()
        with mock.patch.object(db, '_client', return_value=client):
            db.mark_as_posted('75192', 'Millennium Falcon', {'ig_feed': True, 'ig_reels': True, 'yt_shorts': False}, media_ids=media_ids)
        return client.rows[0]

    def test_both_instagram_ids_are_saved_on_the_row(self):
        row = self._mark({'ig_feed_media_id': '17900000000000001', 'ig_reels_media_id': '17900000000000002'})
        self.assertEqual(row['ig_feed_media_id'], '17900000000000001')
        self.assertEqual(row['ig_reels_media_id'], '17900000000000002')

    def test_an_id_that_was_never_returned_is_left_out(self):
        row = self._mark({'ig_feed_media_id': '17900000000000001', 'ig_reels_media_id': None})
        self.assertIn('ig_feed_media_id', row)
        self.assertNotIn('ig_reels_media_id', row)

    def test_without_media_ids_the_row_is_unchanged(self):
        row = self._mark(None)
        self.assertEqual(set(row), {'set_num', 'set_name', 'ig_feed_posted', 'ig_reels_posted', 'yt_shorts_posted'})
        self.assertTrue(row['ig_feed_posted'])

    def test_the_saved_id_is_the_one_the_publisher_returned(self):
        ids = {'ig_feed_media_id': str(18000000000000009)}
        row = self._mark(ids)
        self.assertEqual(row['ig_feed_media_id'], ids['ig_feed_media_id'])


if __name__ == '__main__':
    unittest.main()
