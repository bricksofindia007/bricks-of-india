// Daily AI caps: the warn and stop mails. Reads today's per-model counts once per run (one request) and sends at most one
// mail per level per trigger per UTC day, through the central alert sender (sendAlertChecked). Its idempotency key makes a
// repeat send a no-op, so an hourly run cannot send the same level twice. This job refuses nothing: the refusal is in the
// call guard (src/lib/spend-guard-pilot.ts), which reads the same counts with the same limits (config/spend-limits.json).
//
// Triggers: each provider (its calls or tokens reached warn or stop), and 'rupees' (the shared rupee line).
// If the counts cannot be read, the job fails and says so; no mail is sent on a guess.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { sendAlertChecked } from '../lib/alert.mjs';

export const PROVIDERS = Object.freeze(['gemini', 'groq', 'cerebras']);
export const LIMITS = JSON.parse(readFileSync(new URL('../../config/spend-limits.json', import.meta.url), 'utf8'));

/** Pure. ok below the warning fraction of a cap, warn from it, stop at or past the cap. */
export function levelFor(used, cap, warnFraction) {
  if (used >= cap) return 'stop';
  if (used >= cap * warnFraction) return 'warn';
  return 'ok';
}

/** Pure. The shared rupee line: stop at the stop line or the absolute ceiling, warn at the warn line. */
export function rupeeLevel(inr, limits = LIMITS) {
  const r = limits.rupee_stop;
  if (inr >= r.stop_inr || inr >= r.absolute_ceiling_inr) return 'stop';
  if (inr >= r.warn_inr) return 'warn';
  return 'ok';
}

/**
 * Pure. rows: today's rows [{ day, provider, calls, input_tokens, output_tokens, rupees }]. Rows of another day are ignored.
 * Returns the mails due: [{ key, trigger, level, subject, body }]. Empty when every level is ok.
 */
export function dayAlerts(rows, day, limits = LIMITS) {
  if (!Array.isArray(rows)) throw new Error('usage rows are not a list');
  const w = limits.ai.warn_fraction;
  const used = Object.fromEntries(PROVIDERS.map((p) => [p, { calls: 0, tokens: 0 }]));
  let rupees = 0;
  for (const r of rows) {
    if (r.day !== undefined && r.day !== day) continue;
    rupees += Number(r.rupees) || 0;
    if (!used[r.provider]) continue;
    used[r.provider].calls += Number(r.calls) || 0;
    used[r.provider].tokens += (Number(r.input_tokens) || 0) + (Number(r.output_tokens) || 0);
  }
  const alerts = [];
  for (const p of PROVIDERS) {
    const cfg = limits.ai.providers[p];
    const levels = [levelFor(used[p].calls, cfg.daily_calls, w), levelFor(used[p].tokens, cfg.daily_tokens, w)];
    const level = levels.includes('stop') ? 'stop' : levels.includes('warn') ? 'warn' : 'ok';
    if (level !== 'ok') alerts.push(mail(day, p, level, `${p}: ${used[p].calls} calls, ${used[p].tokens} tokens today (caps ${cfg.daily_calls} calls, ${cfg.daily_tokens} tokens)`));
  }
  const rl = rupeeLevel(rupees, limits);
  if (rl !== 'ok') alerts.push(mail(day, 'rupees', rl, `all providers: Rs ${rupees.toFixed(2)} today (warn Rs ${limits.rupee_stop.warn_inr}, stop Rs ${limits.rupee_stop.stop_inr})`));
  return alerts;
}

function mail(day, trigger, level, detail) {
  const word = level === 'stop' ? 'STOP reached: calls are refused' : 'WARNING: 60% of a daily cap';
  return {
    key: `ai-day-${day}-${trigger}-${level}`,
    trigger,
    level,
    subject: `AI daily cap ${level}: ${trigger} (${day})`,
    body: `${word}.\n${detail}.\nThe counts reset at midnight UTC. Nothing else is sent for this level today.`,
  };
}

/** Reads today's rows. Throws when the answer is not usable: the job then stops and says so. */
export async function readDayRows(fetchFn, url, key, day) {
  const q = `${url}/rest/v1/ai_model_usage?day=eq.${day}&select=day,provider,model,calls,input_tokens,output_tokens,rupees`;
  const res = await fetchFn(q, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`count not read (HTTP ${res.status})`);
  const rows = await res.json();
  if (!Array.isArray(rows)) throw new Error('count not read (reply is not a list)');
  return rows;
}

async function main() {
  const day = new Date().toISOString().slice(0, 10);
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (!url || !key) throw new Error('not run: the database address or the service key is not set in this run');
  const rows = await readDayRows(fetch, url, key, day);
  const alerts = dayAlerts(rows, day);
  for (const a of alerts) {
    const r = await sendAlertChecked(a.subject, a.body, { idempotencyKey: a.key });
    console.log(`[daily-limits] a ${a.level} mail: ${r === 'already-sent' ? 'already sent today' : r ? 'sent' : 'not sent (test mode or not from main)'}`);
  }
  console.log(`[daily-limits] ${day}: ${rows.length} row(s) read; ${alerts.length} level(s) at warn or stop`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(`[daily-limits] FAILED: ${e.message}. No mail was sent on a guess.`); process.exitCode = 1; });
}
