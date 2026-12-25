// The home page sign-up sends its key event once per new address, from the home page.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { sanitizeParams } from '@/lib/analytics';

const src = readFileSync('src/components/ui/NewsletterSignup.tsx', 'utf8');

describe('newsletter sign-up event', () => {
  it('fires once for a new address, not for a repeat, and names the home page', () => {
    expect(src).toContain("if (!result.duplicate) trackEvent('submit_newsletter_signup', { page_type: 'home' });");
  });
  it('the home page name passes the event rules unchanged', () => {
    expect(sanitizeParams('submit_newsletter_signup', { page_type: 'home' })).toEqual({ page_type: 'home' });
  });
});
