"""Quiet Panic selection rules (order 1984 item 2b; owner decision 24 Nov 2026). No network, no database.

Rules under test: (a) at least 100 pieces; (b) listings named 'pack of', 'combo' or 'set of' are skipped;
(c) the LEGO.in (mybrickhouse) listing when it is in stock, Toycra only when it is not.
The Puss in Boots case (set 71053, 8 pieces, a Toycra 4-pack at Rs 1,596) must not be eligible.
"""
import sys
import types
import unittest

# select_quiet_panic_candidate imports supabase at module level; stub it so the pure rules can be tested here.
if 'supabase' not in sys.modules:
    _stub = types.ModuleType('supabase')
    _stub.create_client = lambda *a, **k: None
    sys.modules['supabase'] = _stub

import select_quiet_panic_candidate as sel  # noqa: E402


def listing(store, in_stock=True, url='https://example.test/lego-set-75192-millennium-falcon', price=1000, set_id='75192'):
    return {'set_id': set_id, 'store_id': store, 'price_inr': price, 'in_stock': in_stock, 'product_url': url}


class EligibilityRuleA(unittest.TestCase):
    def test_100_pieces_is_eligible(self):
        self.assertTrue(sel.set_is_eligible({'pieces': 100}))

    def test_99_pieces_is_not(self):
        self.assertFalse(sel.set_is_eligible({'pieces': 99}))

    def test_puss_in_boots_is_not_eligible(self):
        self.assertFalse(sel.set_is_eligible({'pieces': 8, 'name': 'Puss in Boots'}))

    def test_missing_piece_count_is_not_eligible(self):
        self.assertFalse(sel.set_is_eligible({'pieces': None}))
        self.assertFalse(sel.set_is_eligible(None))


class ExclusionRuleB(unittest.TestCase):
    def test_pack_of_in_url_is_excluded(self):
        self.assertTrue(sel.listing_is_excluded(listing('toycra', url='https://toycra.test/lego-pack-of-4-mini-figures-71053')))

    def test_combo_is_excluded_any_case(self):
        self.assertTrue(sel.listing_is_excluded(listing('mybrickhouse', url='https://x.test/LEGO-Combo-Pack-75192')))

    def test_set_of_is_excluded_with_underscores(self):
        self.assertTrue(sel.listing_is_excluded(listing('toycra', url='https://x.test/set_of_two_figures')))

    def test_ordinary_listing_is_not_excluded(self):
        self.assertFalse(sel.listing_is_excluded(listing('mybrickhouse', url='https://x.test/lego-millennium-falcon-75192')))


class StorePreferenceRuleC(unittest.TestCase):
    def test_lego_in_in_stock_beats_toycra(self):
        rows = [listing('toycra', price=900), listing('mybrickhouse', price=1100)]
        self.assertEqual(sel.choose_listing(rows)['store_id'], 'mybrickhouse')

    def test_toycra_used_when_lego_in_out_of_stock(self):
        rows = [listing('mybrickhouse', in_stock=False), listing('toycra', price=900)]
        self.assertEqual(sel.choose_listing(rows)['store_id'], 'toycra')

    def test_toycra_used_when_lego_in_has_no_row(self):
        self.assertEqual(sel.choose_listing([listing('toycra')])['store_id'], 'toycra')

    def test_excluded_lego_in_listing_falls_back_to_toycra(self):
        rows = [listing('mybrickhouse', url='https://x.test/pack-of-2'), listing('toycra')]
        self.assertEqual(sel.choose_listing(rows)['store_id'], 'toycra')

    def test_nothing_usable_returns_none(self):
        self.assertIsNone(sel.choose_listing([listing('toycra', in_stock=False)]))


class GroupingOrder(unittest.TestCase):
    def test_rows_grouped_by_set_in_first_seen_order(self):
        rows = [listing('toycra', set_id='1'), listing('toycra', set_id='2'), listing('mybrickhouse', set_id='1')]
        groups = sel.group_listings(rows)
        self.assertEqual(list(groups.keys()), ['1', '2'])
        self.assertEqual(len(groups['1']), 2)


if __name__ == '__main__':
    unittest.main()
