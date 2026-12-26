import { describe, it, expect } from 'vitest';
import { alertTestRequested, alertTestMessage } from '../scripts/lib/alert-test.mjs';

describe('the alert_test input', () => {
  it('is on only when ALERT_TEST is the string true', () => {
    expect(alertTestRequested({ ALERT_TEST: 'true' })).toBe(true);
    expect(alertTestRequested({ ALERT_TEST: 'false' })).toBe(false);
    expect(alertTestRequested({ ALERT_TEST: '' })).toBe(false);
    expect(alertTestRequested({})).toBe(false);
  });

  it('the subject carries TEST and the body says no state was written', () => {
    const m = alertTestMessage(new Date('2026-12-01T00:00:00Z'));
    expect(m.subject).toContain('TEST');
    expect(m.body).toContain('No alert state was read or written');
  });
});
