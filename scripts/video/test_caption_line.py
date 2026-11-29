"""The price-check caption line (release 4, design section 4, option a): words added only.

Shows the caption before and after for a sample: the only difference is the one added line. A missing or unusable
number adds nothing, so a caption never carries 'v/None' or raises on a missing key.
"""
import importlib.util
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent


def _load(name: str, file: str):
    spec = importlib.util.spec_from_file_location(name, HERE / file)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


SAMPLE = 'The Lion Knights castle is back at 4,514 pieces, with 22 minifigs.'
LINE = 'Price check for this set: bricksofindia.com/'
FOOTER = (
    '📍 Bricks of India — India\'s LEGO price tracker\n'
    '🔗 bricksofindia.com\n\n'
    '#LEGO #LEGOIndia #LEGOSets #BricksofIndia '
)
UNUSABLE = [None, 0, -1, '88', '', True, False, 2.5, [88]]


class CaptionLine(unittest.TestCase):
    def setUp(self):
        self.vid = _load('publish_vid', 'publish.py')
        self.qp = _load('publish_qp', 'publish_quiet_panic.py')

    def test_no_link_is_the_unchanged_caption(self):
        self.assertEqual(
            self.vid.build_ig_caption(SAMPLE),
            SAMPLE + '\n\n' + FOOTER + '#Reels',
        )
        self.assertEqual(
            self.qp.build_ig_caption(SAMPLE),
            SAMPLE + '\n\n' + FOOTER + '#QuietPanic #Reels',
        )

    def test_vid_p4_before_and_after(self):
        before = self.vid.build_ig_caption(SAMPLE)
        after = self.vid.build_ig_caption(SAMPLE, 'v/88')
        self.assertNotIn(LINE, before)
        self.assertIn(LINE + 'v/88', after)
        self.assertEqual(after.replace(LINE + 'v/88\n\n', ''), before)

    def test_quiet_panic_before_and_after(self):
        before = self.qp.build_ig_caption(SAMPLE)
        after = self.qp.build_ig_caption(SAMPLE, 'q/12')
        self.assertIn(LINE + 'q/12', after)
        self.assertEqual(after.replace(LINE + 'q/12\n\n', ''), before)

    def test_line_sits_between_script_and_footer(self):
        after = self.vid.build_ig_caption(SAMPLE, 'v/88')
        self.assertLess(after.index(SAMPLE), after.index(LINE))
        self.assertLess(after.index(LINE), after.index('📍'))


class ShortLinkForIsStrict(unittest.TestCase):
    def setUp(self):
        self.vid = _load('publish_vid', 'publish.py')
        self.qp = _load('publish_qp', 'publish_quiet_panic.py')

    def test_positive_integers_give_the_link(self):
        self.assertEqual(self.vid.short_link_for('v', 88), 'v/88')
        self.assertEqual(self.qp.short_link_for('q', 1), 'q/1')

    def test_none_zero_negative_string_bool_float_and_list_give_none(self):
        for mod in (self.vid, self.qp):
            for value in UNUSABLE:
                self.assertIsNone(mod.short_link_for('x', value), repr(value))


class CallersLeaveTheCaptionUnchangedWithoutANumber(unittest.TestCase):
    """Both pipelines' caption helpers, called the way the publish functions call them."""

    def setUp(self):
        self.vid = _load('publish_vid', 'publish.py')
        self.qp = _load('publish_qp', 'publish_quiet_panic.py')

    def assert_unchanged(self, text):
        self.assertNotIn('None', text)
        self.assertNotIn('/None', text)
        self.assertNotIn(LINE, text)

    def test_vid_p4_none_number_is_unchanged(self):
        post = {'script': SAMPLE, 'story_number': None}
        self.assertEqual(self.vid.caption_for_video_post(post), self.vid.build_ig_caption(SAMPLE))
        self.assert_unchanged(self.vid.caption_for_video_post(post))

    def test_vid_p4_missing_key_is_unchanged_and_does_not_raise(self):
        post = {'script': SAMPLE}
        self.assertEqual(self.vid.caption_for_video_post(post), self.vid.build_ig_caption(SAMPLE))
        self.assert_unchanged(self.vid.caption_for_video_post(post))

    def test_vid_p4_valid_number_adds_the_line(self):
        post = {'script': SAMPLE, 'story_number': 88}
        self.assertIn(LINE + 'v/88', self.vid.caption_for_video_post(post))

    def test_quiet_panic_none_number_is_unchanged(self):
        post = {'script': SAMPLE, 'sequence_number': None}
        self.assertEqual(self.qp.caption_for_quiet_panic_post(post), self.qp.build_ig_caption(SAMPLE))
        self.assert_unchanged(self.qp.caption_for_quiet_panic_post(post))

    def test_quiet_panic_missing_key_is_unchanged_and_does_not_raise(self):
        post = {'script': SAMPLE}
        self.assertEqual(self.qp.caption_for_quiet_panic_post(post), self.qp.build_ig_caption(SAMPLE))
        self.assert_unchanged(self.qp.caption_for_quiet_panic_post(post))

    def test_quiet_panic_valid_number_adds_the_line(self):
        post = {'script': SAMPLE, 'sequence_number': 12}
        self.assertIn(LINE + 'q/12', self.qp.caption_for_quiet_panic_post(post))


if __name__ == '__main__':
    unittest.main()
