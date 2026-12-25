// Internal-text patterns: general forms that belong to our private working records, not to a public repository.
// The check looks at the lines a pull request adds, its branch name, its title and its body. It prints the kind and the
// place of a hit, never the matched text. The list of row names and the private texts stay in the private repository.
//
// Kinds: a work-order number, a tracker row name, a decision id, the owner's word, a private repository name, a private
// local path. Patterns are general on purpose: they match a form, not a known name.

export const PATTERNS = Object.freeze([
  { kind: 'work-order number', re: /\border[\s_-]+\d+\b/i },
  { kind: 'tracker row name', re: /\b(?!UTF-)[A-Z]{1,3}-N?\d{1,2}\b/ },
  { kind: 'decision id', re: /\bD-\d{4}-\d{2}-\d{2}-\d{2}\b/ },
  { kind: 'owner word', re: /\bChat['’]s word\b/i },
  { kind: 'private repository name', re: /\bboi-(?:ops|jobs)\b/i },
  { kind: 'private local path', re: /C:[\\/]BOI\b/i },
]);

/**
 * Pure. added: [{ file, line, text }] (the lines the pull request adds); branch, title, body: strings or undefined.
 * Returns [{ where, kind }], where being 'file:line', 'branch', 'title' or 'body'. No matched text is returned.
 */
export function patternHits(added, { branch = '', title = '', body = '' } = {}) {
  const hits = [];
  const check = (where, text) => {
    for (const p of PATTERNS) if (p.re.test(text)) hits.push({ where, kind: p.kind });
  };
  for (const a of added) check(`${a.file}:${a.line}`, a.text);
  check('branch', String(branch ?? ''));
  check('title', String(title ?? ''));
  check('body', String(body ?? ''));
  return hits;
}

