#!/usr/bin/env node
// The weekly walk through our own pages (F6). Makes at most 660 requests: 60 pages, each with at most 10 internal link checks.
// Our own pages only. One table on stdout and in --out. One mail only when something is broken. NOT scheduled: run by hand
// until the owner switches it on.
//   node scripts/walk/weekly-walk.mjs --base http://localhost:3112 --out walk.md [--week N] [--header "x-forwarded-proto: https"]
import { writeFileSync } from 'node:fs';
import { pickPages, internalLinks, pageProblems, walkTable, shouldMail, requestBudget } from './walk-lib.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const BASE = opt('--base', 'https://bricksofindia.com').replace(/\/$/, '');
const OUT = opt('--out', 'walk.md');
const HEADERS = {};
for (const h of args.filter((_, i) => args[i - 1] === '--header')) { const [k, ...v] = h.split(':'); HEADERS[k.trim()] = v.join(':').trim(); }
const isoWeek = (d) => { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day); const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return Math.ceil(((t - y0) / 86400000 + 1) / 7); };
const WEEK = Number(opt('--week', isoWeek(new Date())));

// Fixed pages, every week. Our own list; the rest of the walk comes from the sitemap, a different part each week.
const FIXED = ['/', '/sets', '/deals', '/themes', '/reviews', '/news', '/guides', '/compare', '/lab', '/minifig-hq', '/upcoming-sets', '/about', '/contact', '/corrections', '/community', '/precision'];

let requests = 0;
// Each address is read once per run: the first read is kept, and every later mention reuses it.
const seen = new Map();
async function get(path) {
  if (seen.has(path)) return seen.get(path);
  requests += 1;
  const res = await fetch(BASE + path, { redirect: 'manual', headers: HEADERS, signal: AbortSignal.timeout(15_000) });
  const text = res.status === 200 ? await res.text() : '';
  const got = { status: res.status, text };
  seen.set(path, got);
  return got;
}

const sm = await get('/sitemap.xml');
const sitemapPaths = [...sm.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => { try { return new URL(m[1]).pathname; } catch { return null; } }).filter(Boolean);
const pages = pickPages(FIXED, sitemapPaths, WEEK);

const rows = [];
for (const path of pages) {
  const page = await get(path);
  const linkStatuses = {};
  if (page.status === 200) {
    for (const link of internalLinks(page.text)) {
      if (link === path) continue;
      linkStatuses[link] = (await get(link)).status;
    }
  }
  rows.push({ path, status: page.status, problems: pageProblems({ status: page.status, html: page.text, linkStatuses }) });
}

const table = `# Weekly walk, week ${WEEK}\n\n${walkTable(rows)}\n\nRequests made: ${requests} (each address read once per run; at most ${requestBudget(pages.length)}; header and footer links are not read).\n`;
writeFileSync(OUT, table);
console.log(table);

if (shouldMail(rows) && process.env.WALK_MAIL === '1') {
  const { sendAlertChecked } = await import('../lib/alert.mjs');
  const broken = rows.filter((r) => r.problems.length).map((r) => `${r.path}: ${r.problems.join('; ')}`).join('\n');
  await sendAlertChecked(`⚠️ BOI Health Alert — weekly walk: ${rows.filter((r) => r.problems.length).length} page(s) broken`, `${broken}\n\n${table}`);
} else if (shouldMail(rows)) {
  console.log('Something is broken. No mail sent (WALK_MAIL is not 1).');
}
