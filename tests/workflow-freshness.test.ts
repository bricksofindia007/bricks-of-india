// The workflow freshness check (the script the watchdog job runs): a switched-off workflow is named, not called stale;
// a failed switch read leaves it checked as before; held and paused lists are kept; the mail names what is off.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error plain .mjs script without types
import { checkAll, switchedOffLine, mailLines, WATCHLIST } from '../scripts/ci/workflow-freshness.mjs';

const NOW = Date.parse('2026-12-25T09:00:00Z');
const OLD = '2026-11-01T00:00:00Z'; // older than every interval
const REPO = 'owner/repo';

// A fake `gh api` answer: the switch (workflows/<file>) and the latest run (.../runs?...).
function fakeGh(opts: { states?: Record<string, { state: string; updated_at?: string } | 'error'>; lastRun?: Record<string, string | null> }) {
  return (cmd: string): string => {
    const m = cmd.match(/workflows\/([^/"?]+)(\/runs)?/);
    if (!m) throw new Error('unexpected command');
    const file = m[1];
    if (m[2]) {
      const at = opts.lastRun?.[file] ?? NOWISH();
      return JSON.stringify({ workflow_runs: at === null ? [] : [{ created_at: at }] });
    }
    const st = opts.states?.[file];
    if (st === 'error') throw new Error('HTTP 500');
    if (!st) return JSON.stringify({ state: 'active' });
    return JSON.stringify(st);
  };
}
function NOWISH() { return '2026-12-25T08:00:00Z'; }

describe('the workflow freshness check', () => {
  it('a switched-off social job with an old run is not stale, and is named with its state and date', () => {
    const exec = fakeGh({
      states: { 'social-automation.yml': { state: 'disabled_manually', updated_at: '2026-12-01T10:00:00Z' } },
      lastRun: { 'social-automation.yml': OLD },
    });
    const r = checkAll({ repo: REPO, now: NOW, exec });
    expect(r.stale.map((s: { file: string }) => s.file)).not.toContain('social-automation.yml');
    expect(r.off).toEqual([{ file: 'social-automation.yml', state: 'disabled_manually', since: '2026-12-01T10:00:00Z' }]);
    expect(switchedOffLine(r.off)).toBe('Switched off, not checked for freshness: social-automation.yml (disabled_manually since 2026-12-01).');
  });

  it('an active workflow with an old run is still stale, with the same wording as before', () => {
    const exec = fakeGh({ lastRun: { 'radar.yml': OLD } });
    const r = checkAll({ repo: REPO, now: NOW, exec });
    const radar = r.stale.find((s: { file: string }) => s.file === 'radar.yml');
    expect(radar).toBeTruthy();
    expect(radar.reason).toMatch(/^last run \d+\.\dh ago, expected within ~48h \(24h interval x2\)$/);
    expect(r.off).toEqual([]);
  });

  it('a failed switch read leaves the workflow checked as before: still stale when old', () => {
    const exec = fakeGh({ states: { 'social-automation.yml': 'error' }, lastRun: { 'social-automation.yml': OLD } });
    const r = checkAll({ repo: REPO, now: NOW, exec });
    expect(r.stale.map((s: { file: string }) => s.file)).toContain('social-automation.yml');
    expect(r.off).toEqual([]);
  });

  it('a held workflow is not alerted and a paused one is not alerted (both as before)', () => {
    const exec = fakeGh({ lastRun: { 'radar.yml': OLD, 'retiring-soon.yml': OLD } });
    const r = checkAll({ repo: REPO, now: NOW, exec, held: ['radar'] });
    const files = r.stale.map((s: { file: string }) => s.file);
    expect(files).not.toContain('radar.yml');
    expect(files).not.toContain('retiring-soon.yml');
    expect(r.log.some((l: string) => l.includes('HELD by the quota guard') && l.includes('radar.yml'))).toBe(true);
  });

  it('nothing switched off: no line', () => {
    expect(switchedOffLine([])).toBe('');
  });

  it('the mail names what is switched off on its own line', () => {
    const lines = mailLines({
      stale: [{ file: 'radar.yml', reason: 'last run 50.0h ago' }],
      errors: [],
      off: [{ file: 'social-automation.yml', state: 'disabled_manually', since: '2026-12-01T10:00:00Z' }],
    }, REPO);
    expect(lines).toContain('Switched off, not checked for freshness: social-automation.yml (disabled_manually since 2026-12-01).');
    expect(lines.some((l: string) => l.startsWith('- social-automation.yml'))).toBe(false);
  });

  it('the watchlist is unchanged (same files, same intervals as before)', () => {
    expect(Object.keys(WATCHLIST)).toHaveLength(15);
    expect(WATCHLIST['social-automation.yml']).toEqual([192, 1]);
  });

  it('the workflow runs this module (not an inline copy)', () => {
    const wf = readFileSync(join(__dirname, '..', '.github', 'workflows', 'workflow-freshness-watchdog.yml'), 'utf8');
    expect(wf).toContain('node scripts/ci/workflow-freshness.mjs');
    expect(wf).not.toContain('const WATCHLIST');
  });
});
