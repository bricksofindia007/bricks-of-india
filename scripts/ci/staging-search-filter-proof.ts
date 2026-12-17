// Read-only proof (PR 1062): the public set search's exact or() filter, sent as GET to the STAGING REST endpoint.
// Uses the same setSearchFilter() the route uses. Prints status, returned rows and total per input. Never prints a key or URL.
import { setSearchFilter } from '../../src/lib/search-filter';

const base = process.env.STAGING_SUPABASE_URL ?? '';
const key = process.env.STAGING_SUPABASE_PUBLISHABLE_KEY ?? '';
if (base.includes('hqpaiarhmiocmjrzjhtw')) { console.log('REFUSED: production project'); process.exit(1); }
if (!base.includes('vdixqwjiiifliepzufpc')) { console.log('REFUSED: not the staging project'); process.exit(1); }
if (!key) { console.log('REFUSED: staging publishable key not set'); process.exit(1); }

const inputs = ['a,b', '(x)', "Harry Potter's", '7.5', 'a "quoted" word', '71051-6', "' OR 1=1--", 'café', 'lego'];
async function main(): Promise<number> {
let allOk = true;
for (const q of inputs) {
  const qs = new URLSearchParams({ select: 'set_number', or: `(${setSearchFilter(q)})`, limit: '1000' }).toString();
  const res = await fetch(`${base}/rest/v1/sets?${qs}`, {
    method: 'GET',
    headers: { apikey: key, Authorization: `Bearer ${key}`, Prefer: 'count=exact' },
  });
  const text = await res.text();
  let rows: number | string = 'n/a';
  try { const j = JSON.parse(text); rows = Array.isArray(j) ? j.length : 'n/a'; } catch { rows = 'n/a'; }
  const total = res.headers.get('content-range') ?? 'n/a';
  if (res.status !== 200) allOk = false;
  console.log(`input ${JSON.stringify(q)}: status=${res.status} rows=${rows} content-range=${total}`);
  if (res.status !== 200) {
    // A JSON error body is printed as is. An HTML page (for example a CDN block) is summarised by its title and ray id.
    const title = /<title>([^<]{0,200})<\/title>/i.exec(text)?.[1] ?? '';
    const ray = /Ray ID:?\s*<?[^>]*>?\s*([0-9a-f]{12,20})/i.exec(text)?.[1] ?? '';
    const errCode = /error[ _-]?(?:code)?[^0-9]{0,20}(\d{3,4})/i.exec(text)?.[1] ?? '';
    console.log(text.trimStart().startsWith('<') ? `  error body (HTML): title=${JSON.stringify(title)} ray=${ray || 'none'} code=${errCode || 'none'}` : `  error body: ${text.slice(0, 300)}`);
  }
}
console.log(allOk ? 'RESULT: all inputs 200' : 'RESULT: at least one input not 200');
return allOk ? 0 : 1;
}
main().then((code) => process.exit(code));
