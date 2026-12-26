/**
 * Pre-write stop: the share rule compares with the last run that WROTE, and a fixed floor
 * (half of the approved available count) stops always. Numbers are the real ones:
 *  - lego.in approved 873 products, 842 available (store-baselines.json).
 *  - the sale shop's counts of 23-26 Dec (714, 704, 691 available of 985), which the old rule held.
 */
import { describe, it, expect } from 'vitest';
import { planStoreWrite, shareReference, loadBaselines, explainHold, approvalFromEnv } from '../scripts/lib/pre-write-stop.mjs';

const baseline = loadBaselines().mybrickhouse;
const POLICY_OK = { ok: true, results: [] };
const stats = (products: number, available: number) => ({ products, available_products: available });
const run = (products: number, available: number, lastWritten: { products: number; available_products: number } | null, approval: any = null) =>
  planStoreWrite({ baseline, stats: stats(products, available), rows: [], storedRows: [], policy: POLICY_OK, approval, lastWritten });

describe('share reference', () => {
  it('uses the last written run when there is one', () => {
    expect(shareReference(baseline, { products: 985, available_products: 714 })).toEqual({ products: 985, available: 714, source: 'last written run' });
  });
  it('falls back to the approved baseline with no record (first run after deploy)', () => {
    expect(shareReference(baseline, null).source).toBe('approved baseline');
    expect(shareReference(baseline, { products: 0, available_products: 0 }).source).toBe('approved baseline');
  });
});

describe('the sale-shop counts that the old rule held (23 and 26 Dec)', () => {
  it('714 -> 704 -> 691 of 985, each compared with the run before, all write', () => {
    const a = run(985, 704, { products: 985, available_products: 714 });
    expect(a.write).toBe(true);
    const b = run(985, 691, { products: 985, available_products: 704 });
    expect(b.write).toBe(true);
  });
  it('the same 691 with no written record is held on the approved baseline (the old behaviour, kept for the first run)', () => {
    const plan = run(985, 691, null);
    expect(plan.write).toBe(false);
    expect(plan.reasons.join()).toMatch(/share/);
    expect(plan.metrics.share_reference).toBe('approved baseline');
  });
});

describe('a sudden drop', () => {
  it('842 of 873 written, then 300 of 873 in one run -> held (share and floor)', () => {
    const plan = run(873, 300, { products: 873, available_products: 842 });
    expect(plan.write).toBe(false);
    expect(plan.reasons.join()).toMatch(/moved > 25 points from the last written run/);
    expect(plan.reasons.join()).toMatch(/floor 421/);
  });
  it('an approval for the new count does not lift the floor', () => {
    const plan = run(873, 300, { products: 873, available_products: 842 }, { store: 'lego.in', available: 300 });
    expect(plan.write).toBe(false);
    expect(plan.reasons.join()).toMatch(/stops always/);
  });
});

describe('a slow slide', () => {
  it('ten fewer available per run, each compared with the last WRITTEN run: stops at the floor, not before', () => {
    let written = { products: 873, available_products: 842 };
    let held: { at: number; reasons: string[] } | null = null;
    for (let available = 832; available >= 0; available -= 10) {
      const plan = run(873, available, written);
      if (!plan.write) { held = { at: available, reasons: plan.reasons }; break; }
      written = { products: 873, available_products: available };
    }
    expect(held).not.toBeNull();
    expect(held!.at).toBe(412); // 422 was the last to write (floor 421)
    expect(held!.reasons.join()).toMatch(/under half of the approved 842/);
    expect(written.available_products).toBe(422);
  });
  it('a slide with no floor would pass each step: the share rule alone never sees it', () => {
    // 842 -> 422 in steps of 10: every step is under 25 points from the one before.
    expect(run(873, 832, { products: 873, available_products: 842 }).write).toBe(true);
    expect(run(873, 422, { products: 873, available_products: 432 }).write).toBe(true);
  });
});

describe('the parsed-count limit compares with the last written run too', () => {
  it('a feed of 850 products is held when the last written run had 985 (90% of 985 is 886), though it passes the approved 873', () => {
    const plan = run(850, 830, { products: 985, available_products: 830 });
    expect(plan.write).toBe(false);
    expect(plan.reasons.join()).toMatch(/parsed 850 < 90% of the last written run 985/);
  });
  it('with no record, the same 850 passes the approved baseline', () => {
    expect(run(850, 830, null).reasons.join()).not.toMatch(/parsed/);
  });
});

describe('the floor has its own alert text, with no approve step', () => {
  it('explainHold names the floor and says an approval cannot release it', () => {
    const plan = run(873, 300, { products: 873, available_products: 842 }, { store: 'lego.in', available: 300 });
    const held = explainHold('LEGO.in', plan.reasons, 'lego.in');
    expect(held.cause).toMatch(/hard floor/);
    expect(held.action).toMatch(/approval input is not enough/);
    expect(held.action).not.toMatch(/dispatch scrape-prices\.yml/);
  });
  it('an ordinary share hold still gets the approve step', () => {
    const plan = run(985, 691, null);
    expect(explainHold('LEGO.in', plan.reasons, 'lego.in').action).toMatch(/approve_store=lego\.in/);
  });
});

describe('unchanged rules', () => {
  it('an approved count within 2% still writes, when the floor is clear', () => {
    expect(run(873, 842, { products: 873, available_products: 842 }, { store: 'lego.in', available: 842 }).write).toBe(true);
  });
  it('parsed below 90% of approved is still held', () => {
    const plan = run(700, 700, { products: 873, available_products: 842 });
    expect(plan.write).toBe(false);
    expect(plan.reasons.join()).toMatch(/parsed 700 < 90%/);
  });
});

describe('order 71 point 3: the 90% trap (985 written, then 873)', () => {
  const written985 = { products: 985, available_products: 704 };
  const approval = (products: number) => ({ store: 'lego.in', available: 704, products });

  it('873 after 985 written, no approval: held (below 90% of the last written run, not below the approved baseline)', () => {
    const plan = run(873, 704, written985);
    expect(plan.write).toBe(false);
    expect(plan.reasons.join()).toMatch(/< 90% of the last written run 985/);
    expect(plan.reasons.join()).not.toMatch(/approved baseline/);
  });

  it('the same 873 with an approval of the exact count: written', () => {
    const plan = run(873, 704, written985, approval(873));
    expect(plan.write).toBe(true);
    expect(plan.metrics.parsed_hold).toEqual({ last_written: 985, released_by_exact_count: true });
  });

  it('an approval of a different count does not release it', () => {
    const plan = run(873, 704, written985, approval(800));
    expect(plan.write).toBe(false);
    expect(plan.reasons.join()).toMatch(/held until approved with this exact count \(approve_products 873\)/);
  });

  it('after that write the next run writes by itself, with no approval', () => {
    const plan = run(873, 704, { products: 873, available_products: 704 });
    expect(plan.write).toBe(true);
    expect(plan.metrics.parsed_hold).toBeUndefined();
  });

  it('under 90% of the APPROVED baseline (873 x 0.9 = 785.7) stops always, even with an approval', () => {
    const plan = run(700, 700, null, approval(700));
    expect(plan.write).toBe(false);
    expect(plan.reasons.join()).toMatch(/< 90% of the approved baseline 873: stops always/);
  });
});

describe('approval inputs', () => {
  it('reads an exact product count when given, and keeps the old shape when not', () => {
    expect(approvalFromEnv({ APPROVE_STORE: 'lego.in', APPROVE_AVAILABLE: '704', APPROVE_PRODUCTS: '873' })).toEqual({ store: 'lego.in', available: 704, products: 873 });
    expect(approvalFromEnv({ APPROVE_STORE: 'lego.in', APPROVE_AVAILABLE: '704' })).toEqual({ store: 'lego.in', available: 704 });
    expect(approvalFromEnv({ APPROVE_STORE: 'lego.in', APPROVE_AVAILABLE: '' })).toBeNull();
  });
});
