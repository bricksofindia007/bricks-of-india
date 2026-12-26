// With no rules in the build (the committed stub), the writer checks stop: no public rule is used.
import { it, expect } from 'vitest';
import { refuseTopic } from '../src/lib/news-writer-checks';

it('the checks stop when the build holds no news writer rules', () => {
  expect(() => refuseTopic({ title: 'anything' })).toThrow(/not in this build/);
});
