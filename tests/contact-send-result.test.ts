// The contact form: a message the mail provider refuses is shown as not sent. The provider reports a refusal in its result.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../src/lib/contact-email', () => ({ CONTACT_EMAIL: 'mailbox@example.com' }));

const send = vi.fn();
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: (...args: unknown[]) => send(...args) };
  },
}));

import { submitContact } from '../src/app/actions/contact';

const FAILED = 'Could not send your message. Please try again later.';

function form(): FormData {
  const f = new FormData();
  f.set('name', 'Test Visitor');
  f.set('email', 'visitor@example.com');
  f.set('subject', 'A question');
  f.set('message', 'This is a long enough test message.');
  return f;
}

beforeEach(() => {
  send.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('submitContact', () => {
  it('a refused message gives the failure text, word for word', async () => {
    send.mockResolvedValue({ data: null, error: { name: 'validation_error', message: 'bad sender' } });
    const r = await submitContact({ ok: false }, form());
    expect(r).toEqual({ ok: false, error: FAILED });
  });

  it('a refusal logs only the provider error name, never the visitor’s data', async () => {
    send.mockResolvedValue({ data: null, error: { name: 'validation_error', message: 'bad sender' } });
    await submitContact({ ok: false }, form());
    const logged = JSON.stringify((console.error as unknown as { mock: { calls: unknown[][] } }).mock.calls);
    expect(logged).toContain('validation_error');
    expect(logged).not.toContain('visitor@example.com');
    expect(logged).not.toContain('This is a long enough test message');
  });

  it('an accepted message gives ok', async () => {
    send.mockResolvedValue({ data: { id: 'msg_1' }, error: null });
    const r = await submitContact({ ok: false }, form());
    expect(r).toEqual({ ok: true });
  });
});
