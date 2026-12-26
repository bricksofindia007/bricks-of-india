"""Quiet Panic banned patterns come from the private copy only. Run: python -m unittest scripts/video/test_qp_banned_patterns.py"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import qp_banned_patterns as qp  # noqa: E402

VAR = 'BOI_QP_BANNED_PATTERNS_PATH'


class QuietPanicBannedPatterns(unittest.TestCase):
    def setUp(self):
        qp.banned_patterns.cache_clear()
        self._saved = os.environ.pop(VAR, None)

    def tearDown(self):
        qp.banned_patterns.cache_clear()
        os.environ.pop(VAR, None)
        if self._saved is not None:
            os.environ[VAR] = self._saved

    def test_stops_when_the_variable_is_not_set(self):
        with self.assertRaises(SystemExit):
            qp.banned_patterns()

    def test_reads_the_file_named_by_the_variable(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 'quiet-panic-banned-patterns.json'
            p.write_text(json.dumps(['\\bone\\b', 'two']), encoding='utf-8')
            os.environ[VAR] = str(p)
            self.assertEqual(qp.banned_patterns(), ('\\bone\\b', 'two'))

    def test_stops_on_an_empty_file(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 'empty.json'
            p.write_text('', encoding='utf-8')
            os.environ[VAR] = str(p)
            with self.assertRaises(SystemExit):
                qp.banned_patterns()

    def test_the_generator_uses_this_loader_and_keeps_no_list(self):
        src = (Path(__file__).resolve().parent / 'generate_quiet_panic_video.py').read_text(encoding='utf-8')
        self.assertIn('from qp_banned_patterns import banned_patterns', src)
        self.assertNotIn('BANNED_PATTERNS = [', src)


if __name__ == '__main__':
    unittest.main()
