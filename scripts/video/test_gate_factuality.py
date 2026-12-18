"""G5 factuality (story 99, 17 Dec): set numbers and piece counts are checked against the catalogue."""
import unittest

import gates

CATALOGUE = {'21067': {'pieces': 3745}, '10335': {'pieces': 1244}, '22899': {'pieces': 1006}}


def lookup(num):
    return CATALOGUE.get(num)


def check(text):
    return gates.gate_factuality(text, None, lookup)


class VideosOwnSet(unittest.TestCase):
    """When the task's set is given (pieces), its own count is accepted even with no set number in the script."""

    def test_the_videos_own_count_passes_without_a_set_number(self):
        self.assertTrue(gates.gate_factuality("This 3,745 piece Tower Bridge is a great build.", 3745, lookup).passed)

    def test_a_different_count_fails_against_the_videos_set(self):
        r = gates.gate_factuality("This 4,287 piece Tower Bridge is a great build.", 3745, lookup)
        self.assertFalse(r.passed)
        self.assertIn('4287', r.reason)


class StoryNinetyNine(unittest.TestCase):
    def test_wrong_piece_count_fails(self):
        r = check("Tower Bridge, 21067, is a 4,287 piece build.")
        self.assertFalse(r.passed)
        self.assertIn('4287', r.reason)

    def test_correct_piece_count_passes(self):
        self.assertTrue(check("Tower Bridge, 21067, is a 3,745 piece build.").passed)

    def test_no_set_number_and_no_piece_count_passes(self):
        self.assertTrue(check("Tower Bridge is a great build for a rainy afternoon.").passed)


class Coverage(unittest.TestCase):
    def test_set_number_in_any_context_is_identified(self):
        self.assertFalse(check("Tower Bridge (21067) has 4,287 pieces.").passed)
        self.assertFalse(check("Tower Bridge 21067 is a 4,287 piece build.").passed)

    def test_piece_count_with_no_identified_set_fails(self):
        r = check("This build has 4,287 pieces.")
        self.assertFalse(r.passed)
        self.assertIn('names no catalogue set', r.reason)

    def test_pcs_parts_and_bricks_are_counts(self):
        self.assertFalse(check("Tower Bridge, 21067, has 4,287 pcs.").passed)
        self.assertFalse(check("Tower Bridge, 21067, has 4,287 parts.").passed)
        self.assertFalse(check("Tower Bridge, 21067, has 4,287 bricks.").passed)
        self.assertTrue(check("Tower Bridge, 21067, has 3,745 bricks.").passed)

    def test_a_count_is_not_read_as_a_set_number(self):
        # 3745 is a piece count here, not set 3745 (it is not in the catalogue, and it matches set 21067)
        self.assertTrue(check("The 3745 pieces are fun. Set 21067.").passed)

    def test_a_price_is_not_a_set_number(self):
        # 22899 is a catalogue set number, but here it is a price: no set is named, so a count fails
        self.assertFalse(check("This build has 1,006 pieces, now ₹22899.").passed)

    def test_years_and_other_numbers_do_not_fail(self):
        self.assertTrue(check("Released in 2026, Tower Bridge, 21067, is a 3,745 piece build.").passed)

    def test_a_structural_unknown_set_still_fails(self):
        self.assertFalse(check("Set 99999 is a fine build.").passed)


if __name__ == '__main__':
    unittest.main()
