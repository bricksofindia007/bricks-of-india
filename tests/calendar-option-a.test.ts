// Calendar Option A (D-2026-12-20-03): only proved entries. No invented months, no unverified launch dates.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const page = readFileSync(join(__dirname, '..', 'src/app/calendar/page.tsx'), 'utf8');

describe('calendar Option A', () => {
  it('lists the Brick-Mas Bash sale dates from the banner', () => {
    expect(page).toContain("title: 'Brick-Mas Bash'");
    expect(page).toContain("dates: '23 to 27 December 2026'");
  });
  it('carries no invented month lists, no TBC lines and no launch-date promise', () => {
    for (const bad of ['April 2026', 'May 2026', 'June 2026', 'TBC', 'Expected launch', 'LEGO Technic Bugatti', 'Launch Dates']) {
      expect(page).not.toContain(bad);
    }
  });
  it('says plainly that no arrival dates are shown', () => {
    expect(page).toContain('No new-set arrival dates are shown.');
  });
});
