"""Caption link (order 1984 item 2f, D-06): the VID-P4 and Quiet Panic captions carry the full site address.

Words are added only: each caption keeps every line it had, and the new line is the full address directly under
the existing domain line. Pure string checks; no network.
"""
import sys
import types
import unittest

# publish_quiet_panic and publish import supabase-era helpers lazily; stub quota and supabase so the imports are safe here.
_quota = types.ModuleType('quota')
_quota.guard_upload = lambda *a, **k: None
_quota.QuotaBlockedError = type('QuotaBlockedError', (Exception,), {})
sys.modules.setdefault('quota', _quota)

# publish_quiet_panic imports supabase at module level; the cadence job does not install it, so stub it here.
_supabase = types.ModuleType('supabase')
_supabase.create_client = lambda *a, **k: None
sys.modules.setdefault('supabase', _supabase)

import publish  # noqa: E402
import publish_quiet_panic  # noqa: E402

SCRIPT = 'One tiny set. One big surprise.'
LINK = 'https://bricksofindia.com/'


class CaptionLinkTests(unittest.TestCase):
    def test_vid_p4_instagram_caption_has_the_full_address(self):
        caption = publish.build_ig_caption(SCRIPT)
        self.assertIn(LINK, caption)
        self.assertIn('bricksofindia.com\n' + LINK, caption)

    def test_vid_p4_youtube_description_has_the_full_address(self):
        desc = publish.build_yt_metadata('Test Set', '12345', SCRIPT)['description']
        self.assertIn(LINK, desc)

    def test_quiet_panic_instagram_caption_has_the_full_address(self):
        caption = publish_quiet_panic.build_ig_caption(SCRIPT)
        self.assertIn(LINK, caption)

    def test_quiet_panic_youtube_description_has_the_full_address(self):
        desc = publish_quiet_panic.build_yt_metadata('Test Set', '12345', SCRIPT)['description']
        self.assertIn(LINK, desc)

    def test_existing_words_are_kept_and_hashtags_unchanged(self):
        # Words are added only: the script, the domain line and the hashtag line are all still there, in order.
        for caption, tags in (
            (publish.build_ig_caption(SCRIPT), '#LEGO #LEGOIndia #LEGOSets #BricksofIndia #Reels'),
            (publish_quiet_panic.build_ig_caption(SCRIPT), '#LEGO #LEGOIndia #LEGOSets #BricksofIndia #QuietPanic #Reels'),
        ):
            self.assertTrue(caption.startswith(SCRIPT + '\n\n'))
            self.assertIn('bricksofindia.com\n', caption)
            self.assertTrue(caption.endswith(tags))


if __name__ == '__main__':
    unittest.main()
