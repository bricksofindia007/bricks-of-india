"""
social_deal_batch.py: build the automatic deal batch (D-2026-12-16-07), behind a flag that stays off.

One batch per price check: sets more than 30% below MRP at LEGO.in (mybrickhouse) and Toycra,
each re-read fresh (social_deals.fresh_reread, the price checker's rules), up to 10 images,
one Instagram carousel, one Reel and one YouTube Short. One post per set and price.

Safety rules:
- A set whose re-read says stock unknown, out of stock or a changed price is left out (G14).
- Any other failure (network error, HTTP error, bad image) holds the WHOLE batch: nothing is posted.
- Images under 1080 px on the short side are replaced by another image of the same product that
  reaches 1080 px; if none does, the set is dropped from the batch.
- This module has no posting path. `--dry-run` writes manifest, images and captions and posts nothing.
  A live post needs the flag (DEAL_AUTOPOST_ENABLED=1), an owner-approved manifest ("approved": true),
  and a publish step that is not part of this file.

  python social_deal_batch.py --rows rows.json --stores mybrickhouse --out DIR --dry-run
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
SAFE_LEFT_OUT = {'stock unknown', 'out of stock'}


def flag_on(env=None) -> bool:
    env = os.environ if env is None else env
    return env.get('DEAL_AUTOPOST_ENABLED') == '1'


def short_side(path: Path) -> int:
    from PIL import Image
    with Image.open(path) as im:
        return min(im.size)


def fetch_image(url: str, dest: Path, opener=urllib.request.build_opener) -> Path:
    """Downloads an image from the product's own CDN. No redirects, the checker's User-Agent."""
    class _NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None
    req = urllib.request.Request(url, headers={'User-Agent': sd.USER_AGENT, 'Accept': 'image/*'})
    with opener(_NoRedirect()).open(req, timeout=30) as res:
        dest.write_bytes(res.read())
    time.sleep(sd.REREAD_GAP_S)
    return dest


def big_enough_image(item: dict, urls: list, out_dir: Path, opener=urllib.request.build_opener):
    """First image of this product that reaches the minimum short side; None if none does."""
    for i, url in enumerate(urls[:4]):
        dest = out_dir / f"{item['set_number']}-{i + 1}.jpg"
        fetch_image(url, dest, opener)
        if short_side(dest) >= MIN_SHORT_SIDE:
            return {'path': str(dest), 'url': url, 'short_side': short_side(dest)}
    return None


def build_batch(rows: list, store_ids: set, used: set, out_dir: Path, reread=None,
                image_opener=urllib.request.build_opener, local_images: dict | None = None):
    """Returns (manifest, held) for one check. Raises on any failure that holds the whole batch."""
    out_dir.mkdir(parents=True, exist_ok=True)
    if reread is None:  # the checker's read: each store's products.json, once per batch
        reread = sd.make_catalogue_reread(image_opener)
    cands = sd.candidates([r for r in rows if r['store_id'] in store_ids])
    cands = sd.pending(cands, used)
    items, left_out, dropped = [], [], []
    for c in cands:
        if len(items) >= sd.MAX_PER_POST:
            break
        res = reread(c)                      # an HTTP/network failure raises: the batch is held
        if not res['ok']:
            reason = res.get('reason') or 'unknown'
            if reason in SAFE_LEFT_OUT or reason.startswith('price changed'):
                left_out.append({'set': c['set_number'], 'store': c['store'], 'reason': reason})
                continue
            raise RuntimeError(f"re-read failed for set {c['set_number']}: {reason}")
        if local_images is not None:  # dry run from cached originals: no image request is made
            src = local_images.get(c['set_number'])
            img = None
            if src is not None and short_side(Path(src)) >= MIN_SHORT_SIDE:
                img = {'path': str(src), 'url': None, 'short_side': short_side(Path(src))}
        else:
            img = big_enough_image(c, res['images'], out_dir, image_opener)
        if img is None:
            dropped.append({'set': c['set_number'], 'reason': 'no image reaches 1080 px'})
            continue
        items.append({**c, 'fresh_price_inr': res['price_inr'], 'image': img})
    manifest = {
        'approved': False,
        'stores': sorted(store_ids),
        'carousel': [i['set_number'] for i in items],
        'items': [{'set': i['set_number'], 'name': i['name'], 'store': i['store'], 'price_inr': i['fresh_price_inr'],
                   'was_inr': i['was_inr'], 'saving_inr': i['saving_inr'], 'post_key': sd.post_key(i),
                   'image': i['image']['path'], 'image_short_side': i['image']['short_side']} for i in items],
        'left_out': left_out,
        'dropped': dropped,
        'video': {'reel': 'not rendered (dry run)', 'short': 'not rendered (dry run)'},
        'caption': sd.caption(items) if items else '',
    }
    if items:
        from post_prepared import check_copy  # the banned-word check; a refusal holds the batch
        check_copy(manifest['caption'])
    return manifest, left_out + dropped


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--rows', required=True, help='JSON list of store_prices rows (read-only query output)')
    ap.add_argument('--stores', default='mybrickhouse,toycra')
    ap.add_argument('--out', required=True)
    ap.add_argument('--dry-run', action='store_true', required=True,
                    help='required: this build only writes the manifest, images and captions')
    args = ap.parse_args(argv)
    rows = json.loads(Path(args.rows).read_text(encoding='utf-8'))
    out = Path(args.out)
    try:
        manifest, held = build_batch(rows, set(args.stores.split(',')), used=set(), out_dir=out / 'images')
    except Exception as e:  # noqa: BLE001  any failure holds the whole batch
        manifest = {'approved': False, 'items': [], 'held_whole_batch': True, 'error': str(e)}
        held = [{'reason': str(e)}]
    manifest['flag'] = 'on' if flag_on() else 'off'
    manifest['mode'] = 'dry-run'
    out.mkdir(parents=True, exist_ok=True)
    (out / 'manifest.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding='utf-8')
    (out / 'caption.txt').write_text(manifest.get('caption', ''), encoding='utf-8')
    print(f"items {len(manifest['items'])}, held or left out {len(held)}, batch held: {manifest.get('held_whole_batch', False)}")
    print('posted: nothing (dry run)')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
