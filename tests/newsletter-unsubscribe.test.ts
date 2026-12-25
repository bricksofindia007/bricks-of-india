// One-tap newsletter unsubscribe: link and header token, GET never deletes, POST deletes one row, no address in any log line.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const ID = '3f1c2e4a-9b7d-4c5e-8a1f-0d2b3c4e5f60';
const OTHER = '7a8b9c0d-1e2f-4a3b-9c8d-7e6f5a4b3c2d';
const KEY = 'test-key-not-a-secret';
const EMAIL = 'reader.example@example.com';

const deleted: string[] = [];
const sentMails: Array<{ headers?: Record<string, string>; text: string; html: string }> = [];
const logs: unknown[][] = [];

vi.mock('@/lib/supabase', () => ({
  createServerClient: () => ({
    from: () => ({
      delete: () => ({
        eq: async (_col: string, val: string) => {
          deleted.push(val);
          return { error: null };
        },
      }),
      insert: () => ({
        select: () => ({ single: async () => ({ data: { id: ID }, error: null }) }),
      }),
    }),
  }),
}));

vi.mock('resend', () => ({
  Resend: class {
    emails = {
      send: async (m: { headers?: Record<string, string>; text: string; html: string }) => {
        sentMails.push(m);
        return { error: null };
      },
    };
  },
}));

import { makeUnsubscribeToken, checkUnsubscribeToken } from '@/lib/newsletter-unsubscribe';

describe('token', () => {
  it('a made token is accepted and returns the row id', () => {
    const t = makeUnsubscribeToken(ID, KEY)!;
    expect(checkUnsubscribeToken(t, KEY)).toBe(ID);
  });

  it('a changed signature or a changed id is refused', () => {
    const t = makeUnsubscribeToken(ID, KEY)!;
    const bad = t.slice(0, -2) + (t.endsWith('AA') ? 'BB' : 'AA');
    expect(checkUnsubscribeToken(bad, KEY)).toBeNull();
    expect(checkUnsubscribeToken(t.replace(ID, OTHER), KEY)).toBeNull();
    expect(checkUnsubscribeToken(t, 'another-key')).toBeNull();
    expect(checkUnsubscribeToken(null, KEY)).toBeNull();
  });

  it('no key means no token (no link is sent)', () => {
    expect(makeUnsubscribeToken(ID, undefined)).toBeNull();
  });
});

describe('route and action', () => {
  beforeEach(() => {
    deleted.length = 0;
    sentMails.length = 0;
    logs.length = 0;
    process.env.SIGN_IN_HASH_KEY = KEY;
    vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a); });
    vi.spyOn(console, 'error').mockImplementation((...a) => { logs.push(a); });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.SIGN_IN_HASH_KEY;
  });

  it('GET deletes nothing', async () => {
    const { GET } = await import('@/app/api/newsletter/unsubscribe/route');
    const t = makeUnsubscribeToken(ID, KEY)!;
    const res = await GET(new Request(`https://bricksofindia.com/api/newsletter/unsubscribe?t=${t}`) as never);
    expect(res.status).toBe(303);
    expect(deleted).toEqual([]);
  });

  it('POST deletes one row only, for a genuine token', async () => {
    const { POST } = await import('@/app/api/newsletter/unsubscribe/route');
    const t = makeUnsubscribeToken(ID, KEY)!;
    const body = new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }).toString();
    const res = await POST(new Request(`https://bricksofindia.com/api/newsletter/unsubscribe?t=${t}`, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } }) as never);
    expect(res.status).toBe(200);
    expect(deleted).toEqual([ID]);
  });

  it('POST with a wrong token deletes nothing and gives the same redirect as a good one', async () => {
    const { POST } = await import('@/app/api/newsletter/unsubscribe/route');
    const res = await POST(new Request('https://bricksofindia.com/api/newsletter/unsubscribe', { method: 'POST', body: new URLSearchParams({ t: 'nope.nope' }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } }) as never);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toMatch(/\/newsletter\/unsubscribe\?done=1$/);
    expect(deleted).toEqual([]);
  });

  it('the welcome mail has the link, the two headers, and no address in any log line', async () => {
    const { subscribeNewsletter } = await import('@/app/actions/newsletter');
    const r = await subscribeNewsletter(EMAIL);
    expect(r.ok).toBe(true);
    const mail = sentMails[0];
    expect(mail.headers?.['List-Unsubscribe']).toMatch(/^<https:\/\/bricksofindia\.com\/newsletter\/unsubscribe\?t=/);
    expect(mail.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(mail.text).toContain('Leave the list in one press');
    expect(mail.html).toContain('Leave the list in one press');
    const everything = JSON.stringify(logs);
    expect(everything).not.toContain(EMAIL);
  });
});
