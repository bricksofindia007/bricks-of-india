// With accounts off, no account request is made. Checked in the source (this repo has no DOM test setup), plus a
// control test showing the request spy really catches a call.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FEATURE_FLAGS } from '../src/lib/feature-flags';
import { createAccountClient } from '../src/lib/account-client';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('accounts switch', () => {
  it('is off in TypeScript and in the Python mirror', () => {
    expect(FEATURE_FLAGS.accountsEnabled).toBe(false);
    expect(read('config/feature_flags.py')).toMatch(/"accounts_enabled":\s*False/);
  });
});

describe('every account request sits behind the switch', () => {
  const save = read('src/components/saved/SaveButtons.tsx');
  const mine = read('src/app/my/MyCollection.tsx');

  it('the save buttons pick the account target only while accounts are on', () => {
    expect(save).toMatch(/const accountOn = FEATURE_FLAGS\.accountsEnabled && acct !== null;/);
    expect(save).toMatch(/const target = accountOn \? saveTarget\(acct\.status\) : 'browser';/);
  });

  it('the account handlers run only for the account target', () => {
    expect(save).toMatch(/if \(target === 'account'\) \{ void onAccountClick\(\); return; \}/);
    expect(save).toMatch(/if \(target === 'account'\) \{ void addOnAccount\(\); return; \}/);
  });

  it('removing from the wishlist on My Collection needs the switch and a signed-in account', () => {
    expect(mine).toMatch(/const signedIn = FEATURE_FLAGS\.accountsEnabled && acct\?\.status === 'signed-in';/);
    expect(mine).toMatch(/const removeFromWish = \(set: string\) => \{\s*if \(signedIn\) \{/);
  });

  it('the session read on My Collection is off while accounts are off', () => {
    expect(mine).toMatch(/<AccountSessionProvider enabled=\{FEATURE_FLAGS\.accountsEnabled\} withNames>/);
  });

  it('the set page session read is off while accounts are off', () => {
    const page = read('src/app/sets/[slug]/page.tsx');
    expect(page).toMatch(/<AccountSessionProvider enabled=\{FEATURE_FLAGS\.accountsEnabled && FEATURE_FLAGS\.myCollectionHearts\}>/);
  });
});

describe('control: the request spy catches a request', () => {
  it('a call through the account client reaches the fetcher, so a spy would see it', async () => {
    const fetcher = vi.fn(async () => ({ status: 401, json: async () => ({}) }));
    const client = createAccountClient(fetcher as never);
    await client.add('wishlist', '42248');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('creating the client makes no request by itself', () => {
    const fetcher = vi.fn();
    createAccountClient(fetcher as never);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
