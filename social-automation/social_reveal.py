"""
social_reveal.py: January reveal posts (T2, F-N31). Dry run only; flag off; nothing is posted.

Input: the coming-soon list (sets, names, pieces, US price, date, official image URL).
Output per set: the official image (full screen, must reach 1080 px on the short side), a caption
that passes post_prepared.check_copy, and a manifest entry with "approved": false.
Owner approval is required before any post; this module has no posting path.

  python social_reveal.py --list coming-soon.json --out DIR --dry-run
"""
import argparse
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import social_deals as sd  # noqa: E402

MIN_SHORT_SIDE = 1080
CREDIT = 'Fan account, not affiliated with the LEGO Group.'  # the approved credit sentence


def flag_on(env=None) -> bool:
    env = os.environ if env is None else env
    return env.get('REVEAL_POSTS_ENABLED') == '1'


def reveal_caption(s: dict) -> str:
    price = f"US${s['us_price_usd']:,.2f}"
    lines = [
        f"Coming soon: LEGO {s['set_number']} {s['name']}, {s['pieces']:,} pieces, {price} on lego.com (US), {s['date']}.",
        "Reveal only: not on sale in India yet. We will post the price check when it is.",
        "Images: LEGO",
        CREDIT,
        f"#LEGO{s['set_number']} #LEGOComingSoon #LEGOIndia",
    ]
    return '\n'.join(lines)


def fetch_image(url: str, dest: Path, opener=urllib.request.build_opener) -> Path:
    class _NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None
    req = urllib.request.Request(url, headers={'User-Agent': sd.USER_AGENT, 'Accept': 'image/*'})
    with opener(_NoRedirect()).open(req, timeout=30) as res:
        dest.write_bytes(res.read())
    time.sleep(sd.REREAD_GAP_S)
    return dest


def build(sets: list, out: Path, opener=urllib.request.build_opener) -> dict:
    from PIL import Image
    from post_prepared import check_copy
    img_dir = out / 'images'
    img_dir.mkdir(parents=True, exist_ok=True)
    entries, dropped = [], []
    for s in sets:
        dest = img_dir / f"{s['set_number']}.png"
        try:
            fetch_image(s['image_primary'], dest, opener)
        except Exception as e:  # noqa: BLE001  a set whose image cannot be read is dropped, not posted
            dropped.append({'set': s['set_number'], 'reason': f'image not readable: {type(e).__name__} {getattr(e, "code", "")}'.strip()})
            continue
        with Image.open(dest) as im:
            side = min(im.size)
        if side < MIN_SHORT_SIDE:
            dropped.append({'set': s['set_number'], 'reason': f'image {side} px, under 1080 px'})
            continue
        cap = reveal_caption(s)
        check_copy(cap)  # refuses the caption if it fails the copy rules
        entries.append({'set': s['set_number'], 'name': s['name'], 'date': s['date'],
                        'image': str(dest), 'image_short_side': side, 'caption': cap,
                        'approved': False})
    return {'mode': 'dry-run', 'approved': False, 'flag': 'on' if flag_on() else 'off',
            'entries': entries, 'dropped': dropped}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--list', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--dry-run', action='store_true', required=True)
    args = ap.parse_args(argv)
    sets = json.loads(Path(args.list).read_text(encoding='utf-8'))
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    manifest = build(sets, out)
    (out / 'manifest.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding='utf-8')
    print(f"entries {len(manifest['entries'])}, dropped {len(manifest['dropped'])}; posted: nothing (dry run)")
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
