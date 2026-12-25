"""
Unit tests for coherence_judge.py (#365). No network: `post` is faked.

Run: cd scripts/video && python -m unittest test_coherence_judge -v
"""

from __future__ import annotations

import unittest

import coherence_judge as cj


class _Resp:
    def __init__(self, status=200, content='COHERENT', body=None):
        self.status, self.content, self.body = status, content, body

    def raise_for_status(self):
        if self.status >= 400:
            raise RuntimeError(f'{self.status} error')

    def json(self):
        if self.body is not None:
            return self.body
        return {'choices': [{'message': {'content': self.content}}]}


def _post_returning(resp, seen=None):
    def post(url, headers=None, json=None, timeout=None):
        if seen is not None:
            seen.append(json)
        return resp
    return post


def _post_raising(exc):
    def post(*a, **k):
        raise exc
    return post


class JudgeTests(unittest.TestCase):
    def setUp(self):
        # Each test is its own run: the shared per-run budget (scripts/lib/ai_guard.py) must not carry calls across tests.
        import sys as _s
        _s.path.insert(0, str(__import__('pathlib').Path(__file__).resolve().parent.parent / 'lib'))
        import ai_guard
        ai_guard._process_budgets.clear()

    def test_live_model_not_the_shut_down_qwen(self):
        seen = []
        cj.judge_coherence('A script.', post=_post_returning(_Resp(), seen), api_key='k')
        self.assertEqual(seen[0]['model'], 'openai/gpt-oss-120b')
        self.assertNotIn('qwen', seen[0]['model'])

    def test_coherent_passes(self):
        r = cj.judge_coherence('x', post=_post_returning(_Resp(content='COHERENT')), api_key='k')
        self.assertEqual(r['pass'], True)
        self.assertNotIn('held', r)

    def test_incoherent_fails_not_held(self):
        r = cj.judge_coherence('x', post=_post_returning(_Resp(content='INCOHERENT: dangling ending')), api_key='k')
        self.assertEqual(r['pass'], False)
        self.assertNotIn('held', r)

    def test_dead_model_404_is_held_not_passed(self):
        r = cj.judge_coherence('x', post=_post_returning(_Resp(status=404)), api_key='k')
        self.assertEqual((r['pass'], r['held']), (False, True))

    def test_quota_timeout_and_network_errors_are_held(self):
        for exc in (TimeoutError('timed out'), ConnectionError('reset')):
            r = cj.judge_coherence('x', post=_post_raising(exc), api_key='k')
            self.assertEqual((r['pass'], r['held']), (False, True))
        r = cj.judge_coherence('x', post=_post_returning(_Resp(status=429)), api_key='k')
        self.assertEqual((r['pass'], r['held']), (False, True))

    def test_missing_key_is_held(self):
        r = cj.judge_coherence('x', post=_post_returning(_Resp()), api_key='')
        self.assertEqual((r['pass'], r['held']), (False, True))

    def test_malformed_or_empty_reply_is_held(self):
        for resp in (_Resp(body={'choices': []}), _Resp(content=''), _Resp(content='Looks fine to me')):
            r = cj.judge_coherence('x', post=_post_returning(resp), api_key='k')
            self.assertEqual((r['pass'], r['held']), (False, True))

    def test_custom_prompt_is_sent_and_contract_unchanged(self):
        seen = []
        r = cj.judge_coherence('BODY', post=_post_returning(_Resp(content='INCOHERENT: two verdicts'), seen),
                               api_key='k', prompt='ARTICLE PROMPT: ', max_tokens=300)
        self.assertEqual(seen[0]['messages'][0]['content'], 'ARTICLE PROMPT: BODY')
        self.assertEqual(seen[0]['max_tokens'], 300)
        self.assertFalse(r['pass'])
        self.assertNotIn('held', r)
        held = cj.judge_coherence('BODY', post=_post_returning(_Resp(status=429)), api_key='k', prompt='P')
        self.assertTrue(held['held'])

    def test_qp_rubric_prompt_carries_facts_and_rules(self):
        p = cj.qp_judge_prompt('Mosasaurus Dinosaur Boat Attack', '77983', 10999, 703)
        self.assertIn('SET FACTS: LEGO set 77983, "Mosasaurus Dinosaur Boat Attack"; 703 pieces; price Rs 10,999.', p)
        for rule in ('UNEXPLAINED NUMBER', 'WRONG SET OR PRICE', 'NO IDENTIFIABLE SET', 'CONTRADICTION'):
            self.assertIn(rule, p)
        self.assertIn('never a reason to fail', p)
        self.assertTrue(p.endswith('SCRIPT:' + chr(10)))
        self.assertIn('piece count: not provided', cj.qp_judge_prompt('X', '1', None, None))

    def test_only_held_failures(self):
        held = cj._held('x')
        ok = {'pass': True, 'detail': ''}
        bad = {'pass': False, 'detail': 'real failure'}
        self.assertTrue(cj.only_held_failures({'a': ok, 'coherence': held}))
        self.assertFalse(cj.only_held_failures({'a': bad, 'coherence': held}))
        self.assertFalse(cj.only_held_failures({'a': ok, 'coherence': ok}))
        self.assertTrue(cj.only_held_failures({'_meta': {'pass': None}, 'coherence': held}))


if __name__ == '__main__':
    unittest.main()


class JudgeCallCapTests(unittest.TestCase):
    def setUp(self):
        import sys as _s
        _s.path.insert(0, str(__import__('pathlib').Path(__file__).resolve().parent.parent / 'lib'))
        import ai_guard
        ai_guard._process_budgets.clear()
        self.ai_guard = ai_guard

    def test_call_cap_reached_holds_the_post(self):
        # The per-run cap for this path is in config/ai-limits.json ('coherence_judge.py'); at the cap the call is refused and held.
        budget = self.ai_guard.run_budget(scope='video-qp', run_name='coherence_judge.py')
        budget['calls'] = budget['maxCalls']
        sent = []
        r = cj.judge_coherence('x', post=_post_returning(_Resp(content='COHERENT'), sent), api_key='k')
        self.assertTrue(r.get('held'))
        self.assertIn('AI call limit', r['detail'])
        self.assertEqual(sent, [])


class JudgeGuardLoadTests(unittest.TestCase):
    def test_guard_that_cannot_load_holds_the_post_and_sends_nothing(self):
        import sys as _s
        sent = []
        saved = _s.modules.get('ai_guard')
        _s.modules['ai_guard'] = None  # an import of this name now fails
        try:
            r = cj.judge_coherence('x', post=_post_returning(_Resp(content='COHERENT'), sent), api_key='k')
        finally:
            if saved is None:
                _s.modules.pop('ai_guard', None)
            else:
                _s.modules['ai_guard'] = saved
        self.assertTrue(r.get('held'))
        self.assertIn('could not load', r['detail'])
        self.assertEqual(sent, [])
