// Tests for the mail day gate (scripts/lib/mail-day.mjs). Made-up numbers only; no network.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseUsage, mailAnswer, createMailGate, MAIL_LIMITS } from './mail-day.mjs';

const reply = (dayUsed, dayLimit, monthUsed = 0, monthLimit = 100000) => ({
  daily: { used: dayUsed, limit: dayLimit },
  monthly: { used: monthUsed, limit: monthLimit },
});
const okFetch = (body) => {
  const calls = [];
  const fetchFn = async (url) => { calls.push(url); return { ok: true, status: 200, json: async () => body }; };
  return { fetchFn, calls };
};
const ok = (pct) => parseUsage(reply(pct, 100));

describe('parseUsage', () => {
  test('reads the day and the month', () => {
    assert.deepEqual(parseUsage(reply(10, 100, 40, 3000)), { ok: true, dayUsed: 10, dayLimit: 100, monthUsed: 40, monthLimit: 3000 });
  });
  test('an unknown shape is not readable, never zero', () => {
    assert.equal(parseUsage({ quota: 5 }).ok, false);
    assert.equal(parseUsage({ daily: { used: 1, limit: 0 }, monthly: { used: 1, limit: 10 } }).ok, false);
  });
});

describe('mailAnswer', () => {
  test('an essential mail is sent and not read, whatever the usage', () => {
    assert.equal(mailAnswer(null, { essential: true }).answer, 'send');
    assert.equal(mailAnswer(ok(99), { essential: true }).answer, 'send');
  });
  test('79.9 percent: a report is sent', () => assert.equal(mailAnswer(ok(79.9)).answer, 'send'));
  test('80 percent: a report waits', () => {
    const a = mailAnswer(ok(80));
    assert.equal(a.answer, 'wait');
    assert.match(a.reason, /reports wait/);
  });
  test('95 percent: a report waits and the reason says only essential mails go', () => {
    const a = mailAnswer(ok(95));
    assert.equal(a.answer, 'wait');
    assert.match(a.reason, /only essential mails go/);
  });
  test('the higher of the day and the month decides', () => {
    assert.equal(mailAnswer(parseUsage(reply(10, 100, 2900, 3000))).answer, 'wait');
  });
  test('usage not readable: unknown, and the report waits', () => {
    const a = mailAnswer({ ok: false, error: 'usage read failed (HTTP 500)' });
    assert.equal(a.answer, 'unknown');
    assert.match(a.reason, /essential mails still go/);
  });
  test('thresholds are the order numbers', () => {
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
  test('usage unreadable (no key): the report waits with one line; essential still sends', async () => {
    const out = [];
    const gate = createMailGate({ apiKey: '', fetchFn: okFetch({}).fetchFn, summaryPath: '', out: (t) => out.push(t) });
    assert.equal(await gate.send({ essential: false, label: 'digest' }, async () => 'sent'), null);
    assert.match(out[0], /usage not readable/);
    assert.equal(await gate.send({ essential: true, label: 'alert' }, async () => 'sent'), 'sent');
  });
  test('a failed usage read is never zero: the report waits', async () => {
    const failing = async () => { throw Object.assign(new Error('network'), { name: 'TypeError' }); };
    const gate = createMailGate({ apiKey: 'k', fetchFn: failing, summaryPath: '', out: () => {} });
    assert.equal(await gate.send({ essential: false, label: 'report' }, async () => 'sent'), null);
  });
});
