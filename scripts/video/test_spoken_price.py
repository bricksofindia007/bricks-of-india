"""Spoken-price shortening (order 1984 item 2c, D-23). The voice text for a rupee amount is one word shorter than before,
and matches the price phrase the word budget counts. Pure string checks; no network.
"""
import unittest

import gates


class SpokenWholeRupees(unittest.TestCase):
    def test_1349_has_no_comma_and_no_and(self):
        self.assertEqual(gates.spoken_whole_rupees(1349), 'one thousand three hundred forty-nine')

    def test_1596(self):
        self.assertEqual(gates.spoken_whole_rupees(1596), 'one thousand five hundred ninety-six')

    def test_five_digit_amount(self):
        self.assertEqual(gates.spoken_whole_rupees(89999), 'eighty-nine thousand nine hundred ninety-nine')

    def test_round_thousand_unchanged(self):
        self.assertEqual(gates.spoken_whole_rupees(1000), 'one thousand')

    def test_under_a_thousand_keeps_its_own_words(self):
        self.assertEqual(gates.spoken_whole_rupees(250), 'two hundred fifty')


class NormalizeCurrencyForTts(unittest.TestCase):
    def test_whole_amount_in_a_sentence(self):
        out = gates.normalize_currency_for_tts('It costs ₹1,349 today.')
        self.assertEqual(out, 'It costs one thousand three hundred forty-nine rupees today.')

    def test_two_amounts(self):
        out = gates.normalize_currency_for_tts('Was ₹1,596, now ₹1,349.')
        self.assertIn('one thousand five hundred ninety-six rupees', out)
        self.assertIn('one thousand three hundred forty-nine rupees', out)

    def test_paise_form_keeps_its_currency_words(self):
        # The paise separator 'and' is kept: it is part of the currency form, not of the number.
        out = gates.normalize_currency_for_tts('Costs ₹1,596.50 in all.')
        self.assertEqual(out, 'Costs one thousand five hundred ninety-six rupees and fifty paise in all.')

    def test_no_amount_no_change(self):
        self.assertEqual(gates.normalize_currency_for_tts('Plain words only.'), 'Plain words only.')


if __name__ == '__main__':
    unittest.main()
