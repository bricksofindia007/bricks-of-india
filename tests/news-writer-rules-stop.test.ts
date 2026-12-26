// With no rules file named, the writer checks stop: no public rule is used.
import { it, expect } from 'vitest';
import { refuseTopic } from '../src/lib/news-writer-checks';

it('the checks stop when BOI_NEWS_WRITER_RULES_PATH is not set', () => {
  delete process.env.BOI_NEWS_WRITER_RULES_PATH;
  expect(() => refuseTopic({ title: 'anything' })).toThrow(/BOI_NEWS_WRITER_RULES_PATH is not set/);
});
