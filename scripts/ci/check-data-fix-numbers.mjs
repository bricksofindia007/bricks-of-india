// Checks the numbers of data-fix files in supabase/data-fixes.
//
// - Every data-fix file's number must be a real issue or pull request of this repository.
// - Its "-- boi:issue N" line must match the number in its file name.
// - A new file (added in the pull request) must carry the number of that pull request,
//   and must come with a rollback in supabase/data-fix-rollbacks/ with the same name
//   (same number and same name, e.g. 1271-x.sql -> 1271-x.rollback.sql).
//
// Inputs (environment): BASE_SHA, HEAD_SHA, PR_NUMBER (empty on main), GH_TOKEN (read access to issues and pulls).
// A failed lookup (network or API fault) is reported as a lookup failure, never as "not a real number".
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const REPO = process.env.GITHUB_REPOSITORY ?? 'bricksofindia007/bricks-of-india';
const PR_NUMBER = Number(process.env.PR_NUMBER ?? '') || null;
const ROLLBACK_DIR = 'supabase/data-fix-rollbacks/';
const sh = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

export class LookupError extends Error {}

// Is the number a real issue or pull request of this repository? The API answers for open and closed ones alike.
// 200 = real, 404 = not real. Anything else (network error, rate limit, server error) throws LookupError.
export async function isRealNumber(n, fetchFn = fetch) {
  const token = process.env.GH_TOKEN ?? '';
  let r;
  try {
    r = await fetchFn(`https://api.github.com/repos/${REPO}/issues/${n}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    });
  } catch (e) {
    throw new LookupError(`could not reach the GitHub API for number ${n} (${e.message})`);
  }
  if (r.status === 200) return true;
  if (r.status === 404) return false;
  throw new LookupError(`GitHub API answered HTTP ${r.status} for number ${n}`);
}

// The number written in the file's own "-- boi:issue N" line (first match).
export function boiIssueOf(text) {
  const m = /^--\s*boi:issue\s+(\d+)\s*$/m.exec(text);
  return m ? Number(m[1]) : null;
}

// Pure check for one data-fix file: returns a list of problems (empty = passes).
export function checkDataFix({ path, text, isNew, prNumber, realNumbers }) {
  const problems = [];
  const name = path.split('/').pop();
  const n = Number(/^(\d+)-/.exec(name)?.[1]);
  if (!n) return [`${path}: the file name does not start with a number`];
  const declared = boiIssueOf(text);
  if (declared !== n) problems.push(`${path}: boi:issue ${declared ?? 'missing'} is not the number ${n} in the file name`);
  if (isNew) {
    if (prNumber == null) problems.push(`${path}: a new file is checked only in a pull request`);
    else if (n !== prNumber) problems.push(`${path}: a new file must carry this pull request's number ${prNumber}, not ${n}`);
  } else if (!realNumbers.has(n)) {
    problems.push(`${path}: number ${n} is not an issue or pull request of this repository`);
  }
  return problems;
}

// Pure check for the rollback: a file in supabase/data-fix-rollbacks/ with the same name as the data fix.
export function checkRollback({ fixPath, rollbackPaths }) {
  const fixName = fixPath.split('/').pop().replace(/\.sql$/, '');
  const want = `${ROLLBACK_DIR}${fixName}.rollback.sql`;
  return rollbackPaths.includes(want) ? [] : [`${fixPath}: no rollback file ${want} in this pull request`];
}

// The run: changed files of the pull request (or every file on main when BASE_SHA is empty).
export async function main() {
  const base = process.env.BASE_SHA ?? '';
  const head = process.env.HEAD_SHA ?? 'HEAD';
  const tree = sh(['ls-tree', '-r', '--name-only', head]).split('\n');
  const all = tree.filter((p) => /^supabase\/data-fixes\/\d+-.*\.sql$/.test(p));
  const rollbacks = tree.filter((p) => p.startsWith(ROLLBACK_DIR));
  const added = base ? sh(['diff', '--name-only', '--diff-filter=A', `${base}...${head}`]).split('\n') : [];
  const targets = base ? all.filter((p) => added.includes(p)) : all;
  const numbers = [...new Set(all.map((p) => Number(/^(\d+)-/.exec(p.split('/').pop())[1])))];
  const realNumbers = new Set();
  try {
    for (const n of numbers) if (await isRealNumber(n)) realNumbers.add(n);
  } catch (e) {
    if (e instanceof LookupError) {
      console.error(`::error::Number check could not finish: ${e.message}. This is a lookup fault, not a verdict on the file numbers. Re-run the check.`);
      process.exit(1);
    }
    throw e;
  }
  const problems = [];
  for (const p of targets) {
    const text = sh(['show', `${head}:${p}`]);
    const isNew = base !== '' && added.includes(p);
    problems.push(...checkDataFix({ path: p, text, isNew, prNumber: PR_NUMBER, realNumbers }));
    if (isNew) problems.push(...checkRollback({ fixPath: p, rollbackPaths: rollbacks }));
  }
  for (const line of problems) console.error(`::error::${line}`);
  if (problems.length) process.exit(1);
  console.log(`data-fix numbers: ${targets.length} file(s) checked, ${realNumbers.size} real number(s) found`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
