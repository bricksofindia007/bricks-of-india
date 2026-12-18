import unittest

import social_reveal as r


class Reveal(unittest.TestCase):
    s = {'set_number': '11391', 'name': 'Clock Tower', 'pieces': 3264, 'us_price_usd': 249.99, 'date': 'January 4, 2027'}

    def test_caption_passes_the_copy_check_and_has_the_credit_sentence(self):
        from post_prepared import check_copy
        cap = r.reveal_caption(self.s)
        check_copy(cap)
        self.assertIn('Fan account, not affiliated with the LEGO Group.', cap)
        self.assertIn('Images: LEGO', cap)
        self.assertIn('Reveal only', cap)

    def test_flag_is_off_by_default(self):
        self.assertFalse(r.flag_on({}))
        self.assertTrue(r.flag_on({'REVEAL_POSTS_ENABLED': '1'}))


if __name__ == '__main__':
    unittest.main()
