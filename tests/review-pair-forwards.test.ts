// The five duplicate review pairs: the copy listed as UNPUBLISH is unpublished and forwards to its KEEP review.
// No forwarded address is a KEEP address, and each forward ends at a KEEP review (no chains).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const PAIRS: Array<{ keep: string; unpublish: string }> = [
  { keep: 'lego-architecture-tower-bridge-21067-worth-29999', unpublish: 'lego-tower-bridge-21067-worth-10300' },
  { keep: 'lego-donkey-kong-arcade-72051-worth-17999', unpublish: 'lego-don-donkey-kong-arcade-72051-worth-25700' },
  { keep: 'lego-bmw-m3-e30-77263-worth-2999', unpublish: 'lego-bmw-m3-e30-77263-worth-2900' },
  { keep: 'lego-77264-jaguar-project-7-land-rover-defender-worth-5999', unpublish: 'lego-77264-jaguar-f-type-project-7-land-rover-defender-class' },
  { keep: 'lego-heartlake-city-grand-hotel-42704-worth-15999', unpublish: 'lego-heartlake-city-grand-hotel-42704-worth-15999-2' },
];
const KEEP = PAIRS.map((p) => p.keep);
const UNPUBLISH = PAIRS.map((p) => p.unpublish);

function forwards(): Array<{ source: string; destination: string }> {
  const config = read('next.config.mjs');
  const out: Array<{ source: string; destination: string }> = [];
  const re = /source: '\/reviews\/([^']+)',\s*destination: '\/reviews\/([^']+)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(config))) out.push({ source: m[1], destination: m[2] });
  return out;
}

describe('the five review pairs forward the copy to be unpublished to its kept review', () => {
  const fw = forwards();
  it('each unpublished copy has a forward to its own kept review', () => {
    for (const p of PAIRS) {
      const hit = fw.find((f) => f.source === p.unpublish);
      expect(hit, p.unpublish).toBeDefined();
      expect(hit!.destination).toBe(p.keep);
    }
  });
  it('no forwarded address is one of the KEEP addresses', () => {
    for (const f of fw) expect(KEEP, f.source).not.toContain(f.source);
  });
  it('each forward ends at a KEEP review, not at another forward', () => {
    for (const p of PAIRS) {
      const dest = fw.find((f) => f.source === p.unpublish)!.destination;
      expect(KEEP).toContain(dest);
      expect(fw.map((f) => f.source)).not.toContain(dest);
    }
  });
  it('the data fix unpublishes exactly the UNPUBLISH copies, and leaves the KEEP copies published', () => {
    const sql = read('supabase/data-fixes/1162-duplicate-review-pairs.sql');
    const update = sql.slice(sql.indexOf('UPDATE public.reviews'), sql.indexOf('ALTER TABLE public.reviews ENABLE'));
    expect(update).toContain('SET published_at = NULL');
    for (const u of UNPUBLISH) expect(update).toContain(`'${u}'`);
    for (const k of KEEP) expect(update).not.toContain(`'${k}'`);
  });
  it('the data fix expects ten reviews in the before and after states', () => {
    const sql = read('supabase/data-fixes/1162-duplicate-review-pairs.sql');
    expect(sql).toMatch(/boi:expect-before .* = 10$/m);
    expect(sql).toMatch(/boi:expect-after .* = 10$/m);
  });
  it('the rollback covers the same ten reviews', () => {
    const rb = read('docs/data-fix-rollbacks/1162-duplicate-review-pairs-rollback.sql');
    for (const x of [...KEEP, ...UNPUBLISH]) expect(rb).toContain(`'${x}'`);
  });
});
