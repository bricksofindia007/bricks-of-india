// The shared writer guard: set facts (launch-only fallback), the refusal before any call, and the paid-call cap.
import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/lib/news-writer-rules', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const here = path.dirname(fileURLToPath(import.meta.url));
  return { RULES_JSON: fs.readFileSync(path.resolve(here, 'fixtures/news-writer-rules-test.json'), 'utf8') };
});
import { buildSetFacts, writerPreflight, WriterHeld } from '../src/lib/writer-guard';
import { countPaidCall, paidCallCount, setPaidCallCap, PaidCallCapReached } from '../src/lib/paid-calls';

// Fake of the two tables the guard reads: sets (any number of rows) and set_launches (India rows).
function fakeSb(sets: Record<string, { name: string; pieces: number | null }>, launches: Record<string, { name: string; launch_date: string; status: string }>) {
  const from = (table: string) => {
    const rows = (n: string) => (table === 'sets' ? sets[n] && { set_number: n, ...sets[n] } : launches[n] && { set_number: n, ...launches[n] }) ?? null;
    let key = '';
    const b: any = {
      select: () => b,
      eq: (col: string, v: string) => { if (col === 'set_number') key = v; return b; },
      maybeSingle: async () => ({ data: rows(key) }),
    };
    return b;
  };
  return { from } as any;
}

describe('set facts', () => {
  it('a set with a sets row gets its facts from sets', async () => {
    const sb = fakeSb({ '43036': { name: 'Test Set', pieces: 320 } }, {});
    expect(await buildSetFacts(sb, '43036')).toMatch(/number 43036; name "Test Set"; pieces 320; India launch date not recorded/);
  });
  it('a launch-only set (no sets row) gets its number, name and launch date from set_launches', async () => {
    const sb = fakeSb({}, { '77777': { name: 'Launch Only', launch_date: '2027-01-01', status: 'confirmed' } });
    expect(await buildSetFacts(sb, '77777')).toMatch(/number 77777; name "Launch Only"; pieces unknown; India launch date 2027-01-01 \(confirmed\)/);
  });
  it('no set number gives no facts', async () => {
    expect(await buildSetFacts(fakeSb({}, {}), null)).toBe('');
  });
});

describe('preflight', () => {
  it('a refused topic stops before any model call, with a WriterHeld reason', async () => {
    const sb = fakeSb({}, {});
    await expect(writerPreflight(sb, { title: 'Greet party for readers', setNumber: null })).rejects.toBeInstanceOf(WriterHeld);
  });
});

describe('paid-call cap', () => {
  it('the request past the cap is refused before it is counted', () => {
    const before = paidCallCount();
    setPaidCallCap(before + 2);
    countPaidCall();
    countPaidCall();
    expect(() => countPaidCall()).toThrow(PaidCallCapReached);
    expect(paidCallCount()).toBe(before + 2);
    setPaidCallCap(Number.POSITIVE_INFINITY);
  });
});
