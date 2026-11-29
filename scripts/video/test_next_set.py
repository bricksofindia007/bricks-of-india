"""Next set within a run (order 1984 A14, D-23). No network, no database, no video libraries.

The per-set body is a fake that raises SystemExit(1) for a failed set, as run_gates_with_one_retry does.
"""
import unittest
from datetime import datetime, timedelta, timezone

import next_set

T0 = datetime(2026, 11, 29, 4, 0, tzinfo=timezone.utc)
CANDS = [{'set_number': '1001', 'title': 'A'}, {'set_number': '1002', 'title': 'B'},
         {'set_number': '1003', 'title': 'C'}, {'set_number': '1004', 'title': 'D'}]
IMGS = {c['set_number']: ['a.jpg', 'b.jpg', 'c.jpg'] for c in CANDS}


def images_for(c):
    return IMGS[c['set_number']]


class Recorder:
    def __init__(self, fail=()):
        self.fail = set(fail)
        self.called = []
        self.lines = []

    def run_one(self, c):
        self.called.append(c['set_number'])
        if c['set_number'] in self.fail:
            raise SystemExit(1)
        return f"script-for-{c['set_number']}"

    def log(self, line):
        self.lines.append(line)


class NextSet(unittest.TestCase):
    def test_failed_set_is_rested_and_the_next_set_is_tried_in_the_same_run(self):
        # (1) the first set fails its gates; the run tries the next set without a new run.
        r = Recorder(fail={'1001'})
        rest = next_set.SetRest()
        c, imgs, result = next_set.run_with_next_set(CANDS, 0, r.run_one, images_for, 3, lambda: T0, r.log, rest=rest)
        self.assertEqual(c['set_number'], '1002')
        self.assertEqual(result, 'script-for-1002')
        self.assertEqual(r.called, ['1001', '1002'])
        self.assertTrue(rest.is_resting('1001', T0))
        self.assertTrue(any('SET FAILED: 1001' in line for line in r.lines))

    def test_a_resting_set_is_skipped(self):
        # (2) a set that is still resting is not tried; the run goes straight to the next one.
        r = Recorder()
        rest = next_set.SetRest()
        rest.mark_failed('1001', T0)
        c, _, _ = next_set.run_with_next_set(CANDS, 0, r.run_one, images_for, 3, lambda: T0 + timedelta(minutes=10), r.log, rest=rest)
        self.assertEqual(r.called, ['1002'])
        self.assertEqual(c['set_number'], '1002')
        self.assertTrue(any('SKIP: set 1001 is resting' in line for line in r.lines))

    def test_a_set_is_tried_again_once_its_rest_has_ended(self):
        r = Recorder()
        rest = next_set.SetRest()
        rest.mark_failed('1001', T0)
        c, _, _ = next_set.run_with_next_set(CANDS, 0, r.run_one, images_for, 3, lambda: T0 + timedelta(minutes=30), r.log, rest=rest)
        self.assertEqual(c['set_number'], '1001')
        self.assertEqual(r.called, ['1001'])

    def test_after_three_failures_the_run_stops_with_one_clear_line_and_no_row(self):
        # (3) three sets fail: the run stops (SystemExit 1), tries no fourth set, and says so once.
        r = Recorder(fail={'1001', '1002', '1003', '1004'})
        with self.assertRaises(SystemExit) as cm:
            next_set.run_with_next_set(CANDS, 0, r.run_one, images_for, 3, lambda: T0, r.log)
        self.assertEqual(cm.exception.code, 1)
        self.assertEqual(r.called, ['1001', '1002', '1003'])
        stops = [line for line in r.lines if line.startswith('STOP:')]
        self.assertEqual(len(stops), 1)
        self.assertIn('no video row is written', stops[0])

    def test_a_set_without_enough_images_is_skipped_not_counted(self):
        r = Recorder()
        def imgs(c):
            return ['only-one.jpg'] if c['set_number'] == '1001' else IMGS[c['set_number']]
        c, _, _ = next_set.run_with_next_set(CANDS, 0, r.run_one, imgs, 3, lambda: T0, r.log)
        self.assertEqual(c['set_number'], '1002')
        self.assertEqual(r.called, ['1002'])

    def test_no_eligible_set_left_stops_once(self):
        r = Recorder()
        rest = next_set.SetRest()
        for s in ['1001', '1002', '1003', '1004']:
            rest.mark_failed(s, T0)
        with self.assertRaises(SystemExit):
            next_set.run_with_next_set(CANDS, 0, r.run_one, images_for, 3, lambda: T0, r.log, rest=rest)
        self.assertEqual(r.called, [])
        self.assertTrue(any('no eligible set is left' in line for line in r.lines))

    def test_success_on_the_first_set_tries_nothing_else(self):
        r = Recorder()
        c, _, _ = next_set.run_with_next_set(CANDS, 0, r.run_one, images_for, 3, lambda: T0, r.log)
        self.assertEqual(r.called, ['1001'])
        self.assertEqual(c['set_number'], '1001')

    def test_non_failure_exit_codes_are_not_swallowed(self):
        def boom(c):
            raise SystemExit(0)
        with self.assertRaises(SystemExit) as cm:
            next_set.run_with_next_set(CANDS, 0, boom, images_for, 3, lambda: T0, print)
        self.assertEqual(cm.exception.code, 0)


if __name__ == '__main__':
    unittest.main()
