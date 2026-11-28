#!/usr/bin/env node
// Deploy-time check for the boi-scheduler Worker (order 1984 item 2e, decision D-23).
// After a production deploy, the live Worker's cron schedules must equal the top-level triggers.crons in
// workers/boi-scheduler/wrangler.jsonc. Read-only: one GET to the Cloudflare API. Exits 1 on any difference.
// The token and account come from the environment and are never printed. Staging crons are not checked.
import fs from 'node:fs';

const CONFIG = 'workers/boi-scheduler/wrangler.jsonc';
const SCRIPT_NAME = 'boi-scheduler';

/** Pure. Top-level triggers.crons from the wrangler file text (JSON with // comments). Throws if absent. */
export function topLevelCrons(jsonc) {
  const stripped = jsonc
    .split('\n')
    .map((line) => line.replace(/^\s*\/\/.*$/, '').replace(/\s\/\/.*$/, ''))
    .join('\n');
  let obj;
  try {
    obj = JSON.parse(stripped);
  } catch (err) {
    throw new Error(`wrangler file is not valid JSON after removing comments: ${err.message}`);
  }
  const crons = obj?.triggers?.crons;
  if (!Array.isArray(crons)) throw new Error('no top-level triggers.crons array in the wrangler file');
  return [...crons].sort();
}

const CLOUDFLARE_DAY = { SUN: 1, MON: 2, TUE: 3, WED: 4, THU: 5, FRI: 6, SAT: 7 }; // Cloudflare: 1 = Sunday

function dayValue(token, cron) {
  const u = token.trim().toUpperCase();
  if (CLOUDFLARE_DAY[u]) return CLOUDFLARE_DAY[u];
  if (/^\d+$/.test(u)) return Number(u);
  throw new Error(`unknown day "${token}" in cron "${cron}"`);
}

/**
 * Pure. One cron in a canonical form: the five fields separated by single spaces, and the day-of-week field as sorted
 * Cloudflare numbers (1 = Sunday). Day names (TUE), numbers (3), ranges (MON-FRI), lower case and spaces after commas
 * all give the same result, so the file and the live schedule compare on meaning.
 */
export function normalizeCron(cron) {
  const parts = String(cron).trim().replace(/\s*,\s*/g, ",").split(/\s+/);
  if (parts.length !== 5) return parts.join(' ');
  const dow = parts[4];
  let dowOut;
  if (dow === '*') {
    dowOut = '*';
  } else {
    const days = new Set();
    for (const item of dow.split(',').map((s) => s.trim()).filter(Boolean)) {
      const range = item.split('-');
      if (range.length === 2) {
        const from = dayValue(range[0], cron);
        const to = dayValue(range[1], cron);
        for (let d = from; d <= to; d++) days.add(d);
      } else {
        days.add(dayValue(item, cron));
      }
    }
    dowOut = [...days].sort((x, y) => x - y).join(',');
  }
  return [parts[0], parts[1], parts[2], parts[3], dowOut].join(' ');
}

/** Pure. Compares the file's crons with the live schedules, both normalised. Equal sets (with the same counts) are ok. */
export function cronsMatch(fileCrons, liveCrons) {
  const a = fileCrons.map(normalizeCron).sort();
  const b = liveCrons.map(normalizeCron).sort();
  const missing = a.filter((c) => !b.includes(c)); // in the file, not live
  const extra = b.filter((c) => !a.includes(c)); // live, not in the file
  return { ok: missing.length === 0 && extra.length === 0 && a.length === b.length, missing, extra };
}

async function liveCrons(accountId, token) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${SCRIPT_NAME}/schedules`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Cloudflare schedules API returned HTTP ${res.status}`);
  const body = await res.json();
  return (body.result?.schedules ?? []).map((s) => s.cron);
}

async function main() {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !accountId) {
    console.error('::error::CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID is not set; the schedule check cannot run.');
    process.exit(1);
  }
  const fileCrons = topLevelCrons(fs.readFileSync(CONFIG, 'utf8'));
  const live = await liveCrons(accountId, token);
  const result = cronsMatch(fileCrons, live);
  console.log(`file crons: ${fileCrons.join(' | ')}`);
  console.log(`live crons: ${[...live].sort().join(' | ')}`);
  if (!result.ok) {
    console.error(`::error::live schedule differs from ${CONFIG}. missing live: [${result.missing.join(', ')}] extra live: [${result.extra.join(', ')}]`);
    process.exit(1);
  }
  console.log('OK: live schedule matches the file.');
}

if (process.argv[1] && process.argv[1].endsWith('check-scheduler-crons.mjs')) {
  main().catch((err) => {
    console.error(`::error::${err.message}`);
    process.exit(1);
  });
}
