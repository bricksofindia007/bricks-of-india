// Records one blocked (403) live check for the run's single alert. Called from the audit workflow on a 403.
// Usage: node scripts/ci/record-blocked-check.mjs <log.json> <headers.txt> <check name> <url>
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { parseRawHeaders } from './live-check-outcome.mjs';

const [logFile, headerFile, name, url] = process.argv.slice(2);
const prev = existsSync(logFile) ? JSON.parse(readFileSync(logFile, 'utf8')) : [];
prev.push({ name, url, status: 403, headers: parseRawHeaders(readFileSync(headerFile, 'utf8')) });
writeFileSync(logFile, JSON.stringify(prev));
console.log(`recorded blocked check: ${name}`);