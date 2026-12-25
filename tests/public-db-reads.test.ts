// A9 / point 7 (24 Dec 2026): a public page reads the database only through the copy store.
//
// The check follows imports from every public page and route (admin, api, account, auth and actions are not public), then
// counts each direct database call (createServerClient, createPublicClient, supabaseRead, .from(...), .rpc(...)) in those files.
// A call passes when it sits inside a copy callback (storedCache, sharedCopy, cachedList, cachedValue, memoryWindow...), or in a
// loader function whose name is passed to a copy callback in the reachable code. Any other call is a violation. The only
// exceptions are the calls named in ALLOWED_OUTSIDE, each with its reason.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative, normalize } from 'node:path';

const ROOT = join(__dirname, '..');
const SRC = join(ROOT, 'src');
const PRIVATE = /\/(admin|api|account|auth|actions)\//;

/** Calls that take a function and keep its result in a copy (memory, KV or the storing build's data cache). */
const COPY_CALL = /\b(storedCache|changeCheckedCache|sharedCopy|sharedCopyStamped|sharedCopyWith|sharedCopyStampedWith|cachedList|cachedListWith|cachedValue|cachedValueWith|memoryWindow|readChangeList|readPriceIndex|readStorePriceRows|readSummaryRows|readSetFacts)(?:<[^>]*>)?\s*\(/g;

/** A direct database call. */
const DB_CALL = /(?<![\w.])(?:createServerClient|createPublicClient|supabaseRead)\s*\((?!\s*\)\s*\{)|(?<![\w.])(?!(?:Array|Buffer|Object|Promise)\.)\w+\??\.(?:from|rpc)\(/g;

/** Direct calls allowed outside a copy, each with its reason. Keyed by file. Filled in as the conversion settles. */
// Empty (24 Dec 2026): every public read goes through a copy. The compare page's search reads one shared list in memory.
export const ALLOWED_OUTSIDE: Record<string, { text: string; why: string }[]> = {};

/** Writes stay on the database (A6): a sign-up is a write, not a public read. */
// Sign-in account data is per person: it is never kept in a shared copy, so its reads and writes are named here.
// signin-store: the account, code and session rows (a sign-in or a sign-out is a write). account-lists: one account's own saved sets (reads of its own rows, writes on change).
export const WRITES: string[] = ['src/app/actions/newsletter.ts', 'src/lib/signin-store.ts', 'src/lib/account-lists.ts'];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

const rel = (p: string) => relative(ROOT, p).split('\\').join('/');

const IMPORT = /(?:import|export)[^;'"]*?from\s+['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]/g;

/** Resolves an import of a src file to a src file path (relative to the repo), or null. */
export function resolveImport(spec: string, fromFile: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = join(SRC, spec.slice(2));
  else if (spec.startsWith('.')) base = normalize(join(dirname(join(ROOT, fromFile)), spec));
  else return null;
  for (const c of [base + '.ts', base + '.tsx', join(base, 'index.ts'), join(base, 'index.tsx'), base]) {
    if (existsSync(c) && statSync(c).isFile()) return rel(c);
  }
  return null;
}

/** Files reachable from a list of entry files, following src imports. */
export function reachableFrom(entries: string[], read: (f: string) => string): string[] {
  const seen = new Set<string>();
  const stack = [...entries];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f) || !f.startsWith('src/')) continue;
    seen.add(f);
    let text: string;
    try { text = read(f); } catch { continue; }
    for (const m of text.matchAll(IMPORT)) {
      const r = resolveImport(m[1] ?? m[2], f);
      if (r) stack.push(r);
    }
  }
  return [...seen];
}

/** The text with comments blanked (length and line breaks kept), so a comment never counts as code. Strings are respected. */
export function stripComments(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\x27" || c === "\"" || c === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== c) { if (text[j] === "\\") j++; j++; }
      out += text.slice(i, j + 1);
      i = j;
      continue;
    }
    if (c === "/" && text[i + 1] === "/") {
      const nl = text.indexOf("\n", i);
      const end = nl < 0 ? text.length : nl;
      out += " ".repeat(end - i);
      i = end - 1;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      const e = text.indexOf("*/", i + 2);
      const end = e < 0 ? text.length : e + 2;
      out += text.slice(i, end).replace(/[^\n]/g, " ");
      i = end - 1;
      continue;
    }
    out += c;
  }
  return out;
}

/** The index just past the ')' that closes the '(' at `open`, skipping string literals and comments. */
export function closeOf(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') { const nl = text.indexOf('\n', i); i = nl < 0 ? text.length : nl; continue; }
    if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? text.length : e + 1; continue; }
    if (c === '\'' || c === '"' || c === '`') {
      for (let j = i + 1; j < text.length; j++) {
        if (text[j] === '\\') { j++; continue; }
        if (text[j] === c) { i = j; break; }
      }
      continue;
    }
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (depth === 0) return i + 1; }
  }
  return text.length;
}

/** The [start, end) spans of every copy callback's argument list in a text. */
export function copySpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  for (const m of text.matchAll(COPY_CALL)) {
    const open = (m.index ?? 0) + m[0].length - 1;
    spans.push([open, closeOf(text, open)]);
  }
  return spans;
}

const TOP_LEVEL = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?\s+(\w+)|const\s+(\w+)|let\s+(\w+)|class\s+(\w+))/gm;

/** The name of the declaration that holds a position: the nearest function, or a const bound to a function, above it (any depth). */
const FN_HEAD = /(?:^|\n)[ \t]*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?\s+(\w+)|const\s+(\w+)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*(?::[^=]*)?=>|\w+\s*=>))/g;

export function enclosingName(text: string, pos: number): string | null {
  let name: string | null = null;
  for (const m of text.slice(0, pos).matchAll(FN_HEAD)) name = m[1] ?? m[2] ?? null;
  return name;
}

/**
 * The violations: direct database calls outside a copy callback, that are not in a loader (a function whose name is used inside
 * a copy callback in the reachable code), and not allowed. Returns "file:line: text" strings.
 */
export function checkDirectReads(files: string[], read: (f: string) => string, writes: string[] = WRITES, allowed = ALLOWED_OUTSIDE): string[] {
  const texts = new Map(files.map((f) => [f, stripComments(read(f))]));
  // Each top-level declaration's body, by name, across the reachable code.
  const bodies = new Map<string, string>();
  for (const t of texts.values()) {
    const heads = [...t.matchAll(TOP_LEVEL)].map((m) => ({ at: m.index ?? 0, name: m[1] ?? m[2] ?? m[3] ?? m[4] }));
    heads.forEach((h, i) => bodies.set(h.name, (bodies.get(h.name) ?? "") + t.slice(h.at, heads[i + 1]?.at ?? t.length)));
  }
  // Names reached from a copy callback: those named in a copy callback, then those named in the bodies of reached names.
  const reached = new Set<string>();
  const queue: string[] = [];
  const names = (text: string) => [...text.matchAll(/\b([A-Za-z_]\w*)\b/g)].map((x) => x[1]);
  for (const t of texts.values()) for (const [a, b] of copySpans(t)) queue.push(...names(t.slice(a, b)));
  while (queue.length) {
    const id = queue.pop()!;
    if (reached.has(id)) continue;
    reached.add(id);
    const body = bodies.get(id);
    if (body) queue.push(...names(body));
  }

  const problems: string[] = [];
  for (const f of files) {
    if (writes.includes(f)) continue;
    const t = texts.get(f)!;
    const spans = copySpans(t);
    for (const m of t.matchAll(DB_CALL)) {
      const pos = m.index ?? 0;
      if (spans.some(([a, b]) => pos >= a && pos < b)) continue;
      const fn = enclosingName(t, pos);
      if (fn && reached.has(fn)) continue;
      const line = t.slice(0, pos).split("\n").length;
      const text = t.split("\n")[line - 1].trim();
      if ((allowed[f] ?? []).some((x) => text.includes(x.text))) continue;
      problems.push(`${f}:${line}: ${text}`);
    }
  }
  return problems;
}

function publicEntries(): string[] {
  return walk(join(SRC, 'app'))
    .map(rel)
    .filter((f) => /\/(page|route)\.tsx?$/.test(f) && !PRIVATE.test(f.replace(/^src\/app/, '/')));
}

const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');

describe('a public page reads the database only through the copy store', () => {
  it('no direct database call in any public page sits outside a copy callback', () => {
    const files = reachableFrom(publicEntries(), read);
    expect(checkDirectReads(files, read)).toEqual([]);
  });

  it('a planted direct call inside the set page body is caught', () => {
    const planted = "import { createServerClient } from '@/lib/supabase';\nexport default async function SetPage() {\n  const sb = createServerClient();\n  const { data } = await sb.from('sets').select('*');\n  return data;\n}\n";
    const problems = checkDirectReads(['src/app/sets/[slug]/page.tsx'], () => planted, [], {});
    expect(problems.length).toBeGreaterThan(0);
    expect(problems[0]).toContain('src/app/sets/[slug]/page.tsx:3');
  });

  it('a call inside a copy callback passes; the same call outside one is caught', () => {
    const inside = "export const load = storedCache(async () => createServerClient().from('x').select('*'), ['x'], { revalidate: 1 });\n";
    const outside = "export async function load() { return createServerClient().from('x').select('*'); }\n";
    expect(checkDirectReads(['src/a.ts'], () => inside, [], {})).toEqual([]);
    expect(checkDirectReads(['src/a.ts'], () => outside, [], {}).length).toBe(1);
  });

  it('a loader whose name is used inside a copy callback passes', () => {
    const t = "async function loadRows() { return createServerClient().from('x').select('*'); }\nexport const rows = storedCache(async () => loadRows(), ['r'], { revalidate: 1 });\n";
    expect(checkDirectReads(['src/b.ts'], () => t, [], {})).toEqual([]);
  });

  it('closeOf skips strings and comments inside the call', () => {
    const t = "f('(' ) /* ) */ + g()";
    expect(closeOf(t, 1)).toBe(7);
  });
});
