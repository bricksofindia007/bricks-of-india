import { describe, expect, it } from 'vitest';
import { nextGuard, REPEAT_MS } from '../scripts/lib/guard-notices.mjs';

const at = (iso: string) => new Date(iso);

describe('one mail per guard change', () => {
  it('sends one closed mail for the first held job, naming it', () => {
    const r = nextGuard({}, { now: at('2026-12-22T10:00:00Z'), job: 'radar', blocked: true, detail: 'egress' });
    expect(r.mail?.kind).toBe('closed');
    expect(r.mail?.body).toContain('- radar');
    expect(r.next.closed).toBe(true);
  });

  it('a second job held while closed sends nothing and joins the held list', () => {
    const first = nextGuard({}, { now: at('2026-12-22T10:00:00Z'), job: 'radar', blocked: true, detail: 'egress' });
    const second = nextGuard(first.next, { now: at('2026-12-22T10:05:00Z'), job: 'brief', blocked: true, detail: 'egress' });
    expect(second.mail).toBeNull();
    expect(Object.keys(second.next.held).sort()).toEqual(['brief', 'radar']);
  });

  it('two jobs in the same minute: the second one, reading the first one\'s state, does not send', () => {
    const a = nextGuard({}, { now: at('2026-12-22T10:00:00Z'), job: 'radar', blocked: true });
    const b = nextGuard(a.next, { now: at('2026-12-22T10:00:00Z'), job: 'snapshot-prices', blocked: true });
    expect(a.mail).not.toBeNull();
    expect(b.mail).toBeNull();
  });

  it('repeats the closed mail at most every 3 days, and not before', () => {
    const a = nextGuard({}, { now: at('2026-12-22T10:00:00Z'), job: 'radar', blocked: true });
    const early = nextGuard(a.next, { now: new Date(Date.parse('2026-12-22T10:00:00Z') + REPEAT_MS - 60_000), job: 'radar', blocked: true });
    expect(early.mail).toBeNull();
    const due = nextGuard(a.next, { now: new Date(Date.parse('2026-12-22T10:00:00Z') + REPEAT_MS), job: 'radar', blocked: true });
    expect(due.mail?.kind).toBe('closed');
  });

  it('sends one open mail when the guard opens, naming the jobs that were held, and clears the held list', () => {
    const a = nextGuard({}, { now: at('2026-12-22T10:00:00Z'), job: 'radar', blocked: true });
    const b = nextGuard(a.next, { now: at('2026-12-22T11:00:00Z'), job: 'brief', blocked: true });
    const open = nextGuard(b.next, { now: at('2026-12-22T12:00:00Z'), job: 'radar', blocked: false });
    expect(open.mail?.kind).toBe('open');
    expect(open.mail?.body).toContain('brief');
    expect(open.next.closed).toBe(false);
    expect(open.next.held).toEqual({});
    const again = nextGuard(open.next, { now: at('2026-12-22T12:05:00Z'), job: 'radar', blocked: false });
    expect(again.mail).toBeNull();
  });

  it('a new close after an open sends its own closed mail at once', () => {
    const a = nextGuard({}, { now: at('2026-12-22T10:00:00Z'), job: 'radar', blocked: true });
    const open = nextGuard(a.next, { now: at('2026-12-22T11:00:00Z'), job: 'radar', blocked: false });
    const b = nextGuard(open.next, { now: at('2026-12-22T12:00:00Z'), job: 'radar', blocked: true });
    expect(b.mail?.kind).toBe('closed');
  });

  it('marks a held video job so the closed mail says there is no video today', () => {
    const r = nextGuard({}, { now: at('2026-12-22T10:00:00Z'), job: 'vidp4-generate', blocked: true, video: true });
    expect(r.mail?.body).toContain('no video today');
  });

  it('an open guard that was never closed sends nothing', () => {
    expect(nextGuard({}, { now: at('2026-12-22T10:00:00Z'), job: 'radar', blocked: false }).mail).toBeNull();
  });
});
