#!/usr/bin/env node
// Checks that no part of the private drafting text is in files a browser can fetch, and stops when the private copy is
// missing or empty. Prints counts only: never the text, never a file's contents.
//
// Usage: BOI_DRAFTING_TEXT_PATH=<private file> node scripts/build/check-drafting-text.mjs <dir> [<dir> ...]
import fs from 'node:fs';
import path from 'node:path';

export const WINDOW = 60;

/** Undo the escapes a built file may hold (\n, \", \uXXXX, \\) so the text compares as written. */
export function unescapeBuilt(body) {
  return body
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\n|\\r|\\t/g, ' ')
    .replace(/\\(['"\\\/])/g, '$1');
}

function flatten(text) {
  return text.replace(/\r/g, '').replace(/\s+/g, ' ');
}

/** Non-overlapping windows of the private text, with whitespace and line endings normalised. */
export function windowsOf(text) {
  const flat = flatten(text).trim();
  const out = [];
  for (let i = 0; i + WINDOW <= flat.length; i += WINDOW) out.push(flat.slice(i, i + WINDOW));
  return out;
}

function* walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(p);
    else if (entry.isFile()) yield p;
  }
}

/** Counts the private windows found in each file under the given directories. Returns { files, hits }. */
export function scan(privateText, dirs) {
  const wins = windowsOf(privateText);
  if (wins.length === 0) throw new Error('private drafting text is too short to check; stopped');
  let files = 0;
  let hits = 0;
  for (const dir of dirs) {
    for (const file of walk(dir)) {
      files += 1;
      const body = fs.readFileSync(file, 'utf8');
      const flat = flatten(unescapeBuilt(body));
      for (const w of wins) {
        if (flat.includes(w)) hits += 1;
      }
    }
  }
  return { files, windows: wins.length, hits };
}

function main() {
  const p = (process.env.BOI_DRAFTING_TEXT_PATH || '').trim();
  if (!p) { console.error('BOI_DRAFTING_TEXT_PATH is not set; stopped'); process.exit(1); }
  let text;
  try { text = fs.readFileSync(p, 'utf8'); } catch { console.error('BOI_DRAFTING_TEXT_PATH file cannot be read; stopped'); process.exit(1); }
  if (text.trim() === '') { console.error('BOI_DRAFTING_TEXT_PATH file is empty; stopped'); process.exit(1); }
  const dirs = process.argv.slice(2);
  if (dirs.length === 0) { console.error('no browser output folder given; stopped'); process.exit(1); }
  const r = scan(text, dirs);
  console.log(`drafting text check: ${r.files} browser files, ${r.windows} windows, ${r.hits} hits`);
  if (r.hits > 0) { console.error('drafting text found in a browser file; stopped'); process.exit(1); }
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('check-drafting-text.mjs')) main();
