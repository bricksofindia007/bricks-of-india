#!/usr/bin/env node
// Copies the private news writer rules into src/lib/news-writer-rules.ts, before the build or a writer job.
// Stops when the private file is not set, cannot be read, is not valid JSON, or is empty. Prints a count only, never the rules.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TARGET = path.join(ROOT, 'src/lib/news-writer-rules.ts');

export function writeNewsWriterRules(env = process.env, target = TARGET) {
  const p = (env.BOI_NEWS_WRITER_RULES_PATH || '').trim();
  if (!p) throw new Error('BOI_NEWS_WRITER_RULES_PATH is not set; stopped');
  let text;
  try { text = fs.readFileSync(p, 'utf8'); } catch { throw new Error('BOI_NEWS_WRITER_RULES_PATH file cannot be read; stopped'); }
  if (text.trim() === '') throw new Error('BOI_NEWS_WRITER_RULES_PATH file is empty; stopped');
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error('BOI_NEWS_WRITER_RULES_PATH file is not valid JSON; stopped'); }
  if (!parsed || !Array.isArray(parsed.not_news)) throw new Error('news writer rules are missing a required part; stopped');
  const out = `// Written by scripts/build/write-news-writer-rules.mjs from the private copy. Not committed.\nexport const RULES_JSON: string | null = ${JSON.stringify(text)};\n`;
  fs.writeFileSync(target, out, 'utf8');
  return parsed.not_news.length;
}

if (process.argv[1] && process.argv[1].endsWith('write-news-writer-rules.mjs')) {
  try {
    const n = writeNewsWriterRules();
    console.log(`news writer rules written: ${n} refused-topic rules`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
