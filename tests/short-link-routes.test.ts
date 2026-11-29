import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';

// A7 item 2: both routes answer 302 with Cache-Control no-store, and send the visitor to the set page.
vi.mock('../src/lib/short-links-db', () => ({
  shortLinkDeps: {
    findSet: async (_kind: string, n: number) => (n === 88 ? { set_number: '10305', name: "Lion Knights' Castle" } : null),
    recordHit: async () => {},
    warn: () => {},
  },
}));

const { GET: getV } = await import('../src/app/v/[n]/route');
const { GET: getQ } = await import('../src/app/q/[n]/route');

const call = (handler: typeof getV, path: string, n: string) =>
  handler(new NextRequest(`https://bricksofindia.com${path}`), { params: Promise.resolve({ n }) });

describe('short-link routes answer 302, never cached', () => {
  it('/v/88 redirects to the set with no-store', async () => {
    const res = await call(getV, '/v/88', '88');
    expect(res.status).toBe(302);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('location')).toMatch(/^https:\/\/bricksofindia\.com\/sets\/10305-.*utm_campaign=vidp4/);
  });

  it('/q/88 is the Quiet Panic campaign, also 302 and no-store', async () => {
    const res = await call(getQ, '/q/88', '88');
    expect(res.status).toBe(302);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('location')).toMatch(/utm_campaign=qp/);
  });

  it('an unknown number goes home, 302 and no-store', async () => {
    const res = await call(getV, '/v/99999', '99999');
    expect(res.status).toBe(302);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('location')).toMatch(/^https:\/\/bricksofindia\.com\/\?/);
  });
});
