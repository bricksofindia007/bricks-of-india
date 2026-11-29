"""The price-check caption line (release 4, design section 4, option a): words added only.

Shows the caption before and after for a sample: the only difference is the one added line.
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


if __name__ == '__main__':
    unittest.main()
