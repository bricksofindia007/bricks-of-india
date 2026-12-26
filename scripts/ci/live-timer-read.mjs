#!/usr/bin/env node
// Live schedule read (read-only, started by hand). Reads the cron schedules the production scheduler Worker
// runs live and compares them with the production triggers in workers/boi-scheduler/wrangler.jsonc on this
// checkout. Prints "match" or "no match" with the differing crons. Changes nothing. Never prints the token.
//
// Needs CLOUDFLARE_API_TOKEN (read access to Workers scripts) and CLOUDFLARE_ACCOUNT_ID.
// If either is missing, or the read is refused, the step stops with a line saying so.
import fs from 'node:fs';

const SCRIPT = 'boi-scheduler';
const SITE_FILE = 'workers/boi-scheduler/wrangler.jsonc';

/** The production cron list: the first "triggers": { "crons": [...] } in the file (jsonc, comments allowed). */
export function parseSiteCrons(text) {
  const m = text.match(/"triggers"\s*:\s*\{\s*"crons"\s*:\s*\[([^\]]*)\]/);
  if (!m) throw new Error('no production crons found in the site wrangler file');
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1].trim()).filter(Boolean);
}

/** Compare as sets: order and duplicates do not matter. */
export function compareCrons(site, live) {
  const s = new Set(site), l = new Set(live);
  const onlyInSite = [...s].filter((x) => !l.has(x)).sort();
  const onlyInLive = [...l].filter((x) => !s.has(x)).sort();
  return { same: onlyInSite.length === 0 && onlyInLive.length === 0, onlyInSite, onlyInLive };
}

async function readLive(token, accountId) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${SCRIPT}/schedules`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`the schedule read was refused (HTTP ${res.status}); nothing compared`);
  const body = await res.json();
  return (body?.result?.schedules ?? []).map((s) => s.cron).filter(Boolean);
}

const token = (process.env.CLOUDFLARE_API_TOKEN ?? '').trim();
const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID ?? '').trim();
if (!token || !accountId) {
  console.log('live schedule read: stopped; the deploy token or the account id is not set');
  process.exit(1);
}

let live;
try {
  live = await readLive(token, accountId);
} catch (exc) {
  console.log(`live schedule read: ${exc.message}`);
  process.exit(1);
}

const site = parseSiteCrons(fs.readFileSync(SITE_FILE, 'utf8'));
const diff = compareCrons(site, live);
console.log(`site crons: ${site.length}; live crons: ${live.length}`);
if (diff.same) {
  console.log('match: the live schedules are the production triggers');
} else {
  console.log('no match');
  for (const c of diff.onlyInSite) console.log(`  only in site file: ${c}`);
  for (const c of diff.onlyInLive) console.log(`  only in live: ${c}`);
  process.exitCode = 1;
}
