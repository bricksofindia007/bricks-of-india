import { describe, it, expect, vi } from 'vitest';
import { causeDecision, causeAlert } from '../scripts/lib/cause-alert.mjs';

describe('one email per cause, then one all-clear', () => {
  it('the first firing emails once', () => {
    expect(causeDecision(null, true)).toEqual({ emit: 'firing', nextState: 'firing' });
  });

  it('a cause that keeps firing stays silent', () => {
    expect(causeDecision('firing', true)).toEqual({ emit: null, nextState: 'firing' });
  });

  it('a recovery sends one cleared email, and the next firing emails again', () => {
    expect(causeDecision('firing', false)).toEqual({ emit: 'cleared', nextState: 'ok' });
    expect(causeDecision('ok', true)).toEqual({ emit: 'firing', nextState: 'firing' });
  });

  it('a cause that is ok stays quiet', () => {
    expect(causeDecision(null, false)).toEqual({ emit: null, nextState: 'ok' });
    expect(causeDecision('ok', false)).toEqual({ emit: null, nextState: 'ok' });
  });
});

describe('causeAlert: store only after a successful send', () => {
  it('a firing sends once and stores firing', async () => {
    const rows: any[] = [];
    const sb = fakeSb(rows);
    const onFiring = vi.fn(async () => {});
    const onCleared = vi.fn(async () => {});
    expect(await causeAlert(sb, 'guides-stale', true, { onFiring, onCleared })).toBe('firing');
    expect(onFiring).toHaveBeenCalledTimes(1);
    expect(rows.find((r) => r.key === 'cause:guides-stale').band).toBe('firing');
  });

  it('a failed send leaves the old state, so the next run sends again', async () => {
    const rows: any[] = [];
    const sb = fakeSb(rows);
    const failing = vi.fn(async () => { throw new Error('resend down'); });
    await expect(causeAlert(sb, 'guides-stale', true, { onFiring: failing, onCleared: async () => {} })).rejects.toThrow('resend down');
    expect(rows.find((r) => r.key === 'cause:guides-stale')).toBeUndefined();
    const ok = vi.fn(async () => {});
    expect(await causeAlert(sb, 'guides-stale', true, { onFiring: ok, onCleared: async () => {} })).toBe('firing');
    expect(ok).toHaveBeenCalledTimes(1);
  });

  it('a recovery sends one cleared email and stores ok; a second recovery run is silent', async () => {
    const rows: any[] = [{ key: 'cause:zero-articles-run', band: 'firing' }];
    const sb = fakeSb(rows);
    const onCleared = vi.fn(async () => {});
    expect(await causeAlert(sb, 'zero-articles-run', false, { onFiring: async () => {}, onCleared })).toBe('cleared');
    expect(await causeAlert(sb, 'zero-articles-run', false, { onFiring: async () => {}, onCleared })).toBeNull();
    expect(onCleared).toHaveBeenCalledTimes(1);
    expect(rows.find((r) => r.key === 'cause:zero-articles-run').band).toBe('ok');
  });

  it('a failed cleared send keeps firing, so the all-clear is retried', async () => {
    const rows: any[] = [{ key: 'cause:guides-stale', band: 'firing' }];
    const sb = fakeSb(rows);
    await expect(causeAlert(sb, 'guides-stale', false, { onFiring: async () => {}, onCleared: async () => { throw new Error('down'); } })).rejects.toThrow();
    expect(rows.find((r) => r.key === 'cause:guides-stale').band).toBe('firing');
  });

  it('causes are kept separately', async () => {
    const rows: any[] = [];
    const sb = fakeSb(rows);
    const cb = { onFiring: async () => {}, onCleared: async () => {} };
    expect(await causeAlert(sb, 'guides-stale', true, cb)).toBe('firing');
    expect(await causeAlert(sb, 'zero-articles-run', true, cb)).toBe('firing');
  });
});

function fakeSb(rows: any[]): any {
  return {
    from(table: string) {
      expect(table).toBe('alert_state');
      const q: any = {
        select() { return q; },
        eq(_c: string, v: string) { q.key = v; return q; },
        async maybeSingle() { return { data: rows.find((r: any) => r.key === q.key) ?? null, error: null }; },
        async upsert(row: any) { const i = rows.findIndex((r: any) => r.key === row.key); if (i >= 0) rows[i] = row; else rows.push(row); return { error: null }; },
      };
      return q;
    },
  };
}
