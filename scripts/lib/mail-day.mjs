// Mail day gate. Reports wait when the mail service's usage is at 80 percent or more of a limit. Essential mails never
// come here: alerts, a visitor's message, confirmations and the sign-in link always go, and are not read.
//
// The count lives at the mail service: GET https://api.resend.com/usage returns emails.daily and emails.monthly, each
// with used, limit, sent, received and resets_at. A limit of null means that window has no cap and does not count.
// The usage is read once per run, and only when a report is about to be sent.
//
// Answers for one send:
//   essential                                      -> send (never read)
//   a window with a limit, reading at 80 percent+  -> wait (reports wait; at 95 percent+ the reason says only essential goes)
//   both windows without a limit (null)            -> send (no cap)
//   usage not readable (any error, any shape)      -> send, with one line in the run summary
// The percentage is the higher of the day and the month. Only a real reading at 80 percent or more makes a report wait.
//
// A waiting or unreadable report writes one line to the run summary (GITHUB_STEP_SUMMARY, or stdout). The brief's run
// then still ends green; a brief that waited has no brief mail that day, which is how the owner sees it.

import { appendFileSync } from 'node:fs';

export const MAIL_LIMITS = Object.freeze({ waitAtPct: 80, onlyEssentialAtPct: 95 });
export const USAGE_URL = 'https://api.resend.com/usage';

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);

// One window: { name, used, limit } where limit is null when the window has no cap. Null when the window is not in the reply.
function windowOf(name, w) {
  if (!w || typeof w !== 'object') return null;
  const limit = w.limit === null || w.limit === undefined ? null : num(w.limit);
  const used = num(w.used);
  if (limit !== null && (limit <= 0 || used === null)) return { name, unreadable: true };
  return { name, used, limit };
}

// Parse the usage reply. Returns { ok: true, windows } or { ok: false, error }.
export function parseUsage(json) {
  const e = json?.emails;
  const day = windowOf('day', e?.daily);
  const month = windowOf('month', e?.monthly);
  if (!day || !month) return { ok: false, error: 'usage reply has no emails.daily and emails.monthly' };
  if (day.unreadable || month.unreadable) return { ok: false, error: 'usage reply has a limit with no readable used count' };
  return { ok: true, windows: [day, month] };
}

// The answer for one send. Pure: no network, no output.
export function mailAnswer(usage, { essential = false } = {}) {
  if (essential) return { answer: 'send', unknown: false, reason: 'essential mail: always sent, not read' };
  if (!usage || !usage.ok) {
    return { answer: 'send', unknown: true, reason: `usage not readable (${usage?.error ?? 'no reading'}); the report goes` };
  }
  const capped = usage.windows.filter((w) => w.limit !== null);
  if (capped.length === 0) return { answer: 'send', unknown: false, reason: 'no cap on the day or the month' };
  const pctOf = (w) => (w.used / w.limit) * 100;
  const pct = Math.max(...capped.map(pctOf));
  const shown = capped.map((w) => `${w.name} ${w.used}/${w.limit}`).join(', ');
  const text = `${pct.toFixed(1)} percent (${shown})`;
  if (pct >= MAIL_LIMITS.onlyEssentialAtPct) return { answer: 'wait', unknown: false, reason: `at ${text}: only essential mails go` };
  if (pct >= MAIL_LIMITS.waitAtPct) return { answer: 'wait', unknown: false, reason: `at ${text}: reports wait` };
  return { answer: 'send', unknown: false, reason: `at ${text}: under ${MAIL_LIMITS.waitAtPct} percent` };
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
          if (!res.ok) return { ok: false, error: `usage read refused or failed (HTTP ${res.status})` };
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
      const { answer, unknown, reason } = mailAnswer(usage, { essential });
      if (answer === 'send') {
        if (unknown) line(`[mail goes, usage unreadable] ${label}: ${reason}`);
        return doSend();
      }
      line(`[mail waits] ${label}: ${reason}`);
      return null;
    },
    // For tests and the run summary: the reading, if one was taken.
    reading: () => reading,
  };
}
