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
  // DIAG raw: curl header dump, three sequential requests.
  for (let i = 1; i <= 3; i++) { const { execFileSync } = await import('node:child_process'); const out = execFileSync('curl', ['-s', '-o', '/dev/null', '-D', '-', '-H', 'x-forwarded-proto: https', `${base}/sets/99001-ci-fixture`]).toString(); console.log(`DIAG raw #${i}: ` + out.split(/\r?\n/).filter((l) => /^(HTTP|location|content-type|x-nextjs|vary):?/i.test(l)).join('  |  ')); }
  // DIAG (throwaway): what the first response and its Location return inside CI.
  {
    const hdr = { 'x-forwarded-proto': 'https' };
    const p1 = await fetch(`${base}/sets/${setNumber}-ci-fixture`, { headers: hdr, redirect: 'manual' });
    const loc = p1.headers.get('location');
    console.log(`DIAG first /sets/${setNumber}-ci-fixture: status=${p1.status} location=${loc}`);
    if (loc) {
      const abs = new URL(loc, base).toString();
      const p2 = await fetch(abs, { headers: hdr, redirect: 'manual' });
      const body = (await p2.text()).slice(0, 300).replace(/\s+/g, ' ');
      console.log(`DIAG location ${abs}: status=${p2.status} location2=${p2.headers.get('location')} body300=${body}`);
      const p3 = await fetch(abs, { headers: hdr });
      console.log(`DIAG followed ${abs}: status=${p3.status} final=${p3.url}`);
    }
    const p4 = await fetch(`${base}/sets/${setNumber}-ci-fixture-set-${setNumber}`, { headers: hdr, redirect: 'manual' });
    console.log(`DIAG direct canonical /sets/${setNumber}-ci-fixture-set-${setNumber}: status=${p4.status}`);
  }
  const url = `${base}/sets/${setNumber}-ci-fixture`;
  const res = await fetch(url, { headers: { 'x-forwarded-proto': 'https' } });
  const html = await res.text();
  const lows = lowPrices(html);
  const shown = [...html.matchAll(/data-best-price="(\d+)"/g)].map((m) => Number(m[1]));
  const shownBest = shown.length ? Math.min(...shown) : null;
  const low = lows.length ? lows[0] : null;
  const ok = res.status === 200 && lows.length <= 1 && low === f.expectLow && shownBest === f.expectLow;
  console.log(`${ok ? 'PASS' : 'FAIL'} /sets/${setNumber}: status=${res.status} jsonld.lowPrice=${low} displayed.best=${shownBest} expected=${f.expectLow}`);
  if (!ok) { fail = 1; console.log(`::error::JSON-LD lowPrice (${low}) vs displayed best in-stock price (${shownBest}) mismatch at /sets/${setNumber}, expected ${f.expectLow}`); }
}
process.exit(fail);
