import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { approvedPolicy } from '../scripts/lib/approved-policy.mjs';

// Order 55 piece EIGHT, row A16: the dry run compares against the approved hashes in store-baselines.json, not the store row.
describe('the dry run reads the approved hashes from store-baselines.json', () => {
  const dry = readFileSync('scripts/scraper-contract-dryrun.mjs', 'utf8');
  it('the policy check is given the approved hashes for the store', () => {
    expect(dry).toContain("checkPolicy(cfg.domain, approvedPolicy(approvedBaselines, store.id), get)");
    expect(dry).not.toMatch(/checkPolicy\(cfg\.domain, \{ robots_sha256: cfg\.robots_sha256/);
  });
  it('the baselines file is read from scripts/lib on the same checkout', () => {
    expect(dry).toContain("'lib', 'store-baselines.json'");
  });
  it('approvedPolicy picks the robots and agents hashes for a store, and nothing for an unknown store', () => {
    const b = { s1: { policy: [{ url: 'https://x.test/robots.txt', sha256: 'aa' }, { url: 'https://x.test/agents.md', sha256: 'bb' }] } };
    expect(approvedPolicy(b, 's1')).toEqual({ robots_sha256: 'aa', agents_sha256: 'bb' });
    expect(approvedPolicy(b, 'nope')).toEqual({ robots_sha256: null, agents_sha256: null });
  });
});
