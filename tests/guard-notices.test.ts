import { afterEach, describe, expect, it, vi } from 'vitest';
import { stepGuards as stepGuardsRaw, trustedReading, istDate } from '../scripts/lib/guard-notices.mjs';
import { sendAlertChecked } from '../scripts/lib/alert.mjs';

// The step returns plain state and mail objects; typed loosely so the tests can read them.
const stepGuards = (states: any, opts: any): any => stepGuardsRaw(states, opts);
const at = (iso: string) => new Date(iso);
const closedUpload = (iso: string) => ({ upload: { closed: true, closedSince: iso, held: { 'vidp4-generate': { since: iso, detail: 'x', video: true } } } });

describe('one mail per guard change, kept per guard', () => {
  it('sends one closed mail when a guard closes, and no repeat while it stays closed', () => {
    const first = stepGuards({}, { now: at('2026-12-22T10:00:00Z'), job: 'radar', decisions: { upload: { allowed: false, detail: 'full' } } });
    expect(first.mails.upload?.kind).toBe('closed');
    expect(first.mails.upload?.body).toContain('- radar');
    const later = stepGuards({ upload: first.pending.upload }, { now: at('2026-12-26T10:00:00Z'), job: 'snapshot-prices', decisions: { upload: { allowed: false, detail: 'full' } } });
    expect(later.mails.upload).toBeUndefined();
    expect(Object.keys(later.pending.upload.held).sort()).toEqual(['radar', 'snapshot-prices']);
  });

  it('sends one open mail when a run that checked the guard finds it open, and none after', () => {
    const opened = stepGuards(closedUpload('2026-12-22T10:00:00Z'), { now: at('2026-12-23T08:00:00Z'), job: 'radar', decisions: { upload: { allowed: true } } });
    expect(opened.mails.upload?.kind).toBe('open');
    expect(opened.mails.upload?.body).toContain('vidp4-generate');
    expect(opened.pending.upload.closed).toBe(false);
    const again = stepGuards({ upload: opened.pending.upload }, { now: at('2026-12-23T09:00:00Z'), job: 'radar', decisions: { upload: { allowed: true } } });
    expect(again.mails.upload).toBeUndefined();
  });

  it('upload closed, then a job that needs only read passes: no mail, and upload is still closed', () => {
    const states = closedUpload('2026-12-22T10:00:00Z');
    const r = stepGuards(states, { now: at('2026-12-23T08:00:00Z'), job: 'brief', decisions: { read: { allowed: true } } });
    expect(r.mails).toEqual({});
    expect(r.pending.upload).toBeUndefined(); // the run did not check upload, so upload's state is untouched
    expect(states.upload.closed).toBe(true);
  });

  it('a run that checked two guards steps each one separately', () => {
    const r = stepGuards({}, { now: at('2026-12-22T10:00:00Z'), job: 'radar', decisions: { read: { allowed: false, detail: 'r' }, write: { allowed: true } } });
    expect(r.mails.read?.kind).toBe('closed');
    expect(r.mails.write).toBeUndefined();
    expect(r.pending.write.closed).toBe(false);
  });

  it('the mail key is per guard, per kind and per IST day, and fits in 256 characters', () => {
    const r = stepGuards({}, { now: at('2026-12-24T10:00:00Z'), job: 'radar', decisions: { upload: { allowed: false } } });
    expect(r.mails.upload?.key).toBe('quota-guard/upload/closed/2026-12-24');
    expect(r.mails.upload.key.length).toBeLessThanOrEqual(256);
  });

  it('the IST date rolls over at 18:30 UTC', () => {
    expect(istDate(at('2026-12-24T18:29:00Z'))).toBe('2026-12-24');
    expect(istDate(at('2026-12-24T18:31:00Z'))).toBe('2026-12-25');
  });

  it('a simulated or unreadable reading does not move the guards', () => {
    expect(trustedReading({ simulated: true }, { liveUnreadable: false })).toBe(false);
    expect(trustedReading({ simulated: false }, { liveUnreadable: true })).toBe(false);
    expect(trustedReading({ simulated: false }, { liveUnreadable: false })).toBe(true);
  });
});

describe('the checked sender and the idempotency key', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  function stubResend(status: number, body: unknown) {
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    vi.stubEnv('RESEND_API_KEY', 'test-key');
    vi.stubEnv('BRIEF_EMAIL', 'to@example.com');
    vi.stubEnv('GITHUB_REF', 'refs/heads/main');
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('sends the key in the Idempotency-Key header and returns true on success', async () => {
    const f = stubResend(200, { id: 'abc' });
    expect(await sendAlertChecked('s', 'b', { idempotencyKey: 'quota-guard/upload/closed/2026-12-24' })).toBe(true);
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toBe('quota-guard/upload/closed/2026-12-24');
  });

  it('a 409 for the same key counts as already sent', async () => {
    stubResend(409, { name: 'concurrent_idempotent_requests' });
    expect(await sendAlertChecked('s', 'b', { idempotencyKey: 'k' })).toBe('already-sent');
  });

  it('any other failure throws, so the state is kept and the mail is tried again', async () => {
    stubResend(500, { message: 'boom' });
    await expect(sendAlertChecked('s', 'b', { idempotencyKey: 'k' })).rejects.toThrow(/Resend failed \(500\)/);
  });
});
