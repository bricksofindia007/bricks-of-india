// Release page check: a refusal (4xx or 5xx) on either site is never "the same page".
import { describe, it, expect } from 'vitest';
import { comparePageText } from '../scripts/release/measure-release.mjs';

describe('release page verdict', () => {
  it('both sites refuse with 403 and the same body: NOT the same page', () => {
    const d = comparePageText(403, 403, '<h1>Forbidden</h1>', '<h1>Forbidden</h1>');
    expect(d).toEqual({ refused: { candidate: 403, rollback: 403 } });
  });

  it('one side refuses with 500 and the other answers 200: a refusal', () => {
    expect(comparePageText(500, 200, 'x', 'x')).toEqual({ refused: { candidate: 500, rollback: 200 } });
    expect(comparePageText(200, 404, 'x', 'x')).toEqual({ refused: { candidate: 200, rollback: 404 } });
  });

  it('the same 200 page on both sites is the same (no difference)', () => {
    expect(comparePageText(200, 200, '<main>Sets</main>', '<main>Sets</main>')).toBeNull();
  });

  it('two 200 pages with different visible text are a difference', () => {
    const d = comparePageText(200, 200, '<main>Sets 10</main>', '<main>Sets 12</main>');
    expect(d).not.toBeNull();
    expect(d).toHaveProperty('at');
  });

  it('different statuses that are not refusals (301 against 302) are a status difference', () => {
    expect(comparePageText(301, 302, 'a', 'a')).toEqual({ status: { candidate: 301, rollback: 302 } });
  });
});
