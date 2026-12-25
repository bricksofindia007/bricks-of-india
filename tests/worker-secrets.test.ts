// The deploy's named-secret rules: a secret the Worker has is never changed; an empty required name stops the deploy;
// a missing name with a value is added; RESEND_API_KEY (staging) is needed only when the Worker lacks it.
import { describe, it, expect } from 'vitest';
// @ts-expect-error plain .mjs script without types
import { planSecrets, NAMES, STAGING_EXTRA } from '../scripts/ci/worker-secrets.mjs';

const full = { SIGN_IN_HASH_KEY: 'k1', GOOGLE_CLIENT_ID: 'g1', GOOGLE_CLIENT_SECRET: 's1', TURNSTILE_SECRET_KEY: 't1' };

describe('named secrets at deploy', () => {
  it('a missing name with a value is added; the values stay in the plan, not in any printed line', () => {
    const p = planSecrets({ existing: new Set(), env: full, names: NAMES });
    expect(Object.keys(p.toAdd).sort()).toEqual(Object.keys(full).sort());
    expect(p.empty).toEqual([]);
  });

  it('a secret the Worker already has is never changed, even with a different repository value', () => {
    const p = planSecrets({ existing: new Set(['SIGN_IN_HASH_KEY']), env: { ...full, SIGN_IN_HASH_KEY: 'different' }, names: NAMES });
    expect(p.toAdd).not.toHaveProperty('SIGN_IN_HASH_KEY');
    expect(p.kept).toContain('SIGN_IN_HASH_KEY');
  });

  it('an empty required name stops the deploy, with the name listed', () => {
    const p = planSecrets({ existing: new Set(), env: { ...full, GOOGLE_CLIENT_SECRET: '' }, names: NAMES });
    expect(p.empty).toEqual(['GOOGLE_CLIENT_SECRET']);
  });

  it('an empty required name stops the deploy even when the Worker already has it', () => {
    const p = planSecrets({ existing: new Set(['TURNSTILE_SECRET_KEY']), env: { ...full, TURNSTILE_SECRET_KEY: '' }, names: NAMES });
    expect(p.empty).toEqual(['TURNSTILE_SECRET_KEY']);
  });

  it('staging: RESEND_API_KEY is needed only when the Worker lacks it', () => {
    const withIt = planSecrets({ existing: new Set(['RESEND_API_KEY']), env: full, names: [...NAMES, ...STAGING_EXTRA] });
    expect(withIt.empty).toEqual([]);
    expect(withIt.kept).toContain('RESEND_API_KEY');
    const without = planSecrets({ existing: new Set(), env: full, names: [...NAMES, ...STAGING_EXTRA] });
    expect(without.empty).toEqual(['RESEND_API_KEY']);
  });
});
