import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { jsonFromSite } from '@/lib/request-guard';

const req = (headers: Record<string, string>) =>
  new NextRequest('https://bricksofindia.com/auth/code', { method: 'POST', headers });

describe('sign-in and account POSTs take JSON from this site only (D11)', () => {
  it('accepts JSON from the site', () => {
    expect(jsonFromSite(req({ 'content-type': 'application/json', origin: 'https://bricksofindia.com' }))).toBe(true);
    expect(jsonFromSite(req({ 'content-type': 'application/json; charset=utf-8', origin: 'https://www.bricksofindia.com' }))).toBe(true);
  });
  it('refuses a text/plain form from another site', () => {
    expect(jsonFromSite(req({ 'content-type': 'text/plain', origin: 'https://evil.example' }))).toBe(false);
  });
  it('refuses a form post with the right origin but the wrong content type', () => {
    expect(jsonFromSite(req({ 'content-type': 'application/x-www-form-urlencoded', origin: 'https://bricksofindia.com' }))).toBe(false);
  });
  it('refuses JSON with no Origin header', () => {
    expect(jsonFromSite(req({ 'content-type': 'application/json' }))).toBe(false);
  });
  it('refuses JSON from a foreign Origin', () => {
    expect(jsonFromSite(req({ 'content-type': 'application/json', origin: 'https://evil.example' }))).toBe(false);
  });
});

describe('the guard is the first check in each POST route', () => {
  const routes = ['src/app/auth/code/route.ts', 'src/app/auth/verify/route.ts', 'src/app/account/delete/request/route.ts',
    'src/app/account/delete/confirm/route.ts', 'src/app/account/api/lists/route.ts', 'src/app/account/api/lists/merge/route.ts',
    'src/app/account/api/sign-out/route.ts'];
  for (const r of routes) {
    it(`${r} guards before any read or mail`, async () => {
      const fs = await import('node:fs');
      const src = fs.readFileSync(r, 'utf8');
      const body = src.slice(src.indexOf('export async function POST'));
      const guard = body.indexOf('jsonFromSite(request)');
      expect(guard).toBeGreaterThan(-1);
      // no database, store or mail call comes before the guard
      for (const call of ['createServerClient', 'request.json()', 'new Supabase', 'new Resend', 'requestSignInCode', 'handleListsRequest', 'handleMergeRequest', 'handleSignOut']) {
        const at = body.indexOf(call);
        if (at > -1) expect(at).toBeGreaterThan(guard);
      }
    });
  }
});
