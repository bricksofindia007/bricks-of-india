// rules for a rendered page, checked on every pull request. Pure functions, no network.
//
//   - exactly one <h1>
//   - every JSON-LD block parses, and each item has @context and @type
//   - the title and the description are present and not doubled (same words twice, or the brand suffix twice)
//   - the page's HTML is under its weight line (the line is today's value plus 10 percent; see page-html-check.mjs)

export function h1Count(html) {
  return (html.match(/<h1[\s>]/g) ?? []).length;
}

export function jsonLdProblems(html) {
  const problems = [];
  let block = 0;
  for (const m of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    block += 1;
    let data;
    try {
      data = JSON.parse(m[1]);
    } catch {
      problems.push(`structured data block ${block} is not valid JSON`);
      continue;
    }
    for (const item of Array.isArray(data) ? data : [data]) {
      if (!item || typeof item !== 'object' || !item['@context'] || !item['@type']) {
        problems.push(`structured data block ${block} has an item with no @context or @type`);
      }
    }
  }
  return problems;
}

// True when the text is the same run of words twice in a row ("Compare prices Compare prices").
export function isDoubled(text) {
  const words = String(text).toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length < 4 || words.length % 2 !== 0) return false;
  const half = words.length / 2;
  return words.slice(0, half).join(' ') === words.slice(half).join(' ');
}

function metaContent(html, re) {
  const m = html.match(re);
  return m ? m[1] : null;
}

export function pageProblems(html) {
  const problems = [];
  const h1 = h1Count(html);
  if (h1 !== 1) problems.push(`has ${h1} <h1> elements; needs exactly one`);
  problems.push(...jsonLdProblems(html));

  const title = metaContent(html, /<title>([^<]*)<\/title>/);
  if (!title || !title.trim()) problems.push('no <title>');
  else {
    if (isDoubled(title)) problems.push(`title is doubled: "${title}"`);
    if (title.includes('| Bricks of India | Bricks of India')) problems.push('title has the brand suffix twice');
    const [a, b] = title.toLowerCase().split(/\s+/);
    if (a && a === b && a.length > 2) problems.push(`title starts with the same word twice: "${title}"`);
  }

  const desc = metaContent(html, /<meta name="description" content="([^"]*)"/);
  if (!desc || !desc.trim()) problems.push('no meta description');
  else if (isDoubled(desc)) problems.push('meta description is doubled');
  return problems;
}

export function pageBytes(html) {
  return Buffer.byteLength(html, 'utf8');
}

// lines: { route: maximum bytes }. Returns a problem string, or null when the route has no line or is under it.
export function overLine(route, bytes, lines) {
  const line = lines?.[route];
  if (line == null) return null;
  return bytes > line ? `page is ${bytes} bytes; its line is ${line} bytes (today's value plus 10 percent)` : null;
}
