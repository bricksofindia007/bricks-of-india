#!/usr/bin/env node
// P12 (#443, FP2.1): seed staging with production's public content so data fixes rehearse on real rows.
// Run by .github/workflows/seed-staging.yml (its own environment + approval), manually and after every
// staging rebuild, AFTER that workflow has applied staging's pending migrations (so both schemas match).
//
//   PROD_URL=<ci_readonly> STAGING_URL=<staging postgres> OUT_DIR=seed-out node scripts/ci/seed-staging.mjs
//
// * Production is read ONLY as ci_readonly (read-only role, SELECT on exactly these tables; migrations
//   20260929200000 and 20261001010000 for price_history). The script refuses any other production user.
// * Staging is written in ONE transaction: sets gets ONLY the columns data fixes change (UPDATE on rows
//   staging already has -- its own catalogue / price data is untouched), then news_articles / reviews /
//   guides are truncated and reloaded with every column (the site selects * from them). Any error rolls
//   everything back. None of the tables holds an email, IP address or user id (P12 check against the baseline).
// * Evidence: per table, the production count, the staging count and an md5 fingerprint over the copied
//   columns on both sides (hashes only -- the repo and its artifacts are public). The transaction commits
//   only if they match.
// Failure behaviour (G14): nothing is written unless every table matches; the job fails loudly.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { PROD_REF } from './prod-reference.mjs';
export { PROD_REF };
export const HISTORY_TRIGGER = 'trg_price_history_on_change';
export const PUBLISH_GATE_TRIGGER = 'review_publish_gate';
// mode 'replace' = truncate + reload every column.
// mode 'columns' = UPDATE only the listed columns on rows staging already has (by id); no inserts, and
//   no other column is touched, so staging's own catalogue / price pipeline data stays as it is (P12 q3).
//   sets: exactly the columns approved data fixes change -- is_gwp + gwp_parent_set_number (#433),
//   pieces (#412 catalogue fix). None of them fires the name/theme/year index-tier trigger.
//   A new fix that changes another sets column adds it here first (data-fixes README).
export const TABLES = [
  // (g) catalogue health: theme (17-unknown-themes.sql); MRP columns (457 fixes, 3 Oct 2026). On staging this also refreshes the index-tier
  // trigger's inputs for those rows, which only brings staging closer to production.
  { table: 'sets', mode: 'columns', columns: ['is_gwp', 'gwp_parent_set_number', 'pieces', 'theme', 'lego_mrp_inr', 'mrp_verified', 'mrp_review_reason'], skipInFingerprint: [] },
  { table: 'news_articles', mode: 'replace', skipInFingerprint: [] },
  { table: 'guides', mode: 'replace', skipInFingerprint: [] },
  // #450 (P14 round 4, Tier 2 approved): the lego.in history fix is rehearsed on a faithful copy.
  // ci_readonly SELECT from migration 20261001010000. Set ids, store ids, prices, stock flags and
  // timestamps only; no personal data.
  { table: 'price_history', mode: 'replace', skipInFingerprint: [] },
  // (g) catalogue health, wrong-match purge (17-wrong-store-matches.sql). Needs the Tier 2 grant
  // migration 20261001200000 (ci_readonly SELECT on store_prices) first.
  { table: 'store_prices', mode: 'replace', skipInFingerprint: [] },
  // Order 0900: reviews load AFTER store_prices. review_publish_gate (20261016120000) refuses a review
  // insert whose set has no store_prices row, so reviews must not load while store_prices is empty.
  // The gate stays on; it is not disabled for the load.
  { table: 'reviews', mode: 'replace', skipInFingerprint: [] },
];

export function fingerprintSql(table, cols, where = '', from = `public.${table}`) {
  const row = cols.map((c) => `coalesce(${q(c)}::text, '<null>')`).join(` || '|' || `);
  return `select count(*) || ' ' || coalesce(md5(string_agg(md5(${row}), '' order by id::text)), '-') from ${from} ${where}`;
}

// 'columns' mode: only the listed columns, only rows that differ, only ids staging already has.
export function columnsUpdateSql(table, cols) {
  const upd = cols.filter((c) => c !== 'id');
  const set = upd.map((c) => `${q(c)} = s.${q(c)}`).join(', ');
  const where = `(${upd.map((c) => `t.${q(c)}`).join(', ')}) is distinct from (${upd.map((c) => `s.${q(c)}`).join(', ')})`;
  return `update public.${table} t set ${set} from seed_${table} s where t.id = s.id and ${where};`;
}

// Replace tables load through a temp table so identity columns (guides.id is GENERATED ALWAYS) keep
// production's ids: OVERRIDING SYSTEM VALUE is a no-op on tables without one.
export function replaceSql(table, cols) {
  const list = cols.map(q).join(', ');
  return `insert into public.${table} (${list}) overriding system value select ${list} from seed_${table};`;
}

const q = (c) => `"${c.replace(/"/g, '""')}"`;

function psql(url, args, input) {
  const r = spawnSync('psql', [url, '-X', '-q', '-v', 'ON_ERROR_STOP=1', ...args], {
    input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, PGCONNECT_TIMEOUT: '15' },
  });
  return { ok: r.status === 0, out: (r.stdout ?? '').replace(/\r/g, '').trim(), err: (r.stderr ?? '').replace(/\r/g, '').trim() };
}
// ci_readonly defaults to statement_timeout 10s; SET in the same session (the pooler may drop PGOPTIONS).
const TIMEOUT = ['-c', "set statement_timeout = '120s'"];
function one(url, sql) { const r = psql(url, ['-At', ...TIMEOUT, '-c', sql]); if (!r.ok) throw new Error(r.err); return r.out; }

// One query per table: each column with whether it is generated (always generated, or has an expression).
// A generated column is computed by the database from other columns, so it cannot be inserted; it is left out.
export function columnsSql(table) {
  return `select column_name, (is_generated <> 'NEVER' or generation_expression is not null) from information_schema.columns where table_schema = 'public' and table_name = '${table}' order by ordinal_position`;
}
// psql -At prints "name|t" or "name|f" per line.
export function parseColumns(text) {
  return text.split('\n').filter(Boolean).map((line) => {
    const cut = line.lastIndexOf('|');
    return { name: line.slice(0, cut), generated: line.slice(cut + 1) === 't' };
  });
}
// The columns the copy may carry: every column that is not generated, in table order.
export function copyableColumns(cols) {
  return cols.filter((c) => !c.generated).map((c) => c.name);
}
// Sets that production's reviews (set_id) or news articles (set_number) point at. Read from production as
// ci_readonly, non-generated columns only. Staging gets an INSERT only for a set id it does not have, before the
// reviews load (their foreign key needs the set). Staging's other sets are not touched.
export function referencedSetsSql(cols) {
  const list = cols.map(q).join(', ');
  return `select ${list} from public.sets where id in (select set_id from public.reviews where set_id is not null) or set_number in (select set_number from public.news_articles where set_number is not null) order by id`;
}
export function referencedSetsLoadSql(cols, file) {
  const list = cols.map(q).join(', ');
  return [
    `create temp table seed_sets_ref as select ${list} from public.sets with no data;`,
    `\\copy seed_sets_ref (${list}) from '${file.replace(/\\/g, '/')}' with (format csv)`,
    // Refuse (and roll everything back) if a referenced set_number exists on staging under a different id.
    `do $$ begin if exists (select 1 from seed_sets_ref r join public.sets s on s.set_number = r.set_number and s.id <> r.id) then raise exception 'referenced set_number exists on staging under another id'; end if; end $$;`,
    `select 'sets_added|' || (select count(*) from seed_sets_ref r where not exists (select 1 from public.sets s where s.id = r.id));`,
    `insert into public.sets (${list}) select ${list} from seed_sets_ref r where not exists (select 1 from public.sets s where s.id = r.id);`,
  ].join('\n');
}

function columnInfo(url, table) {
  return parseColumns(one(url, columnsSql(table)));
}

async function main() {
  const PROD = process.env.PROD_URL, STG = process.env.STAGING_URL, OUT = process.env.OUT_DIR ?? 'seed-out';
  if (!PROD || !STG) throw new Error('PROD_URL and STAGING_URL are required');
  if (STG.includes(PROD_REF)) throw new Error('STAGING_URL points at the production project -- refusing');
  if (!PROD.includes(PROD_REF)) throw new Error('PROD_URL is not the production project -- refusing');
  fs.mkdirSync(OUT, { recursive: true });
  const log = [];
  const say = (s) => { console.log(s); log.push(s); };

  const prodUser = one(PROD, 'select current_user');
  if (prodUser !== 'ci_readonly') throw new Error(`production must be read as ci_readonly, got ${prodUser} -- refusing`);
  if (one(PROD, 'show transaction_read_only') !== 'on') throw new Error('production session is not read-only -- refusing');
  say('## seed-staging (P12, #443)');
  say(`production read as ${prodUser} (read-only); staging written in one transaction`);

  const plan = [];
  for (const t of TABLES) {
    // Generated columns are skipped on both sides: the copy never carries them, and the staging check below
    // only accepts a column that staging can take as a plain value.
    const scInfo = columnInfo(STG, t.table);
    const scCopy = copyableColumns(scInfo);
    const pc = t.mode === 'columns' ? ['id', ...t.columns] : copyableColumns(columnInfo(PROD, t.table));
    const generatedOnStaging = pc.filter((c) => scInfo.find((x) => x.name === c)?.generated);
    if (generatedOnStaging.length) throw new Error(`${t.table}: column(s) ${generatedOnStaging.join(', ')} are generated on staging and cannot be loaded -- remove them from the list`);
    const missing = pc.filter((c) => !scCopy.includes(c));
    if (missing.length) throw new Error(`${t.table}: staging lacks column(s) ${missing.join(', ')} -- run staging migrations first`);
    const file = path.resolve(OUT, `${t.table}.csv`);
    const x = psql(PROD, [...TIMEOUT, '-c', `\\copy (select ${pc.map(q).join(', ')} from public.${t.table} order by id) to '${file.replace(/\\/g, '/')}' with (format csv)`]);
    if (!x.ok) throw new Error(`${t.table}: export failed: ${x.err}`);
    const fpCols = pc.filter((c) => !t.skipInFingerprint.includes(c));
    const prodFp = one(PROD, fingerprintSql(t.table, fpCols));
    plan.push({ ...t, cols: pc, fpCols, file, prodFp });
    say(`export ${t.table}: ${prodFp.split(' ')[0]} rows, ${pc.length} columns`);
  }

  // Sets that reviews and news point at: copied from production where staging lacks the id (see referencedSetsSql).
  const setsCols = copyableColumns(columnInfo(PROD, 'sets'));
  const setsMissing = setsCols.filter((c) => !copyableColumns(columnInfo(STG, 'sets')).includes(c));
  if (setsMissing.length) throw new Error(`sets: staging lacks column(s) ${setsMissing.join(', ')} -- run staging migrations first`);
  const refFile = path.resolve(OUT, 'sets-referenced.csv');
  const xr = psql(PROD, [...TIMEOUT, '-c', `\\copy (${referencedSetsSql(setsCols)}) to '${refFile.replace(/\\/g, '/')}' with (format csv)`]);
  if (!xr.ok) throw new Error(`sets (referenced): export failed: ${xr.err}`);
  const refRows = Number(one(PROD, `select count(*) from (${referencedSetsSql(setsCols)}) r`));
  say(`export sets (referenced by reviews or news): ${refRows} rows`);
  const refSets = { cols: setsCols, file: refFile };

  const res = psql(STG, ['-At', '-f', '-'], buildLoadSql(plan, refSets));
  if (!res.ok) throw new Error(`staging load rolled back: ${res.err}`);
  fs.rmSync(refFile, { force: true }); // never upload content: the repo is public
  finish(plan, res, OUT, log, say);
}

/** One staging transaction. The final DO block compares fingerprints and raises (rolling back) on any mismatch. */
/** @param {{cols: string[], file: string} | null} [refSets] sets that reviews and news reference (see referencedSetsSql) */
export function buildLoadSql(plan, refSets = null) {
  const lines = ['begin;'];
  for (const t of plan) {
    const list = t.cols.map(q).join(', ');
    // 'columns' mode can't use LIKE (NOT NULL on the columns it doesn't carry); it holds just id + the listed columns.
    lines.push(t.mode === 'columns'
      ? `create temp table seed_${t.table} on commit drop as select ${list} from public.${t.table} with no data;`
      : `create temp table seed_${t.table} (like public.${t.table}) on commit drop;`);
    lines.push(`\\copy seed_${t.table} (${list}) from '${t.file.replace(/\\/g, '/')}' with (format csv)`);
  }
  for (const t of plan.filter((p) => p.mode === 'columns')) lines.push(columnsUpdateSql(t.table, t.cols));
  // Referenced sets go in before reviews load (reviews.set_id needs them). Only missing ids are inserted.
  if (refSets) lines.push(referencedSetsLoadSql(refSets.cols, refSets.file));
  const replace = plan.filter((p) => p.mode === 'replace');
  if (replace.length) lines.push(`truncate ${replace.map((p) => `public.${p.table}`).join(', ')};`);
  // Loading store_prices would fire its price-history trigger and add a history row per store price, so
  // price_history would no longer equal production (seed 37176409045, 4 Oct). Off for this transaction only.
  const quiet = replace.some((p) => p.table === 'store_prices') ? HISTORY_TRIGGER : null;
  if (quiet) lines.push(`alter table public.store_prices disable trigger ${quiet};`);
  // review_publish_gate (20261016120000) refuses an INSERT of a review with no confirmed source, or whose set has
  // no store listing. The copy re-inserts reviews that already exist in production (63 have no confirmed source, and
  // they predate the gate), so the gate is off for the reviews reload only. It is switched back on right after that
  // insert, still inside the transaction, so a failed load rolls the switch back with everything else.
  for (const t of replace) {
    const gated = t.table === 'reviews';
    if (gated) lines.push(`alter table public.reviews disable trigger ${PUBLISH_GATE_TRIGGER};`);
    lines.push(replaceSql(t.table, t.cols));
    if (gated) lines.push(`alter table public.reviews enable trigger ${PUBLISH_GATE_TRIGGER};`);
  }
  if (quiet) lines.push(`alter table public.store_prices enable trigger ${quiet};`);
  lines.push(`select setval(pg_get_serial_sequence('public.guides', 'id'), coalesce(max(id), 1)) from public.guides;`);
  const checks = plan.map((t) => {
    if (t.mode !== 'columns') return `  if (${fingerprintSql(t.table, t.fpCols)}) <> '${t.prodFp}' then raise exception 'seed mismatch on ${t.table}'; end if;`;
    // the loaded copy must equal production (CSV integrity), and staging must equal that copy on the ids both have
    const both = (other) => `where id in (select id from ${other})`;
    return [
      `  if (${fingerprintSql(t.table, t.fpCols, '', `seed_${t.table}`)}) <> '${t.prodFp}' then raise exception 'seed copy of ${t.table} differs from production'; end if;`,
      `  if (${fingerprintSql(t.table, t.fpCols, both(`seed_${t.table}`))}) <> (${fingerprintSql(t.table, t.fpCols, both(`public.${t.table}`), `seed_${t.table}`)}) then raise exception 'seed mismatch on ${t.table}'; end if;`,
    ].join('\n');
  });
  lines.push(`do $$ begin\n${checks.join('\n')}\nend $$;`);
  lines.push(...plan.map((t) => `select '${t.table}|' || (select count(*) from public.${t.table});`));
  lines.push(...plan.filter((t) => t.mode === 'columns').map((t) =>
    `select '${t.table}:not_on_staging|' || (select count(*) from seed_${t.table} s where not exists (select 1 from public.${t.table} x where x.id = s.id));`));
  lines.push('commit;');
  return lines.join('\n') + '\n';
}

function finish(plan, res, OUT, log, say) {
  const counts = Object.fromEntries(res.out.split('\n').filter((l) => l.includes('|')).map((l) => l.split('|')).map(([k, v]) => [k, Number(v)]));
  const evidence = { tables: plan.map((t) => ({
    table: t.table, mode: t.mode, columns: t.cols, production_rows: Number(t.prodFp.split(' ')[0]), staging_rows_after: counts[t.table],
    ...(t.mode === 'columns' ? { production_rows_not_on_staging: counts[`${t.table}:not_on_staging`] } : {}), fingerprint_match: true,
  })) };
  for (const e of evidence.tables) say(`${e.table} (${e.mode}${e.mode === 'columns' ? `: ${e.columns.join(', ')}` : ''}): production ${e.production_rows}, staging after ${e.staging_rows_after}` +
    `${e.mode === 'columns' ? `, production rows not on staging ${e.production_rows_not_on_staging} (left alone)` : ''}, fingerprint match`);
  if (counts.sets_added !== undefined) say(`sets referenced by reviews or news and missing on staging: inserted ${counts.sets_added} (other staging sets left alone)`);
  for (const t of plan) fs.rmSync(t.file, { force: true }); // never upload content: the repo is public
  fs.writeFileSync(path.join(OUT, 'evidence-seed.json'), JSON.stringify(evidence, null, 1));
  fs.writeFileSync(path.join(OUT, 'evidence-seed.md'), log.join('\n') + '\n');
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, log.join('\n\n') + '\n');
}

if (process.argv[1]?.endsWith('seed-staging.mjs')) main().catch((e) => { console.error(`seed-staging FAILED: ${e.message}`); process.exit(1); });
