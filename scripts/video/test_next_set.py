"""Next set within a run. No network, no database, no video libraries.

The per-set body is a fake that raises SystemExit(1) with a gate_report for a failed set, as the body does, and
consumes one call per attempt from a shared run budget, as the call guard does.
"""
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import next_set

T0 = datetime(2026, 11, 29, 4, 0, tzinfo=timezone.utc)
CANDS = [{'set_number': '1001', 'title': 'A'}, {'set_number': '1002', 'title': 'B'},
         {'set_number': '1003', 'title': 'C'}, {'set_number': '1004', 'title': 'D'}]
IMGS = {c['set_number']: ['a.jpg', 'b.jpg', 'c.jpg'] for c in CANDS}
CAP = 12
OUTAGE_CODE = 3  # engine.EXIT_PROVIDER_OUTAGE


def images_for(c):
    return IMGS[c['set_number']]


def gate_fail(name, reason):
    return SimpleNamespace(gate=name, reason=reason, passed=False)


class Run:
    """A fake run: a call budget, a set of failing sets, a set with a provider outage, and recorders."""

    def __init__(self, fail=(), outage=(), cap=CAP):
        self.fail = set(fail)
        self.outage = set(outage)
        self.budget = {'calls': 0, 'maxCalls': cap}
        self.called = []
        self.attempts_seen = []
        self.send_flags = []
        self.lines = []
        self.emails = []

    def calls_left(self):
        return self.budget['maxCalls'] - self.budget['calls']

    def run_one(self, c, attempts, send_skip_email):
        self.called.append(c['set_number'])
        self.attempts_seen.append(attempts)
        self.send_flags.append(send_skip_email)
        if c['set_number'] in self.outage:
            raise SystemExit(OUTAGE_CODE)
        for _ in range(attempts):  # every attempt is one guarded call
            if self.budget['calls'] >= self.budget['maxCalls']:
                raise RuntimeError('call cap exceeded inside the body')
            self.budget['calls'] += 1
        if c['set_number'] in self.fail:
            exc = SystemExit(1)
            exc.gate_report = SimpleNamespace(results=[gate_fail('G8_price', f"set {c['set_number']} failed")])
            raise exc
        return f"script-for-{c['set_number']}"

    def log(self, line):
        self.lines.append(line)

    def notify(self, reason, gate_lines):
        self.emails.append((reason, list(gate_lines)))

    def go(self, start=0, rest=None, images=images_for, cands=CANDS, now=lambda: T0):
        return next_set.run_with_next_set(
            cands, start, self.run_one, images, 3, now, self.log,
            calls_left=self.calls_left, notify=self.notify, max_attempts=6, rest=rest)


class RestAndNext(unittest.TestCase):
    def test_failed_set_is_rested_and_the_next_set_is_tried_in_the_same_run(self):
        r = Run(fail={'1001'})
        rest = next_set.SetRest()
        c, _, result = r.go(rest=rest)
        self.assertEqual(c['set_number'], '1002')
        self.assertEqual(result, 'script-for-1002')
        self.assertEqual(r.called, ['1001', '1002'])
        self.assertTrue(rest.is_resting('1001', T0))
        self.assertTrue(any('SET FAILED: 1001' in line for line in r.lines))

    def test_a_resting_set_is_skipped(self):
        r = Run()
        rest = next_set.SetRest()
        rest.mark_failed('1001', T0)
        c, _, _ = r.go(rest=rest, now=lambda: T0 + timedelta(minutes=10))
        self.assertEqual(r.called, ['1002'])
        self.assertTrue(any('SKIP: set 1001 is resting' in line for line in r.lines))

    def test_a_set_is_tried_again_once_its_rest_has_ended(self):
        r = Run()
        rest = next_set.SetRest()
        rest.mark_failed('1001', T0)
        c, _, _ = r.go(rest=rest, now=lambda: T0 + timedelta(minutes=30))
        self.assertEqual(c['set_number'], '1001')

    def test_success_on_the_first_set_tries_nothing_else_and_sends_no_email(self):
        r = Run()
        r.go()
        self.assertEqual(r.called, ['1001'])
        self.assertEqual(r.emails, [])

    def test_too_few_images_is_skipped_not_counted(self):
        r = Run()
        imgs = lambda c: ['one.jpg'] if c['set_number'] == '1001' else IMGS[c['set_number']]
        c, _, _ = r.go(images=imgs)
        self.assertEqual(c['set_number'], '1002')
        self.assertEqual(r.called, ['1002'])


class Outage(unittest.TestCase):
    def test_outage_on_set_1_stops_the_run_and_set_2_is_not_tried(self):
        # A14b: the provider-outage code propagates unchanged; the loop does not move on.
        r = Run(outage={'1001'})
        with self.assertRaises(SystemExit) as cm:
            r.go()
        self.assertEqual(cm.exception.code, OUTAGE_CODE)
        self.assertEqual(r.called, ['1001'])
        self.assertEqual(r.emails, [])  # the outage's own email is sent by the body, not by this loop

    def test_other_non_failure_codes_propagate_too(self):
        def boom(c, attempts, send):
            raise SystemExit(0)
        with self.assertRaises(SystemExit) as cm:
            next_set.run_with_next_set(CANDS, 0, boom, images_for, 3, lambda: T0, print,
                                       calls_left=lambda: 12, notify=lambda *a: None, max_attempts=6)
        self.assertEqual(cm.exception.code, 0)


class CallCap(unittest.TestCase):
    def test_total_calls_never_exceed_twelve_and_the_stop_names_the_cap(self):
        # A14c: set 1 uses 6 attempts, set 2 gets the 6 left; no calls are left for a third set, so the run stops
        # with the call-cap reason and sends one email for the two sets tried.
        r = Run(fail={'1001', '1002', '1003', '1004'})
        with self.assertRaises(SystemExit) as cm:
            r.go()
        self.assertEqual(cm.exception.code, 1)
        self.assertLessEqual(r.budget['calls'], CAP)
        self.assertEqual(r.budget['calls'], 12)
        self.assertEqual(r.attempts_seen, [6, 6])
        stops = [line for line in r.lines if line.startswith('STOP:')]
        self.assertEqual(len(stops), 1)
        self.assertIn('call cap reached', stops[0])
        self.assertEqual(len(r.emails), 1)
        self.assertEqual(len(r.emails[0][1]), 2)

    def test_a_later_set_gets_only_the_calls_left(self):
        r = Run(fail={'1001', '1002'})
        with self.assertRaises(SystemExit):
            r.go()
        self.assertEqual(r.attempts_seen, [6, 6])

    def test_a_later_set_is_not_tried_with_only_one_call_left(self):
        # Cap 7: set 1 uses 6, one call is left (fewer than the 2 needed), so set 2 is not tried.
        r = Run(fail={'1001'}, cap=7)
        with self.assertRaises(SystemExit):
            r.go()
        self.assertEqual(r.called, ['1001'])
        self.assertTrue(any('call cap reached' in line for line in r.lines))


class OneEmail(unittest.TestCase):
    def test_two_failed_sets_then_a_success_sends_no_email_and_logs_the_sets_tried_first(self):
        r = Run(fail={'1001', '1002'}, cap=30)
        c, _, _ = r.go()
        self.assertEqual(c['set_number'], '1003')
        self.assertEqual(r.emails, [])
        self.assertTrue(any(line.startswith('Sets tried first in this run: 1001, 1002') for line in r.lines))

    def test_three_failed_sets_send_one_email_listing_the_three_sets(self):
        r = Run(fail={'1001', '1002', '1003'}, cap=30)
        with self.assertRaises(SystemExit):
            r.go()
        self.assertEqual(len(r.emails), 1)
        listed = r.emails[0][1]
        self.assertEqual(len(listed), 3)
        for s in ('1001', '1002', '1003'):
            self.assertTrue(any(line.startswith(s) for line in listed), s)
        self.assertIn('set 1001 failed', listed[0])

    def test_the_body_is_told_not_to_send_skip_email_while_sets_remain(self):
        r = Run(fail={'1001', '1002'}, cap=30)
        r.go()
        self.assertEqual(r.send_flags, [False, False, False])


class Rest(unittest.TestCase):
    def test_rest_is_in_memory_for_this_run_only(self):
        # A14e: a new SetRest starts empty; nothing carries over from an earlier run.
        self.assertFalse(next_set.SetRest().is_resting('1001', T0))


if __name__ == '__main__':
    unittest.main()
