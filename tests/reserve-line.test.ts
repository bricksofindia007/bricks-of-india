import { describe, it, expect } from 'vitest';
import { formatReserveLine } from '../scripts/lib/reserve-line.mjs';

// The brief's reserve line. Same text as generation_bank.reserve_line() in Python.
describe('morning brief reserve line', () => {
  it('names both pipelines with their split', () => {
    expect(formatReserveLine({
      vidp4: { approved: 3, waiting: 1 },
      vidqp: { approved: 1, waiting: 0 },
    })).toBe('VID-P4 reserve 4 (3 approved, 1 waiting for review); Quiet Panic reserve 1 (1 approved, 0 waiting for review).');
  });

  it('shows an empty reserve as zero, not as a missing value', () => {
    expect(formatReserveLine({ vidp4: { approved: 0, waiting: 0 }, vidqp: { approved: 0, waiting: 0 } }))
      .toBe('VID-P4 reserve 0 (0 approved, 0 waiting for review); Quiet Panic reserve 0 (0 approved, 0 waiting for review).');
  });

  it('a missing count is treated as zero', () => {
    expect(formatReserveLine({ vidp4: undefined, vidqp: { approved: 2 } }))
      .toBe('VID-P4 reserve 0 (0 approved, 0 waiting for review); Quiet Panic reserve 2 (2 approved, 0 waiting for review).');
  });
});
