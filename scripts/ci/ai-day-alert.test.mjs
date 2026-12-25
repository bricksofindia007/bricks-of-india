// Tests for the daily AI cap mails (scripts/ci/ai-day-alert.mjs). Made-up counts only; no network.
import { describe, it, expect } from 'vitest';
import { dayAlerts, readDayRows, levelFor, rupeeLevel, LIMITS } from './ai-day-alert.mjs';

const DAY = '2026-12-25';
const cap = LIMITS.ai.providers.gemini;
const row = (provider, over = {}) => ({ day: DAY, provider, model: 'm', calls: 0, input_tokens: 0, output_tokens: 0, rupees: 0, ...over });

describe('levels', () => {
  it('ok below 60%, warn from 60%, stop at 100%', () => {
    expect(levelFor(239, 400, 0.6)).toBe('ok');
    expect(levelFor(240, 400, 0.6)).toBe('warn');
    expect(levelFor(400, 400, 0.6)).toBe('stop');
  });
  it('rupee line: warn at 8, stop at 13 and at the 100 ceiling', () => {
    expect(rupeeLevel(7.99)).toBe('ok');
    expect(rupeeLevel(8)).toBe('warn');
    expect(rupeeLevel(13)).toBe('stop');
    expect(rupeeLevel(100)).toBe('stop');
  });
});

describe('dayAlerts', () => {
  it('under warn: no mail', () => {
    expect(dayAlerts([row('gemini', { calls: 10 })], DAY)).toEqual([]);
  });
  it('at warn: one warn mail for that provider, keyed by day, trigger and level', () => {
    const a = dayAlerts([row('gemini', { calls: 240 })], DAY);
    expect(a.map((x) => [x.trigger, x.level, x.key])).toEqual([['gemini', 'warn', `ai-day-${DAY}-gemini-warn`]]);
  });
  it('at stop: a stop mail, with its own key (a warn and a stop are two mails in a day)', () => {
    const a = dayAlerts([row('gemini', { calls: cap.daily_calls })], DAY);
    expect(a.map((x) => x.level)).toEqual(['stop']);
    expect(a[0].key).toBe(`ai-day-${DAY}-gemini-stop`);
  });
  it('tokens count too: at the token cap it is a stop', () => {
    const a = dayAlerts([row('groq', { input_tokens: LIMITS.ai.providers.groq.daily_tokens })], DAY);
    expect(a.map((x) => [x.trigger, x.level])).toEqual([['groq', 'stop']]);
  });
  it('two services together: the rupee line counts all providers', () => {
    const a = dayAlerts([row('gemini', { rupees: 6 }), row('cerebras', { rupees: 6.5 })], DAY);
    expect(a.map((x) => [x.trigger, x.level])).toEqual([['rupees', 'warn']]);
    const b = dayAlerts([row('gemini', { rupees: 7 }), row('groq', { rupees: 6.5 })], DAY);
    expect(b.map((x) => [x.trigger, x.level])).toEqual([['rupees', 'stop']]);
  });
  it('a new day: yesterday\'s high counts do not alert today', () => {
    const yesterday = { ...row('gemini', { calls: cap.daily_calls }), day: '2026-12-24' };
    expect(dayAlerts([yesterday], DAY)).toEqual([]);
  });
  it('rows that are not a list fail, so nothing is sent on a guess', () => {
    expect(() => dayAlerts({ message: 'x' }, DAY)).toThrow(/not a list/);
  });
});

describe('readDayRows', () => {
  it('a failed read throws, and the job stops', async () => {
    const fetchFn = async () => ({ ok: false, status: 500, json: async () => ({}) });
    await expect(readDayRows(fetchFn, 'https://x.example', 'k', DAY)).rejects.toThrow(/count not read \(HTTP 500\)/);
  });
  it('a usable read returns the rows and asks only for today', async () => {
    let asked = '';
    const fetchFn = async (url) => { asked = url; return { ok: true, status: 200, json: async () => [row('gemini', { calls: 3 })] }; };
    const rows = await readDayRows(fetchFn, 'https://x.example', 'k', DAY);
    expect(rows).toHaveLength(1);
    expect(asked).toContain(`day=eq.${DAY}`);
  });
});
