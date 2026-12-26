"""Tests for the rework queue read. Run: python -m unittest scripts/video/test_rework_queue.py"""
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# The module reads its private texts when it is imported; stand-ins are enough for this test (nothing is sent).
_DIR = tempfile.mkdtemp(prefix='rework-queue-')
_STAND_IN = os.path.join(_DIR, 'stand-in.txt')
open(_STAND_IN, 'w').write('stand-in')
open(os.path.join(_DIR, 'stand-in.json'), 'w').write('[]')
for _name in ('BOI_CODEX_QP_CONDENSED_PATH', 'BOI_CODEX_QP_TRIMMED_PATH', 'BOI_QUIET_PANIC_PERSONA_PATH', 'BOI_QUIET_PANIC_PROMPT_PATH'):
    os.environ.setdefault(_name, _STAND_IN)
os.environ.setdefault('BOI_QP_REFERENCE_SCRIPTS_PATH', os.path.join(_DIR, 'stand-in.json'))

import rework_quiet_panic as rq  # noqa: E402


class _Recorder:
    def __init__(self, rows):
        self.rows = rows
        self.calls = []

    def table(self, name):
        self.calls.append(('table', name))
        return self

    def select(self, cols):
        self.calls.append(('select', cols))
        return self

    def eq(self, col, val):
        self.calls.append(('eq', col, val))
        return self

    @property
    def not_(self):
        self.calls.append(('not',))
        return self

    def is_(self, col, val):
        self.calls.append(('is_', col, val))
        return self

    def order(self, col):
        self.calls.append(('order', col))
        return self

    def execute(self):
        class R:
            pass
        r = R()
        r.data = self.rows
        return r


class RejectedQueueTest(unittest.TestCase):
    def test_the_query_leaves_out_rows_without_a_reason(self):
        sb = _Recorder([])
        rq.fetch_rejected_queue(sb)
        self.assertIn(('not',), sb.calls)
        self.assertIn(('is_', 'rejection_reason', 'null'), sb.calls)
        self.assertIn(('eq', 'status', 'rejected'), sb.calls)
        self.assertIn(('eq', 'reworked', False), sb.calls)

    def test_a_row_with_an_empty_reason_is_still_dropped_in_python(self):
        rows = [{'id': 1, 'rejection_reason': 'x'}, {'id': 2, 'rejection_reason': ''}, {'id': 3, 'rejection_reason': None}]
        got = rq.fetch_rejected_queue(_Recorder(rows))
        self.assertEqual([r['id'] for r in got], [1])


if __name__ == '__main__':
    unittest.main()
