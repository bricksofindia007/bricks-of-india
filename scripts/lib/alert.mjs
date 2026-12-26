// Check 11's alert sender, extracted verbatim from scripts/health-check.mjs
// (FP6.4, P4 Step 2) so the quota guards can reuse it instead of adding a new
// provider call (P4 email rule). Same Resend call, from-address, recipient
// (BRIEF_EMAIL) and test-mode behaviour: real sends only inside GitHub Actions
// or with FORCE_REAL_ALERTS=true.

import { alertMayGoOut } from './alert-scope.mjs';

const clean = (v) => (v ?? '').replace(/^\uFEFF/, '').trim();

export async function sendAlert(subject, body) {
  if (!alertMayGoOut()) { console.warn(`[alert not sent: this run is not from main] ${subject}`); return; }
  const RESEND_API_KEY = clean(process.env.RESEND_API_KEY);
  const BRIEF_EMAIL = clean(process.env.BRIEF_EMAIL);
  const IS_GITHUB_ACTIONS = process.env.GITHUB_ACTIONS === 'true';
  const FORCE_REAL_ALERTS = process.env.FORCE_REAL_ALERTS === 'true';
  if (!IS_GITHUB_ACTIONS && !FORCE_REAL_ALERTS) {
    console.warn(`[TEST MODE — not in GitHub Actions, alert NOT sent] ${subject}`);
    return;
  }
  if (!RESEND_API_KEY || !BRIEF_EMAIL) {
    console.warn(`ALERT (no email config): ${subject}`);
    return;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: 'Bricks of India <abhinav@bricksofindia.com>',
      to: [BRIEF_EMAIL],
      subject,
      html: `<pre style="font-family:monospace;font-size:14px;">${body}</pre>`,
    }),
  });
  if (!res.ok) {
    console.error(`Resend failed (${res.status}): ${await res.text()}`);
  } else {
    const sent = await res.json();
    console.log(`[alert] Email sent. ID: ${sent.id}`);
  }
}

// Checked sender: a send that did not go out throws. Used where the caller stores state only after a successful send
// (causeAlert) and by the alert_test input. Test mode (outside GitHub Actions, without FORCE_REAL_ALERTS) sends nothing and
// returns false; that is not a failure. Inside GitHub Actions, missing configuration and a non-OK reply from Resend throw.
// Returns true when the mail went out, 'already-sent' when Resend answers 409 for the same idempotency key (the mail is
// already out or being sent, so it is not sent again), and false in test mode. sendAlert above is unchanged: its other
// callers keep logging and carrying on.
export async function sendAlertChecked(subject, body, { idempotencyKey } = {}) {
  if (!alertMayGoOut()) { console.warn(`[alert not sent: this run is not from main] ${subject}`); return false; }
  const RESEND_API_KEY = clean(process.env.RESEND_API_KEY);
  const BRIEF_EMAIL = clean(process.env.BRIEF_EMAIL);
  const IS_GITHUB_ACTIONS = process.env.GITHUB_ACTIONS === 'true';
  const FORCE_REAL_ALERTS = process.env.FORCE_REAL_ALERTS === 'true';
  if (!IS_GITHUB_ACTIONS && !FORCE_REAL_ALERTS) {
    console.warn(`[TEST MODE — not in GitHub Actions, alert NOT sent] ${subject}`);
    return false;
  }
  if (!RESEND_API_KEY || !BRIEF_EMAIL) {
    throw new Error('alert not sent: RESEND_API_KEY or BRIEF_EMAIL is missing');
  }
  const headers = { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      from: 'Bricks of India <abhinav@bricksofindia.com>',
      to: [BRIEF_EMAIL],
      subject,
      html: `<pre style="font-family:monospace;font-size:14px;">${body}</pre>`,
    }),
  });
  if (res.status === 409 && idempotencyKey) {
    console.log(`[alert] already sent for key ${idempotencyKey} (Resend 409)`);
    return 'already-sent';
  }
  if (!res.ok) {
    throw new Error(`alert not sent: Resend failed (${res.status}): ${await res.text()}`);
  }
  const sent = await res.json();
  console.log(`[alert] Email sent. ID: ${sent.id}`);
  return true;
}
