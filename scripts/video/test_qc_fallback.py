"""Order 1984 A7 (item 2a fix): QC frames never stop a generation row; the MP4 still does; storage 5xx is retried once.

Storage is an in-memory stand-in (no network, no database). The quota guard is stubbed so no storage check runs.
"""
import sys
import types
import unittest
from unittest import mock

# quota.guard_upload is imported inside publish functions; stub the module so no real quota check runs.
_quota = types.ModuleType('quota')
_quota.guard_upload = lambda *a, **k: None


class QuotaBlockedError(Exception):
    pass


_quota.QuotaBlockedError = QuotaBlockedError
sys.modules.setdefault('quota', _quota)

import publish  # noqa: E402


class StorageApiError(Exception):
    """Shape of storage3's error: the payload dict is args[0]."""


def _err(code):
    return StorageApiError({'statusCode': str(code), 'error': 'InternalError', 'message': 'x'})


class FakeBucket:
    def __init__(self, script):
        # script: list of outcomes per upload call; 'ok' or an exception instance
        self.script = list(script)
        self.calls = []

    def upload(self, path, f, file_options=None):
        self.calls.append(path)
        outcome = self.script.pop(0) if self.script else 'ok'
        if outcome != 'ok':
            raise outcome

    def get_public_url(self, path):
        return f'https://storage.example/{path}'


class FakeSb:
    def __init__(self, script):
        self.bucket = FakeBucket(script)
        self.storage = types.SimpleNamespace(from_=lambda bucket: self.bucket)


class RetryHelperTests(unittest.TestCase):
    def test_5xx_then_ok_retries_once_and_succeeds(self):
        calls = []

        def put():
            calls.append(1)
            if len(calls) == 1:
                raise _err(520)

        with mock.patch.object(publish.time, 'sleep'):
            publish.upload_with_one_retry(put, 'test')
        self.assertEqual(len(calls), 2)

    def test_5xx_twice_raises_after_one_retry(self):
        calls = []

        def put():
            calls.append(1)
            raise _err(520)

        with mock.patch.object(publish.time, 'sleep'):
            with self.assertRaises(StorageApiError):
                publish.upload_with_one_retry(put, 'test')
        self.assertEqual(len(calls), 2)

    def test_4xx_is_not_retried(self):
        calls = []

        def put():
            calls.append(1)
            raise _err(403)

        with self.assertRaises(StorageApiError):
            publish.upload_with_one_retry(put, 'test')
        self.assertEqual(len(calls), 1)

    def test_5xx_text_page_is_recognised(self):
        self.assertTrue(publish.is_storage_5xx(Exception('<title>supabase.co | 520: Web server is returning an unknown error</title> Error code 520')))
        self.assertFalse(publish.is_storage_5xx(Exception('file too large: 5000 bytes')))


class MP4StaysFatalTests(unittest.TestCase):
    def test_mp4_upload_failure_raises(self):
        sb = FakeSb([_err(520), _err(520)])
        with mock.patch.object(publish.time, 'sleep'), mock.patch.object(publish, 'upload_video_to_storage', wraps=publish.upload_video_to_storage):
            with self.assertRaises(StorageApiError):
                publish.upload_video_to_storage(sb, __file__, 'story0099_test.mp4')


class QCFramesNonFatalTests(unittest.TestCase):
    def test_qc_520_returns_empty_list_and_does_not_raise(self):
        sb = FakeSb([_err(520), _err(520)])  # first frame fails twice, the rest are never reached
        fake_frames = mock.Mock(return_value=None)
        with mock.patch.object(publish, 'extract_and_upload_qc_frames', side_effect=_err(520)), \
                mock.patch.object(publish.sys, 'stderr'):
            self.assertEqual(publish.qc_frames_or_none(sb, 'x.mp4', 'story0099_id'), [])

    def test_qc_success_returns_urls(self):
        with mock.patch.object(publish, 'extract_and_upload_qc_frames', return_value=['u1', 'u2', 'u3']):
            self.assertEqual(publish.qc_frames_or_none(None, 'x.mp4', 'id'), ['u1', 'u2', 'u3'])

    def test_qc_non_storage_error_is_also_non_fatal(self):
        # ffmpeg or a guard failure must not stop the row either (QC frames are optional to post)
        with mock.patch.object(publish, 'extract_and_upload_qc_frames', side_effect=RuntimeError('ffmpeg failed')):
            self.assertEqual(publish.qc_frames_or_none(None, 'x.mp4', 'id'), [])


if __name__ == '__main__':
    unittest.main()
