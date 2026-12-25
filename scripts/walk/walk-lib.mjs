// The weekly walk through our own pages (F6). Pure: no network here; the runner does the requests.
// A page is fine when it answers 200, has exactly one main heading (h1), its structured data parses, and its links inside our site answer.

export const WALK_PAGES_PER_WEEK = 60;
export const LINKS_PER_PAGE = 10;   // at most this many internal links are checked per page (keeps the request count bounded)

/** The fixed pages every week, then a different part of the rest each week (by ISO week number). */
export function pickPages(fixed, sitemapPaths, week, n = WALK_PAGES_PER_WEEK) {
  const fixedList = [...new Set(fixed)].slice(0, n);
  const rest = [...new Set(sitemapPaths)].filter((p) => !fixedList.includes(p)).sort();
  const room = n - fixedList.length;
  if (room <= 0 || rest.length === 0) return fixedList;
  const start = ((week * room) % rest.length + rest.length) % rest.length;
  const picked = [];
  for (let i = 0; i < Math.min(room, rest.length); i++) picked.push(rest[(start + i) % rest.length]);
  return [...fixedList, ...picked];
}

/**
 * The page's own links inside our site (paths starting with a single slash), unique, capped. Header and footer links are
 * left out: they are the same on every page, so reading them would read the same few addresses sixty times a week.
 */
export function internalLinks(html, cap = LINKS_PER_PAGE) {
  const body = String(html).replace(/<header\b[\s\S]*?<\/header>/gi, '').replace(/<footer\b[\s\S]*?<\/footer>/gi, '');
  const out = new Set();
  for (const m of body.matchAll(/<a[^>]+href="(\/[^"]*)"/g)) {
    const p = m[1].split(/[#?]/)[0];
    if (p && !p.startsWith('//')) out.add(p);
    if (out.size >= cap) break;
  }
  return [...out];
}

/** Problems of one page, given its status, body and the statuses of its internal links. Empty list = fine. */
export function pageProblems({ status, html, linkStatuses = {} }) {
  const problems = [];
  if (status !== 200) problems.push(`answers ${status}`);
  if (status === 200 && typeof html === 'string') {
    const h1 = (html.match(/<h1[\s>]/g) || []).length;
    if (h1 !== 1) problems.push(`${h1} main headings (want 1)`);
    for (const m of html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
      try { JSON.parse(m[1]); } catch { problems.push('structured data does not parse'); break; }
    }
  }
  for (const [link, st] of Object.entries(linkStatuses)) {
    if (st !== 200) problems.push(`link ${link} answers ${st}`);
  }
  return problems;
}

/** One table row per page: path, status, problems (or "ok"). */
export function walkTable(rows) {
  const head = '| Page | Answer | Result |\n|---|---|---|';
  const body = rows.map((r) => `| ${r.path} | ${r.status ?? 'no answer'} | ${r.problems.length ? r.problems.join('; ') : 'ok'} |`);
  return [head, ...body].join('\n');
}

/** One mail only when something is broken; none when every page is fine. */
export function shouldMail(rows) {
  return rows.some((r) => r.problems.length > 0);
}

/** How many requests the walk makes at most: one per page plus the capped internal links of each. */
export function requestBudget(pages = WALK_PAGES_PER_WEEK) {
  return pages * (1 + LINKS_PER_PAGE);
}
