"""Quiet Panic price-plausibility gate and the offer rule (order 1984 item 2b, D-23). Pure; no network."""
import unittest

import qp_price_plausibility as qp


class PlausibilityGate(unittest.TestCase):
    def test_puss_in_boots_one_coffee_for_1596_fails(self):
        # The 24 Nov case: a Rs 1,596 four-pack was narrated as "one coffee". Before this change nothing checked it.
        result = qp.gate_price_plausibility('That is one coffee for the price of four.', 1596)
        self.assertFalse(result['pass'])
        self.assertIn('coffee', result['detail'])

    def test_one_coffee_at_a_coffee_price_passes(self):
        self.assertTrue(qp.gate_price_plausibility('That is one coffee for you.', 300)['pass'])

    def test_unrecognised_comparison_is_not_failed(self):
        # Behaviour kept from before the move: no reference entry means the claim cannot be checked, so it passes.
        self.assertTrue(qp.gate_price_plausibility('That is one hot air balloon.', 5000)['pass'])

    def test_existing_movie_ticket_case_still_fails(self):
        # The 2026-08-19 audit case the gate was written for: "two movie tickets" against Rs 4,499.
        self.assertFalse(qp.gate_price_plausibility('Or two movie tickets.', 4499)['pass'])

    def test_no_comparison_passes(self):
        self.assertTrue(qp.gate_price_plausibility('Plain sentence with no price claim.', 1596)['pass'])


class OfferRuleD23(unittest.TestCase):
    def test_all_passed_is_offered(self):
        self.assertEqual(qp.qp_offer_status(True), 'pending_approval')

    def test_any_failure_is_blocked(self):
        self.assertEqual(qp.qp_offer_status(False), 'publish_blocked')

    def test_only_a_true_flag_offers(self):
        # Anything other than the boolean True (None, a truthy string) is not offered.
        self.assertEqual(qp.qp_offer_status(None), 'publish_blocked')
        self.assertEqual(qp.qp_offer_status('yes'), 'publish_blocked')


if __name__ == '__main__':
    unittest.main()
