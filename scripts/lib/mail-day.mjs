// Mail day gate (order 51 item 3). Reports wait when the mail service's daily or monthly quota is near; essential
// mails never come here (alerts, a visitor's message, confirmations and the sign-in link always go, and are not read).
//
// The count lives at the mail service: GET https://api.resend.com/usage gives used and limit for the day and the month.
// It is read once per run, and only when a report is about to be sent. Every send can also answer
// x-resend-daily-quota; that header is logged, not used to decide.
//
// Answers for one send:
//   essential                                   -> 'send' (never read, never waits)
//   usage readable, under 80 percent            -> 'send'
//   usage readable, 80 percent or more          -> 'wait' (reports wait; 95 percent or more says so in the reason)
//   usage not readable                          -> 'unknown' (reports wait, one log line; essential mails still go)
// The percentage is the higher of the day and the month.
//
// Output: a line per wait or unknown, in the run summary when GITHUB_STEP_SUMMARY is set, else on stdout.
// A send that waits returns null from send(); the caller decides what to write (it must not treat null as an error).
//
// Shape of the usage reply: { daily: { used, limit }, monthly: { used, limit } }. This shape is assumed from the
// order's description and is NOT verified against the live endpoint yet. Any other shape reads as 'unknown'.

import { appendFileSync } from 'node:fs';

export const MAIL_LIMITS = Object.freeze({ waitAtPct: 80, onlyEssentialAtPct: 95 });
export const USAGE_URL = 'https://api.resend.com/usage';

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);

// Parse the usage reply. Returns { ok: true, dayUsed, dayLimit, monthUsed, monthLimit } or { ok: false, error }.
export function parseUsage(json) {
  const d = json?.daily;
  const m = json?.monthly;
  const dayUsed = num(d?.used);
  const dayLimit = num(d?.limit);
  const monthUsed = num(m?.used);
  const monthLimit = num(m?.limit);
  if ([dayUsed, dayLimit, monthUsed, monthLimit].some((x) => x === null) || dayLimit <= 0 || monthLimit <= 0) {
    return { ok: false, error: 'usage reply has no daily and monthly used and limit' };
  }
  return { ok: true, dayUsed, dayLimit, monthUsed, monthLimit };
}

// The answer for one send. Pure: no network, no output.
export function mailAnswer(usage, { essential = false } = {}) {
  if (essential) return { answer: 'send', reason: 'essential mail: always sent, not read' };
  if (!usage || !usage.ok) {
    return { answer: 'unknown', reason: `usage not readable (${usage?.error ?? 'no reading'}); report waits; essential mails still go` };
  }
  const dayPct = (usage.dayUsed / usage.dayLimit) * 100;
  const monthPct = (usage.monthUsed / usage.monthLimit) * 100;
  const pct = Math.max(dayPct, monthPct);
  const shown = `${pct.toFixed(1)} percent (day ${usage.dayUsed}/${usage.dayLimit}, month ${usage.monthUsed}/${usage.monthLimit})`;
  if (pct >= MAIL_LIMITS.onlyEssentialAtPct) return { answer: 'wait', reason: `at ${shown}: only essential mails go` };
  if (pct >= MAIL_LIMITS.waitAtPct) return { answer: 'wait', reason: `at ${shown}: reports wait` };
  return { answer: 'send', reason: `at ${shown}: under ${MAIL_LIMITS.waitAtPct} percent` };
}

// The header each send answers with. Logged only.
export function quotaHeader(res) {
  const v = res?.headers?.get?.('x-resend-daily-quota');
  return v === undefined || v === null ? null : v;
}

// One gate per script run. Reads the usage at most once (memoized), and only when a non-essential send is asked for.
export function createMailGate({ apiKey, fetchFn = fetch, summaryPath = process.env.GITHUB_STEP_SUMMARY, out = console.log } = {}) {
  let reading = null;
  const readOnce = () => {
    if (!reading) {
      reading = (async () => {
        if (!apiKey) return { ok: false, error: 'no mail API key in this run' };
        try {
          const res = await fetchFn(USAGE_URL, { headers: { Authorization: `Bearer ${apiKey}` } });
          if (!res.ok) return { ok: false, error: `usage read failed (HTTP ${res.status})` };
          return parseUsage(await res.json());
        } catch (e) {
          return { ok: false, error: `usage read failed (${e?.name ?? 'error'})` };
        }
      })();
    }
    return reading;
  };
  const line = (text) => {
    out(text);
    if (summaryPath) {
      try { appendFileSync(summaryPath, `${text}\n`); } catch { /* the stdout line is the record */ }
    }
  };
  return {
    // Returns the result of doSend() when the mail is sent, or null when it waits. Essential mails always call doSend().
    async send({ essential = false, label = 'mail' } = {}, doSend) {
      const usage = essential ? null : await readOnce();
      const { answer, reason } = mailAnswer(usage, { essential });
      if (answer === 'send') return doSend();
      line(`[mail waits] ${label}: ${reason}`);
      return null;
    },
    // For tests and the run summary: the reading, if one was taken.
    reading: () => reading,
  };
}
