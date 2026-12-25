import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { SESSION_COOKIE_OPTIONS } from '@/lib/account-session';

// The browser sends the session cookie only to paths under its path. Every account API route must sit under it.
const ROUTES = ['lists/route.ts', 'lists/merge/route.ts', 'sign-out/route.ts'];

describe('account API routes are under the session cookie path (D10)', () => {
  it('the cookie path is /account', () => {
    expect(SESSION_COOKIE_OPTIONS.path).toBe('/account');
  });
  for (const r of ROUTES) {
    it(`/account/api/${r.replace('/route.ts', '')} exists under the cookie path`, () => {
      expect(existsSync(join(process.cwd(), 'src/app/account/api', r))).toBe(true);
      expect(`/account/api/${r.replace('/route.ts', '')}`.startsWith(SESSION_COOKIE_OPTIONS.path + '/')).toBe(true);
    });
  }
  it('the old API address is gone', () => {
    expect(existsSync(join(process.cwd(), 'src/app/api/account'))).toBe(false);
  });
});
