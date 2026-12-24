#!/usr/bin/env node
// GitHub refuses a workflow file whose workflow-level or job-level env uses the runner, steps or job
// contexts: those are allowed only inside steps. This check reads each workflow file and reports every such env.
// Usage: node scripts/ci/workflow-context-check.mjs [directory]   (default .github/workflows). Exit 1 on a finding.
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';

const BAD = /\b(runner|steps|job)\.[A-Za-z_]/;

function exprStrings(env) {
  return Object.entries(env ?? {}).filter(([, v]) => typeof v === 'string' && /\$\{\{/.test(v) && BAD.test(v)).map(([k]) => k);
}

/** Returns [{where, names}] for each workflow-level or job-level env that uses a step-only context. */
export function badContexts(doc) {
  const out = [];
  const top = exprStrings(doc?.env);
  if (top.length) out.push({ where: 'workflow env', names: top });
  for (const [job, def] of Object.entries(doc?.jobs ?? {})) {
    const names = exprStrings(def?.env);
    if (names.length) out.push({ where: `job ${job} env`, names });
  }
  return out;
}

export function checkDir(dir) {
  const findings = [];
  for (const f of fs.readdirSync(dir).filter((n) => /\.ya?ml$/.test(n)).sort()) {
    const doc = parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const b of badContexts(doc)) findings.push({ file: f, ...b });
  }
  return findings;
}

const isMain = Boolean(process.argv[1]) && import.meta.url === new URL(`file:///${path.resolve(process.argv[1]).replace(/\\/g, '/')}`).href;
if (isMain) {
  const dir = process.argv[2] ?? '.github/workflows';
  const findings = checkDir(dir);
  console.log(`Workflow context check: ${findings.length} finding(s).`);
  for (const f of findings) console.log(`  ${f.file}: ${f.where} (${f.names.join(', ')})`);
  process.exit(findings.length ? 1 : 0);
}
