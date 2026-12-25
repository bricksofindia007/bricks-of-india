import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { FEATURE_FLAGS } from '../src/lib/feature-flags';
import { signInSwitchesOn } from '../src/lib/signin-gate';

// Order 38, part D3: the built-ahead pages look at the switches only; the routes keep the full check (switches and key).
describe('the pages and the routes check different things', () => {
  it('the sign-in page and My BOI page use the switches only', () => {
    for (const f of ['src/app/auth/page.tsx', 'src/app/account/page.tsx']) {
      const s = readFileSync(f, 'utf8');
      expect(s).toContain('signInSwitchesOn()');
      expect(s).not.toContain('signInOn()');
    }
  });
  it('every sign-in route keeps the full check', () => {
    const routes = [
      'src/app/auth/code/route.ts', 'src/app/auth/verify/route.ts', 'src/app/auth/google/start/route.ts',
      'src/app/auth/google/callback/route.ts', 'src/app/account/api/lists/route.ts', 'src/app/account/api/lists/merge/route.ts',
      'src/app/account/api/sign-out/route.ts', 'src/app/account/delete/request/route.ts', 'src/app/account/delete/confirm/route.ts',
    ];
    for (const f of routes) expect(readFileSync(f, 'utf8'), f).toContain('signInOn()');
  });
  it('the switches alone are enough for the pages, with no key', () => {
    const before = { a: FEATURE_FLAGS.accountsEnabled, s: FEATURE_FLAGS.signInByEmail };
    try {
      (FEATURE_FLAGS as { accountsEnabled: boolean }).accountsEnabled = true;
      (FEATURE_FLAGS as { signInByEmail: boolean }).signInByEmail = true;
      expect(signInSwitchesOn()).toBe(true);
    } finally {
      (FEATURE_FLAGS as { accountsEnabled: boolean }).accountsEnabled = before.a;
      (FEATURE_FLAGS as { signInByEmail: boolean }).signInByEmail = before.s;
    }
  });
  it('with a switch off, the pages stay off', () => {
    expect(FEATURE_FLAGS.signInByEmail).toBe(false);
    expect(signInSwitchesOn()).toBe(false);
  });
});
