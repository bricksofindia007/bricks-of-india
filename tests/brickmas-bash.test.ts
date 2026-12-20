// The Brick-Mas Bash page (D-2026-12-20-05): the sale window in IST, the cache class, and the switch that keeps it off.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SALE_START_MS, SALE_END_MS, salePhaseAt, countdownTargetMs } from '@/lib/brickmas-bash';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { routeClass } from '../worker/edge-cache';

const ist = (iso: string) => Date.parse(`${iso}+05:30`);

describe('Brick-Mas Bash sale window', () => {
  it('runs from 00:00 IST on 23 December to 00:00 IST on 28 December (the end of 27 December)', () => {
    expect(SALE_START_MS).toBe(ist('2026-12-23T00:00:00'));
    expect(SALE_END_MS).toBe(ist('2026-12-28T00:00:00'));
  });

  it('is before, then during, then after, and the boundaries belong to the next phase', () => {
    expect(salePhaseAt(ist('2026-12-22T23:59:59'))).toBe('before');
    expect(salePhaseAt(ist('2026-12-23T00:00:00'))).toBe('during');
    expect(salePhaseAt(ist('2026-12-27T23:59:59'))).toBe('during');
    expect(salePhaseAt(ist('2026-12-28T00:00:00'))).toBe('after');
  });

  it('counts to the start before the sale, to the end during it, and to nothing after it', () => {
    expect(countdownTargetMs('before')).toBe(SALE_START_MS);
    expect(countdownTargetMs('during')).toBe(SALE_END_MS);
    expect(countdownTargetMs('after')).toBeNull();
  });

  it('is evaluated in IST whatever the server time zone is', () => {
    // 22 Dec 18:29 UTC is 23 Dec 23:59 IST: still before the sale.
    expect(salePhaseAt(Date.parse('2026-12-22T18:29:00Z'))).toBe('before');
    // 22 Dec 18:30 UTC is 23 Dec 00:00 IST: the sale has started.
    expect(salePhaseAt(Date.parse('2026-12-22T18:30:00Z'))).toBe('during');
  });
});

describe('Brick-Mas Bash page wiring', () => {
  it('is switched off', () => {
    expect(FEATURE_FLAGS.brickmasBashEnabled).toBe(false);
  });

  it('the Python mirror holds the same switch, off', () => {
    const py = readFileSync(join(__dirname, '..', 'config', 'feature_flags.py'), 'utf8');
    expect(py).toMatch(/"brickmas_bash_enabled":\s*False/);
  });

  it('uses the 5 minute publish class so prices refresh', () => {
    expect(routeClass('/brickmas-bash').name).toBe('publish');
    expect(routeClass('/brickmas-bash/')).toEqual(routeClass('/brickmas-bash'));
  });
});
