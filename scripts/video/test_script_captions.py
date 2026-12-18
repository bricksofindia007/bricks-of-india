"""Tests for script_captions.py: subtitles are the script's own words; the gate is exact (no network, no Whisper)."""
import unittest

import script_captions as sc

# Story 96 (The Endurance 10335): a script with a person's name and set numbers.
SCRIPT = ("Ernest Shackleton sailed the Endurance into the ice in 1914. "
          "The LEGO set 10335 and the Endurance 22899 both carry his story, 22,899 pieces in all.")

# Transcription of the same audio, with a mis-heard name and number. It must only be used for timing.
HEARD = [
    {'word': 'Ernest', 'start': 0.0, 'end': 0.4}, {'word': 'shackle', 'start': 0.4, 'end': 0.8},
    {'word': 'ton', 'start': 0.8, 'end': 1.0}, {'word': 'sailed', 'start': 1.0, 'end': 1.3},
    {'word': 'the', 'start': 1.3, 'end': 1.4}, {'word': 'endurance', 'start': 1.4, 'end': 1.9},
    {'word': 'into', 'start': 1.9, 'end': 2.1}, {'word': 'the', 'start': 2.1, 'end': 2.2},
    {'word': 'ice', 'start': 2.2, 'end': 2.5}, {'word': 'in', 'start': 2.5, 'end': 2.6},
    {'word': 'nineteen', 'start': 2.6, 'end': 3.1}, {'word': 'fourteen', 'start': 3.1, 'end': 3.6},
    {'word': 'the', 'start': 3.6, 'end': 3.7}, {'word': 'lego', 'start': 3.7, 'end': 4.0},
    {'word': 'set', 'start': 4.0, 'end': 4.2}, {'word': 'ten', 'start': 4.2, 'end': 4.5},
    {'word': 'thirty', 'start': 4.5, 'end': 4.9}, {'word': 'five', 'start': 4.9, 'end': 5.2},
    {'word': 'and', 'start': 5.2, 'end': 5.3}, {'word': 'the', 'start': 5.3, 'end': 5.4},
    {'word': 'endurance', 'start': 5.4, 'end': 5.9}, {'word': 'twenty', 'start': 5.9, 'end': 6.3},
    {'word': 'two', 'start': 6.3, 'end': 6.5}, {'word': 'thousand', 'start': 6.5, 'end': 6.9},
    {'word': 'nine', 'start': 6.9, 'end': 7.2}, {'word': 'hundred', 'start': 7.2, 'end': 7.5},
    {'word': 'ninety', 'start': 7.5, 'end': 7.9}, {'word': 'nine', 'start': 7.9, 'end': 8.2},
]


def screen_text(cards):
    return ' '.join(c['text'] for c in cards)


class CaptionText(unittest.TestCase):
    def test_the_subtitles_are_the_script_word_for_word_even_when_speech_is_misheard(self):
        cards = sc.caption_segments(SCRIPT, sc.timing_words(HEARD))
        self.assertEqual(screen_text(cards), SCRIPT)
        self.assertIn('Ernest Shackleton', screen_text(cards))
        self.assertNotIn('shackle ton', screen_text(cards))

    def test_set_numbers_and_the_name_are_kept_as_written(self):
        text = screen_text(sc.caption_segments(SCRIPT, sc.timing_words(HEARD)))
        for token in ('10335', '22,899', 'Shackleton', 'Endurance'):
            self.assertIn(token, text)

    def test_timing_comes_from_the_transcription_and_is_ordered(self):
        cards = sc.caption_segments(SCRIPT, sc.timing_words(HEARD))
        self.assertEqual(cards[0]['start'], 0.0)
        for a, b in zip(cards, cards[1:]):
            self.assertLessEqual(a['start'], b['start'])
            self.assertLessEqual(a['end'], b['start'] + 1e-9)
        self.assertLessEqual(cards[-1]['end'], HEARD[-1]['end'] + 1e-9)

    def test_cards_are_short_enough_to_read(self):
        for c in sc.caption_segments(SCRIPT, sc.timing_words(HEARD)):
            self.assertLessEqual(len(c['text'].split()), sc.MAX_CARD_WORDS)
            self.assertLessEqual(c['end'] - c['start'], sc.MAX_CARD_SECONDS + 1e-6)

    def test_an_empty_script_or_no_timing_is_refused(self):
        with self.assertRaises(ValueError):
            sc.caption_segments('   ', sc.timing_words(HEARD))
        with self.assertRaises(ValueError):
            sc.caption_segments(SCRIPT, [])


class ExactGate(unittest.TestCase):
    def test_passes_when_the_screen_matches_the_script(self):
        g = sc.gate_script_caption(SCRIPT, sc.caption_segments(SCRIPT, sc.timing_words(HEARD)))
        self.assertTrue(g.passed, g.reason)

    def test_fails_on_a_changed_name(self):
        cards = sc.caption_segments(SCRIPT, sc.timing_words(HEARD))
        cards[0]['text'] = cards[0]['text'].replace('Shackleton', 'Shackle ton')
        g = sc.gate_script_caption(SCRIPT, cards)
        self.assertFalse(g.passed)
        self.assertIn('differs from the script', g.reason)

    def test_fails_on_a_changed_number(self):
        cards = sc.caption_segments(SCRIPT, sc.timing_words(HEARD))
        for c in cards:
            c['text'] = c['text'].replace('10335', '10336')
        self.assertFalse(sc.gate_script_caption(SCRIPT, cards).passed)

    def test_fails_when_a_word_is_dropped(self):
        cards = sc.caption_segments(SCRIPT, sc.timing_words(HEARD))
        cards[0]['text'] = cards[0]['text'].replace('sailed ', '')
        self.assertFalse(sc.gate_script_caption(SCRIPT, cards).passed)

    def test_fails_when_there_is_no_text_on_screen(self):
        self.assertFalse(sc.gate_script_caption(SCRIPT, []).passed)

    def test_has_no_fuzzy_match_or_exception(self):
        cards = sc.caption_segments(SCRIPT, sc.timing_words(HEARD))
        cards[0]['text'] = cards[0]['text'].replace('Ernest', 'Ernst')  # close, but not the script
        self.assertFalse(sc.gate_script_caption(SCRIPT, cards).passed)


if __name__ == '__main__':
    unittest.main()
