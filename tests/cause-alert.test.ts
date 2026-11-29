import { describe, it, expect } from 'vitest';
import { causeDecision, causeShouldEmit } from '../scripts/lib/cause-alert.mjs';

describe('one email per cause, then silence until the state changes', () => {
  it('the first firing emails once', () => {
    expect(causeDecision(null, true)).toEqual({ emit: true, nextState: 'firing' });
  });

  it('a cause that keeps firing stays silent', () => {
    expect(causeDecision('firing', true)).toEqual({ emit: false, nextState: 'firing' });
  });

  it('a recovery resets the state, and the next firing emails again', () => {
    expect(causeDecision('firing', false)).toEqual({ emit: false, nextState: 'ok' });
    expect(causeDecision('ok', true)).toEqual({ emit: true, nextState: 'firing' });
  });

  it('a cause that is ok stays quiet', () => {
    expect(causeDecision(null, false)).toEqual({ emit: false, nextState: 'ok' });
    expect(causeDecision('ok', false)).toEqual({ emit: false, nextState: 'ok' });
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

describe('causeShouldEmit against the stored state', () => {
  it('two firings in a row email once; the stored state is firing', async () => {
    const rows: any[] = [];
    const sb = fakeSb(rows);
    expect(await causeShouldEmit(sb, 'guides-stale', true)).toBe(true);
    expect(await causeShouldEmit(sb, 'guides-stale', true)).toBe(false);
    expect(rows.find(r => r.key === 'cause:guides-stale').band).toBe('firing');
  });

  it('causes are kept separately', async () => {
    const rows: any[] = [];
    const sb = fakeSb(rows);
    expect(await causeShouldEmit(sb, 'guides-stale', true)).toBe(true);
    expect(await causeShouldEmit(sb, 'zero-articles-run', true)).toBe(true);
  });
});