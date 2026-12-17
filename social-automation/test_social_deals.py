"""Tests for social_deals.py: the deal rules, the caption, and the fresh re-read (no network)."""
import io
import json
import unittest
from unittest import mock

import social_deals as sd


def row(**kw):
    base = {'set_number': '31151', 'name': 'T. rex', 'store_id': 'mybrickhouse', 'price_inr': 3519,
            'compare_at_price_inr': 6399, 'lego_mrp_inr': 6999, 'mrp_verified': True, 'in_stock': True,
            'product_url': 'https://lego.in/products/creator-3in1-t-rex-31151', 'other_price_inr': 6999}
    base.update(kw)
    return base


class Eligibility(unittest.TestCase):
    def test_more_than_thirty_percent_below_mrp(self):
        self.assertTrue(sd.eligible(row(price_inr=3519)))
        self.assertFalse(sd.eligible(row(price_inr=4900, lego_mrp_inr=7000)))  # exactly 30 percent off: not more
        self.assertTrue(sd.eligible(row(price_inr=4899, lego_mrp_inr=7000)))

    def test_unverified_mrp_is_held_out(self):
        self.assertFalse(sd.eligible(row(mrp_verified=False)))

    def test_out_of_stock_is_out(self):
        self.assertFalse(sd.eligible(row(in_stock=False)))

    def test_other_stores_are_out(self):
        self.assertFalse(sd.eligible(row(store_id='jaiman')))


class Selection(unittest.TestCase):
    def test_was_is_the_store_regular_price_when_present(self):
        self.assertEqual(sd.was_price(row()), 6399)
        self.assertEqual(sd.was_price(row(compare_at_price_inr=None)), 6999)
        self.assertEqual(sd.was_price(row(compare_at_price_inr=3000)), 6999)  # below the price: fall back to MRP

    def test_biggest_rupee_saving_first_and_one_per_set(self):
        rows = [
            row(set_number='1', name='A', price_inr=1000, compare_at_price_inr=5000, lego_mrp_inr=5000),
            row(set_number='2', name='B', price_inr=1000, compare_at_price_inr=9000, lego_mrp_inr=9000),
            row(set_number='2', name='B', store_id='toycra', price_inr=900, compare_at_price_inr=9000, lego_mrp_inr=9000),
        ]
        out = sd.candidates(rows)
        self.assertEqual([i['set_number'] for i in out], ['2', '1'])
        self.assertEqual(out[0]['store_id'], 'toycra')  # the lower price for a set at both stores
        self.assertEqual(out[0]['saving_inr'], 8100)

    def test_post_key_and_pending_use_each_set_and_price_once(self):
        item = sd.candidates([row()])[0]
        self.assertEqual(sd.post_key(item), 'deal:31151:mybrickhouse:3519')
        self.assertEqual(sd.pending([item], {sd.post_key(item)}), [])
        self.assertEqual(sd.pending([item], set()), [item])

    def test_a_new_price_is_a_new_post(self):
        item = sd.candidates([row(price_inr=3400)])[0]
        self.assertNotEqual(sd.post_key(item), 'deal:31151:mybrickhouse:3519')


class Caption(unittest.TestCase):
    def test_caption_holds_facts_and_the_required_lines(self):
        item = sd.candidates([row()])[0]
        text = sd.caption([item])
        self.assertIn('31151 T. rex: LEGO.in Rs 3,519 (was Rs 6,399), save Rs 2,880.', text)
        self.assertNotIn('Toycra Rs', text)  # the other store's price is not re-read today, so not quoted
        self.assertIn("Check the final price on the store's site before you buy.", text)
        self.assertIn('Images: LEGO', text)
        self.assertIn('Fan account, not affiliated with the LEGO Group.', text)
        self.assertIn('#LEGO31151', text)

    def test_caption_not_listed_when_the_other_store_has_no_price(self):
        item = sd.candidates([row(other_price_inr=None)])[0]
        self.assertNotIn('not listed', sd.caption([item]))

    def test_caption_has_no_banned_words_outside_the_approved_credit_line(self):
        try:
            import post_prepared
        except Exception:  # noqa: BLE001  (publisher imports may need the runner's packages)
            self.skipTest('post_prepared not importable here')
        item = sd.candidates([row()])[0]
        # The caption must pass the real check (the approved credit sentence is the only exemption).
        post_prepared.check_copy(sd.caption([item]))
        text = sd.caption([item]).lower().replace(post_prepared.CREDIT_SENTENCE.lower(), '')
        for word in post_prepared.BANNED:
            self.assertNotIn(word, text)
        self.assertNotIn(' ist', text)
        self.assertNotIn('scraped', text)


class CatalogueReread(unittest.TestCase):
    """The checker's read: products.json pages (250 each), then the same stock rule per product."""

    def _opener(self, pages):
        calls = []
        class Opener:
            def __init__(self, handler):
                pass
            def open(self, req, timeout=None):
                calls.append(req.full_url)
                page = int(req.full_url.split('page=')[1])
                body = {'products': pages[page - 1] if page <= len(pages) else []}
                return io.BytesIO(json.dumps(body).encode('utf-8'))
        return (lambda handler: Opener(handler)), calls

    def test_reads_pages_like_the_checker_and_judges_the_set_product(self):
        item = sd.candidates([row()])[0]
        first = [{'handle': f'other-{i}', 'variants': []} for i in range(250)]
        second = [{'handle': 'creator-3in1-t-rex-31151', 'variants': [{'price': '3519.00', 'available': True}], 'images': []}]
        opener, calls = self._opener([first, second])
        with mock.patch.object(sd.time, 'sleep'):
            reread = sd.make_catalogue_reread(opener)
            out = reread(item)
        self.assertEqual(calls, ['https://lego.in/products.json?limit=250&page=1', 'https://lego.in/products.json?limit=250&page=2'])
        self.assertTrue(out['ok'])
        self.assertEqual(out['price_inr'], 3519)

    def test_a_handle_missing_from_the_catalogue_is_not_posted(self):
        item = sd.candidates([row()])[0]
        opener, _ = self._opener([[{'handle': 'other', 'variants': []}]])
        with mock.patch.object(sd.time, 'sleep'):
            out = sd.make_catalogue_reread(opener)(item)
        self.assertFalse(out['ok'])
        self.assertEqual(out['reason'], 'product not in catalogue')


class FreshReread(unittest.TestCase):
    def _opener(self, body=None, code=None):
        def fake_open(req, timeout=None):
            self.seen = req
            if code:
                import urllib.error
                raise urllib.error.HTTPError(req.full_url, code, 'refused', {}, None)
            return io.BytesIO(json.dumps(body).encode('utf-8'))
        class Opener:
            def __init__(self, handler):
                pass
            def open(self, req, timeout=None):
                return fake_open(req, timeout)
        return lambda handler: Opener(handler)

    def test_request_uses_the_checker_headers_and_the_product_handle(self):
        item = sd.candidates([row()])[0]
        body = {'product': {'variants': [{'price': '3519.00', 'available': True}], 'images': [{'src': 'https://x/a.jpg'}]}}
        with mock.patch.object(sd.time, 'sleep'):
            out = sd.fresh_reread(item, opener=self._opener(body))
        self.assertEqual(self.seen.full_url, 'https://lego.in/products/creator-3in1-t-rex-31151.json')
        self.assertEqual(self.seen.get_header('User-agent'), sd.USER_AGENT)
        self.assertEqual(self.seen.get_header('Accept-language'), 'en-IN')
        self.assertTrue(out['ok'])
        self.assertEqual(out['images'], ['https://x/a.jpg'])

    def test_a_changed_price_or_stock_is_held(self):
        item = sd.candidates([row()])[0]
        body = {'product': {'variants': [{'price': '3999.00', 'available': True}], 'images': []}}
        with mock.patch.object(sd.time, 'sleep'):
            out = sd.fresh_reread(item, opener=self._opener(body))
        self.assertFalse(out['ok'])
        self.assertIn('price changed', out['reason'])

    def test_the_cheapest_in_stock_variant_is_the_one_read(self):
        item = sd.candidates([row()])[0]
        body = {'product': {'variants': [
            {'price': '2999.00', 'available': False},   # cheaper but sold out: not the one read
            {'price': '3519.00', 'available': True},
            {'price': '3600.00', 'available': True},
        ], 'images': []}}
        with mock.patch.object(sd.time, 'sleep'):
            out = sd.fresh_reread(item, opener=self._opener(body))
        self.assertTrue(out['ok'])
        self.assertEqual(out['price_inr'], 3519)

    def test_no_in_stock_variant_is_out_of_stock(self):
        item = sd.candidates([row()])[0]
        body = {'product': {'variants': [{'price': '3519.00', 'available': False}], 'images': []}}
        with mock.patch.object(sd.time, 'sleep'):
            out = sd.fresh_reread(item, opener=self._opener(body))
        self.assertFalse(out['ok'])
        self.assertEqual(out['reason'], 'out of stock')

    def test_no_usable_stock_field_is_unknown_not_in_stock(self):
        item = sd.candidates([row()])[0]
        body = {'product': {'variants': [{'price': '3519.00'}, {'price': '3600.00', 'available': 'yes'}], 'images': []}}
        with mock.patch.object(sd.time, 'sleep'):
            out = sd.fresh_reread(item, opener=self._opener(body))
        self.assertFalse(out['ok'])
        self.assertEqual(out['reason'], 'stock unknown')

    def test_a_refusal_is_held_not_retried(self):
        item = sd.candidates([row()])[0]
        with mock.patch.object(sd.time, 'sleep'):
            out = sd.fresh_reread(item, opener=self._opener(code=429))
        self.assertFalse(out['ok'])
        self.assertEqual(out['reason'], 'HTTP 429')


class CaptionFacts(unittest.TestCase):
    def test_first_line_names_only_the_stores_in_the_batch(self):
        item = sd.candidates([row()])[0]  # LEGO.in only
        first = sd.caption([item]).split('\n')[0]
        self.assertEqual(first, 'Deal check: 1 LEGO set more than 30% off at LEGO.in.')
        self.assertNotIn('Toycra', first)

    def test_a_mixed_batch_names_both_stores(self):
        a = sd.candidates([row()])[0]
        b = dict(sd.candidates([row(set_number='10358', store_id='toycra', name='Soundwave', price_inr=13999, lego_mrp_inr=19999, product_url='https://toycra.com/products/x')])[0])
        first = sd.caption([a, b]).split('\n')[0]
        self.assertEqual(first, 'Deal check: 2 LEGO sets more than 30% off at LEGO.in and Toycra.')

    def test_no_price_alert_line_and_a_compare_line_instead(self):
        text = sd.caption([sd.candidates([row()])[0]])
        self.assertNotIn('Price alert', text)
        self.assertIn('Compare prices on bricksofindia.com', text)

    def test_en_dash_names_survive_the_caption(self):
        item = sd.candidates([row(name='Mario Kart \u2013 Toad\'s Garage')])[0]
        self.assertIn('Mario Kart \u2013 Toad', sd.caption([item]))


class CreditSentenceCheck(unittest.TestCase):
    """check_copy removes only the exact approved credit sentence before the banned-word check."""

    def setUp(self):
        try:
            import post_prepared
        except Exception:  # noqa: BLE001
            self.skipTest('post_prepared not importable here')
        self.pp = post_prepared

    def test_exact_sentence_passes(self):
        self.pp.check_copy('Deal check. ' + self.pp.CREDIT_SENTENCE)

    def test_one_word_changed_is_refused(self):
        bad = self.pp.CREDIT_SENTENCE.replace('not affiliated', 'not associated')
        with self.assertRaises(SystemExit):
            self.pp.check_copy(bad)
        bad2 = self.pp.CREDIT_SENTENCE.replace('Fan account', 'Fan accounts')
        with self.assertRaises(SystemExit):
            self.pp.check_copy(bad2)
        bad3 = self.pp.CREDIT_SENTENCE.rstrip('.')  # same words, punctuation changed
        with self.assertRaises(SystemExit):
            self.pp.check_copy(bad3)

    def test_affiliate_elsewhere_is_refused(self):
        with self.assertRaises(SystemExit):
            self.pp.check_copy('We are affiliated with a store. ' + self.pp.CREDIT_SENTENCE)
        with self.assertRaises(SystemExit):
            self.pp.check_copy('Affiliate link in bio.')


if __name__ == '__main__':
    unittest.main()
