// Tests for the mail day gate (scripts/lib/mail-day.mjs). Made-up numbers only; no network.
import { test, describe } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseUsage, mailAnswer, createMailGate, MAIL_LIMITS } from './mail-day.mjs';

// The documented reply: emails.daily and emails.monthly, each with used, limit, sent, received, resets_at.
const reply = (dayUsed, dayLimit, monthUsed = 0, monthLimit = 100000) => ({
  emails: {
    daily: { used: dayUsed, limit: dayLimit, sent: dayUsed, received: 0, resets_at: '2026-12-26T00:00:00Z' },
    monthly: { used: monthUsed, limit: monthLimit, sent: monthUsed, received: 0, resets_at: '2027-01-01T00:00:00Z' },
  },
});
const okFetch = (body) => {
  const calls = [];
  const fetchFn = async (url) => { calls.push(url); return { ok: true, status: 200, json: async () => body }; };
  return { fetchFn, calls };
};
const usageOf = (pct) => parseUsage(reply(pct, 100));

describe('parseUsage: the documented reply shape', () => {
  test('reads the day and the month from emails.daily and emails.monthly', () => {
    const u = parseUsage(reply(10, 100, 40, 3000));
    assert.equal(u.ok, true);
    assert.deepEqual(u.windows.map((w) => [w.name, w.used, w.limit]), [['day', 10, 100], ['month', 40, 3000]]);
  });
  test('a limit of null means no cap for that window', () => {
    const u = parseUsage({ emails: { daily: { used: 5, limit: null }, monthly: { used: 40, limit: 3000 } } });
    assert.equal(u.ok, true);
    assert.equal(u.windows[0].limit, null);
  });
  test('both limits null: ok, and nothing is capped', () => {
    const u = parseUsage({ emails: { daily: { used: 5, limit: null }, monthly: { used: 40, limit: null } } });
    assert.equal(u.ok, true);
    assert.equal(mailAnswer(u).answer, 'send');
    assert.match(mailAnswer(u).reason, /no cap/);
  });
  test('a reply in any other shape is not readable', () => {
    assert.equal(parseUsage({ daily: { used: 1, limit: 100 }, monthly: { used: 1, limit: 100 } }).ok, false);
    assert.equal(parseUsage({ quota: 5 }).ok, false);
  });
  test('a limit with no readable used count is not readable, never zero', () => {
    assert.equal(parseUsage({ emails: { daily: { used: null, limit: 100 }, monthly: { used: 1, limit: null } } }).ok, false);
  });
});

describe('mailAnswer', () => {
  test('an essential mail is sent and not read, whatever the usage', () => {
    assert.equal(mailAnswer(null, { essential: true }).answer, 'send');
    assert.equal(mailAnswer(usageOf(99), { essential: true }).answer, 'send');
  });
  test('79.9 percent: a report is sent', () => assert.equal(mailAnswer(usageOf(79.9)).answer, 'send'));
  test('80 percent: a report waits', () => {
    const a = mailAnswer(usageOf(80));
    assert.equal(a.answer, 'wait');
    assert.match(a.reason, /reports wait/);
  });
  test('95 percent: a report waits and the reason says only essential mails go', () => {
    const a = mailAnswer(usageOf(95));
    assert.equal(a.answer, 'wait');
    assert.match(a.reason, /only essential mails go/);
  });
  test('the higher of the day and the month decides', () => {
    assert.equal(mailAnswer(parseUsage(reply(10, 100, 2900, 3000))).answer, 'wait');
  });
  test('an uncapped window is left out of the percentage', () => {
    const u = parseUsage({ emails: { daily: { used: 999, limit: null }, monthly: { used: 10, limit: 100 } } });
    assert.equal(mailAnswer(u).answer, 'send');
  });
  test('usage not readable: the report goes, flagged unknown (never a silent wait)', () => {
    const a = mailAnswer({ ok: false, error: 'usage read refused or failed (HTTP 401)' });
    assert.equal(a.answer, 'send');
    assert.equal(a.unknown, true);
    assert.match(a.reason, /the report goes/);
  });
  test('thresholds are the set values', () => {
    assert.deepEqual(MAIL_LIMITS, { waitAtPct: 80, onlyEssentialAtPct: 95 });
  });
});

describe('createMailGate', () => {
  test('reads the usage once per run, however many reports are sent', async () => {
    const { fetchFn, calls } = okFetch(reply(10, 100));
    const gate = createMailGate({ apiKey: 'k', fetchFn, summaryPath: '', out: () => {} });
    let sends = 0;
    await gate.send({ essential: false, label: 'a' }, async () => { sends++; return 'ok'; });
    await gate.send({ essential: false, label: 'b' }, async () => { sends++; return 'ok'; });
    assert.equal(calls.length, 1);
    assert.equal(sends, 2);
  });
  test('an essential mail never reads the usage', async () => {
    const { fetchFn, calls } = okFetch(reply(99, 100));
    const gate = createMailGate({ apiKey: 'k', fetchFn, summaryPath: '', out: () => {} });
    assert.equal(await gate.send({ essential: true, label: 'alert' }, async () => 'sent'), 'sent');
    assert.equal(calls.length, 0);
  });
  test('a waiting report returns null, does not call doSend, and writes one line to the summary', async () => {
    const { fetchFn } = okFetch(reply(85, 100));
    const out = [];
    const summary = join(mkdtempSync(join(tmpdir(), 'mail-day-')), 'summary.md');
    const gate = createMailGate({ apiKey: 'k', fetchFn, summaryPath: summary, out: (t) => out.push(t) });
    let called = false;
    const r = await gate.send({ essential: false, label: 'weekly report' }, async () => { called = true; return 'x'; });
    assert.equal(r, null);
    assert.equal(called, false);
    assert.equal(out.length, 1);
    assert.match(readFileSync(summary, 'utf8'), /\[mail waits\] weekly report: at 85\.0 percent/);
  });
  test('a refused usage read (401, a key that can only send) lets the report go, with one line', async () => {
    const out = [];
    const refused = async () => ({ ok: false, status: 401, json: async () => ({}) });
    const gate = createMailGate({ apiKey: 'k', fetchFn: refused, summaryPath: '', out: (t) => out.push(t) });
    let called = false;
    const r = await gate.send({ essential: false, label: 'morning brief' }, async () => { called = true; return 'sent'; });
    assert.equal(r, 'sent');
    assert.equal(called, true);
    assert.equal(out.length, 1);
    assert.match(out[0], /\[mail goes, usage unreadable\] morning brief: .*HTTP 401/);
  });
  test('no key in the run: the report goes, with one line; essential still goes', async () => {
    const out = [];
    const gate = createMailGate({ apiKey: '', fetchFn: okFetch({}).fetchFn, summaryPath: '', out: (t) => out.push(t) });
    assert.equal(await gate.send({ essential: false, label: 'digest' }, async () => 'sent'), 'sent');
    assert.match(out[0], /usage unreadable/);
    assert.equal(await gate.send({ essential: true, label: 'alert' }, async () => 'sent'), 'sent');
  });
  test('a failed read (network) lets the report go', async () => {
    const failing = async () => { throw Object.assign(new Error('network'), { name: 'TypeError' }); };
    const gate = createMailGate({ apiKey: 'k', fetchFn: failing, summaryPath: '', out: () => {} });
    assert.equal(await gate.send({ essential: false, label: 'report' }, async () => 'sent'), 'sent');
  });
  test('the brief-shaped reply from the documentation, at 80 percent, waits the brief', async () => {
    const { fetchFn } = okFetch(reply(80, 100));
    const gate = createMailGate({ apiKey: 'k', fetchFn, summaryPath: '', out: () => {} });
    assert.equal(await gate.send({ essential: false, label: 'morning brief' }, async () => 'sent'), null);
  });
});
