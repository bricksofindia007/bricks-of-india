// One-tap newsletter unsubscribe: header address, the page served by the route, one row removed on the mail program's POST,
// repeated and wrong tokens, a database error, a missing key, and no address in any log line.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const ID = '3f1c2e4a-9b7d-4c5e-8a1f-0d2b3c4e5f60';
const OTHER = '7a8b9c0d-1e2f-4a3b-9c8d-7e6f5a4b3c2d';
const KEY = 'test-key-not-a-secret';
const EMAIL = 'reader.example@example.com';

const state = { deleted: [] as string[], dbError: false };
const sentMails: Array<{ headers?: Record<string, string>; text: string; html: string }> = [];
const logs: unknown[][] = [];

vi.mock('@/lib/supabase', () => ({
  createServerClient: () => ({
    from: () => ({
      delete: () => ({
        eq: async (_col: string, val: string) => {
          if (state.dbError) return { error: { message: 'boom' } };
          state.deleted.push(val);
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

const FORM = { 'content-type': 'application/x-www-form-urlencoded' };

describe('token', () => {
  it('a made token is accepted and returns the row id', () => {
    expect(checkUnsubscribeToken(makeUnsubscribeToken(ID, KEY)!, KEY)).toBe(ID);
  });
  it('a changed signature, a changed id, another key or no token is refused', () => {
    const t = makeUnsubscribeToken(ID, KEY)!;
    expect(checkUnsubscribeToken(t.slice(0, -2) + (t.endsWith('AA') ? 'BB' : 'AA'), KEY)).toBeNull();
    expect(checkUnsubscribeToken(t.replace(ID, OTHER), KEY)).toBeNull();
    expect(checkUnsubscribeToken(t, 'another-key')).toBeNull();
    expect(checkUnsubscribeToken(null, KEY)).toBeNull();
  });
  it('no key means no token', () => {
    expect(makeUnsubscribeToken(ID, undefined)).toBeNull();
  });
});

describe('route and welcome mail', () => {
  beforeEach(() => {
    state.deleted.length = 0;
    state.dbError = false;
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

  it('the header names the address that takes the POST, and the mail line has the approved words', async () => {
    const { subscribeNewsletter } = await import('@/app/actions/newsletter');
    const r = await subscribeNewsletter(EMAIL);
    expect(r.ok).toBe(true);
    const mail = sentMails[0];
    expect(mail.headers?.['List-Unsubscribe']).toMatch(/^<https:\/\/bricksofindia\.com\/api\/newsletter\/unsubscribe\?t=[^>]+>$/);
    expect(mail.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(mail.text).toContain('Wallet had enough? Unsubscribe in one tap: https://bricksofindia.com/api/newsletter/unsubscribe?t=');
    expect(mail.html).toContain('Wallet had enough? Unsubscribe in one tap</a>');
    expect(JSON.stringify(logs)).not.toContain(EMAIL);
  });

  it('GET serves the page with no-store, noindex and no-referrer, and deletes nothing', async () => {
    const { GET } = await import('@/app/api/newsletter/unsubscribe/route');
    const t = makeUnsubscribeToken(ID, KEY)!;
    const res = await GET(new Request(`https://bricksofindia.com/api/newsletter/unsubscribe?t=${t}`) as never);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    const html = await res.text();
    expect(html).toContain('action="/api/newsletter/unsubscribe"');
    expect(html).not.toContain('gtag');
    expect(state.deleted).toEqual([]);
  });

  it('the mail program POST (one-tap) removes one row; a second POST gives the same answer', async () => {
    const { POST } = await import('@/app/api/newsletter/unsubscribe/route');
    const t = makeUnsubscribeToken(ID, KEY)!;
    const body = new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }).toString();
    const url = `https://bricksofindia.com/api/newsletter/unsubscribe?t=${t}`;
    const first = await POST(new Request(url, { method: 'POST', body, headers: FORM }) as never);
    expect(first.status).toBe(200);
    expect(await first.text()).toBe('You are unsubscribed.');
    expect(state.deleted).toEqual([ID]);
    const second = await POST(new Request(url, { method: 'POST', body, headers: FORM }) as never);
    expect(second.status).toBe(200);
    expect(await second.text()).toBe('You are unsubscribed.');
  });

  it('a wrong token gets the same friendly answer and deletes nothing', async () => {
    const { POST } = await import('@/app/api/newsletter/unsubscribe/route');
    const res = await POST(new Request('https://bricksofindia.com/api/newsletter/unsubscribe', { method: 'POST', body: new URLSearchParams({ t: 'nope.nope' }).toString(), headers: FORM }) as never);
    expect(res.status).toBe(200);
    expect(state.deleted).toEqual([]);
  });

  it('a database error tells the visitor it did not work and returns 500, so the mail program retries', async () => {
    const { POST } = await import('@/app/api/newsletter/unsubscribe/route');
    state.dbError = true;
    const t = makeUnsubscribeToken(ID, KEY)!;
    const one = await POST(new Request(`https://bricksofindia.com/api/newsletter/unsubscribe?t=${t}`, { method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }).toString(), headers: FORM }) as never);
    expect(one.status).toBe(500);
    expect(await one.text()).toMatch(/did not work/);
    const form = await POST(new Request(`https://bricksofindia.com/api/newsletter/unsubscribe?t=${t}`, { method: 'POST', body: new URLSearchParams({ t }).toString(), headers: FORM }) as never);
    expect(form.status).toBe(500);
    expect(await form.text()).toMatch(/did not work/);
  });

  it('no key on the server: the press fails with 500 and one error line, and nothing is removed', async () => {
    delete process.env.SIGN_IN_HASH_KEY;
    const { POST, GET } = await import('@/app/api/newsletter/unsubscribe/route');
    const t = makeUnsubscribeToken(ID, KEY)!;
    const res = await POST(new Request(`https://bricksofindia.com/api/newsletter/unsubscribe?t=${t}`, { method: 'POST', body: new URLSearchParams({ t }).toString(), headers: FORM }) as never);
    expect(res.status).toBe(500);
    const html = await res.text();
    expect(html).toContain('Well, that did not work. Your wallet is stuck with us for one more minute. Please press the button again.');
    expect(html).not.toContain('Done.');
    expect(state.deleted).toEqual([]);
    const errors = logs.filter((l) => String(l[0]).includes('SIGN_IN_HASH_KEY is not set'));
    expect(errors.length).toBe(1);
    const page = await GET(new Request(`https://bricksofindia.com/api/newsletter/unsubscribe?t=${t}`) as never);
    expect(await page.text()).toContain('name="viewport" content="width=device-width, initial-scale=1"');
  });

  it('a wrong token with the key present still gets the friendly answer', async () => {
    const { POST } = await import('@/app/api/newsletter/unsubscribe/route');
    const res = await POST(new Request('https://bricksofindia.com/api/newsletter/unsubscribe', { method: 'POST', body: new URLSearchParams({ t: 'nope.nope' }).toString(), headers: FORM }) as never);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Done.');
  });

  it('a missing key: the mail goes without a link, one error line says why, and no address is logged', async () => {
    delete process.env.SIGN_IN_HASH_KEY;
    const { subscribeNewsletter } = await import('@/app/actions/newsletter');
    await subscribeNewsletter(EMAIL);
    const mail = sentMails[0];
    expect(mail.headers).toBeUndefined();
    expect(mail.text).not.toContain('Unsubscribe in one tap');
    const errors = logs.filter((l) => String(l[0]).includes('SIGN_IN_HASH_KEY is not set'));
    expect(errors.length).toBe(1);
    expect(JSON.stringify(logs)).not.toContain(EMAIL);
  });
});
