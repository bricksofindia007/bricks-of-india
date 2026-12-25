// Internal-text patterns: general forms that belong to our private working records, not to a public repository.
// The check looks at the lines a pull request adds, its branch name, its title and its body. It prints the kind and the
// place of a hit, never the matched text. The list of row names and the private texts stay in the private repository.
//
// Kinds: a work-order number, a tracker row name, a decision id, the owner's word, a private repository name, a private
// local path. Patterns match a form, not a known name.
//
// Narrowing: the private repository name counts only in comments, in text files, and in titles,
// bodies and branch names; a working line (a path, a URL, a variable) is not judged for it. Row names are only the forms
// we use (letters-N and digits, SL- and CF- with digits). A work-order number needs two digits or more, and "sort order"
// and "in order" are not counted. Lock files are not read.

export const PATTERNS = Object.freeze([
  { kind: 'work-order number', re: /\b(?<!sort\s)(?<!in\s)order[\s_-]+\d{2,}\b/i },
  { kind: 'tracker row name', re: /\b(?:[A-Z]{1,3}-N\d+|SL-\d+|CF-\d+)\b/ },
  { kind: 'decision id', re: /\bD-\d{4}-\d{2}-\d{2}-\d{2}\b/ },
  { kind: 'owner word', re: /\bChat['’]s word\b/i },
  { kind: 'private repository name', re: /\bboi-(?:ops|jobs)\b/i, commentsOnly: true },
  { kind: 'private local path', re: /C:[\\/]BOI\b/i },
]);

const LOCK_FILE = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|[^/]*\.lock)$/i;

/**
 * Pure. The part of one added line that is comment or text, for the comments-only kind.
 * Text files (md, txt) are all text. JSON has no comments, so its values are working lines.
 * Code: a whole line that starts with a comment mark, or the part after a comment mark that follows a space.
 */
export function commentPart(file, text) {
  const f = String(file ?? '');
  const t = String(text ?? '');
  if (/\.(md|mdx|txt)$/i.test(f)) return t;
  if (/\.json$/i.test(f)) return '';
  const trimmed = t.trimStart();
  if (/\.sql$/i.test(f)) {
    if (trimmed.startsWith('--')) return trimmed;
    const m = t.match(/(^|\s)--/);
    return m ? t.slice(m.index) : '';
  }
  if (/\.(ts|tsx|js|jsx|mjs|cjs|css)$/i.test(f)) {
    if (/^(\/\/|\/\*|\*)/.test(trimmed)) return trimmed;
    const m = t.match(/(^|\s)\/\//);
    return m ? t.slice(m.index) : '';
  }
  if (/\.(py|sh|yml|yaml|toml|rb|pl)$/i.test(f)) {
    if (trimmed.startsWith('#')) return trimmed;
    const m = t.match(/(^|\s)#/);
    return m ? t.slice(m.index) : '';
  }
  // Any other file: a line that starts with a comment mark counts as a comment.
  return /^(\/\/|#|--|\/\*|\*|<!--)/.test(trimmed) ? trimmed : '';
}

/**
 * Pure. added: [{ file, line, text }] (the lines the pull request adds); branch, title, body: strings or undefined.
 * Returns [{ where, kind }], where being 'file:line', 'branch', 'title' or 'body'. No matched text is returned.
 */
export function patternHits(added, { branch = '', title = '', body = '' } = {}) {
  const hits = [];
  const hit = (where, p) => hits.push({ where, kind: p.kind });
  for (const a of added) {
    if (LOCK_FILE.test(String(a.file ?? ''))) continue;
    for (const p of PATTERNS) {
      const subject = p.commentsOnly ? commentPart(a.file, a.text) : String(a.text ?? '');
      if (p.re.test(subject)) hit(`${a.file}:${a.line}`, p);
    }
  }
  for (const [where, text] of [['branch', branch], ['title', title], ['body', body]]) {
    for (const p of PATTERNS) if (p.re.test(String(text ?? ''))) hit(where, p);
  }
  return hits;
}
