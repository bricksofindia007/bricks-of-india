// A workflow that is switched off is not called stale: it is named once, with its state and the date GitHub gives.
// A failed state read leaves the workflow checked as before (fail honest).
import { describe, it, expect } from 'vitest';
import { evaluateFreshness, switchedOffLine, alertBody, WATCHLIST } from '../workers/boi-scheduler/src/freshness';

const NOW = Date.parse('2026-12-25T09:00:00Z');
const OLD = '2026-11-01T00:00:00Z'; // far past every interval: stale unless switched off
function allRecent(): Record<string, string> {
  const latest: Record<string, string> = {};
  for (const f of Object.keys(WATCHLIST)) latest[f] = '2026-12-25T08:00:00Z';
  return latest;
}

describe('switched-off workflows', () => {
  it('a switched-off social job with an old run is not stale, and is named with its state and date', () => {
    const latest: Record<string, string> = { ...allRecent(), 'social-automation.yml': OLD };
    const states = { 'social-automation.yml': { state: 'disabled_manually', since: '2026-12-01T10:00:00Z' } };
    const r = evaluateFreshness(latest, NOW, WATCHLIST, states);
    expect(r.stale.map((s) => s.file)).not.toContain('social-automation.yml');
    expect(r.off).toEqual([{ file: 'social-automation.yml', state: 'disabled_manually', since: '2026-12-01T10:00:00Z' }]);
    expect(switchedOffLine(r.off)).toBe('Switched off, not checked for freshness: social-automation.yml (disabled_manually since 2026-12-01).');
  });

  it('an active job with an old run is still stale (the switch does not hide real staleness)', () => {
    const latest: Record<string, string> = { ...allRecent(), 'radar.yml': OLD };
    const states = { 'radar.yml': { state: 'active', since: null } };
    const r = evaluateFreshness(latest, NOW, WATCHLIST, states);
    expect(r.stale.map((s) => s.file)).toContain('radar.yml');
    expect(r.off).toEqual([]);
  });

  it('a failed state read leaves the job checked as before: still stale when old', () => {
    const latest: Record<string, string> = { ...allRecent(), 'social-automation.yml': OLD };
    const states = { 'social-automation.yml': { error: 'HTTP 500' } };
    const r = evaluateFreshness(latest, NOW, WATCHLIST, states as never);
    expect(r.stale.map((s) => s.file)).toContain('social-automation.yml');
    expect(r.off).toEqual([]);
  });

  it('nothing switched off: no line at all', () => {
    expect(switchedOffLine([])).toBe('');
  });

  it('the alert body names the switched-off job on its own line when an alert goes out for another job', () => {
    const result = {
      checked: 15,
      stale: [{ file: 'radar.yml', kind: 'stale' as const, reason: 'last run 50.0 h ago' }],
      errors: [],
      off: [{ file: 'social-automation.yml', state: 'disabled_manually', since: '2026-12-01T10:00:00Z' }],
      ok: false,
    };
    const { text } = alertBody(result, 'owner/repo');
    expect(text).toContain('Switched off, not checked for freshness: social-automation.yml (disabled_manually since 2026-12-01).');
    expect(text).not.toContain('- social-automation.yml');
  });
});
