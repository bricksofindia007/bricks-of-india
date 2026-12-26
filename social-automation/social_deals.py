"""
social_deals.py: deal selection, captions and the fresh re-read for the automatic deal post
(spec: docs/specs/social-content-spec.md, Formats 3; decision D-2026-12-16-07).

Pure functions here; the only network call is fresh_reread(), which uses the same request rules as the
price checker (scripts/lib/retailer-fetch.mjs): the same User-Agent and Accept-Language, no redirects
followed, and at least 400 ms between requests.

Rules
- A candidate is a store_prices row at LEGO.in ('mybrickhouse') or Toycra ('toycra') whose price is more
  than 30 percent below the set's MRP (sets.lego_mrp_inr), in stock, and whose MRP is verified.
- 'was' is the store's own regular price (compare_at_price_inr) when it is at least the price, else the MRP.
- 'saving' is was minus price, in rupees. One post holds up to 10 sets, biggest saving first.
- Each set and price is used once: the key is set:store:price.
- Any set whose fresh re-read fails, or whose price or stock differ, is held for the owner and not posted.
"""
import json
import time
import urllib.request
import urllib.error

STORE_NAMES = {'mybrickhouse': 'LEGO.in', 'toycra': 'Toycra'}
STORE_DOMAINS = {'mybrickhouse': 'lego.in', 'toycra': 'toycra.com'}
import sys as _sys_sd
import os as _os_sd
_sys_sd.path.insert(0, _os_sd.path.dirname(_os_sd.path.abspath(__file__)))
from private_values import load_number as _load_number_sd  # noqa: E402
THRESHOLD = _load_number_sd('BOI_DEAL_THRESHOLD_PATH', 0.30, 0.0, 1.0)  # more than 30 percent below MRP
MAX_PER_POST = 10
REREAD_GAP_S = 0.4        # the price checker pauses 400 ms between requests
USER_AGENT = 'BricksOfIndia/1.0 (+https://bricksofindia.com)'


def eligible(row: dict) -> bool:
    mrp = row.get('lego_mrp_inr')
    price = row.get('price_inr')
    if row.get('store_id') not in STORE_NAMES or not mrp or not price:
        return False
    if not row.get('mrp_verified') or not row.get('in_stock'):
        return False
    return float(price) < (1 - THRESHOLD) * float(mrp)


def was_price(row: dict) -> int:
    price = float(row['price_inr'])
    compare = row.get('compare_at_price_inr')
    if compare is not None and float(compare) >= price:
        return int(compare)
    return int(row['lego_mrp_inr'])


def candidates(rows: list) -> list:
    """Eligible rows, one per set (the lower price when a set is at both stores), biggest saving first."""
    best = {}
    for r in rows:
        if not eligible(r):
            continue
        price = float(r['price_inr'])
        was = was_price(r)
        item = {
            'set_number': r['set_number'], 'name': r['name'], 'store_id': r['store_id'],
            'store': STORE_NAMES[r['store_id']], 'price_inr': int(price), 'was_inr': was,
            'saving_inr': int(was - price), 'mrp_inr': int(r['lego_mrp_inr']),
            'other_store': None, 'other_price_inr': None, 'product_url': r.get('product_url'),
        }
        if r.get('other_price_inr') is not None:
            item['other_price_inr'] = int(float(r['other_price_inr']))
            item['other_store'] = STORE_NAMES['toycra' if r['store_id'] == 'mybrickhouse' else 'mybrickhouse']
        cur = best.get(item['set_number'])
        if cur is None or item['price_inr'] < cur['price_inr']:
            best[item['set_number']] = item
    return sorted(best.values(), key=lambda x: (-x['saving_inr'], x['set_number']))


def post_key(item: dict) -> str:
    return f"deal:{item['set_number']}:{item['store_id']}:{item['price_inr']}"


def pending(items: list, used: set) -> list:
    """Drop what was already drafted or posted, so each set and price is used once."""
    return [i for i in items if post_key(i) not in used]


def caption(items: list) -> str:
    """Caption for one deal post. Facts only; the store's final price is the one on its site."""
    n = len(items)
    stores = []
    for i in items:  # only the stores that are in this batch, in the order they first appear
        if i['store'] not in stores:
            stores.append(i['store'])
    where = ' and '.join(stores)
    lines = [f"Deal check: {n} LEGO set{'s' if n != 1 else ''} more than 30% off at {where}." if stores else "Deal check."]
    for i in items:
        # Only the price read today is stated. The other store's price is from the last scrape, so it is not quoted.
        lines.append(f"{i['set_number']} {i['name']}: {i['store']} Rs {i['price_inr']:,} (was Rs {i['was_inr']:,}), "
                     f"save Rs {i['saving_inr']:,}.")
    lines.append("Check the final price on the store's site before you buy.")
    lines.append("Compare prices on bricksofindia.com")  # no price-alert feature is live (checked 17 Dec)
    lines.append("Images: LEGO")
    lines.append("Fan account, not affiliated with the LEGO Group.")
    tags = ' '.join(f"#LEGO{i['set_number']}" for i in items)
    lines.append(tags + ' #LEGOIndia #LEGODeals')
    return '\n'.join(lines)


def reread_url(item: dict) -> str:
    """The product's own data request: the handle from the stored product URL, the same host the checker uses."""
    handle = item['product_url'].rstrip('/').split('/products/')[-1].split('?')[0]
    return f"https://{STORE_DOMAINS[item['store_id']]}/products/{handle}.json"


def fresh_reread(item: dict, opener=urllib.request.build_opener) -> dict:
    """One request for this set's product. Returns {'ok': bool, 'price_inr', 'in_stock', 'images', 'reason'}.

    A redirect, an HTTP error or a read that does not match is a failure: the set is held, not posted.
    """
    class _NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None

    req = urllib.request.Request(reread_url(item), headers={
        'User-Agent': USER_AGENT, 'Accept': 'application/json',
        'Accept-Language': 'en-IN' })
    try:
        with opener(_NoRedirect()).open(req, timeout=30) as res:
            data = json.loads(res.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        return {'ok': False, 'reason': f'HTTP {e.code}'}
    except Exception as e:  # noqa: BLE001
        return {'ok': False, 'reason': type(e).__name__}
    finally:
        time.sleep(REREAD_GAP_S)
    return judge_product(item, data.get('product') or {})


def judge_product(item: dict, p: dict) -> dict:
    """The price checker's stock rule on one product (scripts/lib/retailer-fetch.mjs parseProduct)."""
    variants = p.get('variants') or []
    if not variants:
        return {'ok': False, 'reason': 'no variants'}
    # The price checker's rule (parseProduct): the cheapest in-stock variant; in stock only if one exists.
    # G14: a variant with no usable stock field (not a JSON boolean) is unknown, never counted in stock.
    if not any(isinstance(v.get('available'), bool) for v in variants):
        return {'ok': False, 'reason': 'stock unknown'}
    in_stock_variants = sorted((v for v in variants if v.get('available') is True), key=lambda v: float(v['price']))
    in_stock = bool(in_stock_variants)
    chosen = in_stock_variants[0] if in_stock else sorted(variants, key=lambda v: float(v['price']))[0]
    price = int(round(float(chosen['price'])))
    images = [im['src'] for im in (p.get('images') or []) if im.get('src')]
    reason = None
    if not in_stock:
        reason = 'out of stock'
    elif price != item['price_inr']:
        reason = f"price changed: {item['price_inr']} -> {price}"
    return {'ok': reason is None, 'price_inr': price, 'in_stock': in_stock, 'images': images, 'reason': reason}


def _catalogue_get(domain: str, page: int, opener) -> list:
    """One page of the store's products.json, as the price checker reads it (250 per page, no redirects)."""
    class _NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None
    req = urllib.request.Request(f"https://{domain}/products.json?limit=250&page={page}", headers={
        'User-Agent': USER_AGENT, 'Accept': 'application/json', 'Accept-Language': 'en-IN'})
    try:
        with opener(_NoRedirect()).open(req, timeout=30) as res:
            return json.loads(res.read().decode('utf-8')).get('products') or []
    finally:
        time.sleep(REREAD_GAP_S)


def make_catalogue_reread(opener=urllib.request.build_opener, max_pages: int = 20):
    """Returns reread(item): the store's catalogue is read once per store, then each set is judged on its product.

    A failed page raises (the caller holds the batch). A set whose handle is not in the catalogue is not posted.
    """
    cache = {}
    def reread(item: dict) -> dict:
        domain = STORE_DOMAINS[item['store_id']]
        if domain not in cache:
            products, page = [], 1
            while page <= max_pages:
                batch = _catalogue_get(domain, page, opener)
                products += batch
                if len(batch) < 250:
                    break
                page += 1
            cache[domain] = {p.get('handle'): p for p in products}
        handle = reread_url(item).rsplit('/products/', 1)[1][:-len('.json')]
        p = cache[domain].get(handle)
        if p is None:
            return {'ok': False, 'reason': 'product not in catalogue'}
        return judge_product(item, p)
    return reread
