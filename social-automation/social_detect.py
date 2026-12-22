"""
social_detect.py: new-set detection for the reveal posts (spec: docs/specs/social-content-spec.md, Process 4;
Formats 1). Switched off by SOCIAL_PIPELINE_ENABLED: nothing is detected or drafted unless that is exactly "1".

Source: the lego.com (US) coming-soon page. Its product data is in the page's __NEXT_DATA__ JSON as a
normalised cache: product records point at a variant record, which holds the price, piece count and
availability text. Only what the page shows is read; no field is invented.
"""
import json
import os
import re

COMING_SOON_URL = 'https://www.lego.com/en-us/categories/coming-soon'
_NEXT = re.compile(r'<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)</script>')


def pipeline_enabled(env=None) -> bool:
    env = os.environ if env is None else env
    return env.get('SOCIAL_PIPELINE_ENABLED') == '1'


def _cache(data):
    """The normalised cache: the object holding the 'ProductVariant:<id>' keys."""
    found = []

    def walk(o):
        if found:
            return
        if isinstance(o, dict):
            if any(isinstance(k, str) and k.startswith('ProductVariant:') for k in o):
                found.append(o)
                return
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)

    walk(data)
    return found[0] if found else {}


def parse_coming_soon(html: str) -> list:
    """Coming-soon sets from the page's own data. Sorted by set number."""
    m = _NEXT.search(html)
    if not m:
        raise ValueError('lego.com coming-soon page: no product data found')
    cache = _cache(json.loads(m.group(1)))
    out = []
    for key, p in cache.items():
        if not key.startswith('SingleVariantProduct:') or not isinstance(p, dict):
            continue
        v = cache.get((p.get('variant') or {}).get('__ref'))
        if not isinstance(v, dict):
            continue
        attrs = v.get('attributes') or {}
        price = v.get('price') or {}
        out.append({
            'set_number': p.get('productCode'),
            'name': p.get('name'),
            'pieces': attrs.get('pieceCount'),
            'us_price_usd': price.get('formattedValue'),
            'availability': attrs.get('availabilityText'),
            'availability_status': attrs.get('availabilityStatus'),
            'pdp': 'https://www.lego.com' + (p.get('pdpPath') or ''),
            'image_primary': p.get('primaryImage'),
        })
    out.sort(key=lambda x: str(x['set_number']))
    return out


def new_sets(current: list, drafted: set) -> list:
    """Sets not yet drafted or posted. Each set is used once."""
    return [x for x in current if str(x['set_number']) not in drafted]
