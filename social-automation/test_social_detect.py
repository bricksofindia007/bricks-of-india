"""Tests for social_detect.py (no network): the coming-soon parse, the flag, and the once-only rule."""
import json
import unittest

import social_detect as sd


def page(products):
    cache = {}
    for code, name, pieces, usd, text in products:
        cache[f'ProductVariant:{code}v'] = {'__typename': 'ProductVariant', 'attributes': {
            'pieceCount': pieces, 'availabilityText': text, 'availabilityStatus': 'B_COMING_SOON_AT_DATE'},
            'price': {'formattedValue': usd, 'centAmount': int(usd * 100)}}
        cache[f'SingleVariantProduct:{code}'] = {'__typename': 'SingleVariantProduct', 'productCode': code, 'name': name,
            'pdpPath': f'/en-us/product/{code}', 'primaryImage': f'https://img.example/{code}.png',
            'variant': {'__ref': f'ProductVariant:{code}v'}}
    data = {'props': {'pageProps': {'apolloState': {'ROOT': {'list': cache}}}}}
    return ('<html><script id="__NEXT_DATA__" type="application/json">' + json.dumps(data) +
            '</script></html>')


class Parse(unittest.TestCase):
    def test_reads_the_pages_own_fields(self):
        html = page([('67006', 'The Marvel Skyline', 1261, 99.99, 'Coming soon on January 1, 2027')])
        out = sd.parse_coming_soon(html)
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]['set_number'], '67006')
        self.assertEqual(out[0]['pieces'], 1261)
        self.assertEqual(out[0]['us_price_usd'], 99.99)
        self.assertEqual(out[0]['availability'], 'Coming soon on January 1, 2027')
        self.assertEqual(out[0]['image_primary'], 'https://img.example/67006.png')

    def test_sorted_by_set_number(self):
        html = page([('75467', 'B', 1, 1.0, 'x'), ('11391', 'A', 1, 1.0, 'x')])
        self.assertEqual([x['set_number'] for x in sd.parse_coming_soon(html)], ['11391', '75467'])

    def test_a_page_without_data_is_an_error_not_an_empty_list(self):
        with self.assertRaises(ValueError):
            sd.parse_coming_soon('<html>blocked</html>')


class Flag(unittest.TestCase):
    def test_off_unless_exactly_one(self):
        self.assertFalse(sd.pipeline_enabled({}))
        self.assertFalse(sd.pipeline_enabled({'SOCIAL_PIPELINE_ENABLED': 'true'}))
        self.assertTrue(sd.pipeline_enabled({'SOCIAL_PIPELINE_ENABLED': '1'}))


class Once(unittest.TestCase):
    def test_a_drafted_set_is_not_drafted_again(self):
        current = [{'set_number': '67006'}, {'set_number': '11391'}]
        self.assertEqual([x['set_number'] for x in sd.new_sets(current, {'67006'})], ['11391'])


if __name__ == '__main__':
    unittest.main()
