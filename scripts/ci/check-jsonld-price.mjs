// #220 CI crawl check: on each fixture /sets/ page, the JSON-LD
// AggregateOffer.lowPrice must equal the best in-stock price the page
// displays (the element carrying data-best-price). A page with nothing
// buyable must carry neither. Usage: node scripts/ci/check-jsonld-price.mjs [baseUrl]
import { FIXTURES } from './jsonld-price-fixtures.mjs';

const base = process.argv[2] ?? 'http://localhost:3000';
let fail = 0;

function lowPrices(html) {
  const out = [];
  for (const m of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    let data;
    try { data = JSON.parse(m[1]); } catch { continue; }
    const walk = (n) => {
      if (Array.isArray(n)) return n.forEach(walk);
      if (n && typeof n === 'object') {
        if (n['@type'] === 'AggregateOffer') out.push(Number(n.lowPrice));
        Object.values(n).forEach(walk);
      }
    };
    walk(data);
  }
  return out;
}

for (const [setNumber, f] of Object.entries(FIXTURES)) {
  // The old number-and-suffix address must be a permanent redirect to the name-slug address (set-address rule).
  // Only the first Location value is read: on a first (cache-miss) render Next.js 15.5 can send the header twice
  // (vercel/next.js #99576; fix f23a0b08 is not in a release yet). Production sent one Location in 12 of 12 reads
  // (docs/evidence 2026-11-30 redirect-duplicate-T2.md). Without this, fetch joins the two values and the follow 404s.
  const canonicalPath = `/sets/${setNumber}-ci-fixture-set-${setNumber}`;
  const alias = await fetch(`${base}/sets/${setNumber}-ci-fixture`, { headers: { 'x-forwarded-proto': 'https' }, redirect: 'manual' });
  const firstLocation = (alias.headers.get('location') ?? '').split(',')[0].trim();
  const aliasOk = alias.status === 308 && firstLocation === canonicalPath;
  const url = `${base}${canonicalPath}`;
  const res = await fetch(url, { headers: { 'x-forwarded-proto': 'https' } });
  const html = await res.text();
  const lows = lowPrices(html);
  const shown = [...html.matchAll(/data-best-price="(\d+)"/g)].map((m) => Number(m[1]));
  const shownBest = shown.length ? Math.min(...shown) : null;
  const low = lows.length ? lows[0] : null;
  const ok = aliasOk && res.status === 200 && lows.length <= 1 && low === f.expectLow && shownBest === f.expectLow;
  console.log(`${ok ? 'PASS' : 'FAIL'} /sets/${setNumber}: status=${res.status} jsonld.lowPrice=${low} displayed.best=${shownBest} expected=${f.expectLow}`);
  if (!ok) { fail = 1; console.log(`::error::JSON-LD lowPrice (${low}) vs displayed best in-stock price (${shownBest}) mismatch at /sets/${setNumber}, expected ${f.expectLow}`); }
}
process.exit(fail);
