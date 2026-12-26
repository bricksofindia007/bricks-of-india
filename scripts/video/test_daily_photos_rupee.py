"""Run with: cd scripts/video && python -m unittest test_daily_photos_rupee -v

F-N39 (owner decision D-2026-12-14-01):
  a. The Brickset downloader takes every official image up to 40 before the studio and composite tests run.
  b. The retry after a missing rupee sign tells the writer to write the price with the rupee sign.
No network: requests.get and the Brickset/Rebrickable lookups are replaced with fakes.
"""
import io
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image

import engine
import gates


def _png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), (255, 255, 255)).save(buf, format="PNG")
    return buf.getvalue()


class _Resp:
    def __init__(self, content: bytes):
        self.content = content

    def raise_for_status(self):
        return None


class DownloaderKeepsEveryImage(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self._patch_dir = mock.patch.object(engine, "TEMP_DOWNLOAD", Path(self._tmp.name))
        self._patch_dir.start()

    def tearDown(self):
        self._patch_dir.stop()
        self._tmp.cleanup()

    def _fake_get(self, url, timeout=None):
        return _Resp(_png_bytes())

    def test_all_images_up_to_40_are_kept(self):
        urls = [f"https://img.example/{i}.png" for i in range(28)]
        with mock.patch.object(engine.requests, "get", side_effect=self._fake_get):
            paths = engine.download_images(urls, max_images=40, prefix="brickset")
        self.assertEqual(len(paths), 28)

    def test_cap_is_40(self):
        urls = [f"https://img.example/{i}.png" for i in range(45)]
        with mock.patch.object(engine.requests, "get", side_effect=self._fake_get):
            paths = engine.download_images(urls, max_images=40, prefix="brickset")
        self.assertEqual(len(paths), 40)

    def test_resolve_asks_for_40_not_12(self):
        candidate = {"set_number": "10339", "title": "Santa's Post Office"}
        seen = {}

        def fake_download(urls, max_images=6, prefix="product"):
            seen["max_images"] = max_images
            seen["count"] = len(urls)
            return []

        with mock.patch.object(engine, "brickset_gallery_images", return_value=[f"u{i}" for i in range(20)]), \
             mock.patch.object(engine, "download_images", side_effect=fake_download), \
             mock.patch.object(engine, "rebrickable_main_image", return_value=None):
            engine.resolve_candidate_images(candidate)
        self.assertEqual(seen["max_images"], 40)
        self.assertEqual(seen["count"], 20)


class RupeeRetryText(unittest.TestCase):
    def test_g3_retry_names_the_rupee_sign(self):
        report = gates.GateReport(
            results=[gates.GateResult("G3_contains_rupee", False, "no ₹ symbol found")],
            raw_script="x",
            sanitized_script="x",
        )
        text = engine._build_retry_note(report)
        self.assertIn("rupee sign", text)
        self.assertIn("₹12,999", text)
        self.assertIn('"Rs"', text)
        self.assertNotIn("G3_contains_rupee: no ₹ symbol found", text)

    def test_other_gates_keep_the_generic_line(self):
        report = gates.GateReport(
            results=[gates.GateResult("G10_coherence", False, "incoherent")],
            raw_script="x",
            sanitized_script="x",
        )
        text = engine._build_retry_note(report)
        self.assertIn("- G10_coherence: incoherent", text)


if __name__ == "__main__":
    unittest.main()
