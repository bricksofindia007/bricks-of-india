// Gives the site Worker its named secrets at deploy (order 56 amendment 6, A2). Run before `wrangler deploy`.
//  - Only names are printed. A value is never printed, logged or written anywhere but the secrets file.
//  - A secret the Worker already has is not touched (no change, no removal). Only missing ones are added, through the
//    deploy's own --secrets-file, which is additive (wrangler help: omitted secrets are not deleted).
//  - A named secret that is empty in the repository stops the deploy with one plain line.
//  - If the Worker's secret list cannot be read, the deploy stops: nothing can be known about what it would change.
// Usage: node scripts/ci/worker-secrets.mjs <production|staging> [wrangler config]
// Env: the secret values by name, SECRETS_FILE (where to write the JSON file), CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.
import { execFileSync } from 'node:child_process';
import { writeFileSync, appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// name: the secret; always: must be present in the repository (empty stops the deploy); on a Worker without it: required.
export const NAMES = [
  { name: 'SIGN_IN_HASH_KEY', always: true },
  { name: 'GOOGLE_CLIENT_ID', always: true },
  { name: 'GOOGLE_CLIENT_SECRET', always: true },
  { name: 'TURNSTILE_SECRET_KEY', always: true },
];
export const STAGING_EXTRA = [{ name: 'RESEND_API_KEY', always: false }];

// Pure: decides what to do. existing is a Set of the Worker's current secret names; env holds the repository values.
// A required name (always) that is empty stops the deploy, even if the Worker has it. A name the Worker already has is kept
// as it is. A missing name that is empty stops the deploy; a missing one with a value is added.
export function planSecrets({ existing, env, names }) {
  const empty = [];
  const toAdd = {};
  const kept = [];
  for (const { name, always } of names) {
    if (existing.has(name) && !always) { kept.push(name); continue; }
    if (!env[name]) { empty.push(name); continue; }
    if (existing.has(name)) { kept.push(name); continue; }
    toAdd[name] = env[name];
  }
  return { empty, toAdd, kept };
}

function listNames(config) {
  const args = ['wrangler', 'secret', 'list', '--format', 'json'];
  if (config) args.push('--config', config);
  const out = execFileSync('npx', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const parsed = JSON.parse(out);
  return new Set(parsed.map((s) => s.name));
}

export function main(argv, env) {
  const [mode, config] = argv;
  const names = mode === 'staging' ? [...NAMES, ...STAGING_EXTRA] : NAMES;
  let existing;
  try { existing = listNames(config || ''); } catch { console.log('Deploy stopped: the Worker\'s secret list could not be read, so nothing was changed.'); return 1; }
  const plan = planSecrets({ existing, env, names });
  if (plan.empty.length) { console.log(`Deploy stopped: these repository secrets are empty: ${plan.empty.join(', ')}.`); return 1; }
  const adding = Object.keys(plan.toAdd);
  if (adding.length && env.SECRETS_FILE) {
    writeFileSync(env.SECRETS_FILE, JSON.stringify(plan.toAdd), { mode: 0o600 });
    console.log(`Secrets added with this deploy (names only): ${adding.join(', ')}.`);
  } else {
    console.log('No secret is added with this deploy.');
  }
  if (plan.kept.length) console.log(`Already on the Worker, not changed (names only): ${plan.kept.join(', ')}.`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `has_file=${adding.length ? 'true' : 'false'}\n`);
  return 0;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) process.exitCode = main(process.argv.slice(2), process.env);
