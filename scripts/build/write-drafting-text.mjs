#!/usr/bin/env node
// Copies the private drafting-text module over the committed stub, before the build. Stops when the private file is
// not set, cannot be read, or is empty, so a build never ships without the text or with the stub by mistake.
// Prints a line count only, never the text.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TARGET = path.join(ROOT, 'src/lib/prompts/drafting-text.ts');

export function writeDraftingText(env = process.env, target = TARGET) {
  const p = (env.BOI_DRAFTING_TEXT_PATH || '').trim();
  if (!p) throw new Error('BOI_DRAFTING_TEXT_PATH is not set; stopped');
  let text;
  try { text = fs.readFileSync(p, 'utf8'); } catch { throw new Error('BOI_DRAFTING_TEXT_PATH file cannot be read; stopped'); }
  if (text.trim() === '') throw new Error('BOI_DRAFTING_TEXT_PATH file is empty; stopped');
  fs.writeFileSync(target, text, 'utf8');
  return text.split('\n').length;
}

if (process.argv[1] && process.argv[1].endsWith('write-drafting-text.mjs')) {
  try {
    const lines = writeDraftingText();
    console.log(`drafting text written: ${lines} lines`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
