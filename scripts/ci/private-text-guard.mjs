#!/usr/bin/env node
// Private-text guard. Unlike the report, this check FAILS the pull request when the lines it adds hold a window of
// private text, and it fails when the list of windows is missing or empty (so a broken fetch cannot pass silently).
// The list holds hashes only, in the private repository; the log names files and window counts, never the text.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseDiff, loadFingerprints, fingerprintHits } from './private-leak-report.mjs';
import { patternHits } from './internal-text-patterns.mjs';

/**
 * Pure decision: listText is the list's text, or null when the list could not be read. meta: { branch, title, body }
 * for the branch name and the pull request texts. Pattern hits name a kind and a place, never the text.
 */
export function guard(added, listText, meta = {}) {
  const patterns = patternHits(added, meta);
  if (listText === null || listText === undefined) return { ok: false, reason: 'the fingerprint list is missing', hits: [], patterns };
  const set = loadFingerprints(listText);
  if (set.size === 0) return { ok: false, reason: 'the fingerprint list is empty', hits: [], patterns };
  const hits = fingerprintHits(added, set);
  if (hits.length) return { ok: false, reason: 'the added lines hold windows of private text', hits, patterns };
  if (patterns.length) return { ok: false, reason: 'the text holds internal words or forms', hits: [], patterns };
  return { ok: true, reason: 'the added text holds no private text and no internal words or forms', hits: [], patterns: [] };
}

function main() {
  const base = process.env.BASE_SHA;
  const head = process.env.HEAD_SHA;
  if (!base || !head) { console.log('Private-text guard: no base or head commit given. Failing.'); return 1; }
  const fpPath = (process.env.FINGERPRINTS_PATH ?? '').trim();
  let listText = null;
  if (fpPath) { try { listText = readFileSync(fpPath, 'utf8'); } catch { listText = null; } }
  const diff = execFileSync('git', ['diff', '--unified=0', '--no-color', `${base}...${head}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const meta = { branch: process.env.HEAD_REF ?? '', title: process.env.PR_TITLE ?? '', body: process.env.PR_BODY ?? '' };
  const r = guard(parseDiff(diff).added, listText, meta);
  console.log(`Private-text guard: ${r.ok ? 'PASS' : 'FAIL'}: ${r.reason}.`);
  for (const h of r.hits) console.log(`  ${h.file} (${h.windows} window(s))`);
  for (const h of r.patterns) console.log(`  ${h.where}: ${h.kind}`);
  return r.ok ? 0 : 1;
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try { process.exitCode = main(); } catch { console.log('Private-text guard: FAIL: could not run.'); process.exitCode = 1; }
}
