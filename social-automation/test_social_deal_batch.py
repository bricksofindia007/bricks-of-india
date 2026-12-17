import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import social_deal_batch as b
import social_deals as sd


def row(set_number='31151', store='mybrickhouse', price=3519, mrp=7999, name='T-Rex'):
    return {'set_number': set_number, 'name': name, 'store_id': store, 'price_inr': price,
            'compare_at_price_inr': None, 'in_stock': True, 'mrp_verified': True, 'lego_mrp_inr': mrp,
            'product_url': f'https://lego.in/products/{set_number}', 'other_price_inr': None}


def png(path: Path, side: int):
    from PIL import Image
    Image.new('RGB', (side, side), (200, 30, 30)).save(path, 'JPEG')
    return path


class Opener:
    """Writes a real JPEG of the requested size for each image URL."""
    def __init__(self, sizes):
        self.sizes = sizes  # url -> side
    def __call__(self, handler):
        outer = self
        class O:
            def open(self, req, timeout=None):
                side = outer.sizes[req.full_url]
                from PIL import Image
                buf = io.BytesIO()
                Image.new('RGB', (side, side)).save(buf, 'JPEG')
                return io.BytesIO(buf.getvalue())
        return O()


class Batch(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.patch = mock.patch.object(b.time, 'sleep')
        self.patch.start()
    def tearDown(self):
        self.patch.stop()

    def test_flag_is_off_by_default(self):
        self.assertFalse(b.flag_on({}))
        self.assertFalse(b.flag_on({'DEAL_AUTOPOST_ENABLED': '0'}))
        self.assertTrue(b.flag_on({'DEAL_AUTOPOST_ENABLED': '1'}))

    def test_a_set_with_no_usable_stock_is_left_out_not_posted(self):
        rows = [row('31151')]
        reread = lambda item: {'ok': False, 'reason': 'stock unknown'}
        m, held = b.build_batch(rows, {'mybrickhouse'}, set(), self.tmp, reread=reread)
        self.assertEqual(m['items'], [])
        self.assertEqual(m['left_out'][0]['reason'], 'stock unknown')
        self.assertFalse(m['approved'])

    def test_any_other_failure_holds_the_whole_batch(self):
        rows = [row('31151'), row('10001', name='Other', price=3000)]
        def reread(item):
            if item['set_number'] == '10001':
                raise OSError('network')
            return {'ok': True, 'price_inr': 3519, 'images': ['https://cdn/a.jpg'], 'reason': None}
        with self.assertRaises(OSError):
            b.build_batch(rows, {'mybrickhouse'}, set(), self.tmp, reread=reread)
        # the CLI turns that into a held whole batch with nothing posted
        out = self.tmp / 'cli'
        rows_file = self.tmp / 'rows.json'
        rows_file.write_text(json.dumps(rows))
        def failing_reread(item):
            raise OSError('network')
        with mock.patch.object(b.sd, 'make_catalogue_reread', return_value=failing_reread):
            rc = b.main(['--rows', str(rows_file), '--stores', 'mybrickhouse', '--out', str(out), '--dry-run'])
        m = json.loads((out / 'manifest.json').read_text())
        self.assertEqual(rc, 0)
        self.assertTrue(m['held_whole_batch'])
        self.assertEqual(m['items'], [])

    def test_image_under_1080_is_replaced_by_a_bigger_one_or_dropped(self):
        rows = [row('31151')]
        urls = ['https://cdn/small.jpg', 'https://cdn/big.jpg']
        reread = lambda item: {'ok': True, 'price_inr': 3519, 'images': urls, 'reason': None}
        opener = Opener({urls[0]: 1000, urls[1]: 1200})
        m, _ = b.build_batch(rows, {'mybrickhouse'}, set(), self.tmp / 'a', reread=reread, image_opener=opener)
        self.assertEqual(m['items'][0]['image_short_side'], 1200)
        # only small images: the set is dropped and the batch says so
        opener2 = Opener({urls[0]: 1000, urls[1]: 900})
        m2, _ = b.build_batch(rows, {'mybrickhouse'}, set(), self.tmp / 'b', reread=reread, image_opener=opener2)
        self.assertEqual(m2['items'], [])
        self.assertEqual(m2['dropped'][0]['reason'], 'no image reaches 1080 px')

    def test_carousel_is_at_most_ten_and_already_posted_keys_are_skipped(self):
        rows = [row(str(30000 + i), price=3000 + i) for i in range(12)]
        urls = ['https://cdn/ok.jpg']
        reread = lambda item: {'ok': True, 'price_inr': item['price_inr'], 'images': urls, 'reason': None}
        opener = Opener({urls[0]: 1500})
        m, _ = b.build_batch(rows, {'mybrickhouse'}, set(), self.tmp / 'c', reread=reread, image_opener=opener)
        self.assertEqual(len(m['items']), 10)
        used = {sd.post_key(sd.candidates(rows)[0])}
        m2, _ = b.build_batch(rows, {'mybrickhouse'}, used, self.tmp / 'd', reread=reread, image_opener=opener)
        self.assertNotIn(sd.candidates(rows)[0]['set_number'], [i['set'] for i in m2['items']])

    def test_a_caption_that_fails_the_copy_check_holds_the_batch(self):
        rows = [row('31151')]
        urls = ['https://cdn/big.jpg']
        reread = lambda item: {'ok': True, 'price_inr': 3519, 'images': urls, 'reason': None}
        opener = Opener({urls[0]: 1500})
        with mock.patch.object(b.sd, 'caption', return_value='Great deal, everything under 30%.'):
            with self.assertRaises(SystemExit):
                b.build_batch(rows, {'mybrickhouse'}, set(), self.tmp / 'e', reread=reread, image_opener=opener)

    def test_cached_original_is_used_and_no_image_is_fetched(self):
        rows = [row('31151')]
        cached = png(self.tmp / 'cached.jpg', 1500)
        def no_fetch(url, *a, **k):
            raise AssertionError('no image request may be made')
        reread = lambda item: {'ok': True, 'price_inr': 3519, 'images': ['https://cdn/x.jpg'], 'reason': None}
        m, _ = b.build_batch(rows, {'mybrickhouse'}, set(), self.tmp / 'f', reread=reread,
                             image_opener=no_fetch, local_images={'31151': str(cached)})
        self.assertEqual(m['items'][0]['image_short_side'], 1500)
        m2, _ = b.build_batch(rows, {'mybrickhouse'}, set(), self.tmp / 'g', reread=reread,
                              image_opener=no_fetch, local_images={})
        self.assertEqual(m2['items'], [])
        self.assertEqual(m2['dropped'][0]['reason'], 'no image reaches 1080 px')

    def test_dry_run_posts_nothing(self):
        rows_file = self.tmp / 'rows.json'
        rows_file.write_text(json.dumps([]))
        out = self.tmp / 'empty'
        rc = b.main(['--rows', str(rows_file), '--stores', 'mybrickhouse', '--out', str(out), '--dry-run'])
        m = json.loads((out / 'manifest.json').read_text())
        self.assertEqual(rc, 0)
        self.assertFalse(m['approved'])
        self.assertEqual(m['mode'], 'dry-run')

    def test_without_dry_run_flag_the_tool_refuses(self):
        with self.assertRaises(SystemExit):
            b.main(['--rows', 'x.json', '--out', 'y'])


if __name__ == '__main__':
    unittest.main()
