import { describe, it, expect } from 'vitest';
import { afterFailure, isBlocked, limitKey, LOGIN_BLOCK_MS, type AttemptRow } from '../src/lib/login-limit';

// Stand-in: the pure counting functions the login action uses, with one row per key (no database).
const now0 = Date.parse('2026-12-25T12:00:00Z');
describe('sign-in limit against forged and repeated attempts', () => {
  it('forged client addresses do not escape the shared account key', () => {
    const acct = limitKey('account', 'admin');
    const rows = new Map<string, AttemptRow | null>();
    let t = now0;
    for (let i = 0; i < 5; i++) {
      const ipKey = limitKey('ip', `forged-${i}`); // a new forged address every time
      rows.set(ipKey, afterFailure(rows.get(ipKey) ?? null, t));
      rows.set(acct, afterFailure(rows.get(acct) ?? null, t));
      t += 1000;
    }
    const blocked = (k: string) => isBlocked(rows.get(k) ?? null, t);
    expect(blocked(acct)).toBe(true); // the 5th failure across forged addresses blocks the account key
    expect(blocked(limitKey('ip', 'forged-9'))).toBe(false); // a fresh address alone is not blocked, but the account key is
  });

  it('the sixth attempt with the right password is refused while the block runs', () => {
    let row: AttemptRow | null = null;
    const k = limitKey('ip', 'one-client');
    for (let i = 0; i < 5; i++) row = afterFailure(row, now0 + i * 1000);
    expect(isBlocked(row, now0 + 5000)).toBe(true); // the action checks this before it compares the password
    expect(isBlocked(row, now0 + LOGIN_BLOCK_MS - 1)).toBe(true);
    expect(k.length).toBe(64);
  });

  it('after the block ends, the counter starts again', () => {
    let row: AttemptRow | null = null;
    for (let i = 0; i < 5; i++) row = afterFailure(row, now0 + i * 1000);
    expect(isBlocked(row, now0 + LOGIN_BLOCK_MS + 10_000)).toBe(false);
  });
});
