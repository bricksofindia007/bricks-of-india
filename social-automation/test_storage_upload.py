"""I-N3: storage upload retries once after 5 s on a server error (HTTP 5xx or a non-JSON body), then fails with the file name.

No network: the Supabase client is a mock, and time.sleep is patched so the tests do not wait.
Run: python -m unittest test_storage_upload -v
"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent))
import db  # noqa: E402
from storage3.exceptions import StorageApiError  # noqa: E402


def server_error(status: int = 503) -> StorageApiError:
    """The error storage3 raises for an HTTP error with a JSON body (the HTTP error is its __cause__)."""
    http_error = Exception(f'HTTP {status}')
    http_error.response = mock.Mock(status_code=status)
    err = StorageApiError('upstream unavailable', 'InternalError', status)
    err.__cause__ = http_error
    return err


def client_error(status: int = 400) -> StorageApiError:
    http_error = Exception(f'HTTP {status}')
    http_error.response = mock.Mock(status_code=status)
    err = StorageApiError('bad request', 'BadRequest', status)
    err.__cause__ = http_error
    return err


class StorageUploadRetryTests(unittest.TestCase):
    def setUp(self):
        fd, self.path = tempfile.mkstemp(suffix='.jpg')
        os.write(fd, b'\xff\xd8\xff fake jpeg bytes')
        os.close(fd)
        self.filename = '12345_1.jpg'
        self.upload = mock.Mock()
        self.client = mock.Mock()
        self.client.storage.from_.return_value.upload = self.upload
        self.client.storage.from_.return_value.get_public_url.return_value = 'https://store.example/social-assets/12345_1.jpg'
        self.patches = [
            mock.patch.object(db, '_client', return_value=self.client),
            mock.patch('quota.guard_upload'),
            mock.patch('time.sleep'),
        ]
        _, _, self.sleep = [p.start() for p in self.patches]

    def tearDown(self):
        for p in self.patches:
            p.stop()
        os.remove(self.path)

    def test_success_uploads_once_without_waiting(self):
        url = db.upload_to_storage(self.path, self.filename)
        self.assertEqual(url, 'https://store.example/social-assets/12345_1.jpg')
        self.assertEqual(self.upload.call_count, 1)
        self.sleep.assert_not_called()

    def test_one_server_error_then_success_retries_after_five_seconds(self):
        self.upload.side_effect = [server_error(503), None]
        url = db.upload_to_storage(self.path, self.filename)
        self.assertEqual(url, 'https://store.example/social-assets/12345_1.jpg')
        self.assertEqual(self.upload.call_count, 2)
        self.sleep.assert_called_once_with(5)

    def test_two_server_errors_fail_with_a_message_naming_the_file(self):
        self.upload.side_effect = [server_error(500), server_error(502)]
        with self.assertRaises(RuntimeError) as ctx:
            db.upload_to_storage(self.path, self.filename)
        self.assertIn(self.filename, str(ctx.exception))
        self.assertIn('both attempts', str(ctx.exception))
        self.assertEqual(self.upload.call_count, 2)
        self.sleep.assert_called_once_with(5)

    def test_non_json_reply_counts_as_a_server_error(self):
        self.upload.side_effect = [json.JSONDecodeError('Expecting value', '<html>', 0), None]
        self.assertEqual(db.upload_to_storage(self.path, self.filename), 'https://store.example/social-assets/12345_1.jpg')
        self.assertEqual(self.upload.call_count, 2)

    def test_client_error_is_not_retried(self):
        self.upload.side_effect = client_error(400)
        with self.assertRaises(StorageApiError):
            db.upload_to_storage(self.path, self.filename)
        self.assertEqual(self.upload.call_count, 1)
        self.sleep.assert_not_called()


if __name__ == '__main__':
    unittest.main()
