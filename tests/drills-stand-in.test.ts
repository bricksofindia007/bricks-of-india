// Stand-in drills (no live services, no real mail, no database).
// D-7: a mail provider that refuses a send. The real SDK is pointed at a local stub that answers 500.
// D-4: one retailer switched off in the store list; the other retailer's rows still show.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Resend } from 'resend';
import { keepEnabled } from '../src/lib/store-filter';
import { modelSummary } from '../scripts/lib/price-summary-model.mjs';

let server: http.Server;
let baseUrl = '';
beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ name: 'application_error', message: 'stand-in refusal' }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

// The same send as the contact form (src/app/actions/contact.ts), with the stub address.
async function contactSend(resend: Resend): Promise<{ ok: boolean }> {
  try {
    await resend.emails.send({ from: 'Stand-in <stand-in@example.invalid>', to: ['stand-in@example.invalid'], subject: 's', text: 't' });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

describe('D-7 mail provider refuses a send (stand-in)', () => {
  it('the SDK reports the refusal in its result (it does not throw)', async () => {
    const resend = new Resend('re_stand_in', { baseUrl });
    const result = await resend.emails.send({ from: 'a@example.invalid', to: ['b@example.invalid'], subject: 's', text: 't' });
    expect(result.error).toBeTruthy();
  });

  it.fails('a refused contact message is reported as not sent (open: the contact action ignores the returned error, so it reports ok)', async () => {
    const resend = new Resend('re_stand_in', { baseUrl });
    expect((await contactSend(resend)).ok).toBe(false);
  });
});

describe('D-4 one retailer switched off, the other keeps showing (stand-in)', () => {
  const stores = [
    { id: 'toycra', display_enabled: false, mrp_anchor_rank: 1, anchor_policy: 'x' },
    { id: 'lego-in', display_enabled: true, mrp_anchor_rank: 2, anchor_policy: 'x' },
  ];
  const now = new Date('2026-12-26T06:00:00Z');
  const prices = [
    { set_id: '75000', store_id: 'toycra', price_inr: 900, compare_at: null, in_stock: true, scraped_at: '2026-12-26T05:00:00Z' },
    { set_id: '75000', store_id: 'lego-in', price_inr: 950, compare_at: null, in_stock: true, scraped_at: '2026-12-26T05:00:00Z' },
  ];
  const sets = new Map([['75000', { mrp: 1000, v: true }]]);

  it('keepEnabled drops the switched-off store and keeps the other', () => {
    const kept = keepEnabled(prices, new Set(['lego-in']));
    expect(kept.map((r) => r.store_id)).toEqual(['lego-in']);
  });

  it('the summary for the set uses only the enabled store', () => {
    const out = modelSummary(prices, sets, stores, now);
    const row = out.get('75000');
    expect(row).toBeTruthy();
    expect(JSON.stringify(row)).not.toContain('toycra');
    expect(JSON.stringify(row)).toContain('lego-in');
  });
});
