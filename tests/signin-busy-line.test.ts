// The sign-in "busy" line (approved wording, owner, 19 Dec 2026). The line is built and the switch is off.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MSG_BUSY } from '@/lib/signin-email';
import { FEATURE_FLAGS } from '@/lib/feature-flags';

describe('sign-in busy line', () => {
  it('carries the approved wording exactly', () => {
    expect(MSG_BUSY).toBe('Sign-in is taking a breather today. Please try again tomorrow.');
  });

  it('is switched off in both flag files', () => {
    expect(FEATURE_FLAGS.signInBusyLine).toBe(false);
    const py = readFileSync(join(__dirname, '..', 'config', 'feature_flags.py'), 'utf8');
    expect(py).toMatch(/"sign_in_busy_line":\s*False/);
  });
});
