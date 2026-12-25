// run the page rules and the weight lines on the routes the CI stub can render.
// Usage: node scripts/ci/page-html-check.mjs [baseUrl] [--measure]
//   --measure prints today's bytes per route and never fails (used once, to set the lines).
// Lines: scripts/ci/page-weight-lines.json, { route: maximum HTML bytes }, set to today's value plus 10 percent.
import { readFileSync, existsSync } from 'node:fs';
import { pageProblems, pageBytes, overLine } from './page-html-rules.mjs';

const args = process.argv.slice(2);
const measure = args.includes('--measure');
const base = args.find((a) => !a.startsWith('--')) ?? 'http://localhost:3000';

// The routes the CI stub can render with content: home, deals, and one fixture set page (scripts/ci/jsonld-price-fixtures.mjs).
// Review and theme pages need rows the stub does not serve, so they are measured with the stand-in kit, not here.
const ROUTES = ['/', '/deals', '/sets/99001-ci-fixture-set-99001'];
const LINES_FILE = new URL('./page-weight-lines.json', import.meta.url);

const lines = existsSync(LINES_FILE) ? JSON.parse(readFileSync(LINES_FILE, 'utf8')) : null;
if (!lines && !measure) console.log('::warning::no page-weight-lines.json yet: measuring only');

let failures = 0;
console.log('route | status | h1 | bytes | line | problems');
for (const route of ROUTES) {
  const res = await fetch(`${base}${route}`, { headers: { 'x-forwarded-proto': 'https' } });
  const html = await res.text();
  const problems = res.status === 200 ? pageProblems(html) : [`HTTP ${res.status}`];
  const bytes = pageBytes(html);
  const weight = lines ? overLine(route, bytes, lines) : null;
  if (weight) problems.push(weight);
  const h1 = (html.match(/<h1[\s>]/g) ?? []).length;
  console.log(`${route} | ${res.status} | ${h1} | ${bytes} | ${lines?.[route] ?? 'none'} | ${problems.join('; ') || 'none'}`);
  if (problems.length) {
    for (const p of problems) console.log(`::error::${route}: ${p}`);
    failures += 1;
  }
}

if (measure) {
  console.log('measure only: no failure is set by this run');
  process.exit(0);
}
if (failures) {
  console.log(`page checks FAILED on ${failures} route(s)`);
  process.exit(1);
}
console.log('page checks PASS');
