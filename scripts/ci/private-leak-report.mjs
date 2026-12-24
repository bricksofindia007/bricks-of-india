#!/usr/bin/env node
// Report-only check (never fails a pull request). Looks only at lines and files that a pull request ADDS.
// It reports: (1) a new file in a closed place (prompts, source lists, internal documents, evidence, runbooks);
// (2) a term from the G19_TERMS secret; (3) a personal email address. Generic words are reported too.
// The public log names the number of findings and the file names only. A term or an address is never printed.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Closed places: a new file here is reported.
export const CLOSED_PATH = /(^|\/)(prompts?|runbooks?|evidence|internal)(\/|$)|prompt|runbook|(^|\/)sources[^/]*\.(json|txt|csv)$|source-list/i;

// Reviewed exceptions (Chat, 24 Dec 2026). Exact addresses and exact file paths only; nothing else is exempted.
// The BOI contact address is a personal-provider mailbox used as the business contact.
export const REVIEWED_ADDRESSES = ['bricksofindia007@gmail.com'];
export const REVIEWED_PATHS = [
  'tests/article-prompt-path.test.ts',
  'tests/private-prompt-readers.test.ts',
  'tests/private-leak-report.test.ts',
];

// Personal email providers. Business and example addresses are not reported.
const PERSONAL_DOMAIN = /@(gmail|googlemail|yahoo|hotmail|outlook|live|icloud|me|aol|proton(mail)?|protonmail|rediffmail|yandex)\.[a-z.]{2,}$/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Parses a unified diff with zero context into added lines: [{file, line, text}] and added files: [file]. */
export function parseDiff(diff) {
  const addedFiles = new Set();
  const added = [];
  let file = null;
  let newFileFlag = false;
  let newLine = 0;
  for (const raw of diff.split('\n')) {
    if (raw.startsWith('diff --git ')) { file = null; newFileFlag = false; continue; }
    if (raw.startsWith('new file mode')) { newFileFlag = true; continue; }
    if (raw.startsWith('+++ ')) {
      const p = raw.slice(4).trim();
      file = p === '/dev/null' ? null : p.replace(/^b\//, '');
      if (file && newFileFlag) addedFiles.add(file);
      continue;
    }
    const h = /^@@ -\S+ \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (h) { newLine = Number(h[1]); continue; }
    if (raw.startsWith('+') && file) {
      added.push({ file, line: newLine, text: raw.slice(1) });
      newLine += 1;
    }
  }
  return { addedFiles: [...addedFiles], added };
}

/** Finds the three kinds of item. terms: { category: [pattern, ...] } from the secret. Returns findings. */
export function scan({ addedFiles, added }, terms) {
  const findings = [];
  for (const f of addedFiles) {
    if (REVIEWED_PATHS.includes(f)) continue;
    if (CLOSED_PATH.test(f)) findings.push({ kind: 'closed-place', file: f, line: 1 });
  }
  const compiled = Object.entries(terms ?? {}).flatMap(([cat, pats]) => pats.map((p) => [cat, new RegExp(p, 'i')]));
  for (const { file, line, text } of added) {
    if (REVIEWED_PATHS.includes(file)) continue;
    for (const [cat, re] of compiled) {
      if (re.test(text)) { findings.push({ kind: 'term', category: cat, file, line }); break; }
    }
    for (const m of text.matchAll(EMAIL)) {
      if (REVIEWED_ADDRESSES.includes(m[0].toLowerCase())) continue;
      if (PERSONAL_DOMAIN.test(m[0])) { findings.push({ kind: 'email', file, line }); break; }
    }
  }
  return findings;
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

async function main() {
  const base = process.env.BASE_SHA;
  const head = process.env.HEAD_SHA;
  if (!base || !head) { console.log('Private-content report: no base or head commit given. Nothing reported.'); return; }
  const raw = (process.env.G19_TERMS ?? '').replace(/^﻿/, '').trim();
  let terms = {};
  if (!raw) {
    console.log('Private-content report: the term list is not available for this run; term check not run.');
  } else {
    try { terms = JSON.parse(raw).terms ?? {}; } catch { console.log('Private-content report: term list unreadable; term check not run.'); }
  }
  const diff = git(['diff', '--unified=0', '--no-color', `${base}...${head}`]);
  const findings = scan(parseDiff(diff), terms);
  const files = [...new Set(findings.map((f) => f.file))].sort();
  console.log(`Private-content report: ${findings.length} finding(s).`);
  for (const f of files) console.log(`  ${f}`);
  // Report only: this script always exits 0.
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) main().catch(() => { console.log('Private-content report: could not run; nothing reported.'); });
